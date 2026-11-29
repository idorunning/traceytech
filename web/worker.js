/* TraceyTech web: www.traceytech.co.uk (public site) and portal.traceytech.co.uk (staff portal).
   One Worker, routed by hostname. The portal shares the D1 database with the traceytech.app cockpit,
   so tasks, to-dos, assets, uptime history and Google connections are the same in both.
   No AI runs here: every flag in the portal comes from a plain rule you can read below. */
import SITE from './site.html';
import PRIVACY from './privacy.html';
import LOGIN from './login.html';
import PORTAL from './portal.html';

/* ---------- shared ---------- */
const BASE = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' };
const PRIVATE = { ...BASE, 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'same-origin' };
const json = (d, status = 200, h = PRIVATE) => new Response(JSON.stringify(d), { status, headers: { ...h, 'Content-Type': 'application/json' } });
const now = () => new Date().toISOString();
const nonce = () => crypto.randomUUID().replace(/-/g, '');
const all_ = (db, q, ...p) => all(db, q, ...p);
const all = async (db, q, ...p) => (await db.prepare(q).bind(...p).all()).results || [];
const one = (db, q, ...p) => db.prepare(q).bind(...p).first();
const run = (db, q, ...p) => db.prepare(q).bind(...p).run();
const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = x => Uint8Array.from(atob(x.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function body(r) {
  if (!(r.headers.get('content-type') || '').includes('json')) throw new HttpError(415, 'Unsupported request');
  try { return await r.json(); } catch { throw new HttpError(400, 'Bad request'); }
}
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const page = (html, csp, extra = {}) => { const n = nonce(); return new Response(html.replaceAll('NONCE_PLACEHOLDER', n), { headers: { ...extra, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': csp.replaceAll('NONCE', n) } }); };

/* ---------- brands: one lens each in the portal ---------- */
const BRANDS = [
  { id: 'traceytech', name: 'TraceyTech', email: 'nathan@traceytech.co.uk', domains: ['traceytech.co.uk', 'traceytech.app'] },
  { id: 'tap', name: 'Thinking About Policing', email: 'nathan@thinkingaboutpolicing.org', domains: ['thinkingaboutpolicing.org', 'thinkingaboutpolicing.co.uk', 'thinkingaboutpolicy.org'] },
  { id: 'idebp', name: 'ID-EBP', email: 'contact@id-ebp.org', domains: ['id-ebp.org'] },
  { id: 'super', name: 'Super Sites', email: 'hello@super-sites.co.uk', domains: ['super-sites.co.uk'] },
  { id: 'aibs', name: 'AiBrokerSolutions and Broker Ledger', email: 'hello@aibrokersolutions.co.uk', domains: ['aibrokersolutions.co.uk'] },
  { id: 'sebp', name: 'SEBP and NEBP conferences', email: '', domains: ['sebp-conference.app', 'nebp-conference-2026.app'] },
  { id: 'mortgage', name: 'Mortgage Oasis', email: '', domains: ['mortgage-oasis.com', 'mortgage-oasis.uk'] },
  { id: 'hayling', name: 'Hayling Legends', email: '', domains: ['haylinglegends.co.uk'] },
  { id: 'personal', name: 'Personal and experiments', email: '', domains: [] }
];
/* sites the cockpit already checks every 2 hours; this Worker checks the rest every 30 minutes */
const COCKPIT_SITES = ['thinkingaboutpolicing.org', 'mortgage-oasis.com', 'id-ebp.org', 'sebp-conference.app', 'aibrokersolutions.co.uk', 'haylinglegends.co.uk'];
const OWN_SITES = ['www.traceytech.co.uk', 'super-sites.co.uk', 'traceytech.app'];

/* ---------- sign-in: Supabase password + authenticator (aal2), same account as traceytech.app ---------- */
const SB_URL = 'https://ddsxbwassbwpfqwmycao.supabase.co', SB_KEY = 'sb_publishable_x9j77jUOhnUqvMcG3BnhUw_fcbf0BTM', OWNER = '34153387-573e-43bd-9061-9de0a15ccaff';
const AT = '__Host-ttp_at', RT = '__Host-ttp_rt', RT_HOURS = 12;
/* the TraceyTech Android app locks itself with the fingerprint, so its sign-in lasts 30 days instead of 12 hours */
const rtSecs = r => /ConductorIO\//.test(r.headers.get('User-Agent') || '') ? 30 * 86400 : RT_HOURS * 3600;
const seen = new Map();
function cookies(r) { const o = {}; for (const p of (r.headers.get('Cookie') || '').split(';')) { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); } return o; }
function claims(t) { try { return JSON.parse(new TextDecoder().decode(unb64u(t.split('.')[1]))); } catch { return null; } }
const cookie = (n, v, age) => `${n}=${encodeURIComponent(v)}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${age}`;
const clearCookies = () => [cookie(AT, '', 0), cookie(RT, '', 0)];
async function checkToken(t) {
  if (!t) return null; const c = claims(t); const n = Date.now() / 1000;
  if (!c || c.sub !== OWNER || c.aal !== 'aal2' || typeof c.exp !== 'number' || c.exp <= n + 5) return null;
  const hit = seen.get(t); if (hit && hit > Date.now()) return c;
  const res = await fetch(SB_URL + '/auth/v1/user', { headers: { apikey: SB_KEY, Authorization: 'Bearer ' + t } });
  if (!res.ok) return null; const u = await res.json(); if (u.id !== OWNER) return null;
  if (seen.size > 200) seen.clear(); seen.set(t, Date.now() + 60000); return c;
}
async function refreshSession(rt) {
  if (!rt) return null;
  const res = await fetch(SB_URL + '/auth/v1/token?grant_type=refresh_token', { method: 'POST', headers: { apikey: SB_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: rt }) });
  if (!res.ok) return null; const s = await res.json();
  return (await checkToken(s.access_token)) ? s : null;
}
async function session(r) {
  const c = cookies(r);
  if (await checkToken(c[AT])) return { token: c[AT], set: [] };
  const s = await refreshSession(c[RT]); if (!s) return null;
  return { token: s.access_token, set: [cookie(AT, s.access_token, Math.max(60, s.expires_in || 3600)), cookie(RT, s.refresh_token, rtSecs(r))] };
}
function withCookies(res, set) { if (!set || !set.length) return res; const h = new Headers(res.headers); for (const c of set) h.append('Set-Cookie', c); return new Response(res.body, { status: res.status, headers: h }); }
const sameOrigin = (r, u) => r.headers.get('Origin') === u.origin && r.headers.get('Sec-Fetch-Site') !== 'cross-site';
async function signins(env) { await run(env.DB, 'CREATE TABLE IF NOT EXISTS web_signins(id INTEGER PRIMARY KEY AUTOINCREMENT,at TEXT,country TEXT,agent TEXT)'); }
async function authRoutes(r, env, u) {
  if (u.pathname === '/login' && r.method === 'GET') {
    if (await session(r)) return Response.redirect(u.origin + '/', 302);
    return page(LOGIN.replace('SB_URL_PLACEHOLDER', SB_URL).replace('SB_KEY_PLACEHOLDER', SB_KEY),
      "default-src 'none'; script-src 'nonce-NONCE' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com; style-src 'nonce-NONCE' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self' " + SB_URL + "; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'", PRIVATE);
  }
  if (u.pathname === '/auth/session' && r.method === 'POST') {
    if (!sameOrigin(r, u)) return json({ error: 'Request origin could not be verified.' }, 403);
    const f = await body(r); const c = await checkToken(f && f.access_token);
    if (!c || typeof f.refresh_token !== 'string') return json({ error: 'Sign-in was not completed with your authenticator code.' }, 401);
    await signins(env); await run(env.DB, 'INSERT INTO web_signins(at,country,agent) VALUES(?,?,?)', now(), String(r.cf?.country || ''), str(r.headers.get('User-Agent') || '', 160));
    await run(env.DB, 'DELETE FROM web_signins WHERE id NOT IN (SELECT id FROM web_signins ORDER BY id DESC LIMIT 50)');
    return withCookies(json({ ok: true }), [cookie(AT, f.access_token, Math.max(60, c.exp - Math.floor(Date.now() / 1000))), cookie(RT, f.refresh_token, rtSecs(r))]);
  }
  if (u.pathname === '/auth/logout' && r.method === 'POST') {
    if (!sameOrigin(r, u)) return json({ error: 'Request origin could not be verified.' }, 403);
    const all = new URL(r.url).searchParams.get('everywhere') === '1';
    const t = cookies(r)[AT];
    if (t) try { await fetch(SB_URL + '/auth/v1/logout?scope=' + (all ? 'global' : 'local'), { method: 'POST', headers: { apikey: SB_KEY, Authorization: 'Bearer ' + t } }); } catch { }
    seen.delete(t);
    return withCookies(json({ ok: true }), clearCookies());
  }
  return null;
}

/* ---------- Google: read-only. The portal keeps its own encrypted tokens (web_google_accts) so its client secret can differ from traceytech.app's ---------- */
const GSCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/gmail.readonly', 'https://www.googleapis.com/auth/calendar.readonly', 'https://www.googleapis.com/auth/webmasters.readonly', 'https://www.googleapis.com/auth/drive.metadata.readonly'];
const gId = env => String(env.GOOGLE_CLIENT_ID || '').trim();
const gSec = env => String(env.GOOGLE_CLIENT_SECRET || '').trim();
async function gSign(env, msg) { const k = await crypto.subtle.importKey('raw', new TextEncoder().encode('tt-state:' + gSec(env)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); return b64u(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg))); }
async function gKey(env) { return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', new TextEncoder().encode('tt-tokens:' + gSec(env))), 'AES-GCM', false, ['encrypt', 'decrypt']); }
async function enc(env, t) { const iv = crypto.getRandomValues(new Uint8Array(12)); return b64u(iv) + '.' + b64u(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await gKey(env), new TextEncoder().encode(t))); }
async function dec(env, s) { const [a, b] = s.split('.'); return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(a) }, await gKey(env), unb64u(b))); }
async function gTables(env) { await run(env.DB, 'CREATE TABLE IF NOT EXISTS web_google_accts(email TEXT PRIMARY KEY,scopes TEXT,refresh_enc TEXT,updated TEXT,added TEXT)'); }
const gLabel = e => /thinkingaboutpolicing\.org$/i.test(e) ? 'Policing' : /traceytech\.co\.uk$/i.test(e) ? 'TraceyTech' : /@(gmail|googlemail)\.com$/i.test(e) ? 'Personal' : String(e).split('@')[0].slice(0, 12);
async function gAccess(env, email) {
  await gTables(env);
  const row = await one(env.DB, 'SELECT * FROM web_google_accts WHERE email=?', String(email).toLowerCase()); if (!row) return null;
  let rt; try { rt = await dec(env, row.refresh_enc); } catch { return { error: 'saved access could not be read', row }; }
  const tr = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: gId(env), client_secret: gSec(env), refresh_token: rt, grant_type: 'refresh_token' }) });
  const j = await tr.json().catch(() => ({})); if (!tr.ok || !j.access_token) return { error: j.error_description || j.error || 'HTTP ' + tr.status, row };
  return { token: j.access_token, row };
}
async function gj(url, token) {
  const res = await fetch(url, { headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(12000) });
  const j = await res.json().catch(() => ({})); if (!res.ok) throw new Error((j.error && j.error.message) || 'HTTP ' + res.status); return j;
}
async function feedFor(token) {
  const out = { emails: [], events: [], unread: null, errors: {} };
  await Promise.all([
    (async () => {
      try {
        const lab = await gj('https://gmail.googleapis.com/gmail/v1/users/me/labels/INBOX', token); out.unread = lab.messagesUnread ?? null;
        const l = await gj('https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=12&q=' + encodeURIComponent('in:inbox is:unread newer_than:14d -category:promotions -category:social'), token);
        out.emails = (await Promise.all((l.messages || []).map(m => gj('https://gmail.googleapis.com/gmail/v1/users/me/messages/' + m.id + '?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=To&metadataHeaders=List-Unsubscribe', token).then(m => {
          const h = n => ((m.payload && m.payload.headers || []).find(x => x.name.toLowerCase() === n) || {}).value || '';
          return { id: m.id, thread: m.threadId, from: h('from'), to: h('to'), subject: h('subject'), when: Number(m.internalDate) || 0, bulk: !!h('list-unsubscribe') };
        }).catch(() => null)))).filter(Boolean);
      } catch (e) { out.errors.gmail = String(e.message || e).slice(0, 200); }
    })(),
    (async () => {
      try {
        const t = Date.now();
        const j = await gj('https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=150&fields=' + encodeURIComponent('items(id,summary,location,start,end,status)') + '&timeMin=' + encodeURIComponent(new Date(t - 12 * 36e5).toISOString()) + '&timeMax=' + encodeURIComponent(new Date(t + 60 * 864e5).toISOString()), token);
        out.events = (j.items || []).filter(e => e.status !== 'cancelled' && e.start).map(e => ({ id: e.id, title: e.summary || '(no title)', where: e.location || '', start: e.start.dateTime || e.start.date, end: (e.end && (e.end.dateTime || e.end.date)) || null, allDay: !e.start.dateTime }));
      } catch (e) { out.errors.calendar = String(e.message || e).slice(0, 200); }
    })()
  ]);
  return out;
}
async function googleRoutes(r, env, u) {
  const p = u.pathname; if (!(p.startsWith('/connect/google') || p.startsWith('/api/google/'))) return null;
  const configured = !!(gId(env) && gSec(env));
  const redirect = u.origin + '/connect/google/callback';
  if (!configured) return p.startsWith('/api/') ? json({ configured: false, connected: false, accounts: [] }) : new Response('Google keys are not saved on this Worker yet.', { status: 503, headers: PRIVATE });
  if (p === '/connect/google' && r.method === 'GET') {
    const ts = String(Date.now()), n = b64u(crypto.getRandomValues(new Uint8Array(12))); const st = ts + '.' + n + '.' + await gSign(env, ts + '.' + n);
    const q = new URLSearchParams({ client_id: gId(env), redirect_uri: redirect, response_type: 'code', scope: GSCOPES.join(' '), access_type: 'offline', prompt: 'select_account consent', include_granted_scopes: 'false', state: st });
    return new Response(null, { status: 302, headers: { ...PRIVATE, Location: 'https://accounts.google.com/o/oauth2/v2/auth?' + q } });
  }
  if (p === '/connect/google/finish' && r.method === 'GET') {
    const code = u.searchParams.get('code'), st = (u.searchParams.get('state') || '').split('.');
    if (u.searchParams.get('error') || !code || st.length !== 3 || Date.now() - Number(st[0]) > 600000 || st[2] !== await gSign(env, st[0] + '.' + st[1])) return Response.redirect(u.origin + '/?google=failed', 302);
    const tr = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code, client_id: gId(env), client_secret: gSec(env), redirect_uri: redirect, grant_type: 'authorization_code' }) });
    const j = await tr.json().catch(() => ({})); if (!tr.ok || !j.refresh_token) return Response.redirect(u.origin + '/?google=failed', 302);
    let email = ''; try { email = claims(j.id_token).email || ''; } catch { }
    await gTables(env);
    await run(env.DB, 'INSERT INTO web_google_accts(email,scopes,refresh_enc,updated,added) VALUES(?,?,?,?,?) ON CONFLICT(email) DO UPDATE SET scopes=excluded.scopes,refresh_enc=excluded.refresh_enc,updated=excluded.updated', (email || 'account').toLowerCase(), j.scope || '', await enc(env, j.refresh_token), now(), now());
    return Response.redirect(u.origin + '/?google=connected', 302);
  }
  if (p === '/api/google/feed' && r.method === 'GET') {
    await gTables(env); const rows = await all(env.DB, 'SELECT email FROM web_google_accts ORDER BY added');
    const accounts = await Promise.all(rows.map(async rw => {
      const a = await gAccess(env, rw.email); const label = gLabel(rw.email);
      if (!a || a.error) return { email: rw.email, label, error: 'Google refused the saved access (' + ((a && a.error) || 'unknown') + '). Connect again.' };
      return { email: rw.email, label, ...(await feedFor(a.token)) };
    }));
    return json({ configured: true, connected: rows.length > 0, accounts });
  }
  if (p === '/api/google/disconnect' && r.method === 'POST') {
    if (!sameOrigin(r, u)) return json({ error: 'Request origin could not be verified.' }, 403);
    const b = await body(r); const em = str(b.email, 200).toLowerCase(); await gTables(env);
    const row = await one(env.DB, 'SELECT refresh_enc FROM web_google_accts WHERE email=?', em);
    if (row) { try { await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: await dec(env, row.refresh_enc) }) }); } catch { } }
    await run(env.DB, 'DELETE FROM web_google_accts WHERE email=?', em); return json({ ok: true });
  }
  return null;
}

/* ---------- live checks: domains (RDAP), email DNS (SPF/DMARC), Companies House ---------- */
async function cached(env, kind, maxAgeH, fresh, make) {
  const row = await one(env.DB, 'SELECT content,updated FROM tt_reports WHERE kind=?', kind);
  if (row && !fresh && Date.now() - new Date(row.updated) < maxAgeH * 36e5) return { ...JSON.parse(row.content), updated: row.updated };
  const content = await make();
  await run(env.DB, "INSERT INTO tt_reports(kind,content,updated,status) VALUES(?,?,?,'ok') ON CONFLICT(kind) DO UPDATE SET content=excluded.content,updated=excluded.updated,status=excluded.status", kind, JSON.stringify(content), now());
  return { ...content, updated: now() };
}
async function zones(env) {
  const rep = await one(env.DB, "SELECT content FROM tt_reports WHERE kind='connections'");
  let z = []; try { z = (JSON.parse(rep.content).sources || []).find(s => s.name === 'Cloudflare')?.data?.zones || []; } catch { }
  const names = new Set(z.map(x => x.name)); BRANDS.forEach(b => b.domains.forEach(d => names.add(d)));
  return [...names].sort();
}
async function rdap(domain) {
  try {
    const res = await fetch('https://rdap.org/domain/' + domain, { headers: { Accept: 'application/rdap+json' }, redirect: 'follow', signal: AbortSignal.timeout(9000) });
    if (!res.ok) { await res.body?.cancel(); return { domain, ok: false, error: 'HTTP ' + res.status }; }
    const j = await res.json(); const ev = n => (j.events || []).find(e => e.eventAction === n)?.eventDate || null;
    const reg = (j.entities || []).find(e => (e.roles || []).includes('registrar'));
    const regName = reg?.vcardArray?.[1]?.find(v => v[0] === 'fn')?.[3] || reg?.handle || '';
    return { domain, ok: true, expires: ev('expiration'), registered: ev('registration'), registrar: String(regName).slice(0, 80) };
  } catch { return { domain, ok: false, error: 'No answer' }; }
}
async function txt(name) {
  const res = await fetch('https://cloudflare-dns.com/dns-query?type=TXT&name=' + encodeURIComponent(name), { headers: { Accept: 'application/dns-json' }, signal: AbortSignal.timeout(6000) });
  const j = await res.json(); return (j.Answer || []).map(a => String(a.data || '').replace(/^"|"$/g, '').replace(/"\s*"/g, ''));
}
async function mailHealth(domain) {
  try {
    const [apex, dm] = await Promise.all([txt(domain), txt('_dmarc.' + domain)]);
    const spf = apex.find(t => /^v=spf1/i.test(t)) || null, dmarc = dm.find(t => /^v=DMARC1/i.test(t)) || null;
    const policy = dmarc ? ((dmarc.match(/;\s*p=(\w+)/i) || [])[1] || 'none').toLowerCase() : null;
    return { domain, spf: !!spf, spfAll: spf ? ((spf.match(/([~\-?+])all/) || [])[1] || '') : '', dmarc: !!dmarc, policy };
  } catch { return { domain, error: 'DNS lookup failed' }; }
}
async function companiesHouse(env) {
  if (!env.COMPANIES_HOUSE_KEY || !env.COMPANY_NUMBER) return { configured: false };
  const res = await fetch('https://api.company-information.service.gov.uk/company/' + encodeURIComponent(env.COMPANY_NUMBER), { headers: { Authorization: 'Basic ' + btoa(env.COMPANIES_HOUSE_KEY + ':') }, signal: AbortSignal.timeout(9000) });
  if (!res.ok) return { configured: true, error: 'HTTP ' + res.status };
  const c = await res.json();
  return { configured: true, name: c.company_name, number: c.company_number, status: c.company_status, accountsDue: c.accounts?.next_due || null, accountsOverdue: !!c.accounts?.overdue, confirmationDue: c.confirmation_statement?.next_due || null, confirmationOverdue: !!c.confirmation_statement?.overdue, office: c.registered_office_address ? [c.registered_office_address.address_line_1, c.registered_office_address.locality, c.registered_office_address.postal_code].filter(Boolean).join(', ') : '' };
}

/* ---------- portal data ---------- */
async function portalTables(env) {
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS web_enquiries(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT,email TEXT,org TEXT,topic TEXT,message TEXT,ip_hash TEXT,state TEXT DEFAULT \'new\',created TEXT)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS web_ideas(id INTEGER PRIMARY KEY AUTOINCREMENT,text TEXT NOT NULL,grp TEXT,created TEXT)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS web_renewals(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,due TEXT,grp TEXT,cost TEXT,note TEXT,created TEXT)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS tasks (id INTEGER PRIMARY KEY,title TEXT,priority TEXT,grp TEXT,detail TEXT,done INTEGER DEFAULT 0)'),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS todos(id INTEGER PRIMARY KEY AUTOINCREMENT,text TEXT NOT NULL,cat TEXT,place TEXT,ctx TEXT,due TEXT,state TEXT DEFAULT 'open',created TEXT,updated TEXT)"),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS tt_observations (id INTEGER PRIMARY KEY AUTOINCREMENT, subject TEXT NOT NULL, metric TEXT NOT NULL, value REAL NOT NULL, observed TEXT NOT NULL)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS tt_reports (kind TEXT PRIMARY KEY, content TEXT NOT NULL, updated TEXT NOT NULL, status TEXT NOT NULL)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS assets (id TEXT PRIMARY KEY,kind TEXT,name TEXT,account TEXT,status TEXT,url TEXT,grp TEXT,owner TEXT,payer TEXT)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS todo_lists(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,color TEXT,sort INTEGER DEFAULT 0,cat TEXT,created TEXT,kind TEXT,columns TEXT,purpose TEXT)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS todo_list_items(todo_id INTEGER PRIMARY KEY,list_id INTEGER NOT NULL,fields TEXT,filed_by TEXT)'),
    /* apps, accounts (where to sign in and with which login; never passwords) and mailboxes */
    env.DB.prepare('CREATE TABLE IF NOT EXISTS web_projects(id TEXT PRIMARY KEY,name TEXT NOT NULL,email TEXT,domains TEXT,color TEXT,sort INTEGER DEFAULT 0,hidden INTEGER DEFAULT 0)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS web_log(id INTEGER PRIMARY KEY AUTOINCREMENT,at TEXT NOT NULL,text TEXT NOT NULL,cat TEXT,created TEXT)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS web_plans(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT NOT NULL,start TEXT NOT NULL,end TEXT,note TEXT,created TEXT)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS web_hidden(kind TEXT NOT NULL,key TEXT NOT NULL,PRIMARY KEY(kind,key))'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS web_links(id INTEGER PRIMARY KEY AUTOINCREMENT,kind TEXT NOT NULL,name TEXT NOT NULL,url TEXT,login TEXT,grp TEXT,note TEXT,sort INTEGER DEFAULT 0,created TEXT)')
  ]);
}
const PCOLORS = ['#dee2e6', '#748ffc', '#3bc9db', '#ff922b', '#b197fc', '#f06595', '#94d82d', '#fcc419', '#e599f7', '#63e6be', '#ffa8a8', '#a5d8ff'];
/* projects live in D1 so they can be added and removed; the first run copies the starting list in */
async function projects(env, all = false) {
  let rows = await all_(env.DB, 'SELECT id,name,email,domains,color,hidden FROM web_projects ORDER BY sort,name');
  if (!rows.length) {
    await env.DB.batch(BRANDS.map((b, i) => env.DB.prepare('INSERT OR IGNORE INTO web_projects(id,name,email,domains,color,sort,hidden) VALUES(?,?,?,?,?,?,0)').bind(b.id, b.name, b.email, JSON.stringify(b.domains), PCOLORS[i % PCOLORS.length], i)));
    rows = await all_(env.DB, 'SELECT id,name,email,domains,color,hidden FROM web_projects ORDER BY sort,name');
  }
  return rows.filter(p => all || !p.hidden).map(p => ({ id: p.id, name: p.name, email: p.email || '', color: p.color || '#c0c4c8', hidden: !!p.hidden, domains: (() => { try { return JSON.parse(p.domains || '[]'); } catch { return []; } })() }));
}
const domainList = v => [...new Set(String(v || '').toLowerCase().split(/[\s,]+/).map(d => d.replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '')).filter(d => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)))].slice(0, 20);
async function hub(env) {
  await portalTables(env); await gTables(env); await signins(env);
  const since = new Date(Date.now() - 864e5).toISOString();
  const [assets, tasks, todos, lists, ideas, renewals, enquiries, obs, rep, gaccts, logins, goat, links, voice, brands, log, plans, hidden, doneTodos] = await Promise.all([
    all(env.DB, 'SELECT kind,name,status,url,grp FROM assets ORDER BY grp,kind,name'),
    all(env.DB, "SELECT id,title,priority,grp,detail,done FROM tasks ORDER BY done,CASE priority WHEN 'High' THEN 1 WHEN 'Medium' THEN 2 ELSE 3 END,id"),
    all(env.DB, "SELECT t.id,t.text,t.cat,t.due,t.state,t.created,i.list_id AS list FROM todos t LEFT JOIN todo_list_items i ON i.todo_id=t.id WHERE t.state='open' OR (t.state='done' AND t.updated>?) ORDER BY t.state DESC, COALESCE(NULLIF(t.due,''),'9999'), t.id DESC LIMIT 400", since),
    all(env.DB, 'SELECT id,name,color,cat,purpose FROM todo_lists ORDER BY sort,id').catch(() => []),
    all(env.DB, 'SELECT id,text,grp,created FROM web_ideas ORDER BY id DESC LIMIT 200'),
    all(env.DB, "SELECT id,name,due,grp,cost,note FROM web_renewals ORDER BY COALESCE(NULLIF(due,''),'9999')"),
    all(env.DB, "SELECT id,name,email,org,topic,message,state,created FROM web_enquiries ORDER BY id DESC LIMIT 30"),
    all(env.DB, "SELECT subject,metric,value,observed FROM tt_observations WHERE observed>? ORDER BY observed", since),
    one(env.DB, "SELECT content,updated FROM tt_reports WHERE kind='connections'"),
    all(env.DB, 'SELECT email,updated FROM web_google_accts ORDER BY added'),
    all(env.DB, 'SELECT at,country FROM web_signins ORDER BY id DESC LIMIT 5'),
    all(env.DB, 'SELECT code FROM goat_sites ORDER BY code').catch(() => []),
    all(env.DB, 'SELECT id,kind,name,url,login,grp,note FROM web_links ORDER BY kind,sort,name COLLATE NOCASE'),
    all(env.DB, "SELECT id,title,summary,target,intent,state,created FROM voice_notes ORDER BY id DESC LIMIT 100").catch(() => []),
    projects(env),
    all(env.DB, 'SELECT id,at,text,cat FROM web_log ORDER BY at DESC,id DESC LIMIT 500'),
    all(env.DB, 'SELECT id,title,start,end,note FROM web_plans ORDER BY start'),
    all(env.DB, 'SELECT kind,key FROM web_hidden'),
    all(env.DB, "SELECT id,text,updated FROM todos WHERE state='done' ORDER BY updated DESC LIMIT 150")
  ]);
  const up = {};
  for (const o of obs) {
    const s = up[o.subject] ||= { subject: o.subject, checks: 0, ok: 0, last: null, lastMs: null, lastStatus: null };
    if (o.metric === 'http_status') { s.checks++; if (o.value >= 200 && o.value < 400) s.ok++; s.last = o.observed; s.lastStatus = o.value; }
    if (o.metric === 'response_ms') s.lastMs = o.value;
  }
  let connections = null; try { connections = { ...JSON.parse(rep.content), updated: rep.updated }; } catch { }
  return {
    brands, log, plans, hidden, doneTodos, assets, tasks, todos, lists, ideas, renewals, enquiries, uptime: Object.values(up), connections,
    google: { configured: !!(gId(env) && gSec(env)), accounts: gaccts.map(a => ({ email: a.email, label: gLabel(a.email), updated: a.updated })) },
    secrets: { github: !!env.GITHUB_TOKEN, cloudflare: !!env.CLOUDFLARE_API_TOKEN, supabase: !!env.SUPABASE_ACCESS_TOKEN, companiesHouse: !!(env.COMPANIES_HOUSE_KEY && env.COMPANY_NUMBER), stripe: !!env.STRIPE_READ_KEY },
    goat: goat.map(g => g.code), logins, links, voice, at: now()
  };
}
async function portalApi(r, env, u) {
  const p = u.pathname;
  if (r.method === 'POST' && !sameOrigin(r, u)) return json({ error: 'Request origin could not be verified.' }, 403);
  if (p === '/api/hub' && r.method === 'GET') return json(await hub(env));
  if (p === '/api/checks/domains' && r.method === 'GET') {
    const fresh = u.searchParams.get('fresh') === '1';
    return json(await cached(env, 'web_domains', 24, fresh, async () => { const list = (await zones(env)).slice(0, 40); return { domains: await Promise.all(list.map(rdap)) }; }));
  }
  if (p === '/api/checks/mail' && r.method === 'GET') {
    const fresh = u.searchParams.get('fresh') === '1';
    return json(await cached(env, 'web_mail', 24, fresh, async () => {
      const list = [...new Set(BRANDS.filter(b => b.email).map(b => b.email.split('@')[1]))];
      return { domains: await Promise.all(list.map(mailHealth)) };
    }));
  }
  if (p === '/api/checks/company' && r.method === 'GET') return json(await cached(env, 'web_company', 12, u.searchParams.get('fresh') === '1', () => companiesHouse(env)));
  if (p === '/api/stripe' && r.method === 'GET') {
    if (!env.STRIPE_READ_KEY) return json({ configured: false });
    return json(await cached(env, 'web_stripe', 1, u.searchParams.get('fresh') === '1', async () => {
      const H = { Authorization: 'Bearer ' + env.STRIPE_READ_KEY };
      const [bal, ch] = await Promise.all([fetch('https://api.stripe.com/v1/balance', { headers: H }).then(x => x.json()), fetch('https://api.stripe.com/v1/charges?limit=20', { headers: H }).then(x => x.json())]);
      return { configured: true, available: (bal.available || []).map(b => ({ amount: b.amount, currency: b.currency })), pending: (bal.pending || []).map(b => ({ amount: b.amount, currency: b.currency })), charges: (ch.data || []).map(c => ({ amount: c.amount, currency: c.currency, status: c.status, paid: c.paid, refunded: c.refunded, created: c.created, desc: str(c.description || '', 80) })) };
    }));
  }
  if (r.method !== 'POST') return json({ error: 'Not found' }, 404);
  const b = await body(r); await portalTables(env);
  const P = await projects(env, true), isProject = g => P.some(x => x.id === g);
  if (p === '/api/task') {
    if (b.title) { const t = str(b.title, 200); const pr = ['High', 'Medium', 'Low'].includes(b.priority) ? b.priority : 'Medium'; const g = isProject(b.grp) ? b.grp : ''; const m = await one(env.DB, 'SELECT COALESCE(MAX(id),0)+1 AS n FROM tasks'); await run(env.DB, 'INSERT INTO tasks(id,title,priority,grp,detail,done) VALUES(?,?,?,?,?,0)', m.n, t, pr, g, str(b.detail || '', 700)); }
    else if (Number.isInteger(b.id) && b.remove) await run(env.DB, 'DELETE FROM tasks WHERE id=?', b.id);
    else if (Number.isInteger(b.id)) await run(env.DB, 'UPDATE tasks SET done=? WHERE id=?', b.done ? 1 : 0, b.id);
    else return json({ error: 'Bad request' }, 400);
    return json({ ok: true });
  }
  if (p === '/api/todo') {
    if (b.text) {
      const list = Number.isInteger(b.list) ? await one(env.DB, 'SELECT id,cat FROM todo_lists WHERE id=?', b.list) : null;
      const res = await run(env.DB, "INSERT INTO todos(text,cat,due,state,created,updated) VALUES(?,?,?,'open',?,?)", str(b.text, 300), str((list && list.cat) || b.cat || 'general', 40), str(b.due || '', 20), now(), now());
      if (list) await run(env.DB, "INSERT OR REPLACE INTO todo_list_items(todo_id,list_id,fields,filed_by) VALUES(?,?,'{}','portal')", res.meta.last_row_id, list.id);
    }
    else if (Number.isInteger(b.id) && ['open', 'done', 'ignored'].includes(b.state)) await run(env.DB, 'UPDATE todos SET state=?,updated=? WHERE id=?', b.state, now(), b.id);
    else return json({ error: 'Bad request' }, 400);
    return json({ ok: true });
  }
  if (p === '/api/list') {
    if (b.name) { const c = /^#[0-9a-f]{6}$/i.test(b.color || '') ? b.color : '#c0c4c8'; const m = await one(env.DB, 'SELECT COALESCE(MAX(sort),0)+1 AS n FROM todo_lists'); await run(env.DB, "INSERT INTO todo_lists(name,color,sort,cat,created,kind,columns,purpose) VALUES(?,?,?,NULL,?,'checklist','[]','')", str(b.name, 40), c, m.n, now()); }
    else if (Number.isInteger(b.id) && b.remove) {
      const n = await one(env.DB, "SELECT COUNT(*) AS c FROM todo_list_items i JOIN todos t ON t.id=i.todo_id WHERE i.list_id=? AND t.state='open'", b.id);
      if (n.c) return json({ error: 'Tick off or remove the items on this list first.' }, 400);
      await run(env.DB, 'DELETE FROM todo_lists WHERE id=?', b.id);
    } else return json({ error: 'Bad request' }, 400);
    return json({ ok: true });
  }
  if (p === '/api/link') {
    const url = str(b.url || '', 400);
    if (url && !/^https?:\/\/[^\s]+$/i.test(url)) return json({ error: 'Links must start with https://' }, 400);
    const grp = isProject(b.grp) ? b.grp : '';
    if (Number.isInteger(b.id) && b.remove) await run(env.DB, 'DELETE FROM web_links WHERE id=?', b.id);
    else if (!str(b.name, 80)) return json({ error: 'Add a name.' }, 400);
    else if (Number.isInteger(b.id)) await run(env.DB, 'UPDATE web_links SET name=?,url=?,login=?,grp=?,note=? WHERE id=?', str(b.name, 80), url, str(b.login || '', 120), grp, str(b.note || '', 300), b.id);
    else if (['app', 'account', 'mailbox'].includes(b.kind)) await run(env.DB, 'INSERT INTO web_links(kind,name,url,login,grp,note,sort,created) VALUES(?,?,?,?,?,?,0,?)', b.kind, str(b.name, 80), url, str(b.login || '', 120), grp, str(b.note || '', 300), now());
    else return json({ error: 'Bad request' }, 400);
    return json({ ok: true });
  }
  if (p === '/api/project') {
    const fields = () => [str(b.name, 60), str(b.email || '', 120), JSON.stringify(domainList(b.domains)), /^#[0-9a-f]{6}$/i.test(b.color || '') ? b.color : PCOLORS[P.length % PCOLORS.length]];
    if (typeof b.id === 'string' && b.remove) await run(env.DB, 'UPDATE web_projects SET hidden=1 WHERE id=?', b.id);
    else if (!str(b.name, 60)) return json({ error: 'Add a name.' }, 400);
    else if (typeof b.id === 'string' && isProject(b.id)) { const [n, e, d, c] = fields(); await run(env.DB, 'UPDATE web_projects SET name=?,email=?,domains=?,color=?,hidden=0 WHERE id=?', n, e, d, c, b.id); }
    else {
      const [n, e, d, c] = fields(); let id = n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'project';
      while (P.some(x => x.id === id)) id += '-2';
      const m = await one(env.DB, 'SELECT COALESCE(MAX(sort),0)+1 AS n FROM web_projects');
      await run(env.DB, 'INSERT INTO web_projects(id,name,email,domains,color,sort,hidden) VALUES(?,?,?,?,?,?,0)', id, n, e, d, c, m.n);
    }
    return json({ ok: true });
  }
  if (p === '/api/log') {
    const at = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(b.at || '') ? b.at : now().slice(0, 16);
    if (b.text) await run(env.DB, 'INSERT INTO web_log(at,text,cat,created) VALUES(?,?,?,?)', at, str(b.text, 2000), str(b.cat || '', 30), now());
    else if (Number.isInteger(b.id) && b.remove) await run(env.DB, 'DELETE FROM web_log WHERE id=?', b.id);
    else return json({ error: 'Bad request' }, 400);
    return json({ ok: true });
  }
  if (p === '/api/voice-note') {
    if (Number.isInteger(b.id) && b.remove) { await run(env.DB, 'DELETE FROM voice_notes WHERE id=?', b.id); return json({ ok: true }); }
    return json({ error: 'Bad request' }, 400);
  }
  if (p === '/api/plan') {
    if (b.title) { if (!/^\d{4}-\d{2}-\d{2}$/.test(b.start || '') || (b.end && !/^\d{4}-\d{2}-\d{2}$/.test(b.end))) return json({ error: 'Add a start date.' }, 400); await run(env.DB, 'INSERT INTO web_plans(title,start,end,note,created) VALUES(?,?,?,?,?)', str(b.title, 120), b.start, b.end || '', str(b.note || '', 300), now()); }
    else if (Number.isInteger(b.id) && b.remove) await run(env.DB, 'DELETE FROM web_plans WHERE id=?', b.id);
    else return json({ error: 'Bad request' }, 400);
    return json({ ok: true });
  }
  if (p === '/api/hide') {
    if (!['website'].includes(b.kind) || !str(b.key, 200)) return json({ error: 'Bad request' }, 400);
    if (b.show) await run(env.DB, 'DELETE FROM web_hidden WHERE kind=? AND key=?', b.kind, str(b.key, 200));
    else await run(env.DB, 'INSERT OR IGNORE INTO web_hidden(kind,key) VALUES(?,?)', b.kind, str(b.key, 200));
    return json({ ok: true });
  }
  if (p === '/api/idea') {
    if (b.text) await run(env.DB, 'INSERT INTO web_ideas(text,grp,created) VALUES(?,?,?)', str(b.text, 1000), str(b.grp || '', 20), now());
    else if (Number.isInteger(b.id) && b.remove) await run(env.DB, 'DELETE FROM web_ideas WHERE id=?', b.id);
    else return json({ error: 'Bad request' }, 400);
    return json({ ok: true });
  }
  if (p === '/api/renewal') {
    if (b.name) { if (b.due && !/^\d{4}-\d{2}-\d{2}$/.test(b.due)) return json({ error: 'Use a date like 2027-03-31' }, 400); await run(env.DB, 'INSERT INTO web_renewals(name,due,grp,cost,note,created) VALUES(?,?,?,?,?,?)', str(b.name, 120), str(b.due || '', 10), str(b.grp || '', 20), str(b.cost || '', 30), str(b.note || '', 300), now()); }
    else if (Number.isInteger(b.id) && b.remove) await run(env.DB, 'DELETE FROM web_renewals WHERE id=?', b.id);
    else return json({ error: 'Bad request' }, 400);
    return json({ ok: true });
  }
  if (p === '/api/enquiry') {
    if (Number.isInteger(b.id) && ['new', 'replied', 'archived'].includes(b.state)) { await run(env.DB, 'UPDATE web_enquiries SET state=? WHERE id=?', b.state, b.id); return json({ ok: true }); }
    if (Number.isInteger(b.id) && b.remove) { await run(env.DB, 'DELETE FROM web_enquiries WHERE id=?', b.id); return json({ ok: true }); }
    return json({ error: 'Bad request' }, 400);
  }
  return json({ error: 'Not found' }, 404);
}

/* ---------- public contact form: stored for the portal Inbox, never emailed on ---------- */
async function contact(r, env) {
  const b = await body(r);
  if (b.website) return json({ ok: true }, 200, BASE); // honeypot
  const name = str(b.name, 120), email = str(b.email, 200), message = str(b.message, 4000);
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || message.length < 10) return json({ error: 'Please add your name, a valid email and a short message.' }, 400, BASE);
  await portalTables(env);
  const ip = r.headers.get('CF-Connecting-IP') || '';
  const day = new Date().toISOString().slice(0, 10);
  const h = b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('tt-contact:' + day + ':' + ip))).slice(0, 24);
  const recent = await one(env.DB, "SELECT COUNT(*) AS c FROM web_enquiries WHERE ip_hash=? AND created>?", h, new Date(Date.now() - 36e5).toISOString());
  if (recent && recent.c >= 3) return json({ error: 'Thank you, we already have your messages. Please wait a while before sending more.' }, 429, BASE);
  await run(env.DB, 'INSERT INTO web_enquiries(name,email,org,topic,message,ip_hash,state,created) VALUES(?,?,?,?,?,?,?,?)', name, email, str(b.org, 160), str(b.topic, 60), message, h, 'new', now());
  return json({ ok: true }, 200, BASE);
}

/* ---------- scheduled: uptime for sites the cockpit does not watch, tidy old data ---------- */
async function monitor(env) {
  await portalTables(env);
  await Promise.all(OWN_SITES.map(async subject => {
    let status = 0; const start = Date.now();
    try { const r = await fetch('https://' + subject, { redirect: 'manual', signal: AbortSignal.timeout(10000) }); status = r.status; await r.body?.cancel(); } catch { }
    await run(env.DB, 'INSERT INTO tt_observations(subject,metric,value,observed) VALUES(?,?,?,?),(?,?,?,?)', subject, 'http_status', status, now(), subject, 'response_ms', Date.now() - start, now());
  }));
  await run(env.DB, "UPDATE web_enquiries SET ip_hash=NULL WHERE created < ?", new Date(Date.now() - 864e5).toISOString());
}

const SITE_CSP = "default-src 'none'; script-src 'nonce-NONCE' https://cdnjs.cloudflare.com; style-src 'nonce-NONCE' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";
const PORTAL_CSP = "default-src 'none'; script-src 'nonce-NONCE' https://cdnjs.cloudflare.com; style-src 'nonce-NONCE' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";

async function publicSite(r, env, u) {
  if (u.hostname === 'traceytech.co.uk') return Response.redirect('https://www.traceytech.co.uk' + u.pathname + u.search, 301);
  if (u.pathname === '/api/contact' && r.method === 'POST') return contact(r, env);
  if (r.method !== 'GET' && r.method !== 'HEAD') return new Response('Not allowed', { status: 405, headers: BASE });
  const cache = { ...BASE, 'Cache-Control': 'public, max-age=300' };
  if (u.pathname === '/' || u.pathname === '/index.html') return page(SITE, SITE_CSP, cache);
  if (u.pathname === '/privacy') return page(PRIVACY, SITE_CSP, cache);
  if (u.pathname === '/robots.txt') return new Response('User-agent: *\nAllow: /\nSitemap: https://www.traceytech.co.uk/sitemap.xml\n', { headers: { ...cache, 'Content-Type': 'text/plain' } });
  if (u.pathname === '/sitemap.xml') return new Response('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://www.traceytech.co.uk/</loc></url><url><loc>https://www.traceytech.co.uk/privacy</loc></url></urlset>', { headers: { ...cache, 'Content-Type': 'application/xml' } });
  if (u.pathname === '/.well-known/security.txt') return new Response('Contact: mailto:admin@traceytech.co.uk\nExpires: 2027-11-29T00:00:00Z\nPreferred-Languages: en\nCanonical: https://www.traceytech.co.uk/.well-known/security.txt\n', { headers: { ...cache, 'Content-Type': 'text/plain' } });
  return new Response('Not found', { status: 404, headers: BASE });
}

async function portal(r, env, u) {
  if (u.pathname === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n', { headers: { ...PRIVATE, 'Content-Type': 'text/plain' } });
  /* Google returns here before the session cookie is guaranteed to travel, so hop once on our own site */
  if (u.pathname === '/connect/google/callback' && r.method === 'GET') return new Response(null, { status: 302, headers: { ...PRIVATE, Location: '/connect/google/finish' + u.search } });
  const ar = await authRoutes(r, env, u); if (ar) return ar;
  const s = await session(r);
  if (!s) {
    if (r.method === 'GET' && !u.pathname.startsWith('/api/')) return new Response(null, { status: 302, headers: { ...PRIVATE, Location: '/login', 'Set-Cookie': clearCookies()[0] } });
    return json({ error: 'Your session has ended. Sign in again.' }, 401);
  }
  let res = await googleRoutes(r, env, u);
  if (!res && u.pathname.startsWith('/api/')) res = await portalApi(r, env, u);
  if (!res && r.method === 'GET' && u.pathname === '/') res = page(PORTAL, PORTAL_CSP, PRIVATE);
  if (!res) res = json({ error: 'Not found' }, 404);
  return withCookies(res, s.set);
}

export default {
  async fetch(r, env) {
    const u = new URL(r.url);
    try {
      /* the preview copy on workers.dev serves the portal too, so it can be checked before the domain is attached */
      if (u.hostname.startsWith('portal.') || u.hostname.startsWith('traceytech-portal-preview.')) return await portal(r, env, u);
      return await publicSite(r, env, u);
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.message }, err.status);
      console.error('traceytech-web failed', String(err && err.stack || err));
      return json({ error: 'Something went wrong. Please try again.' }, 503);
    }
  },
  async scheduled(event, env, ctx) { if (env.PREVIEW) return; ctx.waitUntil(monitor(env).catch(e => console.error('monitor failed', String(e)))); }
};
