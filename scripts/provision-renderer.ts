import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { Daytona } from '@daytonaio/sdk';

const apiKey = process.env.DAYTONA_API_KEY;
const organizationId = process.env.DAYTONA_ORG_ID;
const baseUrl = process.env.DAYTONA_API_URL || 'https://app.daytona.io/api';
const snapshot = process.env.DAYTONA_SNAPSHOT_NAME || 'pdf-renderer-playwright';
const sandboxName = process.env.DAYTONA_SANDBOX_NAME || `pdf-renderer-${Date.now()}`;

if (!apiKey || !organizationId) {
  console.error('Missing DAYTONA_API_KEY or DAYTONA_ORG_ID');
  process.exit(1);
}

function makeTarball(projectRoot: string) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-maker-'));
  const tarPath = path.join(tmpDir, 'pdf-maker.tar.gz');
  const cmd = [
    'tar',
    '-czf',
    tarPath,
    '--exclude=node_modules',
    '--exclude=dist',
    '--exclude=tmp',
    '-C',
    projectRoot,
    '.',
  ].join(' ');
  execSync(cmd, { stdio: 'inherit' });
  return tarPath;
}

async function main() {
  const projectRoot = path.resolve(new URL('..', import.meta.url).pathname);
  const tarPath = makeTarball(projectRoot);

  const daytona = new Daytona({ apiKey, organizationId, baseUrl });
  console.log(`Creating sandbox ${sandboxName} from snapshot ${snapshot}...`);
  const sandbox = await daytona.create({
    snapshot,
    name: sandboxName,
    public: true,
    autoStopInterval: 0,
    autoArchiveInterval: 0,
    autoDeleteInterval: -1,
    envVars: { NODE_ENV: 'production' },
    labels: { app: 'pdf-maker', role: 'renderer' },
  });
  await sandbox.waitUntilStarted(300);
  console.log(`Sandbox ready: ${sandbox.id}`);

  console.log('Uploading project tarball...');
  const tarBuf = fs.readFileSync(tarPath);
  await sandbox.fs.uploadFile(tarBuf, 'workspace/pdf-maker.tar.gz');

  console.log('Extracting sources...');
  await sandbox.process.executeCommand(
    'mkdir -p pdf-maker && tar -xzf pdf-maker.tar.gz -C pdf-maker',
    'workspace',
    undefined,
    120
  );

  console.log('Installing pnpm...');
  await sandbox.process.executeCommand('npm install -g pnpm@9', undefined, undefined, 300);

  console.log('Installing project deps (including dev)...');
  await sandbox.process.executeCommand('pnpm install --no-frozen-lockfile --prod=false', 'workspace/pdf-maker', undefined, 600);

  const sessionId = 'renderer';
  await sandbox.process.createSession(sessionId);
  console.log('Starting renderer server (PORT=3000)...');
  const startRes = await sandbox.process.executeSessionCommand(
    sessionId,
    { command: 'cd workspace/pdf-maker && PORT=3000 pnpm start:server', runAsync: true },
    0
  );
  console.log(`Server command id: ${startRes.cmdId}`);

  const preview = await sandbox.getPreviewLink(3000);
  console.log('Preview URL:', preview.url);
  if (preview.token) console.log('Preview token:', preview.token);
  console.log('Set these in wrangler.toml vars:');
  console.log(`RENDER_BASE_URL=${preview.url}`);
  if (preview.token) console.log(`RENDER_PREVIEW_TOKEN=${preview.token}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
