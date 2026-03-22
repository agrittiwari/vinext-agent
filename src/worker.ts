import { Hono } from 'hono';

type Env = {
  RENDER_BASE_URL: string;
  RENDER_PREVIEW_TOKEN?: string;
};

const app = new Hono<{ Bindings: Env }>();

app.all('*', async (c) => {
  const base = c.env.RENDER_BASE_URL;
  if (!base) return c.json({ error: 'RENDER_BASE_URL not set' }, 500);

  const targetUrl = new URL(c.req.url);
  targetUrl.protocol = new URL(base).protocol;
  targetUrl.host = new URL(base).host;
  targetUrl.pathname = c.req.path ?? targetUrl.pathname;

  const headers = new Headers(c.req.raw.headers);
  if (c.env.RENDER_PREVIEW_TOKEN) {
    headers.set('x-daytona-preview-token', c.env.RENDER_PREVIEW_TOKEN);
  }
  // Skip Daytona browser interstitial warning
  headers.set('x-daytona-skip-preview-warning', 'true');

  const init: RequestInit = {
    method: c.req.method,
    headers,
    body: ['GET', 'HEAD'].includes(c.req.method) ? undefined : await c.req.arrayBuffer(),
  };

  try {
    const res = await fetch(targetUrl.toString(), init);
    return new Response(res.body, { status: res.status, headers: res.headers });
  } catch (err: any) {
    return c.json({ error: err?.message ?? String(err), target: targetUrl.toString() }, 502);
  }
});

export default app;
