import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { serve } from '@hono/node-server';
import { createClient } from '@libsql/client';
import { runPipeline, BuildOptions } from './index.js';
import { Daytona } from '@daytonaio/sdk';

type JobStatus = 'pending' | 'running' | 'done' | 'error';
type Job = {
  id: string;
  status: JobStatus;
  message?: string;
  outputPath?: string;
  rewritten?: number;
};

type ProjectStatus =
  | 'queued'
  | 'creating-sandbox'
  | 'starting'
  | 'ready'
  | 'error';

type Project = {
  id: string;
  prompt: string;
  status: ProjectStatus;
  sandboxId?: string;
  previewUrl?: string;
  previewToken?: string;
  message?: string;
  created_at?: string;
};

const jobs = new Map<string, Job>();
const projectStreams = new Map<
  string,
  Set<(event: string, data: any) => Promise<void>>
>();
const app = new Hono();
const dbPath = path.join(process.cwd(), 'tmp', 'pdf-maker.db');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
const dbUrl = process.env.LIBSQL_URL || `file:${dbPath}`;
const dbAuthToken = process.env.LIBSQL_AUTH_TOKEN;
const db = createClient({ url: dbUrl, authToken: dbAuthToken });
const publicDir = path.resolve(new URL('../public', import.meta.url).pathname);

async function ensureTables() {
  await fs.promises.mkdir(path.dirname(dbPath), { recursive: true });
  await db.execute(
    `CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      prompt TEXT,
      response TEXT,
      job_id TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    )`
  );
  await db.execute(
    `CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      prompt TEXT,
      status TEXT,
      sandbox_id TEXT,
      preview_url TEXT,
      preview_token TEXT,
      message TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    )`
  );
}

async function logMessage(prompt: string, response: string, jobId: string) {
  await db.execute({
    sql: 'INSERT INTO messages (id, prompt, response, job_id) VALUES (?, ?, ?, ?)',
    args: [randomUUID(), prompt, response, jobId],
  });
}

function defaultOutFile(tocUrl?: string) {
  const slug = tocUrl ? new URL(tocUrl).hostname.replace(/[^a-z0-9.-]/gi, '-') : 'book';
  return path.join('output', 'pdf', `${slug}-${Date.now()}.pdf`);
}

app.get('/', (c) => serveStaticFile(c, 'index.html', 'text/html'));
app.get('/p/:id', (c) => serveStaticFile(c, 'index.html', 'text/html'));
app.get('/c/:id', (c) => serveStaticFile(c, 'index.html', 'text/html'));

function serveStaticFile(c: any, relative: string, contentType: string) {
  const filePath = path.join(publicDir, relative);
  if (!fs.existsSync(filePath)) return c.notFound();
  return new Response(fs.createReadStream(filePath) as any, {
    status: 200,
    headers: { 'Content-Type': contentType },
  });
}

app.get('/ui', (c) => serveStaticFile(c, 'index.html', 'text/html'));
app.get('/app.js', (c) => serveStaticFile(c, 'app.js', 'application/javascript'));
app.get('/styles.css', (c) => serveStaticFile(c, 'styles.css', 'text/css'));

function broadcast(projectId: string, event: string, data: any) {
  const subs = projectStreams.get(projectId);
  if (!subs) return;
  subs.forEach(async (writer) => {
    try {
      await writer(event, data);
    } catch {
      // ignore
    }
  });
}

async function updateProject(id: string, changes: Partial<Project>) {
  const row = await db.execute({ sql: 'SELECT * FROM projects WHERE id=?', args: [id] });
  if (row.rows.length === 0) return;
  const current = row.rows[0] as any;
  const next = { ...current, ...changes };
  await db.execute({
    sql: `UPDATE projects SET status=?, sandbox_id=?, preview_url=?, preview_token=?, message=? WHERE id=?`,
    args: [
      next.status,
      next.sandbox_id ?? next.sandboxId,
      next.preview_url ?? next.previewUrl,
      next.preview_token ?? next.previewToken,
      next.message,
      id,
    ],
  });
  broadcast(id, 'status', {
    id,
    status: next.status,
    sandboxId: next.sandbox_id ?? next.sandboxId,
    previewUrl: next.preview_url ?? next.previewUrl,
    previewToken: next.preview_token ?? next.previewToken,
    message: next.message,
  });
}

async function createProjectFlow(projectId: string, prompt: string) {
  const apiKey = process.env.DAYTONA_API_KEY;
  const organizationId = process.env.DAYTONA_ORG_ID;
  const apiUrl = process.env.DAYTONA_API_URL || 'https://app.daytona.io/api';
  const snapshot = process.env.DAYTONA_SNAPSHOT_NAME || 'pdf-renderer-full';

  if (!apiKey) {
    await updateProject(projectId, { status: 'error', message: 'Missing DAYTONA_API_KEY' });
    return;
  }

  try {
    const daytona = new Daytona({ apiKey, organizationId, apiUrl });
    await updateProject(projectId, { status: 'creating-sandbox' });
    const sandbox = await daytona.create({
      snapshot,
      public: true,
      name: `pdf-maker-${projectId}`,
      labels: { project: projectId },
      autoDeleteInterval: -1,
    });
    await updateProject(projectId, { status: 'starting', sandboxId: sandbox.id });
    await sandbox.waitUntilStarted(300);
    const signed = await sandbox.getSignedPreviewUrl(3000, 86400);
    await updateProject(projectId, {
      status: 'ready',
      previewUrl: signed.url,
      previewToken: signed.token,
    });
  } catch (err: any) {
    await updateProject(projectId, {
      status: 'error',
      message: err?.message || String(err),
    });
  }
}

app.post('/run', async (c) => {
  const body = await c.req.json<Partial<BuildOptions>>();
  if (!body.tocUrl && !body.inputPdf) {
    return c.json({ error: 'tocUrl or inputPdf required' }, 400);
  }
  const jobId = randomUUID();
  const outPath = body.out ?? defaultOutFile(body.tocUrl);
  const job: Job = { id: jobId, status: 'running', outputPath: outPath };
  jobs.set(jobId, job);

  (async () => {
    try {
      const result = await runPipeline({
        tocUrl: body.tocUrl,
        inputPdf: body.inputPdf,
        out: outPath,
        instructions: body.instructions,
        rewriteLinks: body.rewriteLinks,
        keepPages: body.keepPages,
      });
      job.status = 'done';
      job.outputPath = result.outputPath;
      job.rewritten = result.rewritten;
    } catch (err: any) {
      job.status = 'error';
      job.message = err?.message || String(err);
    }
  })();

  return c.json({ jobId, outputPath: outPath, fileUrl: `/files/${path.basename(outPath)}` });
});

app.get('/jobs/:id', (c) => {
  const job = jobs.get(c.req.param('id'));
  if (!job) return c.json({ error: 'not found' }, 404);
  return c.json(job);
});

app.get('/files/:path{.+}', (c) => {
  const rel = c.req.param('path');
  const baseDir = path.join(process.cwd(), 'output', 'pdf');
  const target = path.normalize(path.join(baseDir, rel));
  if (!target.startsWith(baseDir) || !fs.existsSync(target)) return c.json({ error: 'not found' }, 404);
  return new Response(fs.createReadStream(target) as any, {
    status: 200,
    headers: { 'Content-Type': 'application/pdf' },
  });
});

app.get('/projects', async (c) => {
  const rows = await db.execute('SELECT * FROM projects ORDER BY created_at DESC');
  return c.json(rows.rows);
});

app.get('/projects/:id', async (c) => {
  const id = c.req.param('id');
  const rows = await db.execute({ sql: 'SELECT * FROM projects WHERE id = ?', args: [id] });
  if (rows.rows.length === 0) return c.json({ error: 'not found' }, 404);
  return c.json(rows.rows[0]);
});

app.post('/projects', async (c) => {
  const body = await c.req.json<{ prompt: string }>();
  const prompt = body.prompt?.trim();
  if (!prompt) return c.json({ error: 'prompt required' }, 400);
  const id = randomUUID();
  await db.execute({
    sql: 'INSERT INTO projects (id, prompt, status) VALUES (?, ?, ?)',
    args: [id, prompt, 'queued'],
  });
  broadcast(id, 'status', { id, status: 'queued' });
  createProjectFlow(id, prompt);
  return c.json({ id });
});

app.get('/projects/:id/stream', async (c) =>
  streamSSE(c, async (stream) => {
    const id = c.req.param('id');
    const rows = await db.execute({ sql: 'SELECT * FROM projects WHERE id = ?', args: [id] });
    if (rows.rows.length === 0) {
      stream.writeSSE({ event: 'error', data: 'not found' });
      return;
    }
    const writer = async (event: string, data: any) => {
      stream.writeSSE({ event, data: typeof data === 'string' ? data : JSON.stringify(data) });
    };
    if (!projectStreams.has(id)) projectStreams.set(id, new Set());
    projectStreams.get(id)?.add(writer);
    writer('status', rows.rows[0]);
    stream.onAbort(() => {
      projectStreams.get(id)?.delete(writer);
    });
  })
);

app.get('/messages', async (c) => {
  const rows = await db.execute('SELECT * FROM messages ORDER BY created_at DESC LIMIT 50');
  return c.json(rows.rows);
});

app.post('/chat', async (c) =>
  streamSSE(c, async (stream) => {
    const body = await c.req.json<{ prompt: string; tocUrl?: string; apiKey?: string }>();
    const tocUrl = body.tocUrl ?? body.prompt.match(/https?:\/\/\S+/)?.[0];
    if (!tocUrl) {
      stream.writeSSE({ event: 'error', data: 'No tocUrl found in prompt' });
      return;
    }
    const jobId = randomUUID();
    const outPath = defaultOutFile(tocUrl);
    const job: Job = { id: jobId, status: 'running', outputPath: outPath };
    jobs.set(jobId, job);

    stream.writeSSE({ event: 'thinking', data: `Building from ${tocUrl}` });
    stream.writeSSE({ event: 'reasoning', data: 'Planning locally (AI helper disabled in server runtime).' });

    try {
      const result = await runPipeline({
        tocUrl,
        out: outPath,
        instructions: body.prompt,
      });
      job.status = 'done';
      job.outputPath = result.outputPath;
      job.rewritten = result.rewritten;
      stream.writeSSE({
        event: 'done',
        data: JSON.stringify({
          jobId,
          outputPath: outPath,
          rewritten: result.rewritten,
          fileUrl: `/files/${path.basename(outPath)}`,
        }),
      });
      await logMessage(body.prompt, `done:${outPath}`, jobId);
    } catch (err: any) {
      job.status = 'error';
      job.message = err?.message || String(err);
      const errMsg = job.message ?? 'unknown error';
      stream.writeSSE({ event: 'error', data: errMsg });
      await logMessage(body.prompt, `error:${errMsg}`, jobId);
    }
  })
);

app.post('/chat/:id', async (c) =>
  streamSSE(c, async (stream) => {
    const chatId = c.req.param('id');
    const body = await c.req.json<{ prompt: string; tocUrl?: string; apiKey?: string; keepPages?: boolean; rewriteLinks?: boolean }>();
    const prompt = body.prompt?.trim();
    const tocUrl = body.tocUrl ?? prompt?.match(/https?:\/\/\S+/)?.[0];
    if (!prompt || !tocUrl) {
      stream.writeSSE({ event: 'error', data: 'Provide a prompt with a TOC URL' });
      return;
    }

    const jobId = randomUUID();
    const outPath = defaultOutFile(tocUrl);
    const job: Job = { id: jobId, status: 'running', outputPath: outPath };
    jobs.set(jobId, job);

    stream.writeSSE({ event: 'status', data: JSON.stringify({ chatId, status: 'running' }) });
    stream.writeSSE({ event: 'thinking', data: `Building from ${tocUrl}` });

    try {
      const result = await runPipeline({
        tocUrl,
        out: outPath,
        instructions: prompt,
        rewriteLinks: body.rewriteLinks,
        keepPages: body.keepPages,
        onProgress: (msg) => stream.writeSSE({ event: 'log', data: msg }),
      });
      job.status = 'done';
      job.outputPath = result.outputPath;
      job.rewritten = result.rewritten;
      const payload = {
        chatId,
        jobId,
        outputPath: outPath,
        rewritten: result.rewritten,
        fileUrl: `/files/${path.basename(outPath)}`,
      };
      stream.writeSSE({ event: 'done', data: JSON.stringify(payload) });
      await logMessage(prompt, `done:${outPath}`, chatId);
    } catch (err: any) {
      job.status = 'error';
      job.message = err?.message || String(err);
      const errMsg = job.message ?? 'unknown error';
      stream.writeSSE({ event: 'error', data: errMsg });
      await logMessage(prompt ?? '', `error:${errMsg}`, chatId);
    }
  })
);

await ensureTables();
const port = Number(process.env.PORT || 3000);
serve({ fetch: app.fetch, port });
console.log(`pdf-maker server listening on http://localhost:${port}`);
