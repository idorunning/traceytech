# Portal sign-in (portal.traceytech.co.uk)

The portal Worker `traceytech-web` is not in this repo; this records how its sign-in works since 12 December 2026.

- **Owner only.** Supabase project TraceyTech. `checkToken` accepts only the owner's user id.
- **Password manager.** Email and password fields carry `name` and `autocomplete="username"` / `"current-password"`, so Google Password Manager, iCloud Keychain and others offer to save and fill them.
- **Password route.** Email + password, then a 6-digit authenticator code (Supabase TOTP, session `aal2`).
- **Fingerprint route (passkeys).** "Sign in with fingerprint" calls `supabase.auth.signInWithPasskey()` (supabase-js 2.120.0, `experimental: { passkey: true }`, loaded with an SRI hash). After a password + code sign-in, the portal offers to save a passkey on that device (`registerPasskey()`); it asks only while the account has none.
- **Server check.** A passkey session is `aal1` with `amr: [{ method: "passkey" }]`, so `checkToken` accepts `aal === "aal2"` **or** an `amr` entry with method `passkey`. A password-only session (`aal1`, `amr: password`) is still refused.
- **Switching passkeys on.** Supabase dashboard, project TraceyTech, Authentication, Passkeys: enable, Relying Party ID `traceytech.co.uk`, origin `https://portal.traceytech.co.uk`. Until then the button says fingerprint sign-in is not switched on.
- **Rollback.** Previous `traceytech-web` version `694e622d-fb93-4e4e-a8d2-69c7388730a0`.
