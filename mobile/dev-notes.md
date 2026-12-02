# Levi Mobile — dev notes

## 2026-12-02 — Google sign-in re-architected: native identity, no browser

Three browser-based attempts failed on the Pixel in a row, all traced to the
same two traps: (1) `@capacitor/browser`'s invisible `BrowserControllerActivity`
— Android 15 silently denies launches from it, so the plugin's `open()` promise
(which resolves only when the browser closes) hangs forever; (2) sideloaded
installs keep verified app links at "ask" until the user opts in.

Rethink (field consensus, Supabase's own mobile path): **native Google
identity via Android Credential Manager → ID token →
`supabase.auth.signInWithIdToken`**. No browser, no custom tab, no app link,
no bounce page. Google's account picker is a system bottom sheet over the app.

- Implemented directly in `MainActivity` (no third-party plugin; both
  maintained plugins target Capacitor 8+/9+ while we're on 7):
  `androidx.credentials:{credentials,credentials-play-services-auth}` 1.5.0
  + `googleid` 1.1.1. `LeviNative.signInWithGoogle(webClientId)` →
  `GetCredentialAsync` → token returns via
  `window.__leviGoogleResult({idToken})`.
- JS (`auth.js`): native first; browser flow retained as fallback
  (no-account, old-Play-services, bridge-absent, empty config).
- Config: `window.LEVI_GOOGLE_WEB_CLIENT_ID` in `www/index.html` — must be
  the **web** client id (also the Supabase provider Client ID; the token
  audience). Empty = fallback path only.
- Damian's dashboard steps: Google Cloud OAuth client type **Android** with
  package `com.flowforge.levi` + SHA-1 `8F:9D:7B:F9:FE:6E:D4:F9:95:B0:69:
  67:9E:B7:C2:E8:07:E5:BF:0F` (debug cert; release SHA-1 appended at release).
  Supabase needs nothing new (web client is already the provider audience).

## 2026-12-02 — infra cutover + relay hygiene (server session)

Vercel is out; self-hosted is in. When the phone's relay chip went green it
was already riding the new chain. State after this session:

- **Topology**: Vault (45.76.62.73) = edge only (Caddy): `ritual-levi.com` →
  NUC:7475, `relay.ritual-levi.com` → NUC:8787, `api.ritual-levi.com` →
  NUC:8777, all over Tailscale. NUC (ben-mikus-NUC13OXKi5) runs everything as
  systemd units: `ritual.service` (next start), `levi-relay.service` (node
  server.js), `levi-api.service` (docker), plus `levi-sync` git-poll deploy +
  `levi-watchdog`.
- **Fixed**:
  1. NUC relay was a non-git export with a hand-patched server.js. Repointed
     `levi-relay.service` at `/home/damian/apps/levi/relay` (versioned repo,
     now at `90d7bf7`), `Environment=HOST=0.0.0.0` (covers the Caddy
     proxy), node_modules seeded from the old export, orphan copy moved to
     `relay.bak-20261202`.
  2. `ritual.service` referenced a nonexistent `data/.env`. Now uses the same
     `decrypt-env.sh → /run/levi/env` (age) pattern with `PORT=7475`
     override. Web verified live again (`/api/health` → next).
  3. Git-poll deploy was broken (root-owned repos, dubious ownership,
     non-git relay dir). Pinned `User=damian` in `levi-sync.service`,
     `safe.directory` entries, scoped NOPASSWD sudoers for the three
     restarts, sync map → `apps/levi`. Fresh sync run silent-clean.
  4. NUC ritual pulled `df2a464 → a98eacf` (its local brain-viz/ritual.js
     hacks were superseded by origin main).
  5. Vault orphans retired: `levi-relay.service` stopped+disabled, `levi`
     docker container stopped (restart=no; image + levi.db data intact).
     Old `*.sslip.io` doors were already unrouted (000).
- **Mobile impact**: NONE on the client code path — relay contract verified
  end-to-end through the new chain (health + 401 gate). Secrets: age key +
  box passwords are for Bitwarden only; `data/.env.age` decrypts to
  `/run/levi/env` (nodev tmpfs, root-only read).

## 2026-12-02 — v1 scaffolded (first real build)

Recon: the alpha dev APK (`com.flowforge.levi`, versionCode 0, installed
2026-12-01) is a hand-rolled WebView bundling `levi.html` + vendored
supabase-js 2.119. No source remains on this machine. It proved: WebView +
direct relay chat + the publishable key auth flow works on this Pixel.

Decisions:

- **Capacitor 7** (Node 20 constraint → not Cap 8). Same JS core as Ritual
  web; iOS comes free later.
- **Same package id `com.flowforge.levi`** — brand continuity; the alpha has
  no user data worth carrying, so uninstall-and-install once is fine.
- **Direct-to-relay (`relay.ritual-levi.com`)**, not Vercel API routes:
  ritual-nu.vercel.app is `DEPLOYMENT_DISABLED` (Vercel payment hold) as of
  today. The relay is the live door and does auth/credits/rate-limiting
  itself. Mobile talks to it exactly like the deprecated alpha did.
- **Balance chip reads the own `users` row** (RLS read-own) instead of
  `/api/credits` (dead route). Same math as the web API; mirrors flagged in
  SPEC.md.
- **Screen-wake bridge** (`LeviNative.wake`) implemented in MainActivity via
  `FLAG_KEEP_SCREEN_ON` — no community plugin dependency.
- **Deep links**: `com.flowforge.levi://auth/callback` intent filter +
  PKCE exchange for Google; magic links carry tokens in the fragment.
- Repo: `Stupidgoat2772/levi-mobile` (org transfer pending —
  flowforge-development denied the personal token).

Toolchain installed: user-local Android SDK at `~/android-sdk`
(platform-35, build-tools 35.0.0, platform-tools r37). System SDK at
/usr/lib/android-sdk is root-owned + ancient (bt 29).

## Open items

- **Damian**: add redirect URL `com.flowforge.levi://auth/callback` in
  Supabase dashboard (project Ritual/Levi → Auth → URL Configuration) —
  Google OAuth + magic links dead without it. Signup/signin don't need it.
- Vercel DEPLOYMENT_DISABLED: pay or decide; web `/api/*` is down meanwhile
  (relay + Supabase unaffected).
- Publish to Play Store later: signing key, store listing, app-links
  (https universal link) instead of just the custom scheme.
- Icon: generated (assets/icon.png) but not yet sliced into mipmaps —
  `npx capacitor-assets generate --android` once icon approved.
- Tests: see SPEC verification list. Device runs via adb against prod.
