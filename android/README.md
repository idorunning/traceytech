# TraceyTech (Android)

The TraceyTech app for Android. Package `app.traceytech.conductor`: it ships as an update to the Conductor IO app on Play (2.0.0, versionCode 113), signed with the NoteAI upload key.

- **Home** is the website, www.traceytech.co.uk. Its portal link opens the Portal tab.
- **Portal** is portal.traceytech.co.uk, with its own sign-in (same Supabase password and authenticator code).
- **Lists**: the to-do lists and the lists agent, from `/api/lists` on traceytech.app.
- **Voice**: the fob status, hold-to-talk on the phone mic, and traceytech.app/voice, where notes that need a press are confirmed. Signing in here is what the background work uses.
- **Voice fob**: a foreground service keeps the NoteAI fob connected over Bluetooth LE with the phone locked, receives each recording and uploads it to traceytech.app `/api/voice/audio`, which files it as a to-do, reminder, calendar item or WhatsApp message. WhatsApp messages go out through the accessibility service (WaSender) and replies through the notification listener (WaReplies).
- **Background**: WorkManager checks traceytech.app every 15 minutes (adjustable), sets exact alarms for due to-dos and calendar events, and notifies about voice notes that wait for a press, new invites and new non-bulk email.
- Full screen, portrait, edge to edge. Minimum Android 13, targets Android 16 (API 36).

traceytech.app's own pages now redirect to the portal, but its `/login`, `/auth`, `/api` and `/voice` stay up for this app.

The GitHub workflow `.github/workflows/android.yml` builds the AAB on every push that touches `android/`, signed when the upload key secrets are set.

## Build

Needs JDK 17+ and the Android SDK (platform 36).

```
./gradlew bundleRelease     # app/build/outputs/bundle/release/app-release.aab
./gradlew assembleRelease   # app/build/outputs/apk/release/app-release.apk
```

Release builds are signed when `android/keystore.properties` exists (never commit it):

```
storeFile=C:/path/to/NoteAi-upload.p12
storePassword=...
keyAlias=noteai-upload
keyPassword=...
```

Bump `versionCode` in `app/build.gradle.kts` for every upload to Play.
