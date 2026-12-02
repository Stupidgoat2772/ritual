# Levi Mobile

Levi chat, in your pocket. The mobile home of **Levi — a Bible scholar who
actually believes**. Signed in with your Ritual account (same Supabase
identity as [Ritual](https://github.com/flowforge-development/ritual)), talking
to the same generation relay — **every behavior matches the Ritual web chat
exactly**. This app is only the client surface: a thin native shell around
the chat core.

```
┌────────────────────────────┐      ┌────────────────────────────────────────┐
│ levi-mobile (this repo)    │      │ self-hosted infra (2026-12)             │
│                            │      │                                        │
│  Capacitor shell (Android) │ ───▶ │  relay.ritual-levi.com  ──┐            │
│  └─ WebView: auth + chat   │      │  (Vault Caddy, 45.76.62.73)│ edge       │
│                            │      │        │ Tailscale        │ only       │
│                            │      │        ▼                   │            │
│                            │ ───▶ │  NUC (100.99.198.12)      │            │
│  supabase-js (auth/users)  │      │   :8787 relay (node,      │            │
│                            │      │     versioned levi repo)  │            │
└────────────────────────────┘      │   :8777 Levi API (docker) │            │
                                    │   :7475 Ritual web (next) │            │
                                    └───────────────────────────┘            │
                                    Supabase (Ritual project) — SaaS         │
                                    ytdqqnhvcxqgtrllmimo                     │
```

## What ships in v1

- **Full Ritual account parity**: sign up (emailed verification code), sign
  in, magic link, Google OAuth, sign out — Supabase project
  `ytdqqnhvcxqgtrllmimo`, same as Ritual web.
- **Levi chat, exactly the web behavior**:
  - `POST https://relay.ritual-levi.com/chat` — last-12-message history,
    `{role, text}`, `mode: free|pro`, streamed markdown.
  - `/study` prefix → deep studies via the relay's `/study` (Levi may save
    them to your Ritual study library with his append-only tool).
  - Free mode = Nemotron (free), Pro mode = deepseek-pro-latest max
    reasoning. Pro gating, credit math, admin replenish — all server-side.
  - Same errors: `auth_required` 401, `no_pro_credits` 402,
    `insufficient_credits` 402, `rate_limited` 429 (30 gens / 5 min).
  - Same usage line and balance chip: Admin/Pro/Free · LC, Pro credits
    (`pro_tokens` / 30,000), December offer window (client mirrors
    `proOfferActive()`: `Date.now() < Date.UTC(2027, 0, 1)`).
  - Markdown renderer ported 1:1 from Ritual's `renderMarkdown()` (tables,
    synthesis lists, escape-first inline formatting).
- **Native shell**:
  - Deep links `com.flowforge.levi://auth/callback` — Google OAuth PKCE
    (`exchangeCodeForSession`) and magic-link tokens return to the app.
  - `LeviNative.wake(true)` — screen stays on while Levi is streaming;
    released when the stream ends.
  - Dark status bar, `#05080f` splash, safe-area aware layout.

## One-time Supabase dashboard step (required before any sign-in flows)

1. Supabase dashboard → project **Ritual/Levi** → Authentication → URL
   Configuration.
2. Add to **Redirect URLs**: `com.flowforge.levi://auth/callback`
   (Google OAuth + magic links will not return to the app without it).

## Develop

```bash
# toolchain (already installed on the dev box)
# Node 20+, Java 21, Android platform-35 + build-tools 35.0.0 (~/android-sdk)

npm install
# edit www/... (auth.js, chat.js, style.css)
npx cap sync android
cd android && ANDROID_HOME=$HOME/android-sdk ./gradlew :app:assembleDebug

# device (phone jacked in via adb)
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb shell am start -n com.flowforge.levi/.MainActivity
```

## Verify

- `/health` dot in the header should go green (relay reachable).
- Sign up with a new email → verification code arrives → verify → in.
- Ask a question → stream renders markdown → usage line increments on Free.
- Magic link + Google both deep-link back into the app signed in.
- Sign out → chat history/mode/turns reset (account separation parity).

## Layout

| Path | What |
|---|---|
| `www/` | client surface — auth, chat, styles (the generative core) |
| `www/vendor/supabase.min.js` | supabase-js 2.119 UMD (pinned; supports `exchangeCodeForSession`) |
| `android/` | Capacitor Android shell (generated, plus MainActivity bridge + deep-link filter) |
| `SPEC.md` | behavior contract and invariants |
| `dev-notes.md` | decisions, open items, infrastructure state |

## Secrets policy

- The Supabase **publishable key is public by design** (it ships in the APK;
  RLS is the boundary — same as Ritual web).
- No server-side secrets (AI keys, service roles, Levi API key) may exist in
  this repo. Ever. They live in relay/box/Vercel env.
