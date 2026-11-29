# TraceyTech

Three things live here:

- `web/`: the public site at www.traceytech.co.uk and the staff portal at portal.traceytech.co.uk, served by the `traceytech-web` Worker (see below).
- `app/` and `glass/`: the traceytech.app cockpit.

## Website and staff portal (`web/`)

One Worker, routed by hostname. `traceytech.co.uk` redirects to `www`.

- `site.html`: the public single page (three.js hero, services, approach, work, contact form). `privacy.html` is the privacy and cookie notice.
- `portal.html`: the staff portal. A board of glass lenses in five rows (Overview, Brands, Work, Personal, Systems); click one to open its pane. No AI: every flag in Needs you comes from a plain rule in the page.
- `login.html`: Supabase password plus authenticator sign-in, the same account as traceytech.app. Only that account at aal2 gets in.
- `worker.js`: routing, sign-in, the portal API, Google (read-only), domain expiry (RDAP), email health (SPF/DMARC over DNS), Companies House and Stripe (optional), and the contact form, which stores enquiries in D1 for the portal Inbox.

The portal shares the cockpit's D1 database, so tasks, to-dos, assets, uptime history and Google connections are the same in both. GitHub, Cloudflare and Supabase are read by the cockpit every 2 hours and shared through that database, so their tokens are not copied to this Worker.

- `npm run web:dev` runs it locally (send `Host: portal.traceytech.co.uk` to reach the portal).
- `npm run web:deploy` deploys with wrangler; `npm run web:build` bundles `dist/web-worker.js` for upload without wrangler.
- Secrets, all optional: `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (same values as traceytech-cockpit, so saved Google connections decrypt), `COMPANIES_HOUSE_KEY` and `COMPANY_NUMBER`, `STRIPE_READ_KEY`.
- Google: add `https://portal.traceytech.co.uk/connect/google/callback` as an authorised redirect address on the TraceyTech OAuth client.

## Cockpit (`app/`, `glass/`)


The cockpit at traceytech.app. `app/` holds the page (shell, style, 3D environment, logic). `glass/` holds the React Three Fiber glass layer. The Cloudflare Worker `traceytech-cockpit` serves the built page behind its own Supabase password and authenticator login.

- `npm run build` builds `dist/app.html` and the glass bundle.
- Live app today is the one in `app/` (version eae9f9c1 on 26 Nov 2026). The glass layer is a work in progress and is not yet wired in.
- Real data in the page: the shift rota for Sussex RIT section D (Section Shifts). Everything marked Sample is placeholder data and sends or logs nothing.
