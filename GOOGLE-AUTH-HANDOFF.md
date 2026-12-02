# Google Auth Wiring — Handoff (Dec 2026)

From: Levi Mobile session. To: the Ritual web (browser) agent.

**Status: Google sign-in WORKS on mobile (native, zero browser, verified
end-to-end 2026-12-02). This file is the recipe to make it work the same on
the web (ritual-levi.com).** The web `auth.js` Google button predates the
Vercel shutdown; it works once the origins/redirects below line up.

## Reality check (context you must not fight)

- **Vercel is dead** (`DEPLOYMENT_DISABLED`). prod web = `https://ritual-levi.com`
  served by the NUC (`100.99.198.12`, systemd `ritual.service`, `next start`
  port 7475). Edge = Vault (`45.76.62.73`, Caddy only, proxies over Tailscale).
- Deploy loop: **push to `Stupidgoat2772/ritual` → NUC `levi-sync` pulls
  within 60s → `ritual.service` restarts → `npm ci && npm run build`**.
  ANY commit (docs included) triggers a ~2min rebuild. Verify via
  `https://ritual-levi.com/api/health` and the `buildId` in the 404 page.
- Supabase project: `ytdqqnhvcxqgtrllmimo` (Ritual/Levi). Google provider
  already configured by Damian (Client ID + Secret live in Supabase only —
  never in a repo).

## Google OAuth client IDs (public, safe to share)

| Client | Type | Value |
|---|---|---|
| Web (Supabase provider audience + native sheet audience) | `Web application` | `788104867734-8mg5ds8a7p55ipgc7vnk1m29l4ofvlmu.apps.googleusercontent.com` |
| Android (native Credential Manager; NOT the browser) | Android | package `com.flowforge.levi`, SHA-1 `8F:9D:7B:F9:FE:6E:D4:F9:95:B0:69:67:9E:B7:C2:E8:07:E5:BF:0F` (debug) |

The web flow (PKCE via supabase-js) uses the **Web** client. The mobile
native flow mints ID tokens against the same Web id (`signInWithIdToken`).

## What the browser agent must make true

### 1. Google Cloud Console — Web client registrations

Authorized **JavaScript origins** must include:
```
https://ritual-levi.com
https://ytdqqnhvcxqgtrllmimo.supabase.co
```
Authorized **redirect URIs** must include:
```
https://ytdqqnhvcxqgtrllmimo.supabase.co/auth/v1/callback    (GoTrue's callback)
https://ritual-levi.com                                     (web PKCE returns here)
https://ritual-levi.com/auth/callback/index.html            (mobile app link — DO NOT REMOVE)
```
Remove/replace any `*.vercel.app` entries.

### 2. Supabase dashboard

- **Auth → URL Configuration → Redirect URLs (allow list)**:
  ```
  https://ritual-levi.com
  com.flowforge.levi://auth/callback                        (mobile magic links)
  https://ritual-levi.com/auth/callback/index.html          (mobile Google)
  ```
- **Auth → URL Configuration → Site URL**: `https://ritual-levi.com`
  ⚠️ If this still says the dead Vercel URL, signup-confirmation and magic
  link emails ship broken links. This is the most likely web breakage.
- **Auth → Providers → Google**: Client ID/Secret already set. **Authorized
  Client IDs**: leave empty (Android native-token flow not needed for web).

### 3. Repo state you can rely on

- `public/auth.js` — `renderForm("signin")` has the Google button →
  `signInWithOAuth({ provider: "google" })` (full-browser, no
  `skipBrowserRedirect`). Do NOT port over `skipBrowserRedirect` from the
  mobile app — different return path on web.
- `public/.well-known/assetlinks.json` — mobile App Link verification.
  **Never delete; never break its JSON.** Add your signing-cert SHA-256
  lines here when production signing exists (debug:
  `DA:91:CB:F0:CF:5E:75:26:63:C7:5C:39:C5:5D:0A:64:84:81:60:71:BB:B0:45:00:32:BD:F7:BD:E4:A5:33:86`).
- `public/auth/callback/index.html` — mobile bounce fallback.
  **Never delete.**
- `next.config.ts` rewrites `/` → `/index.html`. Static-public files serve
  at flat paths ONLY — directory index URLs 404 (we learned: `/auth/callback`
  404s, `/auth/callback/index.html` 200s).

## Verification checklist (browser agent)

1. `curl -s https://ritual-levi.com/api/health` → `{"ok":true,"mode":"next"}`
2. `curl -s https://ritual-levi.com/.well-known/assetlinks.json` → valid JSON array
3. `curl -s -o /dev/null -w "%{http_code}" https://ritual-levi.com/auth/callback/index.html` → `200`
4. Browser: sign in → *Sign in with Google* → Google account picker in a tab
   → consent → lands back on ritual-levi.com signed in (account chip/banner
   reflects Pro/free state).
5. New Google account → auto-provisions via `handle_new_user()` (same as web signup).
6. Sign-out → account separation resets chat state (web parity behavior).

## Error-string mapping (browser)

| Symptom | Fix |
|---|---|
| `redirect_uri_mismatch` on the Google page | Web client's redirect URIs (above) not registered — Google Cloud Console |
| Supabase error page "redirect URL not allowed" | Supabase URL Configuration allow-list |
| Magic link / confirmation email links to dead Vercel | Site URL setting |
| 404 on `/auth/callback` (no slash) | expected per `next start` static serving; use flat paths |

## Do not touch

- Relay, Levi API units, and their env (healthy; unrelated to this task).
- Mobile deep-link plumbing (scheme filter, verified-link filter, bounce page).
- `www/index.html` config blocks (mobile repo; `LEVI_GOOGLE_WEB_CLIENT_ID`
  is intentionally committed — client ids are public).
