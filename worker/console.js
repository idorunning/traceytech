/* ---- Master console: every site Nathan runs, in one place. Read-only. ----
   Live at portal.traceytech.co.uk/console (Worker `traceytech-web`), behind the portal sign-in. It also runs on the
   cockpit Worker (traceytech.app/console), which is being archived. Both Workers share the D1 database.
   Wire it in the fetch handler AFTER the session check, before the generic /api/ handler:
     portal:  let res = await googleRoutes(r, env, u); if (!res) res = await consoleRoutes(r, env, u);
     cockpit: {const mc=await consoleRoutes(r,env,u);if(mc)return mc;}
   `npm run build` writes dist/console-module.js: this file plus MC_PAGE (app/console.html), ready to paste.

   Secrets it reads (each panel says plainly when its secret is missing; nothing is invented):
     CLOUDFLARE_API_TOKEN  zones, Worker deploys, traffic (Analytics Read), D1 table counts (D1 Read)
     GITHUB_TOKEN          last commit, open pull requests, latest CI run
     SUPABASE_ACCESS_TOKEN project health and table row counts (read-only SQL route)
     NETLIFY_API_TOKEN     optional: Netlify deploys and form submission counts
     GOOGLE_CLIENT_ID/SECRET  decrypt saved GoatCounter tokens and Google accounts for Search Console
   No personal data leaves the Worker: enquiry and form counts only, never names, emails or messages. */

const MC_SITES=[
  {id:'tap',name:'Thinking About Policing',domain:'thinkingaboutpolicing.org',zone:'thinkingaboutpolicing.org',host:'Netlify',netlify:'1f96067c-e48f-487d-ada2-64135716211e',supabase:'gegesgpozqzuypjowwsm',repo:'idorunning/thinkingaboutpolicing',goat:['thinkingaboutpolicing'],gsc:'thinkingaboutpolicing.org',admin:'https://thinkingaboutpolicing.org/dashboard'},
  {id:'traceytech',name:'TraceyTech',domain:'www.traceytech.co.uk',zone:'traceytech.co.uk',host:'Cloudflare Worker',workers:['traceytech-web','traceytech-cockpit'],supabase:'ddsxbwassbwpfqwmycao',repo:'idorunning/traceytech',goat:['traceytech'],gsc:'traceytech.co.uk',enquiries:'web_enquiries',admin:'https://portal.traceytech.co.uk'},
  {id:'aibs',name:'AI Broker Solutions',domain:'aibrokersolutions.co.uk',zone:'aibrokersolutions.co.uk',host:'Netlify',netlify:'e690bafa-de1b-470c-920d-f505eaa7fda7',repo:'idorunning/aibrokersolutions-site',goat:['aibrokersolutions','aibs'],gsc:'aibrokersolutions.co.uk'},
  {id:'super',name:'Super Sites',domain:'www.super-sites.co.uk',zone:'super-sites.co.uk',host:'Cloudflare Worker',workers:['super-sites'],repo:'idorunning/supersites',goat:['supersites','super-sites'],gsc:'super-sites.co.uk',admin:'https://www.super-sites.co.uk/admin/'},
  {id:'hayling',name:'Hayling Legends',domain:'haylinglegends.co.uk',zone:'haylinglegends.co.uk',host:'Cloudflare Worker',workers:['hayling-legends'],d1Worker:'hayling-legends',repo:'idorunning/Haylinglegends',goat:['haylinglegends'],gsc:'haylinglegends.co.uk'},
  {id:'idebp',name:'ID-EBP directory',domain:'id-ebp.org',zone:'id-ebp.org',host:'Cloudflare Worker',workers:['idebp-preview'],supabase:'hvwmystbqlocjixvwgfl',repo:'idorunning/international_ebp-directory',goat:['id-ebp','idebp'],gsc:'id-ebp.org'},
  {id:'mortgage',name:'Mortgage Oasis',domain:'mortgage-oasis.com',zone:'mortgage-oasis.com',host:'Cloudflare Worker',workers:['mortgage-oasis-site','mortgage-oasis-enquiries','mortgage-oasis-quick-enquiry'],repo:'idorunning/mortgageoasiswebsite',goat:['mortgage-oasis','mortgageoasis'],gsc:'mortgage-oasis.com',note:'Enquiries are emailed and not stored, so there is no enquiry count.'},
  {id:'sebp',name:'SEBP conference',domain:'sebp-conference.app',zone:'sebp-conference.app',host:'Cloudflare Worker',workers:['sebp-conference'],supabase:'uvmbuliqjjeinnkfefbi',goat:['sebp-conference','sebp'],gsc:'sebp-conference.app'},
  {id:'somerton',name:'Somerton Man code',domain:'somertonmancode.com',zone:'somertonmancode.com',host:'Netlify',netlify:'a6e9d798-5ae0-4384-9076-ab2e20b046a2',repo:'idorunning/Somerton-man',goat:['somertonman','somertonmancode'],gsc:'somertonmancode.com'}
];

const mcBase={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'same-origin','X-Robots-Tag':'noindex, nofollow'};
const mcJson=(d,status=200)=>new Response(JSON.stringify(d),{status,headers:{...mcBase,'Content-Type':'application/json'}});
const mcNow=()=>new Date().toISOString();
const mcDay=(offset=0)=>new Date(Date.now()+offset*864e5).toISOString().slice(0,10);
const mcClip=(s,n=160)=>String(s??'').replace(/\s+/g,' ').trim().slice(0,n);
const mcMissing=secret=>({ok:null,reason:`Not connected: add the ${secret} secret to this Worker.`});
const mcFail=(err)=>({ok:false,reason:mcClip(err&&err.message||err,160)||'Request failed'});

async function mcFetch(url,opt={},ms=10000){
  const c=new AbortController();const t=setTimeout(()=>c.abort(),ms);
  try{const res=await fetch(url,{...opt,signal:c.signal});const text=await res.text();let body=null;try{body=JSON.parse(text);}catch{body=text;}
    if(!res.ok){const m=body&&typeof body==='object'?(body.message||(body.error&&(body.error.message||body.error))||(body.errors&&body.errors[0]&&body.errors[0].message)):'';throw Error(('HTTP '+res.status+(m?': '+m:'')).slice(0,160));}
    return body;}
  catch(e){if(e&&e.name==='AbortError')throw Error('No answer within '+Math.round(ms/1000)+' seconds');throw e;}
  finally{clearTimeout(t);}
}

/* Tokens saved by the cockpit are AES-GCM encrypted with a key derived from the Google client secret (same scheme as google.js). */
const mcUn=x=>Uint8Array.from(atob(x.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
async function mcDec(env,s){const [a,b]=String(s).split('.');const k=await crypto.subtle.importKey('raw',await crypto.subtle.digest('SHA-256',new TextEncoder().encode('tt-tokens:'+env.GOOGLE_CLIENT_SECRET)),'AES-GCM',false,['decrypt']);
  return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:mcUn(a)},k,mcUn(b)));}

async function mcRows(env,sql,...p){try{return (await env.DB.prepare(sql).bind(...p).all()).results||[];}catch{return null;}}
async function mcCacheTable(env){await env.DB.prepare('CREATE TABLE IF NOT EXISTS mc_cache(k TEXT PRIMARY KEY,v TEXT,at INTEGER)').run();}
async function mcCached(env,key,ttlMs,fresh,fn){
  if(!fresh){const row=(await mcRows(env,'SELECT v,at FROM mc_cache WHERE k=?',key)||[])[0];if(row&&Date.now()-row.at<ttlMs){try{return JSON.parse(row.v);}catch{}}}
  const v=await fn();
  try{await env.DB.prepare('INSERT INTO mc_cache(k,v,at) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v,at=excluded.at').bind(key,JSON.stringify(v),Date.now()).run();}catch{}
  return v;
}

/* ---------- shared lookups, cached for an hour so each site request stays well under the subrequest limit ---------- */
const mcCf=(env,path,opt={})=>mcFetch('https://api.cloudflare.com/client/v4'+path,{...opt,headers:{Authorization:'Bearer '+env.CLOUDFLARE_API_TOKEN,'Content-Type':'application/json',...(opt.headers||{})}});
async function mcCfAccount(env){const j=await mcCf(env,'/accounts?per_page=5');const a=(j.result||[])[0];if(!a)throw Error('The Cloudflare token cannot see an account');return a.id;}
async function mcShared(env,fresh){
  return mcCached(env,'shared',36e5,fresh,async()=>{
    const out={zones:{},scripts:{},account:null,errors:{}};
    if(env.CLOUDFLARE_API_TOKEN){
      try{const z=await mcCf(env,'/zones?per_page=50');for(const x of z.result||[])out.zones[x.name]={id:x.id,status:x.status,paused:x.paused,plan:x.plan&&x.plan.name};}catch(e){out.errors.zones=mcClip(e.message);}
      try{out.account=await mcCfAccount(env);const s=await mcCf(env,'/accounts/'+out.account+'/workers/scripts');for(const x of s.result||[])out.scripts[x.id]={modified:x.modified_on,created:x.created_on};}catch(e){out.errors.scripts=mcClip(e.message);}
    }
    return out;
  });
}

/* ---------- 1. Is it up? Live check now, plus history the cockpit's own monitor already records ---------- */
async function mcUptime(env,site){
  const start=Date.now();let live;
  try{const c=new AbortController();const t=setTimeout(()=>c.abort(),10000);const res=await fetch('https://'+site.domain+'/',{redirect:'manual',signal:c.signal,headers:{'User-Agent':'TraceyTech-Console'}});clearTimeout(t);await res.body?.cancel();
    live={status:res.status,ms:Date.now()-start,up:res.status>=200&&res.status<400};}
  catch(e){live={status:0,ms:Date.now()-start,up:false,error:e&&e.name==='AbortError'?'No answer within 10 seconds':'Could not connect'};}
  const bare=site.domain.replace(/^www\./,'');const since=new Date(Date.now()-30*864e5).toISOString();
  const rows=await mcRows(env,"SELECT metric,value FROM tt_observations WHERE subject IN (?,?) AND observed>? AND metric IN ('http_status','response_ms')",bare,site.domain,since);
  let history=null;
  if(rows&&rows.length){const st=rows.filter(x=>x.metric==='http_status').map(x=>Number(x.value));const ms=rows.filter(x=>x.metric==='response_ms').map(x=>Number(x.value));
    history={checks:st.length,upRate:st.length?st.filter(v=>v>=200&&v<400).length/st.length:null,avgMs:ms.length?Math.round(ms.reduce((a,b)=>a+b,0)/ms.length):null,days:30};}
  return {ok:true,data:{...live,history}};
}

/* ---------- 2. Traffic through Cloudflare (requests, page views, unique visitors), this week vs last ---------- */
async function mcTraffic(env,site,shared){
  if(!env.CLOUDFLARE_API_TOKEN)return mcMissing('CLOUDFLARE_API_TOKEN');
  const zone=shared.zones[site.zone];if(!zone)return {ok:null,reason:shared.errors.zones?'Cloudflare zones unavailable: '+shared.errors.zones:`${site.zone} is not a zone this Cloudflare token can see.`};
  const q='query($z:String!,$s:Date!,$e:Date!){viewer{zones(filter:{zoneTag:$z}){httpRequests1dGroups(limit:20,orderBy:[date_ASC],filter:{date_geq:$s,date_leq:$e}){dimensions{date} sum{requests pageViews} uniq{uniques}}}}}';
  try{const j=await mcCf(env,'/graphql',{method:'POST',body:JSON.stringify({query:q,variables:{z:zone.id,s:mcDay(-14),e:mcDay(-1)}})});
    if(j.errors&&j.errors.length)throw Error(j.errors[0].message);
    const days=(((j.data||{}).viewer||{}).zones||[])[0]?.httpRequests1dGroups||[];
    const sum=(arr,f)=>arr.reduce((n,x)=>n+f(x),0);const cut=mcDay(-7);
    const cur=days.filter(d=>d.dimensions.date>=cut),prev=days.filter(d=>d.dimensions.date<cut);
    const pack=a=>({requests:sum(a,x=>x.sum.requests),pageViews:sum(a,x=>x.sum.pageViews),uniques:sum(a,x=>x.uniq.uniques)});
    const current=pack(cur),previous=pack(prev);
    return {ok:true,data:{current,previous,series:cur.map(d=>d.uniq.uniques),complete:prev.length===7&&cur.length===7,
      note:current.requests===0?'No requests reached Cloudflare. If DNS for this site is not proxied (orange cloud off), traffic goes straight to the host and is not counted here.':null}};}
  catch(e){return mcFail(e);}
}

/* ---------- 3. GoatCounter (same saved sites as the cockpit's Connections lens) ---------- */
async function mcGoat(env,site){
  const rows=await mcRows(env,'SELECT code,token_enc FROM goat_sites');
  if(!rows||!rows.length)return {ok:null,reason:'No GoatCounter sites saved yet. Add them under Connections, GoatCounter.'};
  const row=rows.find(x=>(site.goat||[]).includes(x.code));if(!row)return {ok:null,reason:'No GoatCounter site saved for this domain.'};
  if(!env.GOOGLE_CLIENT_SECRET)return mcMissing('GOOGLE_CLIENT_SECRET');
  let token;try{token=await mcDec(env,row.token_enc);}catch{return {ok:false,reason:'The saved GoatCounter token cannot be read here. Add the site again.'};}
  const total=(s,e)=>mcFetch(`https://${row.code}.goatcounter.com/api/v0/stats/total?start=${encodeURIComponent(s)}&end=${encodeURIComponent(e)}`,{headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'}});
  try{const now=new Date(),w=new Date(+now-7*864e5),w2=new Date(+now-14*864e5);
    const [cur,prev]=await Promise.all([total(w.toISOString(),now.toISOString()),total(w2.toISOString(),w.toISOString())]);
    return {ok:true,data:{code:row.code,week:cur.total||0,previous:prev.total||0,series:(cur.stats||[]).map(s=>s.daily||0)}};}
  catch(e){return mcFail(e);}
}

/* ---------- 4. Google Search Console, last 28 completed days vs the 28 before ---------- */
async function mcGoogleAccounts(env){
  const out=[];
  for(const t of ['google_accts','web_google_accts']){const r=await mcRows(env,`SELECT email,scopes,refresh_enc FROM ${t}`);if(r)out.push(...r);}
  const one=await mcRows(env,'SELECT email,scopes,refresh_enc FROM google_auth');if(one)out.push(...one);
  const seen=new Set();return out.filter(a=>a.refresh_enc&&String(a.scopes||'').includes('webmasters')&&!seen.has(a.email)&&seen.add(a.email));
}
async function mcGoogleTokens(env,fresh){
  return mcCached(env,'gsc-sites',36e5,fresh,async()=>{
    const accts=await mcGoogleAccounts(env);const sites={};
    for(const a of accts){try{const rt=await mcDec(env,a.refresh_enc);
      const tok=await mcFetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,refresh_token:rt,grant_type:'refresh_token'})});
      const j=await mcFetch('https://www.googleapis.com/webmasters/v3/sites',{headers:{Authorization:'Bearer '+tok.access_token}});
      for(const s of j.siteEntry||[])if(s.permissionLevel!=='siteUnverifiedUser'&&!sites[s.siteUrl])sites[s.siteUrl]=a.email;}catch{}}
    return {accounts:accts.length,sites};
  });
}
async function mcSearch(env,site,fresh){
  if(!env.GOOGLE_CLIENT_ID||!env.GOOGLE_CLIENT_SECRET)return mcMissing('GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET');
  const g=await mcGoogleTokens(env,fresh);
  if(!g.accounts)return {ok:null,reason:'No Google account with Search Console access is connected. Connect one under Plugged in.'};
  const bare=site.gsc;const prop=['sc-domain:'+bare,'https://'+bare+'/','https://www.'+bare+'/'].find(p=>g.sites[p]);
  if(!prop)return {ok:null,reason:`None of your connected Google accounts can see ${bare} in Search Console.`};
  const acct=(await mcGoogleAccounts(env)).find(a=>a.email===g.sites[prop]);
  try{const rt=await mcDec(env,acct.refresh_enc);
    const tok=await mcFetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,refresh_token:rt,grant_type:'refresh_token'})});
    const q=(s,e)=>mcFetch('https://www.googleapis.com/webmasters/v3/sites/'+encodeURIComponent(prop)+'/searchAnalytics/query',{method:'POST',headers:{Authorization:'Bearer '+tok.access_token,'Content-Type':'application/json'},body:JSON.stringify({startDate:s,endDate:e,dataState:'final'})}).then(j=>(j.rows||[])[0]||{clicks:0,impressions:0,ctr:0,position:0});
    const [cur,prev]=await Promise.all([q(mcDay(-30),mcDay(-3)),q(mcDay(-58),mcDay(-31))]);
    const pick=r=>({clicks:r.clicks||0,impressions:r.impressions||0,ctr:r.ctr||0,position:r.position||0});
    return {ok:true,data:{property:prop,current:pick(cur),previous:pick(prev),range:mcDay(-30)+' to '+mcDay(-3)}};}
  catch(e){return mcFail(e);}
}

/* ---------- 5. Data: Supabase tables (read-only SQL), the site's D1, and enquiries saved by the portal ---------- */
async function mcSupabase(env,site){
  if(!site.supabase)return null;
  if(!env.SUPABASE_ACCESS_TOKEN)return mcMissing('SUPABASE_ACCESS_TOKEN');
  const H={Authorization:'Bearer '+env.SUPABASE_ACCESS_TOKEN,'Content-Type':'application/json'};
  const sql=query=>mcFetch('https://api.supabase.com/v1/projects/'+site.supabase+'/database/query/read-only',{method:'POST',headers:H,body:JSON.stringify({query})},15000);
  try{const [proj,tables,users]=await Promise.all([
      mcFetch('https://api.supabase.com/v1/projects/'+site.supabase,{headers:H}),
      sql("select relname as name, n_live_tup::bigint as rows from pg_stat_user_tables where schemaname='public' order by n_live_tup desc limit 12"),
      sql("select count(*)::bigint as total, count(*) filter (where created_at > now() - interval '30 days')::bigint as recent from auth.users").catch(()=>null)]);
    const u=Array.isArray(users)&&users[0]?{total:Number(users[0].total),recent:Number(users[0].recent)}:null;
    return {ok:true,data:{status:proj.status,region:proj.region,tables:(tables||[]).map(t=>({name:t.name,rows:Number(t.rows)})),users:u,estimate:true}};}
  catch(e){return mcFail(e);}
}
async function mcD1(env,site,shared){
  if(!site.d1Worker)return null;
  if(!env.CLOUDFLARE_API_TOKEN)return mcMissing('CLOUDFLARE_API_TOKEN');
  try{const acct=shared.account||await mcCfAccount(env);
    const s=await mcCf(env,'/accounts/'+acct+'/workers/scripts/'+site.d1Worker+'/settings');
    const b=(s.result.bindings||[]).find(x=>x.type==='d1');if(!b)return {ok:null,reason:'This Worker has no D1 database.'};
    const dbid=b.id||b.database_id;const q=async sql=>{const j=await mcCf(env,'/accounts/'+acct+'/d1/database/'+dbid+'/query',{method:'POST',body:JSON.stringify({sql})});return (j.result&&j.result[0]&&j.result[0].results)||[];};
    const names=(await q("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name GLOB '[A-Za-z0-9_]*' ORDER BY name LIMIT 30")).map(x=>x.name).filter(n=>/^[A-Za-z0-9_]+$/.test(n));
    if(!names.length)return {ok:true,data:{tables:[]}};
    const counts=await q(names.map(n=>`SELECT '${n}' AS name, COUNT(*) AS rows FROM "${n}"`).join(' UNION ALL '));
    return {ok:true,data:{tables:counts.map(c=>({name:c.name,rows:Number(c.rows)})).sort((a,b)=>b.rows-a.rows).slice(0,12)}};}
  catch(e){return mcFail(e);}
}
async function mcEnquiries(env,site){
  if(!site.enquiries)return null;
  const since=new Date(Date.now()-30*864e5).toISOString();
  const r=await mcRows(env,`SELECT COUNT(*) AS total, SUM(CASE WHEN state='new' THEN 1 ELSE 0 END) AS fresh, SUM(CASE WHEN created>? THEN 1 ELSE 0 END) AS recent, MAX(created) AS latest FROM ${site.enquiries}`,since);
  if(!r)return {ok:null,reason:'No enquiries table yet.'};
  const x=r[0]||{};return {ok:true,data:{total:Number(x.total||0),unread:Number(x.fresh||0),recent:Number(x.recent||0),latest:x.latest||null}};
}

/* ---------- 6. Netlify deploys and forms (optional token) ---------- */
async function mcNetlify(env,site){
  if(!site.netlify)return null;
  if(!env.NETLIFY_API_TOKEN)return mcMissing('NETLIFY_API_TOKEN');
  const H={headers:{Authorization:'Bearer '+env.NETLIFY_API_TOKEN}};const A='https://api.netlify.com/api/v1/sites/'+site.netlify;
  try{const [deploys,forms]=await Promise.all([mcFetch(A+'/deploys?per_page=1',H),mcFetch(A+'/forms',H)]);
    const d=(deploys||[])[0];
    return {ok:true,data:{deploy:d?{state:d.state,at:d.published_at||d.created_at,branch:d.branch,title:mcClip(d.title,100)}:null,
      forms:(forms||[]).map(f=>({name:mcClip(f.name,60),submissions:f.submission_count||0,latest:f.last_submission_at||null}))}};}
  catch(e){return mcFail(e);}
}

/* ---------- 7. Code: last commit, open pull requests, latest CI run ---------- */
async function mcGithub(env,site){
  if(!site.repo)return null;
  if(!env.GITHUB_TOKEN)return mcMissing('GITHUB_TOKEN');
  const H={headers:{Authorization:'Bearer '+env.GITHUB_TOKEN,'User-Agent':'TraceyTech-Console',Accept:'application/vnd.github+json'}};const A='https://api.github.com/repos/'+site.repo;
  try{const [repo,pulls,runs]=await Promise.all([mcFetch(A,H),mcFetch(A+'/pulls?state=open&per_page=100',H),mcFetch(A+'/actions/runs?per_page=1',H).catch(()=>null)]);
    const commit=await mcFetch(A+'/commits/'+encodeURIComponent(repo.default_branch)+'?per_page=1',H).catch(()=>null);
    const run=runs&&runs.workflow_runs&&runs.workflow_runs[0];
    return {ok:true,data:{branch:repo.default_branch,pushed:repo.pushed_at,issues:Math.max(0,(repo.open_issues_count||0)-(pulls||[]).length),pulls:(pulls||[]).length,drafts:(pulls||[]).filter(p=>p.draft).length,
      commit:commit?{sha:commit.sha.slice(0,7),message:mcClip(String(commit.commit.message).split('\n')[0],110),at:commit.commit.committer&&commit.commit.committer.date}:null,
      ci:run?{name:mcClip(run.name,60),status:run.status,conclusion:run.conclusion,at:run.updated_at}:null,url:repo.html_url}};}
  catch(e){return mcFail(e);}
}

function mcWorkers(site,shared){
  if(!site.workers)return null;
  return {ok:true,data:site.workers.map(w=>({name:w,modified:(shared.scripts[w]||{}).modified||null,known:!!shared.scripts[w]}))};
}

/* ---------- one site, all panels ---------- */
async function mcSite(env,site,fresh){
  const shared=await mcShared(env,fresh);
  const safe=p=>Promise.resolve().then(p).catch(mcFail);
  const [uptime,traffic,goat,search,supabase,d1,enquiries,netlify,github]=await Promise.all([
    safe(()=>mcUptime(env,site)),safe(()=>mcTraffic(env,site,shared)),safe(()=>mcGoat(env,site)),safe(()=>mcSearch(env,site,fresh)),
    safe(()=>mcSupabase(env,site)),safe(()=>mcD1(env,site,shared)),safe(()=>mcEnquiries(env,site)),safe(()=>mcNetlify(env,site)),safe(()=>mcGithub(env,site))]);
  return {id:site.id,name:site.name,domain:site.domain,host:site.host,admin:site.admin||null,note:site.note||null,observed:mcNow(),
    panels:{uptime,traffic,goat,search,supabase,d1,enquiries,netlify,github,workers:mcWorkers(site,shared)}};
}

async function consoleRoutes(r,env,u){
  const p=u.pathname;
  if(p==='/console'&&r.method==='GET'){const nonce=crypto.randomUUID().replace(/-/g,'');
    return new Response(MC_PAGE.replaceAll('NONCE_PLACEHOLDER',nonce),{headers:{...mcBase,'Content-Type':'text/html; charset=utf-8',
      'Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self'; img-src 'self' data:; form-action 'none'; frame-ancestors 'none'; base-uri 'none'"}});}
  if(p!=='/api/console'&&p!=='/api/console/site')return null;
  if(r.method!=='GET')return mcJson({error:'Not allowed'},405);
  await mcCacheTable(env);
  if(p==='/api/console')return mcJson({sites:MC_SITES.map(s=>({id:s.id,name:s.name,domain:s.domain,host:s.host})),
    secrets:{cloudflare:!!env.CLOUDFLARE_API_TOKEN,github:!!env.GITHUB_TOKEN,supabase:!!env.SUPABASE_ACCESS_TOKEN,netlify:!!env.NETLIFY_API_TOKEN,google:!!(env.GOOGLE_CLIENT_ID&&env.GOOGLE_CLIENT_SECRET)}});
  const site=MC_SITES.find(s=>s.id===u.searchParams.get('id'));if(!site)return mcJson({error:'Unknown site'},404);
  const fresh=u.searchParams.get('fresh')==='1';
  return mcJson(await mcCached(env,'site:'+site.id,15*6e4,fresh,()=>mcSite(env,site,fresh)));
}
