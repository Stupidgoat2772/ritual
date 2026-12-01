# Ritual — Fix Board

Triaged from the operator's first live walkthrough (2026-11-22).

## P0 — broken essentials

- [x] **JS ERROR banner: `InvalidAccessError (AudioNode/AudioContext)`** — fixed by design: one shared AudioContext, created in `startViz` and passed into `RitualViz.init(viz, ctx)` (the old code spawned a second context and cross-connected — the error). Butterchurn stays; the synthetic fuel-oscillator remains as its only input (never routed to speakers); dead `startAudio` path removed. Real user audio rehooks onto the same shared context later.
- [x] **Enrichment says "Levi offline"** — fixed: added `app/api/status/route.ts` (online beacon).
- [x] **Verse enrichment never loads** — fixed: Levi is its own repo now (flowforge-development/levi, one HTTP door, live 607MB DB); Ritual proxies it via `/api/enrich` + `/api/related` (LEVI_API_URL). Local dev = real Hebrew/Greek interlinears + root-related words, day-long HTTP cache. Prod = graceful "Levi unreachable" until the brain gets a host; then one env var lights the panel.
- [x] **Free-tier chat answers "Done." nothing else** — root cause found: AI SDK v6 rejects system messages inside `messages[]` (`AI_InvalidPromptError`), so the route crashed before first byte. Fixed: `system: CHAT_SYSTEM` slot + 4000-token window + "Levi drew a blank" fallback. Live-verified: Levi answered with Greek morphology. Pushed, auto-deploying.
- [ ] **"Levi balance: unavailable" on sign-in** — free users should see `0 LC (free plan)`. The credits route works on prod; the message appears when the fetch fails or when the page is served from the python dev server (404s). Fix: friendlier fallback text + route hardening, and make the dev server proxy `/api/*` to Next or always serve via Next.
- [ ] **Move to center doesn't work** — the `data-focus` buttons' delegation likely broke after panel edits. Audit `bindFocusMoveButtons` and event wiring.

## P1 — interaction bugs

- [ ] **Card ✕ buttons don't close; backdrop click does** — focus-slot/modal close handlers missing. Audit `.study-focus-*` and notebook focus chrome.
- [ ] **No way to write in notebooks** — the entry editor exists but the path to it is invisible (create notebook → nothing invites writing). Add an "Add entry" affordance + button flow into `nb-focus-editor`.
- [x] **Emptying search shows only Jonah / partial search shows one book** — root cause: `handleReaderSearch` passed only `candidates[0]` to `showBooks`, and empty queries never re-rendered. Now: cleared search -> all books; partial search -> every matching candidate. Pushed, live.
- [ ] **Fresh sign-in email/UX chain** — after "fix.md" items, run the full signup → verify → land flow once in prod and note every janky step.

## P1 — design

- [ ] **Study text too dark while streaming in chat** — streaming repaint inherits dim `.levi-msg` colors. Add `.levi-msg.assistant` readable contrast + rendered-markdown styles (h2/h3, blockquote, code).
- [ ] **Scrollbars** — theme them (webkit + `scrollbar-color`) to the midnight/gold palette.
- [ ] **Gold is reading brown-yellow** — palette pass: shift from `#d2af5a` toward a cleaner gold (less green, more luminance: e.g. `#e6c86e` core, `#f4e3b2` text-edge), and audit every accent usage for consistency.

## P2 — product depth

- [ ] **All of Recall is undeveloped** — review sessions, SRS scheduling, filtered views (needs `flashcards` srs columns server-side first).
- [ ] **Notebook schema + Levi interaction audit** — `notes text[]` vs entry objects; inline `[tags]` vs real columns; how Levi reads/writes notebooks. Decide: keep flat array, or an `entries` table with typed tags (PowerSync-friendly).
- [ ] **Highlighting selects whole verses** — add intra-verse text-range selection + highlight persistence (PowerSync `highlights` table is ready, UI isn't).
- [ ] **Pericope / phrase-range copy mode** — reader chunk modes: verse, pericope (passage boundaries from Levi data), custom range copy.
- [ ] **AI fluff** — trim prompts: stricter length caps, "no throat-clearing" rules; tune CHAT_SYSTEM + VERSE_PROMPT against real outputs.

## Backlog anchors (from sitrep)

- Cross-account browser DB isolation verification (todo)
- Cost ceiling + alerts (todo)
- Redis rate limiting + double-send dedupe (open issue)
