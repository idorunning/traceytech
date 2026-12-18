# TraceyTech project manager

Cloudflare Worker `traceytech-projectmanager`, served at https://www.traceytech.co.uk/projectmanager
(zone routes `www.traceytech.co.uk/projectmanager*` and `traceytech.co.uk/projectmanager*`; the apex redirects to www).

- Public: `/projectmanager`, a fictional "Relay 07" portal with one Authenticate button, a numbers station log, a site schematic and a hidden link. `/work` redirects there.
- Owner only: `/app` (project manager) and `/seo` (SEO and analytics), plus `/api/pm` and `/api/seo`.
  Login uses the same Supabase account as portal.traceytech.co.uk and requires an authenticator (aal2) or a passkey.
- Binding `DB` is D1 `traceytech-projectmanager`. Table `pm_snapshot` (id=1) holds the project snapshot,
  `pm_cache` caches SEO checks for 30 minutes.

Deploy: upload `worker.js` as an ES module (compatibility date 2025-07-18) with the D1 binding.
The live traceytech-web Worker is not changed by this.
