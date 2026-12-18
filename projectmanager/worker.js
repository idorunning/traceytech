/* TraceyTech project manager: www.traceytech.co.uk/projectmanager
   Public: landing (two buttons) and "What we do".
   Owner only (same Supabase account, password + authenticator or passkey, as portal.traceytech.co.uk):
   Project manager and SEO and analytics. Data comes from the snapshot in D1 (table pm_snapshot),
   written by Claude's refresh routine through the Cloudflare API, plus live SEO checks of each site. */

const BASE = '/projectmanager';
const SB_URL = 'https://ddsxbwassbwpfqwmycao.supabase.co';
const SB_KEY = 'sb_publishable_x9j77jUOhnUqvMcG3BnhUw_fcbf0BTM';
const OWNER = '34153387-573e-43bd-9061-9de0a15ccaff';
const AT = '__Secure-pm_at', RT = '__Secure-pm_rt', RT_HOURS = 12;

const SITES = [
  {id: 'tap', name: 'Thinking About Policing', domain: 'thinkingaboutpolicing.org'},
  {id: 'traceytech', name: 'TraceyTech', domain: 'www.traceytech.co.uk'},
  {id: 'aibs', name: 'AI Broker Solutions', domain: 'aibrokersolutions.co.uk'},
  {id: 'super', name: 'Super Sites', domain: 'www.super-sites.co.uk'},
  {id: 'hayling', name: 'Hayling Legends', domain: 'haylinglegends.co.uk'},
  {id: 'idebp', name: 'ID-EBP directory', domain: 'id-ebp.org'},
  {id: 'mortgage', name: 'Mortgage Oasis', domain: 'mortgage-oasis.com'},
  {id: 'sebp', name: 'SEBP conference', domain: 'sebp-conference.app'},
  {id: 'somerton', name: 'Somerton Man code', domain: 'somertonmancode.com'}
];

/* ---------------- helpers ---------------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const nonceGen = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
function sec(nonce, priv) {
  return {
    'Content-Security-Policy': `default-src 'self'; script-src 'nonce-${nonce}' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com; style-src 'nonce-${nonce}' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self' ${SB_URL}; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    ...(priv ? {'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow'} : {'Cache-Control': 'public, max-age=300'})
  };
}
const html = (body, nonce, priv, status = 200, extra = {}) => new Response(body, {status, headers: {'Content-Type': 'text/html; charset=utf-8', ...sec(nonce, priv), ...extra}});
const json = (o, status = 200, extra = {}) => new Response(JSON.stringify(o), {status, headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra}});
const redirect = (to, extra = {}) => new Response(null, {status: 302, headers: {Location: to, 'Cache-Control': 'no-store', ...extra}});

function cookies(r) {
  const o = {};
  for (const p of (r.headers.get('Cookie') || '').split(/;\s*/)) { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i)] = decodeURIComponent(p.slice(i + 1)); }
  return o;
}
const cookie = (n, v, secs) => `${n}=${encodeURIComponent(v)}; Path=${BASE}; Secure; HttpOnly; SameSite=Strict; Max-Age=${secs}`;
const clearCookies = () => [cookie(AT, '', 0), cookie(RT, '', 0)];
function claims(t) { try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch { return null; } }
const seen = new Map();
async function checkToken(t) {
  if (!t) return null;
  const c = claims(t), n = Date.now() / 1000;
  if (!c || c.sub !== OWNER || !(c.aal === 'aal2' || (Array.isArray(c.amr) && c.amr.some(m => m && m.method === 'passkey'))) || typeof c.exp !== 'number' || c.exp <= n + 5) return null;
  const hit = seen.get(t); if (hit && hit > Date.now()) return c;
  const res = await fetch(SB_URL + '/auth/v1/user', {headers: {apikey: SB_KEY, Authorization: 'Bearer ' + t}});
  if (!res.ok) return null;
  const u = await res.json(); if (u.id !== OWNER) return null;
  if (seen.size > 200) seen.clear(); seen.set(t, Date.now() + 60000);
  return c;
}
async function refreshSession(rt) {
  if (!rt) return null;
  const res = await fetch(SB_URL + '/auth/v1/token?grant_type=refresh_token', {method: 'POST', headers: {apikey: SB_KEY, 'Content-Type': 'application/json'}, body: JSON.stringify({refresh_token: rt})});
  if (!res.ok) return null;
  const s = await res.json();
  return (await checkToken(s.access_token)) ? s : null;
}
async function session(r) {
  const c = cookies(r);
  if (await checkToken(c[AT])) return {set: []};
  const s = await refreshSession(c[RT]);
  if (!s) return null;
  return {set: [cookie(AT, s.access_token, Math.max(60, (s.expires_in || 3600) - 30)), cookie(RT, s.refresh_token, RT_HOURS * 3600)]};
}
function withCookies(res, set) { if (!set || !set.length) return res; const h = new Headers(res.headers); for (const c of set) h.append('Set-Cookie', c); return new Response(res.body, {status: res.status, headers: h}); }
const sameOrigin = (r, u) => r.headers.get('Origin') === u.origin;

/* ---------------- data ---------------- */
async function tables(env) {
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS pm_snapshot(id INTEGER PRIMARY KEY CHECK(id=1), json TEXT NOT NULL, at TEXT NOT NULL)').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS pm_cache(k TEXT PRIMARY KEY, json TEXT NOT NULL, at INTEGER NOT NULL)').run();
}
async function snapshot(env) {
  await tables(env);
  const row = await env.DB.prepare('SELECT json, at FROM pm_snapshot WHERE id=1').first();
  return row ? {...JSON.parse(row.json), at: row.at} : null;
}
const daysAgo = d => (Date.now() - Date.parse(d)) / 864e5;

async function seoCheck(site) {
  const t0 = Date.now(), out = {id: site.id, name: site.name, domain: site.domain, checks: []};
  const get = async (path, ms = 9000) => {
    const c = new AbortController(); const tm = setTimeout(() => c.abort(), ms);
    try { return await fetch('https://' + site.domain + path, {signal: c.signal, redirect: 'follow', headers: {'User-Agent': 'TraceyTech-SEO-check/1.0'}}); }
    finally { clearTimeout(tm); }
  };
  try {
    const res = await get('/');
    out.status = res.status; out.ms = Date.now() - t0; out.final = res.url;
    const body = (await res.text()).slice(0, 300000);
    const m = re => { const x = body.match(re); return x ? x[1].replace(/\s+/g, ' ').trim() : ''; };
    const title = m(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const desc = m(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i) || m(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i);
    const canon = m(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']*)["']/i);
    const og = /<meta[^>]+property=["']og:title["']/i.test(body);
    const h1 = (body.match(/<h1[\s>]/gi) || []).length;
    const lang = m(/<html[^>]+lang=["']([^"']+)["']/i);
    const viewport = /<meta[^>]+name=["']viewport["']/i.test(body);
    const noindex = /<meta[^>]+name=["']robots["'][^>]+content=["'][^"']*noindex/i.test(body) || /noindex/i.test(res.headers.get('x-robots-tag') || '');
    out.title = title; out.description = desc;
    const add = (name, ok, note) => out.checks.push({name, ok, note});
    add('Loads', res.ok, res.status + ' in ' + out.ms + ' ms');
    add('Fast first response', out.ms < 1500, out.ms + ' ms');
    add('HTTPS everywhere', /^https:/.test(res.url) && !!res.headers.get('strict-transport-security'), res.headers.get('strict-transport-security') ? 'HSTS on' : 'no HSTS header');
    add('Title', title.length >= 15 && title.length <= 65, title ? title.length + ' characters' : 'missing');
    add('Meta description', desc.length >= 70 && desc.length <= 165, desc ? desc.length + ' characters' : 'missing');
    add('Canonical link', !!canon, canon || 'missing');
    add('One main heading', h1 === 1, h1 + ' h1');
    add('Social preview', og, og ? 'og:title set' : 'no og:title');
    add('Mobile viewport', viewport, viewport ? 'set' : 'missing');
    add('Language set', !!lang, lang || 'missing');
    add('Indexable', !noindex, noindex ? 'noindex found' : 'yes');
    const [rb, sm] = await Promise.all([get('/robots.txt', 6000).catch(() => null), get('/sitemap.xml', 6000).catch(() => null)]);
    const rtext = rb && rb.ok ? await rb.text() : '';
    add('robots.txt', !!(rb && rb.ok), rb ? String(rb.status) : 'no answer');
    add('Sitemap', !!(sm && sm.ok) || /sitemap:/i.test(rtext), sm && sm.ok ? 'sitemap.xml found' : /sitemap:/i.test(rtext) ? 'listed in robots.txt' : 'not found');
    if (sm && !sm.bodyUsed) { try { await sm.body?.cancel(); } catch {} }
  } catch (e) {
    out.status = 0; out.ms = Date.now() - t0;
    out.checks.push({name: 'Loads', ok: false, note: String(e && e.name === 'AbortError' ? 'timed out' : (e && e.message) || e).slice(0, 120)});
  }
  out.score = out.checks.length ? Math.round(100 * out.checks.filter(c => c.ok).length / out.checks.length) : 0;
  return out;
}
async function seoAll(env, fresh) {
  await tables(env);
  const row = await env.DB.prepare("SELECT json, at FROM pm_cache WHERE k='seo'").first();
  if (row && !fresh && Date.now() - row.at < 30 * 60000) return {sites: JSON.parse(row.json), at: row.at};
  const sites = await Promise.all(SITES.map(seoCheck));
  const at = Date.now();
  await env.DB.prepare("INSERT INTO pm_cache(k,json,at) VALUES('seo',?,?) ON CONFLICT(k) DO UPDATE SET json=excluded.json, at=excluded.at").bind(JSON.stringify(sites), at).run();
  return {sites, at};
}

/* ---------------- look ---------------- */
const FONTS = '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Geist:wght@300;400;500&family=Geist+Mono:wght@400&display=swap" rel="stylesheet">';
const MARK = '<svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="mg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f5f5f4"/><stop offset=".55" stop-color="#9ea2a7"/><stop offset="1" stop-color="#e3e4e5"/></linearGradient></defs><path d="M3 4h18v3.2h-7.4V20h-3.2V7.2H3z" fill="url(#mg)"/><path d="M14.8 11.2H21v3h-2.9V20h-3.3z" fill="url(#mg)" opacity=".7"/></svg>';
const CSS = `
:root{color-scheme:dark;--void:#0b0b0c;--ink:#111113;--graphite:#1b1c1e;--steel:#2a2b2e;--ash:#8d9096;--silver:#c0c4c8;--mist:#dcdedf;--white:#f5f5f4;
--line:rgba(245,245,244,.09);--line2:rgba(245,245,244,.16);--ok:#8fd9a8;--warn:#f0c674;--bad:#ff8a80;
--f:"Geist",ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;--m:"Geist Mono",ui-monospace,"SF Mono",Menlo,Consolas,monospace;--gut:max(20px,env(safe-area-inset-left,0px));--ease:cubic-bezier(.2,.8,.2,1)}
*{box-sizing:border-box}html{scroll-behavior:smooth}
body{margin:0;background:var(--void);color:var(--white);font-family:var(--f);font-size:16px;line-height:1.6;-webkit-font-smoothing:antialiased;overflow-x:hidden}
a{color:inherit}:focus-visible{outline:1.5px solid var(--white);outline-offset:3px;border-radius:4px}
.wrap{max-width:1180px;margin:0 auto;padding:0 var(--gut)}
.bar{position:sticky;top:0;z-index:20;background:rgba(11,11,12,.82);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);box-shadow:0 1px 0 var(--line)}
.bar.clear{position:fixed;inset:0 0 auto 0;background:none;box-shadow:none;backdrop-filter:none;-webkit-backdrop-filter:none}
.bar .wrap{display:flex;align-items:center;justify-content:space-between;height:68px;gap:16px}
.mark{display:flex;align-items:center;gap:10px;text-decoration:none;font-weight:500;letter-spacing:.01em}.mark svg{width:24px;height:24px}
.nav{display:flex;align-items:center;gap:22px;font-size:14px;color:var(--mist);flex-wrap:wrap}.nav a{text-decoration:none}.nav a:hover,.nav a[aria-current]{color:var(--white)}
.nav a[aria-current]{text-decoration:underline;text-underline-offset:6px;text-decoration-color:var(--line2)}
.nav button{font:inherit;background:none;border:0;color:var(--ash);cursor:pointer;padding:0}
.eyebrow{font-family:var(--m);font-size:12px;letter-spacing:.16em;text-transform:uppercase;color:var(--silver)}
h1{font-size:clamp(40px,6.4vw,84px);line-height:1.02;letter-spacing:-.035em;font-weight:400;margin:18px 0 22px;max-width:13ch}
h1.small{font-size:clamp(32px,4.4vw,56px);max-width:none}
h1 em{font-style:normal;background:linear-gradient(100deg,#f5f5f4 0%,#c0c4c8 40%,#8d9096 60%,#e6e7e8 85%);-webkit-background-clip:text;background-clip:text;color:transparent}
h2{font-size:clamp(24px,2.6vw,34px);line-height:1.1;letter-spacing:-.025em;font-weight:400;margin:0 0 18px}
.lede{font-size:clamp(17px,1.6vw,20px);color:var(--mist);max-width:44ch;margin:0 0 34px}
.ctas{display:flex;gap:12px;flex-wrap:wrap}
.btn{display:inline-flex;align-items:center;gap:10px;padding:15px 26px;border-radius:999px;text-decoration:none;font-weight:500;font-size:16px;transition:transform .3s var(--ease),background .3s;border:0;cursor:pointer;font-family:var(--f)}
.btn.pri{background:linear-gradient(180deg,#f5f5f4,#c9ccd0);color:var(--void);box-shadow:0 10px 30px -12px rgba(192,196,200,.6)}
.btn.sec{box-shadow:inset 0 0 0 1px var(--line2);color:var(--white);background:rgba(245,245,244,.03)}
.btn:hover{transform:translateY(-2px)}
.hero{position:relative;min-height:100svh;display:flex;align-items:center;overflow:hidden}
#scene{position:absolute;inset:0;width:100%;height:100%;display:block}
.hero-fallback{position:absolute;inset:0;background:radial-gradient(40% 45% at 70% 45%,rgba(192,196,200,.22),transparent 70%),radial-gradient(70% 60% at 20% 80%,rgba(42,43,46,.6),transparent 70%),var(--void)}
.hero::after{content:"";position:absolute;inset:0;pointer-events:none;background:linear-gradient(90deg,rgba(11,11,12,.88) 0%,rgba(11,11,12,.55) 42%,transparent 70%),linear-gradient(to bottom,transparent 70%,var(--void))}
.hero .wrap{position:relative;z-index:2;width:100%}
main.page{padding:48px 0 90px}
.card{position:relative;border-radius:22px;padding:24px;background:linear-gradient(155deg,rgba(255,255,255,.07),rgba(255,255,255,.012) 46%,rgba(255,255,255,.03)),rgba(17,17,19,.8);
box-shadow:inset 0 0 0 1px rgba(192,196,200,.13),inset 0 1px 0 rgba(255,255,255,.08),0 30px 60px -30px rgba(0,0,0,.8)}
.grid{display:grid;gap:14px;grid-template-columns:repeat(auto-fill,minmax(300px,1fr))}
.work .card{display:flex;flex-direction:column;gap:10px;min-height:200px;text-decoration:none;transition:transform .5s var(--ease)}
.work a.card:hover{transform:translateY(-3px)}
.tag{font-family:var(--m);font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--silver);padding:5px 10px;border-radius:999px;box-shadow:inset 0 0 0 1px var(--line2);align-self:flex-start}
.card h3{font-size:21px;font-weight:500;letter-spacing:-.01em;margin:auto 0 0;line-height:1.25}
.card p{margin:0;color:var(--mist);font-size:15px}
.go{font-family:var(--m);font-size:12px;color:var(--ash)}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:14px;margin:0 0 28px}
.stat .k{font-family:var(--m);font-size:11.5px;letter-spacing:.1em;text-transform:uppercase;color:var(--ash)}
.stat .v{font-size:clamp(34px,4vw,48px);font-weight:300;letter-spacing:-.03em;line-height:1.1;margin-top:6px;font-variant-numeric:tabular-nums}
.stat .n{font-size:13px;color:var(--ash)}
.stat.alert .v{color:var(--warn)}
.section{margin-top:28px}
.two{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:14px}
.waits{list-style:none;margin:0;padding:0;display:grid;gap:12px}
.waits li{padding:12px 16px;border-radius:14px;box-shadow:inset 3px 0 0 var(--warn),inset 0 0 0 1px var(--line)}
.waits b{font-weight:500}.waits .a{color:var(--mist);font-size:14.5px}.waits .d{color:var(--ash);font-size:12.5px;font-family:var(--m)}
.bars{display:grid;gap:8px}
.brow{display:grid;grid-template-columns:minmax(90px,38%) 1fr 34px;gap:10px;align-items:center;font-size:14px}
.brow .l{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--mist)}
.brow .t{height:12px;border-radius:6px;background:rgba(245,245,244,.05);overflow:hidden;display:flex}
.brow .t i{display:block;height:100%;background:linear-gradient(90deg,#e6e7e8,#a9adb2)}.brow .t i.b{background:#55585e}
.brow .c{text-align:right;font-variant-numeric:tabular-nums;color:var(--ash);font-family:var(--m);font-size:12.5px}
.legend{display:flex;gap:16px;font-size:12.5px;color:var(--ash);margin-bottom:12px}.legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;vertical-align:-1px;background:#d4d6d8}.legend i.b{background:#55585e}
.tw{overflow-x:auto}
table{border-collapse:collapse;width:100%;font-size:14.5px}
th{text-align:left;font-family:var(--m);font-weight:400;font-size:11.5px;letter-spacing:.08em;text-transform:uppercase;color:var(--ash);padding:10px 10px;border-bottom:1px solid var(--line2);white-space:nowrap}
td{padding:10px;border-bottom:1px solid var(--line);vertical-align:top}
td.num,th.num{text-align:right;font-variant-numeric:tabular-nums}
td a{text-decoration:none;border-bottom:1px solid var(--line2)}td a:hover{border-color:var(--white)}
.pill{display:inline-block;border-radius:999px;padding:1px 9px;font-size:12px;font-family:var(--m);box-shadow:inset 0 0 0 1px var(--line2)}
.pill.active,.ok{color:var(--ok)}.pill.quiet,.warn{color:var(--warn)}.pill.dormant,.pill.archived{color:var(--ash)}.bad{color:var(--bad)}
.toolbar{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:12px}
.toolbar h2{margin:0}
select,input[type=search]{font:inherit;font-size:14px;color:var(--white);background:rgba(17,17,19,.9);border:0;border-radius:12px;padding:9px 12px;box-shadow:inset 0 0 0 1px var(--line2)}
.muted{color:var(--ash);font-size:13.5px}
.spark{width:120px;height:30px;display:block}
.checks{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.chk{font-size:12px;font-family:var(--m);padding:3px 9px;border-radius:999px;box-shadow:inset 0 0 0 1px var(--line)}
.chk.no{color:var(--bad);box-shadow:inset 0 0 0 1px rgba(255,138,128,.35)}
.score{font-size:34px;font-weight:300;letter-spacing:-.03em;font-variant-numeric:tabular-nums}
.seo-head{display:flex;justify-content:space-between;align-items:baseline;gap:12px}
.seo-head h3{margin:0;font-size:19px}
.err{color:var(--bad)}
.gap{margin-top:28px}
footer{border-top:1px solid var(--line);padding:30px 0 calc(30px + env(safe-area-inset-bottom));color:var(--ash);font-size:13.5px}
footer .wrap{display:flex;flex-wrap:wrap;gap:12px 24px;justify-content:space-between}footer a{text-decoration:none}
[hidden]{display:none!important}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}.btn,.card{transition:none}}
`;
const head = (title, nonce, priv, desc, path = '') => `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${esc(title)}</title>${priv ? '<meta name="robots" content="noindex, nofollow">' : `<meta name="description" content="${esc(desc || '')}"><link rel="canonical" href="https://www.traceytech.co.uk${BASE}${path}">`}<meta name="theme-color" content="#0b0b0c">${FONTS}<style nonce="${nonce}">${CSS}</style></head><body>`;
const ownerBar = (nonce, current) => `<header class="bar"><div class="wrap"><a class="mark" href="${BASE}">${MARK}TraceyTech</a><nav class="nav" aria-label="Owner"><a href="${BASE}/app"${current === 'app' ? ' aria-current="page"' : ''}>Project manager</a><a href="${BASE}/seo"${current === 'seo' ? ' aria-current="page"' : ''}>SEO and analytics</a><button id="signout" type="button">Sign out</button></nav></div></header>`;
const signoutJs = nonce => `<script nonce="${nonce}">document.getElementById('signout').addEventListener('click',async()=>{await fetch('${BASE}/auth/logout',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:'{}'});location.replace('${BASE}');});</script>`;
const foot = `<footer><div class="wrap"><span>© <span id="yr">${new Date().getFullYear()}</span> TraceyTech</span><nav><a href="https://www.traceytech.co.uk/">traceytech.co.uk</a> · <a href="https://www.traceytech.co.uk/privacy">Privacy</a></nav></div></footer>`;

/* ---------------- pages ---------------- */
function landing(nonce, signedIn) {
  const go = signedIn ? BASE + '/app' : BASE + '/login';
  return head('Relay 07', nonce, true) +
`<style nonce="${nonce}">
:root{--g:#c8ffd8;--gd:rgba(140,255,180,.55);--gl:rgba(140,255,180,.14);--amb:#ffb547}
html,body{background:#040506}body{min-height:100svh;overflow-x:hidden;color:#d9dde1;font-family:var(--m)}
#bg{position:fixed;inset:0;width:100%;height:100%;z-index:0}
.scan{position:fixed;inset:0;z-index:1;pointer-events:none;background:repeating-linear-gradient(0deg,rgba(255,255,255,.025) 0 1px,transparent 1px 3px),radial-gradient(ellipse at 50% 45%,transparent 40%,rgba(0,0,0,.75) 100%)}
.ui{position:relative;z-index:2;min-height:100svh;display:grid;grid-template-rows:auto 1fr auto;padding:18px clamp(16px,3vw,34px)}
.top,.bot{display:flex;justify-content:space-between;align-items:center;gap:16px;font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:rgba(217,221,225,.55)}
.top b{color:#e8eaec;font-weight:400}.dot{display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--g);box-shadow:0 0 10px var(--g);margin-right:8px;animation:bl 2.4s infinite}
@keyframes bl{0%,60%{opacity:1}70%,90%{opacity:.15}}
.mid{display:grid;place-items:center;text-align:center;padding:40px 0}
.core{max-width:640px}
.eye{font-size:11px;letter-spacing:.32em;color:var(--gd);text-transform:uppercase;margin-bottom:26px}
.eye span{color:var(--amb)}
h1{font-family:var(--f);font-weight:300;font-size:clamp(40px,7.5vw,86px);line-height:.98;letter-spacing:-.045em;margin:0 0 22px;color:#f1f2f3}
h1 i{font-style:normal;background:linear-gradient(100deg,#f5f5f4,#8f949a 60%,#e3e4e5);-webkit-background-clip:text;background-clip:text;color:transparent}
.sub{font-family:var(--f);font-size:clamp(15px,1.6vw,17px);line-height:1.6;color:rgba(217,221,225,.62);margin:0 auto 38px;max-width:460px}
.auth{position:relative;display:inline-flex;align-items:center;gap:14px;padding:17px 34px;font-size:12.5px;letter-spacing:.3em;text-transform:uppercase;color:#eef7f0;text-decoration:none;background:rgba(140,255,180,.05);border:1px solid rgba(140,255,180,.28);transition:background .25s,box-shadow .25s,letter-spacing .25s}
.auth:hover,.auth:focus-visible{background:rgba(140,255,180,.11);box-shadow:0 0 34px -6px rgba(140,255,180,.45);letter-spacing:.34em;outline:none}
.auth::before,.auth::after{content:"";position:absolute;width:12px;height:12px;border:1px solid var(--g)}
.auth::before{top:-5px;left:-5px;border-right:0;border-bottom:0}.auth::after{bottom:-5px;right:-5px;border-left:0;border-top:0}
.warn{margin-top:22px;font-size:10.5px;letter-spacing:.22em;color:rgba(217,221,225,.32);text-transform:uppercase}
.cur{display:inline-block;width:.55em;height:1em;background:var(--g);vertical-align:-2px;margin-left:4px;animation:bl 1.1s steps(1) infinite}
.panels{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:18px;margin-bottom:16px}
.pn{border:1px solid rgba(217,221,225,.1);background:linear-gradient(180deg,rgba(14,17,18,.78),rgba(6,8,9,.78));backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);padding:14px 16px 12px;min-width:0}
.ph{display:flex;justify-content:space-between;font-size:10px;letter-spacing:.24em;text-transform:uppercase;color:rgba(217,221,225,.45);margin-bottom:10px;padding-bottom:8px;border-bottom:1px dashed rgba(217,221,225,.1)}
.ph em{font-style:normal;color:var(--gd)}
#log{height:152px;overflow:hidden;font-size:12px;line-height:1.62;color:rgba(200,255,216,.7);white-space:nowrap;-webkit-mask-image:linear-gradient(0deg,#000 75%,transparent);mask-image:linear-gradient(0deg,#000 75%,transparent);display:flex;flex-direction:column;justify-content:flex-end}
#log .t{color:rgba(217,221,225,.32);margin-right:12px}#log .x{color:var(--amb)}
.ghost{display:block;margin-top:6px;font-size:12px;color:rgba(217,221,225,.1);text-decoration:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:color .6s}
.ghost:hover,.ghost:focus-visible{color:rgba(255,181,71,.8);outline:none}
.map svg{display:block;width:100%;height:auto;max-height:190px}
.map .c{fill:none;stroke:rgba(140,255,180,.16);stroke-width:.8}.map .lk{fill:rgba(217,221,225,.06);stroke:rgba(217,221,225,.35);stroke-width:.8;stroke-dasharray:2 2}
.map .rw{stroke:rgba(241,242,243,.7);stroke-width:2.2}.map .tx{stroke:rgba(241,242,243,.35);stroke-width:1}.map .bd{fill:rgba(241,242,243,.45)}
.map .bx{fill:none;stroke:rgba(255,181,71,.5);stroke-width:.8;stroke-dasharray:4 3}
.map text{font-family:var(--m);font-size:7.5px;letter-spacing:.14em;fill:rgba(217,221,225,.5)}.map .am{fill:var(--amb)}
.map .ping{fill:none;stroke:var(--amb);animation:pg 3s infinite;transform-origin:center;transform-box:fill-box}
@keyframes pg{0%{r:2;opacity:1}100%{r:18;opacity:0}}
.bot a{color:inherit;text-decoration:none}.bot a:hover{color:#e8eaec}
@media (max-width:760px){.panels{grid-template-columns:1fr}.top .hide,.bot .hide{display:none}#log{height:118px}.mid{padding:56px 0 40px}}
@media (prefers-reduced-motion:reduce){.dot,.cur,.map .ping{animation:none}}
</style>
<canvas id="bg" aria-hidden="true"></canvas><div class="scan" aria-hidden="true"></div>
<div class="ui">
<header class="top"><div><span class="dot"></span><b>Relay 07</b><span class="hide"> &nbsp;//&nbsp; node k-7</span></div><div><span class="hide">link encrypted &nbsp;·&nbsp; </span><b id="clk">--:--:--Z</b></div></header>
<main class="mid"><div class="core">
<div class="eye">${signedIn ? 'Identity <span>confirmed</span>' : 'Unlisted node &nbsp;·&nbsp; clearance <span>required</span>'}</div>
<h1>Nothing to see <i>here</i>.</h1>
<p class="sub">${signedIn ? 'Welcome back. Your files are where you left them.' : 'This relay does not appear on any list. If you were sent here, you already know what to do.'}</p>
<a class="auth" href="${go}">${signedIn ? 'Enter' : 'Authenticate'}<span aria-hidden="true">→</span></a>
<div class="warn">${signedIn ? 'session active' : 'all attempts are logged'}<span class="cur" aria-hidden="true"></span></div>
</div></main>
<section class="panels" aria-label="Signals">
<div class="pn"><div class="ph"><span>Rx log &nbsp;·&nbsp; 6.959 MHz usb</span><em id="grp">grp 000</em></div><div id="log" aria-hidden="true"></div>
<a class="ghost" href="https://somertonmancode.com" target="_blank" rel="noopener" title="Tamam Shud">0x7E &nbsp;WRGOABABD MLIAOI WTBIMPANETP MLIABOAIAQC ITTMTSAMSTGAB</a></div>
<div class="pn map"><div class="ph"><span>Site schematic &nbsp;·&nbsp; grid 11s</span><em>37°14′06″N 115°48′40″W</em></div>
<svg viewBox="0 0 320 170" role="img" aria-label="Schematic of a desert airfield beside a dry lake">
<path class="c" d="M-10 30 C60 10 120 40 180 22 S300 8 340 26"/><path class="c" d="M-10 52 C50 36 110 64 190 44 S290 34 340 50"/><path class="c" d="M-10 148 C70 160 140 132 220 152 S300 166 340 150"/><path class="c" d="M-10 164 C80 172 150 150 230 166"/>
<path class="c" d="M250 70 c18 -6 40 4 46 20 s-8 32 -30 30 s-34 -14 -30 -30 s6 -18 14 -20z"/><path class="c" d="M262 82 c10 -3 22 3 24 11 s-6 16 -16 14 s-16 -8 -14 -15z"/>
<path class="lk" d="M120 66 C140 50 182 52 196 70 S204 112 176 122 S124 118 114 100 S108 76 120 66Z"/>
<text x="140" y="92">dry lake</text>
<line class="rw" x1="60" y1="40" x2="150" y2="150"/><line class="tx" x1="72" y1="38" x2="160" y2="146"/>
<line class="rw" x1="34" y1="90" x2="104" y2="132"/>
<rect class="bd" x="86" y="58" width="9" height="5"/><rect class="bd" x="97" y="62" width="9" height="5"/><rect class="bd" x="90" y="70" width="12" height="5"/><rect class="bd" x="108" y="68" width="6" height="8"/>
<rect class="bx" x="70" y="48" width="56" height="40"/><circle class="am" cx="98" cy="66" r="2"/><circle class="ping" cx="98" cy="66" r="2"/>
<text x="10" y="16">r-4808n &nbsp;restricted</text><text class="am" x="70" y="44">area 51</text><text x="236" y="160">14l / 32r</text>
</svg></div>
</section>
<footer class="bot"><span>tt/pm &nbsp;·&nbsp; <a href="https://www.traceytech.co.uk/">traceytech.co.uk</a></span><span class="hide" id="sig">sig −97 dbm &nbsp;·&nbsp; snr 11</span></footer>
</div>
<script nonce="${nonce}">
(()=>{
const $=id=>document.getElementById(id),rm=matchMedia('(prefers-reduced-motion: reduce)').matches;
const p2=n=>String(n).padStart(2,'0');
const clk=()=>{const d=new Date();$('clk').textContent=p2(d.getUTCHours())+':'+p2(d.getUTCMinutes())+':'+p2(d.getUTCSeconds())+'Z';};clk();setInterval(clk,1000);
let seed=Math.floor(Date.now()/864e5)*7919;const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647;};
const grp=()=>String(Math.floor(rnd()*1e5)).padStart(5,'0');
const log=$('log');let g=0;
const words=['ATTENTION','ATTENTION','ACHTUNG','REPEAT','END'];
const line=t=>{const d=new Date(t),row=document.createElement('div');const ts=document.createElement('span');ts.className='t';ts.textContent=p2(d.getUTCHours())+p2(d.getUTCMinutes())+'Z';row.append(ts);
  const r=rnd();if(r<.08){const x=document.createElement('span');x.className='x';x.textContent=words[Math.floor(rnd()*words.length)]+' '+grp().slice(0,3)+' '+grp().slice(0,3);row.append(x);}
  else row.append(document.createTextNode(Array.from({length:5},grp).join(' ')));
  log.append(row);while(log.children.length>12)log.firstChild.remove();g++;$('grp').textContent='grp '+String(g).padStart(3,'0');};
const now=Date.now();for(let i=9;i>0;i--)line(now-i*97e3);
if(!rm)setInterval(()=>line(Date.now()),3200);
setInterval(()=>{$('sig').innerHTML='sig −'+(90+Math.floor(Math.random()*12))+' dbm &nbsp;·&nbsp; snr '+(8+Math.floor(Math.random()*6));},2100);
const c=$('bg'),x=c.getContext('2d');let W,H,D;const blips=[];
const fit=()=>{D=Math.min(devicePixelRatio||1,2);W=innerWidth;H=innerHeight;c.width=W*D;c.height=H*D;x.setTransform(D,0,0,D,0,0);};fit();addEventListener('resize',fit);
const draw=t=>{x.clearRect(0,0,W,H);const cx=W/2,cy=H*.44,R=Math.max(W,H)*.55,a=(t/5200)%(Math.PI*2);
  x.fillStyle='rgba(217,221,225,.07)';for(let i=0;i<W;i+=28)for(let j=0;j<H;j+=28)x.fillRect(i,j,1,1);
  x.strokeStyle='rgba(140,255,180,.07)';x.lineWidth=1;for(let k=1;k<=5;k++){x.beginPath();x.arc(cx,cy,k*R/5.5,0,7);x.stroke();}
  x.beginPath();x.moveTo(cx-R,cy);x.lineTo(cx+R,cy);x.moveTo(cx,cy-R);x.lineTo(cx,cy+R);x.stroke();
  const gr=x.createConicGradient?x.createConicGradient(a-0.9,cx,cy):null;
  if(gr){gr.addColorStop(0,'rgba(140,255,180,0)');gr.addColorStop(.14,'rgba(140,255,180,.10)');gr.addColorStop(.143,'rgba(140,255,180,0)');x.fillStyle=gr;x.beginPath();x.arc(cx,cy,R,0,7);x.fill();}
  if(Math.random()<.025)blips.push({a:Math.random()*7,r:Math.random()*R*.8+R*.08,l:1});
  for(let i=blips.length-1;i>=0;i--){const b=blips[i];b.l-=.004;if(b.l<=0){blips.splice(i,1);continue;}x.fillStyle='rgba(200,255,216,'+(b.l*.7)+')';x.beginPath();x.arc(cx+Math.cos(b.a)*b.r,cy+Math.sin(b.a)*b.r,2,0,7);x.fill();}
  if(!rm)requestAnimationFrame(draw);};
requestAnimationFrame(draw);
})();
</script></body></html>`;
}

function loginPage(nonce) {
  return head('Authenticate · Relay 07', nonce, true) +
`<style nonce="${nonce}">body{min-height:100svh;display:grid;place-items:center;padding:20px}
.lcard{width:min(400px,100%);border-radius:28px;padding:34px 30px 30px;background:linear-gradient(155deg,rgba(255,255,255,.08),rgba(255,255,255,.015) 46%,rgba(255,255,255,.035)),rgba(14,14,16,.82);box-shadow:inset 0 0 0 1px rgba(192,196,200,.2),inset 0 1px 0 rgba(255,255,255,.1),0 0 40px -18px rgba(192,196,200,.55),0 40px 80px -40px #000}
.lcard .mark{margin-bottom:26px}.lcard h1{font-size:26px;margin:0 0 6px;letter-spacing:-.02em}.lcard p{color:var(--mist);margin:0 0 20px;font-size:15px;line-height:1.5}
label{display:grid;gap:6px;font-family:var(--m);font-size:11.5px;letter-spacing:.1em;text-transform:uppercase;color:var(--ash);margin-bottom:14px}
input{font:inherit;font-family:var(--f);font-size:16px;letter-spacing:0;text-transform:none;color:var(--white);background:rgba(8,8,9,.8);border:0;border-radius:14px;padding:14px 16px;box-shadow:inset 0 0 0 1px var(--line);width:100%}
input:focus{outline:none;box-shadow:inset 0 0 0 1.5px var(--silver)}input.code{font-family:var(--m);font-size:24px;letter-spacing:.4em;text-align:center}
.lcard button{font:inherit;width:100%;padding:14px;border:0;border-radius:999px;cursor:pointer;font-weight:500;background:linear-gradient(180deg,#f5f5f4,#c9ccd0);color:#0b0b0c;margin-top:6px}
.lcard button[disabled]{opacity:.6;cursor:progress}.lcard .link{background:none;color:var(--ash);width:auto;padding:8px 0;margin-top:10px;font-size:14px}
.lerr{color:var(--bad);font-size:14px;min-height:20px;margin-top:10px}.lfoot{margin-top:22px;font-size:12.5px;color:var(--ash);text-align:center}
.or{display:flex;align-items:center;gap:10px;color:var(--ash);font-size:12.5px;margin:16px 0 14px}.or::before,.or::after{content:"";flex:1;height:1px;background:var(--line)}</style>
<main class="lcard" id="card"><div class="mark">${MARK}Relay 07</div>
<form id="s-pass"><h1>Identify yourself</h1><p>Fingerprint, or passphrase and authenticator code.</p>
<button id="b-key" type="button" hidden>Sign in with fingerprint</button><div class="or" id="or-key" hidden>or use your password</div>
<label>Email<input id="email" type="email" autocomplete="username" required></label>
<label>Password<input id="password" type="password" autocomplete="current-password" required></label>
<button id="b-pass" type="submit">Continue</button><div class="lerr" id="e-pass" role="alert"></div></form>
<form id="s-code" hidden><h1>Second factor</h1><p>Enter the 6-digit code from your authenticator app.</p>
<label>Code<input id="c-code" class="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6"></label>
<button id="b-code" type="submit">Sign in</button><button class="link" id="restart" type="button">Use a different account</button><div class="lerr" id="e-code" role="alert"></div></form>
<div class="lfoot"><a href="${BASE}">Abort</a></div></main>
<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js" integrity="sha384-52qrr4g2otI6DO3GY9aVkrMvpcIQmZsUFXzMF3SqV/x7cWDxfdXmNBaNj1lio1MV" crossorigin="anonymous" nonce="${nonce}"></script>
<script nonce="${nonce}">
(() => {
const $=id=>document.getElementById(id);
const show=id=>{['s-pass','s-code'].forEach(s=>$(s).hidden=s!==id);const f=$(id).querySelector('input');if(f)setTimeout(()=>f.focus(),30);};
const err=(id,m)=>{$(id).textContent=m||'';};
const busy=(b,on,l)=>{b.disabled=on;if(l)b.textContent=l;};
if(!window.supabase){err('e-pass','The sign-in service could not load. Check your connection and reload.');$('b-pass').disabled=true;return;}
const sb=window.supabase.createClient('${SB_URL}','${SB_KEY}',{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,experimental:{passkey:true}}});
let factorId=null;
async function start(s){const r=await fetch('${BASE}/auth/session',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({access_token:s.access_token,refresh_token:s.refresh_token})});
  if(!r.ok){const j=await r.json().catch(()=>({}));throw Error(j.error||'Could not start your session. Try again.');}location.replace('${BASE}/app');}
if(window.PublicKeyCredential&&sb.auth.signInWithPasskey){$('b-key').hidden=false;$('or-key').hidden=false;}
$('b-key').addEventListener('click',async()=>{err('e-pass');const b=$('b-key');busy(b,true,'Waiting for your fingerprint…');
  try{const {data,error}=await sb.auth.signInWithPasskey();if(error)throw error;await start(data.session);}catch(x){err('e-pass','Fingerprint sign-in did not work here. Use your password.');busy(b,false,'Sign in with fingerprint');}});
$('s-pass').addEventListener('submit',async e=>{e.preventDefault();err('e-pass');const b=$('b-pass');busy(b,true,'Checking…');
  try{const {error}=await sb.auth.signInWithPassword({email:$('email').value.trim(),password:$('password').value});
    if(error)throw Error(error.status===400?'That email and password don’t match. Try again.':error.message);
    $('password').value='';const {data:f,error:fe}=await sb.auth.mfa.listFactors();if(fe)throw fe;
    const ready=(f.totp||[]).find(x=>x.status==='verified');
    if(!ready)throw Error('This account has no authenticator yet. Set one up by signing in at portal.traceytech.co.uk first.');
    factorId=ready.id;show('s-code');
  }catch(x){err('e-pass',x.message||'Sign-in failed. Try again.');}finally{busy(b,false,'Continue');}});
$('s-code').addEventListener('submit',async e=>{e.preventDefault();err('e-code');const b=$('b-code');const code=$('c-code').value.replace(/\\D/g,'');
  if(code.length!==6){err('e-code','Enter the 6 digits from your authenticator app.');return;}busy(b,true,'Verifying…');
  try{const {error}=await sb.auth.mfa.challengeAndVerify({factorId,code});if(error)throw Error(/invalid|expired/i.test(error.message)?'That code didn’t work. Wait for the next code and try again.':error.message);
    const {data:{session}}=await sb.auth.getSession();await start(session);}catch(x){err('e-code',x.message);$('c-code').value='';busy(b,false,'Sign in');}});
$('c-code').addEventListener('input',e=>{e.target.value=e.target.value.replace(/\\D/g,'').slice(0,6);if(e.target.value.length===6)e.target.form.requestSubmit();});
$('restart').addEventListener('click',async()=>{await sb.auth.signOut({scope:'local'});factorId=null;show('s-pass');});
show('s-pass');
})();
</script></body></html>`;
}

function appPage(nonce) {
  return head('Project manager · TraceyTech', nonce, true) + ownerBar(nonce, 'app') +
`<main class="page"><div class="wrap">
<div class="eyebrow">Project manager</div><h1 class="small">All projects</h1>
<p class="lede" id="lead">Loading…</p>
<div class="stats">
 <div class="card stat"><div class="k">Active projects</div><div class="v" id="s-active">–</div><div class="n">pushed to in the last 14 days</div></div>
 <div class="card stat"><div class="k">Your open pull requests</div><div class="v" id="s-prs">–</div><div class="n">not merged yet</div></div>
 <div class="card stat" id="st-wait"><div class="k">Waiting on you</div><div class="v" id="s-wait">–</div><div class="n">Claude sessions that need an answer</div></div>
 <div class="card stat"><div class="k">Dependency updates</div><div class="v" id="s-bot">–</div><div class="n">open Dependabot pull requests</div></div>
</div>
<section class="card section" id="waiting"><h2>Waiting on you</h2><ul class="waits" id="waits"></ul></section>
<div class="two section">
 <section class="card"><h2>Open pull requests by project</h2><div class="legend"><span><i></i>Yours</span><span><i class="b"></i>Dependabot</span></div><div class="bars" id="bars"></div></section>
 <section class="card"><h2>Oldest pull requests still open</h2><div class="tw"><table><thead><tr><th>Project</th><th>Pull request</th><th class="num">Days</th></tr></thead><tbody id="oldest"></tbody></table></div></section>
</div>
<section class="card section"><div class="toolbar"><h2>Every project</h2>
 <div><input type="search" id="q" placeholder="Search" aria-label="Search projects"> <select id="f" aria-label="Show"><option value="">All</option><option value="active">Active (14 days)</option><option value="quiet">Quiet (15 to 60 days)</option><option value="dormant">Dormant (over 60 days)</option></select></div></div>
 <div class="tw"><table><thead><tr><th>Project</th><th>State</th><th>Last push</th><th class="num">Open PRs</th><th>Latest work</th></tr></thead><tbody id="all"></tbody></table></div></section>
<p class="muted" id="asof"></p>
</div></main>${foot}${signoutJs(nonce)}
<script nonce="${nonce}">
(async () => {
const $=id=>document.getElementById(id);
const el=(t,c,txt)=>{const e=document.createElement(t);if(c)e.className=c;if(txt!=null)e.textContent=txt;return e;};
const link=(href,txt)=>{const a=el('a',null,txt);if(/^https:\\/\\//.test(href||'')){a.href=href;a.target='_blank';a.rel='noopener';}return a;};
const days=d=>(Date.now()-Date.parse(d))/864e5;
const fmt=d=>new Date(d).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
let S;try{const r=await fetch('${BASE}/api/pm',{credentials:'same-origin'});if(r.status===401){location.replace('${BASE}/login');return;}S=await r.json();}catch(e){$('lead').textContent='Could not load the project data.';$('lead').className='lede err';return;}
if(!S||!S.repos){$('lead').textContent='No project data yet. Ask Claude to refresh the project manager.';return;}
const repos=S.repos.map(r=>{const d=days(r.pushed);return {...r,d,state:r.archived?'archived':d<=14?'active':d<=60?'quiet':'dormant'};});
const prs=S.prs.map(p=>({repo:p[0],n:p[1],title:p[2],opened:p[3],bot:!!p[4],url:'https://github.com/'+S.owner+'/'+p[0]+'/pull/'+p[1]}));
const mine=prs.filter(p=>!p.bot),bots=prs.filter(p=>p.bot);
const waits=(S.sessions||[]).filter(s=>s.status==='Waiting on you');
repos.forEach(r=>{const m=prs.filter(p=>p.repo===r.name);r.open=m.length;r.mine=m.filter(p=>!p.bot).length;r.bots=m.length-r.mine;const l=m.filter(p=>!p.bot).sort((a,b)=>b.opened.localeCompare(a.opened))[0];r.latest=l;});
const live=repos.filter(r=>r.state!=='archived'),active=live.filter(r=>r.state==='active');
const busiest=live.slice().sort((a,b)=>b.mine-a.mine)[0];
$('s-active').textContent=active.length;$('s-prs').textContent=mine.length;$('s-wait').textContent=waits.length;$('s-bot').textContent=bots.length;
if(waits.length)$('st-wait').classList.add('alert');
$('lead').textContent=active.length+' of '+live.length+' projects moved in the last two weeks. '+mine.length+' of your pull requests are open'+(busiest&&busiest.mine?', '+busiest.mine+' of them in '+busiest.name:'')+(waits.length?', and '+waits.length+' Claude session'+(waits.length===1?' is':'s are')+' waiting on you.':'.');
if(!waits.length){$('waits').append(el('li',null,'Nothing is waiting on you.'));}
waits.forEach(s=>{const li=el('li');const b=el('b');b.append(link(s.url,s.title));li.append(b,el('div','a',s.needs_action),el('div','d','Last update '+s.last_update+' UTC'));$('waits').append(li);});
const withPrs=live.filter(r=>r.open).sort((a,b)=>b.open-a.open),mx=Math.max(1,...withPrs.map(r=>r.open));
withPrs.forEach(r=>{const row=el('div','brow');row.append(el('div','l',r.name));const t=el('div','t');const a=el('i');a.style.width=(100*r.mine/mx)+'%';const b=el('i','b');b.style.width=(100*r.bots/mx)+'%';t.append(a,b);row.append(t,el('div','c',String(r.open)));row.title=r.name+': '+r.mine+' yours, '+r.bots+' Dependabot';$('bars').append(row);});
mine.slice().sort((a,b)=>a.opened.localeCompare(b.opened)).slice(0,10).forEach(p=>{const tr=document.createElement('tr');const c1=el('td',null,p.repo),c2=el('td'),c3=el('td','num',String(Math.round(days(p.opened))));c2.append(link(p.url,p.title));tr.append(c1,c2,c3);$('oldest').append(tr);});
function drawAll(){const q=$('q').value.toLowerCase(),f=$('f').value;const tb=$('all');tb.replaceChildren();
  repos.filter(r=>(!f||r.state===f)&&(!q||(r.name+' '+(r.latest?r.latest.title:'')).toLowerCase().includes(q))).forEach(r=>{const tr=document.createElement('tr');
   const c0=el('td');c0.append(link('https://github.com/'+S.owner+'/'+r.name,r.name));const c1=el('td');c1.append(el('span','pill '+r.state,r.state));
   const c4=el('td');if(r.latest)c4.append(link(r.latest.url,r.latest.title));tr.append(c0,c1,el('td',null,fmt(r.pushed)),el('td','num',String(r.open)),c4);tb.append(tr);});}
$('q').addEventListener('input',drawAll);$('f').addEventListener('change',drawAll);drawAll();
$('asof').textContent='Data from GitHub and Claude Code, refreshed '+new Date(S.at).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'})+'.';
})();
</script></body></html>`;
}

function seoPage(nonce) {
  return head('SEO and analytics · TraceyTech', nonce, true) + ownerBar(nonce, 'seo') +
`<main class="page"><div class="wrap">
<div class="eyebrow">SEO and analytics</div><h1 class="small">Your websites</h1>
<p class="lede" id="lead">Checking your sites…</p>
<div class="stats">
 <div class="card stat"><div class="k">Visitors, last 14 days</div><div class="v" id="s-vis">–</div><div class="n" id="s-vis-n">all sites, Cloudflare unique visitors</div></div>
 <div class="card stat"><div class="k">Page views, last 14 days</div><div class="v" id="s-pv">–</div><div class="n" id="s-pv-n">all sites</div></div>
 <div class="card stat"><div class="k">Average SEO score</div><div class="v" id="s-score">–</div><div class="n">of 13 basic checks per home page</div></div>
 <div class="card stat"><div class="k">Sites answering</div><div class="v" id="s-up">–</div><div class="n">home page loads now</div></div>
</div>
<section class="card section"><div class="toolbar"><h2>Traffic</h2><span class="muted">Last 14 days against the 14 days before</span></div>
<div class="tw"><table><thead><tr><th>Site</th><th>Daily visitors</th><th class="num">Visitors</th><th class="num">Change</th><th class="num">Page views</th></tr></thead><tbody id="traffic"></tbody></table></div></section>
<section class="section"><div class="toolbar"><h2>SEO health</h2><button class="btn sec" id="recheck" type="button">Check again now</button></div>
<div class="grid" id="seo"></div></section>
<p class="muted">Search clicks and rankings from Google Search Console are in the <a href="https://portal.traceytech.co.uk/console">master console</a>. <span id="asof"></span></p>
</div></main>${foot}${signoutJs(nonce)}
<script nonce="${nonce}">
(() => {
const $=id=>document.getElementById(id);
const el=(t,c,txt)=>{const e=document.createElement(t);if(c)e.className=c;if(txt!=null)e.textContent=txt;return e;};
const nf=new Intl.NumberFormat('en-GB');
const NS='http://www.w3.org/2000/svg';
function spark(vals){const s=document.createElementNS(NS,'svg');s.setAttribute('viewBox','0 0 120 30');s.setAttribute('class','spark');s.setAttribute('role','img');s.setAttribute('aria-label','Daily visitors');
  if(vals.length<2)return s;const mx=Math.max(...vals,1);const pts=vals.map((v,i)=>[(i/(vals.length-1))*118+1,28-(v/mx)*26]);
  const p=document.createElementNS(NS,'polyline');p.setAttribute('points',pts.map(x=>x.map(n=>n.toFixed(1)).join(',')).join(' '));p.setAttribute('fill','none');p.setAttribute('stroke','#c0c4c8');p.setAttribute('stroke-width','1.5');p.setAttribute('stroke-linejoin','round');s.append(p);return s;}
async function load(fresh){
  let D;try{const r=await fetch('${BASE}/api/seo'+(fresh?'?fresh=1':''),{credentials:'same-origin'});if(r.status===401){location.replace('${BASE}/login');return;}D=await r.json();}catch(e){$('lead').textContent='Could not load the checks.';$('lead').className='lede err';return;}
  const T=D.traffic||[];let v14=0,vp=0,pv14=0;const tb=$('traffic');tb.replaceChildren();
  T.forEach(t=>{const d=t.days||[];const last=d.slice(-14),prev=d.slice(-28,-14);const sum=(a,i)=>a.reduce((n,x)=>n+x[i],0);
    const v=sum(last,1),p=sum(prev,1),pv=sum(last,2);v14+=v;vp+=p;pv14+=pv;
    const tr=document.createElement('tr');const c=el('td');c.append(spark(d.map(x=>x[1])));
    const ch=prev.length>=7&&p?Math.round(100*(v-p)/p):null;const cc=el('td','num '+(ch==null?'':ch>=0?'ok':ch<=-30?'bad':'warn'),ch==null?'new':(ch>0?'+':'')+ch+'%');
    tr.append(el('td',null,t.name),c,el('td','num',nf.format(v)),cc,el('td','num',nf.format(pv)));tb.append(tr);});
  $('s-vis').textContent=T.length?nf.format(v14):'–';$('s-pv').textContent=T.length?nf.format(pv14):'–';
  if(vp){const c=Math.round(100*(v14-vp)/vp);$('s-vis-n').textContent=(c>0?'+':'')+c+'% on the 14 days before';}
  const S=D.sites||[];const g=$('seo');g.replaceChildren();
  S.slice().sort((a,b)=>a.score-b.score).forEach(s=>{const c=el('article','card');const h=el('div','seo-head');const h3=el('h3');const a=el('a',null,s.name);a.href='https://'+s.domain;a.target='_blank';a.rel='noopener';h3.append(a);
    h.append(h3,el('div','score '+(s.score>=85?'ok':s.score>=65?'warn':'bad'),String(s.score)));c.append(h,el('p',null,s.domain+(s.status?' · '+s.status+' · '+s.ms+' ms':' · not answering')));
    const ch=el('div','checks');s.checks.forEach(k=>{const x=el('span','chk'+(k.ok?'':' no'),(k.ok?'✓ ':'✕ ')+k.name);x.title=k.note||'';ch.append(x);});c.append(ch);
    const fails=s.checks.filter(k=>!k.ok);if(fails.length){const p=el('p','muted');p.style.marginTop='10px';p.textContent='To fix: '+fails.map(k=>k.name+' ('+k.note+')').join('; ')+'.';c.append(p);}g.append(c);});
  const avg=S.length?Math.round(S.reduce((n,s)=>n+s.score,0)/S.length):0;$('s-score').textContent=S.length?avg:'–';
  const up=S.filter(s=>s.status>=200&&s.status<400).length;$('s-up').textContent=S.length?up+' of '+S.length:'–';
  const worst=S.slice().sort((a,b)=>a.score-b.score)[0];
  $('lead').textContent=(T.length?nf.format(v14)+' visitors across '+T.length+' sites in the last 14 days. ':'')+(up===S.length?'Every site is answering. ':(S.length-up)+' site'+(S.length-up===1?' is':'s are')+' not answering. ')+(worst?worst.name+' has the most to fix, scoring '+worst.score+'.':'');
  $('asof').textContent='Checks run '+new Date(D.at).toLocaleString('en-GB',{timeStyle:'short',dateStyle:'medium'})+'; traffic refreshed '+(D.trafficAt?new Date(D.trafficAt).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'}):'never')+'.';
}
$('recheck').addEventListener('click',async e=>{e.target.disabled=true;e.target.textContent='Checking…';await load(true);e.target.disabled=false;e.target.textContent='Check again now';});
load(false);
})();
</script></body></html>`;
}

/* ---------------- router ---------------- */
export default {
  async fetch(r, env) {
    const u = new URL(r.url);
    if (u.hostname === 'traceytech.co.uk') return new Response(null, {status: 301, headers: {Location: 'https://www.traceytech.co.uk' + u.pathname + u.search}});
    let p = u.pathname.replace(/\/+$/, '') || '/';
    if (!p.startsWith(BASE)) return new Response('Not found', {status: 404});
    p = p.slice(BASE.length) || '/';
    const nonce = nonceGen();

    if (p === '/' && r.method === 'GET') { const s = await session(r); return withCookies(html(landing(nonce, !!s), nonce, !!s), s && s.set); }
    if (p === '/work') return new Response(null, {status: 301, headers: {Location: BASE}});
    if (p === '/login' && r.method === 'GET') { const s = await session(r); if (s) return withCookies(redirect(BASE + '/app'), s.set); return html(loginPage(nonce), nonce, true); }

    if (p === '/auth/session' && r.method === 'POST') {
      if (!sameOrigin(r, u)) return json({error: 'Bad origin'}, 403);
      const b = await r.json().catch(() => ({}));
      if (!(await checkToken(b.access_token))) return json({error: 'This account cannot open the project manager.'}, 403);
      return withCookies(json({ok: true}), [cookie(AT, b.access_token, 3500), cookie(RT, String(b.refresh_token || ''), RT_HOURS * 3600)]);
    }
    if (p === '/auth/logout' && r.method === 'POST') {
      if (!sameOrigin(r, u)) return json({error: 'Bad origin'}, 403);
      const t = cookies(r)[AT];
      if (t) { try { await fetch(SB_URL + '/auth/v1/logout?scope=local', {method: 'POST', headers: {apikey: SB_KEY, Authorization: 'Bearer ' + t}}); } catch {} seen.delete(t); }
      return withCookies(json({ok: true}), clearCookies());
    }

    const s = await session(r);
    if (!s) {
      if (p.startsWith('/api/')) return json({error: 'Sign in again.'}, 401, {'Set-Cookie': clearCookies()[0]});
      if (p === '/app' || p === '/seo') return redirect(BASE + '/login');
      return new Response('Not found', {status: 404});
    }
    if (p === '/app' && r.method === 'GET') return withCookies(html(appPage(nonce), nonce, true), s.set);
    if (p === '/seo' && r.method === 'GET') return withCookies(html(seoPage(nonce), nonce, true), s.set);
    if (p === '/api/pm' && r.method === 'GET') { const snap = await snapshot(env); return withCookies(json(snap ? {owner: snap.owner, repos: snap.repos, prs: snap.prs, sessions: snap.sessions, at: snap.at} : {}), s.set); }
    if (p === '/api/seo' && r.method === 'GET') {
      const [snap, seo] = await Promise.all([snapshot(env), seoAll(env, u.searchParams.get('fresh') === '1')]);
      return withCookies(json({sites: seo.sites, at: seo.at, traffic: snap ? snap.traffic : [], trafficAt: snap ? snap.at : null}), s.set);
    }
    return new Response('Not found', {status: 404});
  }
};
