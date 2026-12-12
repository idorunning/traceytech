# TraceyTech

The cockpit at traceytech.app. `app/` holds the page (shell, style, 3D environment, logic). `glass/` holds the React Three Fiber glass layer. The Cloudflare Worker `traceytech-cockpit` serves the built page behind its own Supabase password and authenticator login.

- `npm run build` builds `dist/app.html` and the glass bundle.
- Live app today is the one in `app/` (version eae9f9c1 on 26 Nov 2026). The glass layer is a work in progress and is not yet wired in.
- Real data in the page: the shift rota for Sussex RIT section D (Section Shifts). Everything marked Sample is placeholder data and sends or logs nothing.

## Master console (`/console`)

One read-only page showing every site Nathan runs: uptime, visitors, Google search, stored data and code health. Source: `worker/console.js` (routes and data collectors) and `app/console.html` (the page). `npm run build` writes `dist/console-module.js`, which is both in one block.

- **Where it lives.** https://portal.traceytech.co.uk/console, in the `traceytech-web` Worker, behind the portal sign-in (see `docs/PORTAL-SIGN-IN.md`). It was first mounted in `traceytech-cockpit` (traceytech.app), which is being archived.
- **Mounting.** The live Worker source is not in this repo, so the module is added to it by hand: append `dist/console-module.js` to the Worker's `worker.js` and call `consoleRoutes(r, env, u)` after the session check, before the generic `/api/` handler. It needs nothing else from the Worker.
- **Sites.** Listed in `MC_SITES` at the top of `worker/console.js`: TAP, TraceyTech, AI Broker Solutions, Super Sites, Hayling Legends, ID-EBP, Mortgage Oasis, SEBP and Somerton Man code. Add a site there.
- **Data sources.** Live home-page check plus the cockpit's own 30-day uptime history (`tt_observations`); Cloudflare traffic per zone; GoatCounter (sites saved under Connections); Search Console (connected Google accounts); Supabase table counts through the read-only SQL route; Hayling's D1 table counts; TraceyTech enquiry counts (`web_enquiries`); Netlify deploys and form counts; GitHub commits, pull requests and CI.
- **Keys** (secrets on `traceytech-web`). `CLOUDFLARE_API_TOKEN` (Zone Analytics, Workers Scripts and D1 read), `GITHUB_TOKEN`, `SUPABASE_ACCESS_TOKEN`, `GOOGLE_CLIENT_ID`/`SECRET`, and optional `NETLIFY_API_TOKEN`. A panel without its key says so; nothing is estimated.
- **Privacy.** Counts only. No enquiry or form content, names or emails reach the page.
- **Limits.** Each site loads in its own request (under 25 upstream calls) and is cached in D1 for 15 minutes; "Refresh now" bypasses the cache.
- `npm test` runs the console tests against fake APIs. `npm run preview:console` serves the page with fake data at http://localhost:8788/console.
