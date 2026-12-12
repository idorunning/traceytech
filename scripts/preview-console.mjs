// Serves the master console on http://localhost:8788/console with fake data (no keys needed).
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { fakeFetch, loadModule, fullEnv } from '../tests/console-harness.mjs';
execFileSync(process.execPath, [new URL('./build.mjs', import.meta.url).pathname]);
const ctx = loadModule(fakeFetch());
const env = await fullEnv();
const port = Number(process.env.PORT || 8788);
http.createServer(async (req, res) => {
  const u = new URL(req.url, 'https://traceytech.app');
  const r = await ctx.consoleRoutes(new Request(u), env, u) || new Response('Not found', { status: 404 });
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
}).listen(port, () => console.log(`http://localhost:${port}/console`));
