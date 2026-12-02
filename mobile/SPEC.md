# Levi Mobile — SPEC

The contract. If a behavior is described here, the app must ship it. If a
behavior is not described here, it should not be added unless this file
says so first.

## Purpose

Levi chat, mobile. **Just** Levi chat with a Ritual account. Not the Ritual
workbench (no notebooks, flashcards, studies library UI, brain viz,
PowerSync). Only the chat surface — behaving exactly like the chat panel in
Ritual web.

## Auth architecture (Google, final)

**Primary: native identity, zero browser.** `LeviNative.signInWithGoogle()`
runs Android Credential Manager (system bottom sheet, auto fallback on old
Play services). The ID token mints against the **web** OAuth client id and is
exchanged server-side via `signInWithIdToken` (GoTrue validates the
audience against the provider config — the same client that powers the
browser flow). No app links, no custom tabs, no bounce page in this path.

**Fallback: browser PKCE flow** (`/index.html` app link + bounce page), kept
for web-preview and devices without Credential Manager.

## System boundaries

```
Client (this repo)                     Server (shared, not this repo)
─────────────────                     ────────────────────────────────
- auth via supabase-js                - Supabase Auth (Ritual project)
  (Ritual users)                      - public.users tier/credits row
- reads own users row (balance chip)  - relay.ritual-levi.com:
- POST /chat, /study to the relay       /chat /study /verse /word
  - JWT + X-User-Id headers            - credit spend, rate limit,
  - streams text/plain markdown          admin replenish, pro offer
```

The client NEVER holds money or tier truth: it displays what the server
tells it. The usage line and balance chip are decoration — the relay's
`no_pro_credits`/`insufficient_credits` 402s are the enforcement.

## Invariants

1. **Same relay, same payload.** `{messages: last 12 (user|assistant only),
   mode}` for chat; `{query}` for study (`/study` prefix). Nothing else.
2. **Markdown renderer** = the Ritual web `renderMarkdown()` ported 1:1:
   escape-first inline formatting (injection impossible), tables, `#`/`##`/
   `###` headings, `>` quotes, `---` rules, ordered + unordered synthesis
   lists.
3. **Account separation.** Sign-out/switch resets in-memory chat state:
   messages, mode (back to free), free-turns counter. Next account starts
   clean (Ritual web parity).
4. **No secrets in the repo.** Publishable Supabase key only. AI keys and
   service roles never touch the device.
5. **Streaming fallback.** If `res.body.getReader()` fails in a WebView
   build (buffered bodies), fall back to `res.text()` — never drop an
   answer.
6. **Screen wake only while thinking.** `LeviNative.wake(true)` before the
   generation request, `false` in `finally`. No permanent keep-awake.
7. **Error codes surfaced as text.** 401 → refresh attempt + message,
   402 → relay's message verbatim, 429 → relay's message verbatim.

## Client-side mirrors of server truths (flagged)

These are duplications and must be treated as such — if the server changes,
the app must too:

| Server truth | Client mirror | Where |
|---|---|---|
| `proOfferActive()` = `Date.now() < Date.UTC(2027, 0, 1)` | same expression | auth.js |
| 1 credit = 30,000 output tokens | `PRO_TOKENS_PER_CREDIT = 30000` | auth.js |
| offer framing string "December offer" | usage/banner copy | auth.js |
| `users` balance fields (credit_balance_mc, demo_credit_mc, pro_tokens, subscription, is_admin) | direct own-row read | auth.js |

(Removed mirror: none so far — v1 reads `users` directly instead of calling
the web's `/api/credits` because ritual-nu.vercel.app is DEPLOYMENT_DISABLED
as of 2026-12-02. If the web API returns, re-evaluate.)

## Out of scope (deliberate)

- Ritual workbench features (reader, notebooks, flashcards, quizzes,
  highlights, study library UI, brain visualizer, PowerSync).
- Offline chat / local message persistence. Messages live for the session
  (web parity).
- Push notifications, reminders, verses-of-the-day.
- iOS build (Capacitor shell is ready; signing + App Store work not started).
- Stripe/billing UI — the relay owns credits; this app only displays.

## Deviations from Ritual web (intentional, small)

- Header chips show the account tier directly (`Free · 3 LC`) instead of a
  hover modal — mobile has no hover. Data + math identical.
- Copy button always visible (touch devices).
- `/study` results do not refresh a studies list (there is none). Levi can
  still save studies server-side; they appear in Ritual web.

## Verification list (alpha → v1)

- [ ] Install builds over/after the alpha (`com.flowforge.levi`).
- [ ] Sign-up → code → verify → signed in (prod Supabase).
- [ ] Sign-in works; wrong password shows Supabase's message.
- [ ] Magic link arrives, tap → app opens signed in.
- [ ] Google sign-in: custom tab opens, callback deep-links back, session
      lands (needs dashboard redirect URL entry).
- [ ] Chat streams markdown; `**bold**`, headings, tables, lists render.
- [ ] `/study` returns a full study.
- [ ] Free mode: usage line increments turns; Pro select shows credits/offer
      or `no_pro_credits` error from relay.
- [ ] Balance chip matches Ritual web for the same account.
- [ ] Screen stays on during a generation, off after.
- [ ] Kill + relaunch app: session persists (no re-login).
- [ ] Sign out: chat clears, auth overlay returns.
