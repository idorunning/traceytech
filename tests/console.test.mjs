import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fakeDb, fakeFetch, loadModule, fullEnv } from './console-harness.mjs';

execFileSync(process.execPath, [new URL('../scripts/build.mjs', import.meta.url).pathname]);

const call = async (ctx, env, path) => {
  const u = new URL('https://traceytech.app' + path);
  const res = await ctx.consoleRoutes(new Request(u), env, u);
  return res && { status: res.status, headers: res.headers, body: res.headers.get('content-type').includes('json') ? await res.json() : await res.text() };
};

test('ignores paths that are not the console', async () => {
  const ctx = loadModule(fakeFetch());
  const u = new URL('https://traceytech.app/api/state');
  assert.equal(await ctx.consoleRoutes(new Request(u), await fullEnv(), u), null);
});

test('serves the page with a nonce-locked CSP', async () => {
  const ctx = loadModule(fakeFetch());
  const r = await call(ctx, await fullEnv(), '/console');
  assert.equal(r.status, 200);
  const csp = r.headers.get('content-security-policy');
  const nonce = csp.match(/nonce-([a-f0-9]+)/)[1];
  assert.ok(r.body.includes(`nonce="${nonce}"`));
  assert.ok(!r.body.includes('NONCE_PLACEHOLDER'));
  assert.equal(r.headers.get('x-robots-tag'), 'noindex, nofollow');
});

test('lists every site and which keys are present', async () => {
  const ctx = loadModule(fakeFetch());
  const r = await call(ctx, await fullEnv(), '/api/console');
  assert.equal(r.body.sites.length, ctx.MC_SITES.length);
  assert.deepEqual(r.body.secrets, { cloudflare: true, github: true, supabase: true, netlify: true, google: true });
});

test('TAP: GoatCounter, Search Console, Supabase, Netlify forms and GitHub', async () => {
  const ctx = loadModule(fakeFetch());
  const { body } = await call(ctx, await fullEnv(), '/api/console/site?id=tap');
  const p = body.panels;
  assert.equal(p.uptime.data.up, true);
  assert.equal(p.goat.data.week, 1234);
  assert.equal(p.search.data.property, 'sc-domain:thinkingaboutpolicing.org');
  assert.equal(p.search.data.current.clicks, 52);
  assert.equal(p.supabase.data.users.total, 31);
  assert.equal(p.supabase.data.tables[0].name, 'article_engagement');
  assert.equal(p.netlify.data.forms[0].submissions, 17);
  assert.equal(p.github.data.pulls, 2);
  assert.equal(p.github.data.issues, 1, 'GitHub counts PRs as issues; they are subtracted');
  assert.equal(p.traffic.data.current.requests > 0, true);
  assert.equal(p.d1, null, 'TAP has no D1');
});

test('Hayling: D1 table counts from the live binding and uptime history', async () => {
  const ctx = loadModule(fakeFetch());
  const { body } = await call(ctx, await fullEnv(), '/api/console/site?id=hayling');
  assert.deepEqual(body.panels.d1.data.tables.map(t => t.name), ['forum_posts', 'members', 'events']);
  assert.equal(body.panels.uptime.data.history.checks, 40);
  assert.equal(body.panels.uptime.data.history.upRate, 0.9);
  assert.equal(body.panels.search.ok, null, 'no Search Console property is invented');
  assert.match(body.panels.workers.data[0].modified, /^\d{4}-/);
});

test('TraceyTech: enquiry counts only, never content', async () => {
  const ctx = loadModule(fakeFetch());
  const { body } = await call(ctx, await fullEnv(), '/api/console/site?id=traceytech');
  assert.deepEqual(Object.keys(body.panels.enquiries.data).sort(), ['latest', 'recent', 'total', 'unread']);
  assert.equal(body.panels.enquiries.data.unread, 1);
});

test('a site that does not answer is reported down, not hidden', async () => {
  const ctx = loadModule(fakeFetch());
  const { body } = await call(ctx, await fullEnv(), '/api/console/site?id=somerton');
  assert.equal(body.panels.uptime.data.up, false);
  assert.equal(body.panels.uptime.data.error, 'Could not connect');
});

test('missing keys give plain reasons and make no upstream calls', async () => {
  const log = [];
  const ctx = loadModule(fakeFetch(log));
  const { body } = await call(ctx, { DB: fakeDb() }, '/api/console/site?id=tap');
  const p = body.panels;
  for (const k of ['traffic', 'search', 'supabase', 'netlify', 'github']) {
    assert.equal(p[k].ok, null, k);
    assert.match(p[k].reason, /Not connected|secret/, k);
  }
  assert.deepEqual(log.filter(u => !u.startsWith('https://thinkingaboutpolicing.org')), []);
});

test('an upstream error becomes a short reason, not a crash', async () => {
  const base = fakeFetch();
  const ctx = loadModule(async (u, i) => String(u).includes('api.github.com') ? new Response(JSON.stringify({ message: 'Bad credentials' }), { status: 401 }) : base(u, i));
  const { body } = await call(ctx, await fullEnv(), '/api/console/site?id=tap');
  assert.equal(body.panels.github.ok, false);
  assert.equal(body.panels.github.reason, 'HTTP 401: Bad credentials');
});

test('results are cached for 15 minutes and refreshed on request', async () => {
  const log = [];
  const ctx = loadModule(fakeFetch(log));
  const env = await fullEnv();
  await call(ctx, env, '/api/console/site?id=aibs');
  const n = log.length;
  await call(ctx, env, '/api/console/site?id=aibs');
  assert.equal(log.length, n, 'second load served from cache');
  await call(ctx, env, '/api/console/site?id=aibs&fresh=1');
  assert.ok(log.length > n, 'fresh=1 refetches');
});

test('each site stays under the Workers free subrequest limit', async () => {
  for (const id of ['tap', 'traceytech', 'aibs', 'super', 'hayling', 'idebp', 'mortgage', 'sebp', 'somerton']) {
    const log = [];
    const ctx = loadModule(fakeFetch(log));
    await call(ctx, await fullEnv(), `/api/console/site?id=${id}&fresh=1`);
    assert.ok(log.length < 50, `${id} made ${log.length} requests`);
  }
});

test('rejects unknown sites and non-GET', async () => {
  const ctx = loadModule(fakeFetch());
  const env = await fullEnv();
  assert.equal((await call(ctx, env, '/api/console/site?id=nope')).status, 404);
  const u = new URL('https://traceytech.app/api/console');
  assert.equal((await ctx.consoleRoutes(new Request(u, { method: 'POST' }), env, u)).status, 405);
});
