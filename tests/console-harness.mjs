// Loads dist/console-module.js the way a Worker would (one script, globals shared) with a fake D1 and
// fake upstream APIs, so the console can be tested and previewed without any real keys.
import fs from 'node:fs';
import vm from 'node:vm';

export function fakeDb(tables = {}) {
  const t = { goat_sites: [], tt_observations: [], web_enquiries: [], mc_cache: [], ...tables };
  const exec = (sql, p) => {
    if (/^CREATE TABLE/i.test(sql)) return [];
    const from = (sql.match(/FROM\s+(\w+)/i) || [])[1];
    if (/^INSERT INTO mc_cache/i.test(sql)) { t.mc_cache = t.mc_cache.filter(r => r.k !== p[0]); t.mc_cache.push({ k: p[0], v: p[1], at: p[2] }); return []; }
    if (!(from in t)) throw new Error('no such table: ' + from);
    if (from === 'mc_cache') return t.mc_cache.filter(r => r.k === p[0]);
    if (from === 'tt_observations') return t.tt_observations.filter(r => (r.subject === p[0] || r.subject === p[1]) && r.observed > p[2]);
    if (from === 'web_enquiries') { const rows = t.web_enquiries; return [{ total: rows.length, fresh: rows.filter(r => r.state === 'new').length, recent: rows.filter(r => r.created > p[0]).length, latest: rows.map(r => r.created).sort().pop() || null }]; }
    return t[from];
  };
  return {
    prepare(sql) { let p = []; const s = { bind: (...a) => { p = a; return s; }, all: async () => ({ results: exec(sql, p) }), first: async () => exec(sql, p)[0] || null, run: async () => { exec(sql, p); return {}; } }; return s; },
    tables: t,
  };
}

const J = (body, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const days = (n, f) => Array.from({ length: n }, (_, i) => f(i, new Date(Date.now() - (n - i) * 864e5).toISOString().slice(0, 10)));

export function fakeFetch(log = []) {
  return async (input, init = {}) => {
    const url = String(input); log.push(url);
    if (url.startsWith('https://api.cloudflare.com/client/v4/zones')) return J({ success: true, result: [{ id: 'z-tap', name: 'thinkingaboutpolicing.org', status: 'active' }, { id: 'z-hay', name: 'haylinglegends.co.uk', status: 'active' }, { id: 'z-mo', name: 'mortgage-oasis.com', status: 'active' }, { id: 'z-tt', name: 'traceytech.co.uk', status: 'active' }] });
    if (url.endsWith('/accounts?per_page=5')) return J({ success: true, result: [{ id: 'acct1' }] });
    if (url.endsWith('/workers/scripts')) return J({ success: true, result: [{ id: 'hayling-legends', modified_on: new Date(Date.now() - 5 * 864e5).toISOString() }, { id: 'traceytech-web', modified_on: new Date(Date.now() - 2 * 864e5).toISOString() }] });
    if (url.endsWith('/graphql')) {
      const z = JSON.parse(init.body).variables.z;
      const scale = z === 'z-tap' ? 0 : z === 'z-hay' ? 40 : 15;
      return J({ data: { viewer: { zones: [{ httpRequests1dGroups: days(14, (i, d) => ({ dimensions: { date: d }, sum: { requests: scale * 30 + i, pageViews: scale * 3 + i }, uniq: { uniques: Math.round(scale * (i < 7 ? 1.4 : 1) + (i % 3)) } })) }] } } });
    }
    if (url.includes('/workers/scripts/hayling-legends/settings')) return J({ success: true, result: { bindings: [{ type: 'd1', name: 'DB', id: 'd1-hay' }] } });
    if (url.includes('/d1/database/d1-hay/query')) {
      const sql = JSON.parse(init.body).sql;
      if (sql.includes('sqlite_master')) return J({ success: true, result: [{ results: [{ name: 'members' }, { name: 'forum_posts' }, { name: 'events' }] }] });
      return J({ success: true, result: [{ results: [{ name: 'members', rows: 48 }, { name: 'forum_posts', rows: 212 }, { name: 'events', rows: 9 }] }] });
    }
    if (url.includes('goatcounter.com/api/v0/stats/total')) return J({ total: 1234, stats: days(7, i => ({ daily: 150 + i * 10 })) });
    if (url === 'https://oauth2.googleapis.com/token') return J({ access_token: 'g-access' });
    if (url === 'https://www.googleapis.com/webmasters/v3/sites') return J({ siteEntry: [{ siteUrl: 'sc-domain:thinkingaboutpolicing.org', permissionLevel: 'siteOwner' }, { siteUrl: 'sc-domain:mortgage-oasis.com', permissionLevel: 'siteOwner' }] });
    if (url.includes('/searchAnalytics/query')) return J({ rows: [{ clicks: 52, impressions: 5796, ctr: 0.009, position: 10.7 }] });
    if (url.startsWith('https://api.supabase.com/v1/projects/') && url.endsWith('/read-only')) {
      const q = JSON.parse(init.body).query;
      if (q.includes('auth.users')) return J([{ total: 31, recent: 4 }]);
      return J([{ name: 'article_engagement', rows: 1820 }, { name: 'saved_articles', rows: 140 }]);
    }
    if (url.startsWith('https://api.supabase.com/v1/projects/')) return J({ status: url.includes('uvmb') ? 'INACTIVE' : 'ACTIVE_HEALTHY', region: 'eu-west-1' });
    if (url.startsWith('https://api.github.com/repos/')) {
      if (url.includes('/pulls')) return J(url.includes('thinkingaboutpolicing') ? [{ draft: true }, { draft: false }] : []);
      if (url.includes('/actions/runs')) return J({ workflow_runs: [{ name: 'Checks', status: 'completed', conclusion: url.includes('supersites') ? 'failure' : 'success', updated_at: new Date(Date.now() - 36e5).toISOString() }] });
      if (url.includes('/commits/')) return J({ sha: 'abcdef1234567', commit: { message: 'Refresh news headlines\n\nbody', committer: { date: new Date(Date.now() - 3 * 36e5).toISOString() } } });
      return J({ default_branch: 'main', pushed_at: new Date().toISOString(), open_issues_count: 3, html_url: 'https://github.com/' + url.split('/repos/')[1] });
    }
    if (url.startsWith('https://api.netlify.com/')) {
      if (url.includes('/deploys')) return J([{ state: 'ready', published_at: new Date(Date.now() - 864e5).toISOString(), branch: 'main', title: 'Deploy' }]);
      return J([{ name: 'demo-signup', submission_count: 17, last_submission_at: new Date(Date.now() - 2 * 864e5).toISOString() }]);
    }
    if (/^https:\/\/[^/]+\/$/.test(url)) {
      if (url.includes('somertonmancode')) throw new TypeError('fetch failed');
      return new Response('ok', { status: url.includes('super-sites') ? 301 : 200 });
    }
    return J({ error: 'unmocked ' + url }, 404);
  };
}

export async function makeKeys() {
  const secret = 'test-google-secret';
  const key = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', new TextEncoder().encode('tt-tokens:' + secret)), 'AES-GCM', false, ['encrypt']);
  const b64 = b => Buffer.from(b).toString('base64url');
  const enc = async t => { const iv = crypto.getRandomValues(new Uint8Array(12)); return b64(iv) + '.' + b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(t))); };
  return { secret, enc };
}

export function loadModule(fetchImpl) {
  const src = fs.readFileSync(new URL('../dist/console-module.js', import.meta.url), 'utf8');
  const ctx = vm.createContext({ fetch: fetchImpl, Response, Request, URL, URLSearchParams, AbortController, TextEncoder, TextDecoder, crypto, atob, btoa, setTimeout, clearTimeout, console, Promise, JSON, Date, Math, Number, String, Array, Object, Set });
  vm.runInContext(src + '\n;globalThis.consoleRoutes=consoleRoutes;globalThis.MC_SITES=MC_SITES;', ctx);
  return ctx;
}

export async function fullEnv() {
  const { secret, enc } = await makeKeys();
  const obs = [];
  for (let i = 0; i < 40; i++) { const at = new Date(Date.now() - i * 36e5).toISOString(); obs.push({ subject: 'haylinglegends.co.uk', metric: 'http_status', value: i % 10 === 0 ? 0 : 200, observed: at }, { subject: 'haylinglegends.co.uk', metric: 'response_ms', value: 300 + i, observed: at }); }
  const db = fakeDb({
    goat_sites: [{ code: 'thinkingaboutpolicing', token_enc: await enc('goat-token') }],
    google_accts: [{ email: 'owner@example.com', scopes: 'openid https://www.googleapis.com/auth/webmasters.readonly', refresh_enc: await enc('refresh') }],
    tt_observations: obs,
    web_enquiries: [{ state: 'new', created: new Date().toISOString() }, { state: 'replied', created: '2026-01-01T00:00:00Z' }],
  });
  return { DB: db, GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: secret, CLOUDFLARE_API_TOKEN: 'cf', GITHUB_TOKEN: 'gh', SUPABASE_ACCESS_TOKEN: 'sb', NETLIFY_API_TOKEN: 'nf' };
}
