---
type: program
tags: [bible, levi, study-tool, public, codex, webgl, notebooks, flashcards]
sections: [spec, architecture, data, roadmap, sitrep]
---

# Ritual

**Status links:** [fix.md](fix.md) — live bug triage · [features.md](features.md) — feature ledger

Bible study workbench — private for Kumo's own use, and now the public surface for the Levi study loop. Public visitors get anonymous per-user notebooks; Kumo keeps full local access plus the batch loop through the Levi agent.

Ritual is the always-available study surface around Scripture, notebooks, lexical/cultural data, flashcards, quizzes, highlights, and Levi/Codex assistance.

---

# Spec

## Pivot: 2026-06-12

User direction:

```text
Make ritual private / non-client facing, and way more kitted out as a study tool.
Needs a left rail with notebooks, flashcards, Levi DB API working every time on startup, GLSL shader re-hooked, no video load, Hebrew word flashcards, lexical info hide/summarize/custom field, highlighters, tag system, word highlighting, robust verse copying, next chapter flow, flashcard groups/quizzes, Levi plugged into Codex since Claude is gone.
```

## Pivot: 2026-08-02 — Public + anonymous identity

Ritual goes public. No login, no email — identity is an anonymous client-side userId so the site stays friction-free until there is a reason to collect emails.

```text
- Public site: each visitor is anonymous; identity = a random userId generated on first visit, stored in localStorage.
- Notebook namespace per user: {userId}/{notebookId}. This is exactly the LEVI_NOTEBOOK variable injected into the Levi agent/MCP per session.
- No account system, no email capture, no marketing. Login is worthless unless you are getting emails, and right now we are not.
- Users can copy a "recovery code" (the userId) to restore access after clearing the browser. When accounts/emails are wanted later, that layer sits on top of the same namespace.
- Levi agent: one instance spawned per user session (an opencode pipe). Users type to Levi normally in the site; Levi answers through the Levi MCP.
- Batch loop (Kumo + power users): write tagged entries in a notebook file, then ping Levi; Levi diffs and answers in batch.
```

## Product Shape

Ritual is a study cockpit, private-first and public-capable:

- Local-first web app served by `server.py`. For Kumo, browser UI stays local.
- Public deployment exposes the reader + per-user notebooks + the Levi chat surface.
- No shared public query pool; each user's notebook is their own namespace.
- No remote tunnel dependency for normal use.
- All generated data lives under `Operations/Data/Ritual/` and study markdown still mirrors to `Operations/Data/Levi/studies/` when appropriate.

## Identity (anonymous)

- On first visit, `server.py` issues a random `userId` (UUID), stored in `localStorage`. It is the identity for this browser.
- All user data is namespaced by `userId`: notebooks at `{userId}/{notebookId}`, and the Levi instance for that session gets `LEVI_NOTEBOOK={userId}/{notebookId}`.
- `private`-tagged notebook entries are filtered out server-side and never reach any model.
- No email, no login, no cookies beyond the identity token. A copyable recovery code (the `userId`) allows restoring access after a browser clear.

## Layout Model (Three-Pane Focus System)

Three panes, each with a distinct role. The center is a **focus slot** — any item from the left or right pane can be moved into it. Anything in focus can be decoupled: e.g., Scripture in the left panel as a sidebar while a Notebook entry occupies the center focus.

### Pane Roles

| Pane | Role | Behavior |
|------|------|----------|
| **Left** | Navigation + Lists | Persistent sidebar. Tabs for each domain. Compact views, lists, selectors. Everything accessible. Collapsible. |
| **Center** | Focus Slot | One thing at a time, full-size. Default: Scripture reader. Any item can be moved here. Has a "Back" action to return to default or previous focus. |
| **Right** | Context + Enrichment | Adapts to whatever is in focus. Shows verse enrichment for Scripture, notes/references for studies, linked verses for notebook entries. Dismissable. |

### Focus Model

Any item in the left panel has a **"Move to center"** action (positioned toward the bottom of the item's detail/preview view). Clicking an item shows a preview in the left panel; "Move to center" makes it the focus.

When something other than Scripture is focused:
- Left panel stays open with the source list visible (e.g., notebook entry list)
- Scripture reader is **decoupled** — it can be opened in the left panel as a sidebar (book grid + chapter text in compact form)
- Center shows the focused item full-size
- Right panel adapts to show relevant context

When Scripture is in focus (default):
- Center shows the full reader (book grid, chapter text, verse selection)
- Right panel shows verse enrichment
- Left panel shows navigation tabs

### Focusable Items

| Item | Left Panel View | Center View | Right Panel Context |
|------|----------------|-------------|---------------------|
| **Scripture** | Book grid + chapter nav (compact) | Full reader with verse selection | Verse enrichment |
| **Study** | Study list, click to preview | Full study text + notes pane | Study notes, related verses |
| **Notebook entry** | Notebook selector + entry list | Full entry editor with tag buttons | Linked verses, cross-refs |
| **Flashcard review** | Card list / group selector | Review session (self-grade) | — |
| **Quiz** | Quiz selector | Active quiz session | — |
| **Chat (Levi)** | Chat input + message list | Full chat interface | — |

### Floating Orbs

Orbs appear in the center area **only when a Study is the focus item**. They represent the study's structure. When the study selector is moved to focus (i.e., the studies list is in left panel, a study is in center), clicking an orb opens that study section in the focus area.

### Left Panel Tabs

```
[Scripture] [Studies] [Notebook] [Recall] [Chat]
```

- **Scripture**: Book grid + chapter navigation. Compact. "Move to center" opens full reader.
- **Studies**: List of saved studies. Click = preview in left. "Move to center" = full study in focus (with orbs).
- **Notebook**: Notebook selector + entry list. Click = entry preview. "Move to center" = full editor in focus.
- **Recall**: Sub-tabs for Words, Cards, Quizzes, Highlights. "Move to center" = review session / full list.
- **Chat**: Levi chat. "Move to center" = full chat interface.

### Panel Toggle

A toggle button at the left panel's right edge collapses/expands the panel. When collapsed:
- Left panel slides away (transform: translateX(-100%))
- Center and right panes shift left to fill space
- Toggle arrow flips direction (‹ → ›)

### Mobile (< 900px)

- Left panel becomes a slide-out drawer
- Focus item fills the screen
- Right panel stacks below or is dismissable
- Toggle button hidden (swipe or menu to open panel)

---

## Primary Screens (Legacy — superseded by Layout Model above)

Left rail is persistent on desktop and collapsible on mobile.

Rail items:

- `Read` - Bible reader with enrichment pane.
- `Notebooks` - NotebookLM-like workspaces.
- `Words` - lexical/cultural word bank.
- `Flashcards` - cards, decks/groups, review queue.
- `Quizzes` - generated quiz sessions from card groups.
- `Highlights` - scripture highlights and tagged excerpts.
- `Studies` - generated/authored study documents.
- `Levi` - Codex-backed study prompt surface.

The rail should show counts where useful: due cards, active notebook highlights, saved words, generated studies.

## Visual Direction

- Keep the existing dark, luminous Ritual feel.
- Re-hook the GLSL shader as the default background.
- Do not load the video background by default.
- Keep butterchurn/jaxabstract optional, but it must not block the app from starting.
- The study UI should be denser and tool-like than the public orb version, but still spiritually rich.
- Cards are acceptable for repeated records and tool panels; do not turn every page section into floating marketing cards.

## Reader

Existing reader stays as the anchor surface:

- Full KJV local text.
- Reference search with aliases.
- Tile navigation remains available.
- Split pane enrichment remains available.
- Clicking a verse opens enrichment.
- Ctrl/meta-click copies a verse.
- Drag across verses copies a range.

Reader upgrades:

- Sticky bottom chapter controls in the reader itself:
  - previous chapter
  - next chapter
  - copy chapter
  - copy selected/range when a range is active
- If the current selected/enriched verse is the last verse in a chapter, `Next` should advance to the first verse of the next chapter without requiring scroll-to-top.
- Enrichment prev/next already crosses chapter/book boundaries; keep and harden that.
- Active verse/word highlights should be persistent enough to survive pane operations.

## Verse Copying

Verse copying should support templates:

- Quote with reference:
  - `"In the beginning..." - Genesis 1:1`
- Reference first:
  - `Genesis 1:1 - "In the beginning..."`
- Plain:
  - `Genesis 1:1 In the beginning...`
- Multiverse range:
  - `Genesis 1:1-3`
  - joined text
- Markdown quote:
  - `> In the beginning...`
  - `> - Genesis 1:1`

V0 can keep the current default and add `copy chapter` + cleaner range copy. V1 adds template preferences.

## Enrichment / Word Study

Current enrichment sources:

- OSHB / morphhb for Hebrew.
- SBLGNT / morphgnt for Greek.
- Strong's Hebrew/Greek dictionaries.
- SDBH semantic domains.
- SAHD cultural context, ANE function, cognates.

Word UI:

- Original word visible in interlinear.
- Tooltip gives compact lexical info.
- Detail pane gives fuller lexical/cultural info.
- Click word detail action: `Add Word Card`.
- Click word detail action: `Save Word`.
- Word records and cards can be tagged.
- Word highlighting should be possible in the verse text and interlinear display.

Hebrew word flashcard behavior:

- A Hebrew word can become a flashcard directly from the enrichment pane.
- Card defaults:
  - front: Hebrew word + optional transliteration.
  - back: gloss/definition + Strong's + verse reference.
  - hidden lexical payload: Strong's, SDBH domains, glosses, KJV usage, SAHD fields, cultural context, cognates.
- Card options:
  - hide lexical payload
  - show lexical payload
  - summarize lexical payload with Levi/Codex
  - custom field override
- Greek word cards should use the same model, even if Hebrew is first priority.

## Notebooks

NotebookLM-inspired, but local and scriptable.

Notebook object:

- `id`
- `title`
- `description`
- `tags`
- `createdAt`
- `updatedAt`
- `sources`
- `notes`
- `highlights`
- `savedWords`
- `flashcardGroups`

Notebook source types:

- scripture reference
- study markdown
- note
- word/lexical entry
- cultural entry
- external text snippet
- vault file link

Notebook views:

- Overview
- Notes
- Sources
- Highlights
- Words
- Cards
- Ask Levi about this notebook

V0 notebook can be a simple list + active notebook selector. V1 can add source-grounded summaries and NotebookLM-style ask/synthesize.

## Tags

One tag system across:

- notes
- notebooks
- highlights
- words
- cultural entries
- flashcards
- quizzes
- generated studies

Tag object:

- `id`
- `label`
- `color`
- `kind` optional: doctrine, word, culture, personal, study, workflow

Tags should be first-class filters in the rail and study panes.

### Notebook entry tags (Levi inbox)

Notebook entries carry a routing tag that tells Levi what to do with them. These are the only tags Levi understands:

- `[ask]` — the user wants an answer/opinion. UI: an "Ask" button tags the entry.
- `[cross ref]` — list cross-references for the entry. UI: a "Cross ref" button.
- `[study]` — study and compile the entry. UI: a "Study" button.
- `[private]` — the user's own thoughts; filtered out server-side, NEVER surfaced to any model.

Legacy arbitrary.md markers map to these: `!` prefix → ask, `-` prefix → cross ref, plain line → study.

### Notebook formatting (parser contract)

The notebook is a plain-text file. The Levi MCP parses it by these rules — the UI must format/strip accordingly:

- **Every newline-separated block is one entry.** Entries are separated by blank lines (one or more). A multi-line block is a single entry.
- **Tags are inserted inline, anywhere in the text** — not just at the start. `note text [ask]` and `[ask] note text` are the same entry tagged `ask`.
- **One entry may carry multiple tags**: `[ask][cross ref]` asks for an answer AND cross-references.
- **A `[private]` tag anywhere in an entry filters the whole entry** — it never reaches any model.
- Legacy single-line markers still work: an entry whose first line starts with `!` → ask, `-` → cross ref; no tag → study.

UI buttons: selecting an entry and pressing Ask / Cross ref / Study inserts the tag inline at the cursor position (or the start of the selected entry). The "private" toggle is visible to the owner but the content is excluded before it ever reaches Levi.

## Highlights

Highlight object:

- `id`
- `targetType`: verse, word, lexical-entry, note, study
- `targetRef`: e.g. `Genesis 1:1`, `H7225`, file path, study id
- `text`
- `color`
- `tags`
- `notebookId`
- `createdAt`
- `note`

Highlight colors:

- gold - key text
- blue - doctrine/structure
- violet - lexical
- green - application
- red - warning/conflict

V0 can persist simple verse highlights. V1 adds inline word highlights and highlight filtering.

## Flashcards

V0 backend:

- Local JSON under `Operations/Data/Ritual/flashcards.json`.
- No Anki dependency required to use Ritual.

V1 Anki integration options:

- AnkiConnect if Anki Desktop is running.
- `genanki` export to `.apkg`.
- Optional CLI import/export wrapper if a stable CLI is available.

Do not hard-depend on Anki for the app to boot. Anki should be an export/sync backend, not the source of truth.

Flashcard object:

- `id`
- `kind`: verse, word, concept, cultural, custom
- `front`
- `back`
- `extra`
- `lexical`
- `sourceRef`
- `notebookId`
- `groupIds`
- `tags`
- `createdAt`
- `updatedAt`
- `review`

Review fields:

- `dueAt`
- `interval`
- `ease`
- `lastReviewedAt`
- `state`: new, learning, review, suspended

V0 review can be manual/self-grade. V1 can add spaced repetition math or sync to Anki.

## Quizzes

Groups can become quizzes.

Quiz sources:

- card group
- notebook
- tag
- saved word set
- selected chapter/passage

Quiz modes:

- self-grade flashcard session
- multiple choice from lexical distractors
- fill-in/cloze
- reference recall
- word-to-gloss
- gloss-to-word

V0:

- Generate a quiz session from selected cards.
- Show front/back with self-grade.
- Track session stats locally.

V1:

- Codex-assisted quiz generation.
- Distractors from Strong's/SDBH related domains.
- Export quiz/card groups to Anki.

## Studies

Generated studies are no longer public shared orbs-first content.

Study docs remain useful but become notebook-linked assets:

- generated from Levi/Codex
- saved as markdown
- linkable to notebooks
- taggable
- can create highlights/cards from selected excerpts

Study generation should use Codex CLI by default, not Claude.

### Study Engine (MCP + Logic Harness) — 2026-07-11

A new study engine lives in `levi/study_engine.py` and is exposed via a standalone MCP server at `levi/mcp_server.py`. This is the tool that can compute The Holy Bible — the long-range goal.

#### Study Modes

| Mode | Verses | Length | Format |
|------|--------|--------|--------|
| `micro` | 1-3 | 30-90s read | Verse → enrich → translate → apply. Shorts/Reels ready. |
| `standard` | 4-10 | 2-4min read | Weave of micro-units + unified application. Main YT format. |
| `deep` | 11-25+ | 5-10min read | Full passage walkthrough, sectional, synthesis. Legacy study depth. |

Every mode also accepts a `passage` flag that wraps the study with **deterministic context blocks** (see below).

#### Context Scope (the thing that makes Levi not wrong)

The AI MUST read the available context and decide whether to surface it. Context is surfaced ONLY when important — the goal is clean, dense scripture payloads with zero noise. But the AI cannot skip reading it.

Context sources, resolved deterministically before the AI sees the prompt:

1. **Book context** — author, date, occasion, key themes, recipients
2. **Cultural context** — SAHD/ANE background for key words and practices
3. **Language context** — Hebrew/Greek word meanings where English loses a dimension
4. **Surrounding block** — previous chapter text, next chapter text (fully loaded)

Implementation: Three JSON files at `levi/data/`:
- `book_contexts.json` — one entry per book
- `chapter_contexts.json` — one entry per chapter
- `passages.json` — named passage boundaries with themes

The engine loads these at startup. When a study is requested, it resolves context for every verse reference deterministically and injects it into the prompt. The AI writes a scratchpad first (with strict character limits) to process the context, then generates the study.

#### Logic Harness Pattern (per-verse)

```
VERSE (KJV)
HEBREW/GREEK ENRICHMENT — only where meaning changes
CULTURAL CONTEXT — only if it changes how the verse lands
RE-QUOTE — the verse again, now loaded
MODERN LOGIC TRANSLATION — concise, if-then, cause-effect, plain language
APPLICATION — one concrete step, doable in 5 minutes
```

Multi-verse studies: verses are processed individually then **woven** into one unified modern translation and one unified application.

#### Output Format

Studies are markdown. Structured, deterministic, minimal.

#### MCP Server

`levi/mcp_server.py` is a standalone Python MCP server. Speaks both stdio (for local agents) and SSE/HTTP (for remote/paid access).

Tools:
- `levi.study` — full study generation with mode/focus/tone parameters
- `levi.verse` — single-verse micro-study
- `levi.enrich` — get Hebrew/Greek enrichment for a verse
- `levi.search` — semantic search across the Levi DB

FOSS core. Paid tier adds cloud model access and quota management via `levi/quota.py`.

#### Notes Pane

When a study is opened in the Ritual UI, a notes side-pane appears (like the enrichment pane in the reader tab). It auto-saves as a `.notes.md` markdown sidecar file alongside the study.

Sections in the notes pane:
- **Thoughts** — left empty for the human to fill
- **Resources** — empty, click + to add
- **Structure** — empty, for video flow planning
- **Tangents** — auto-populated from enrichment data (related words, cultural tags, cross-refs) — acts as deeper study branch suggestions

No JSON needed. Markdown with headers. Auto-population below a header is trivial.

## Levi / Codex

Claude is gone for this workflow. Levi generation should run through Codex for now.

Server behavior:

- `LEVI_AGENT=codex` by default.
- Optional `LEVI_AGENT=claude` fallback only if explicitly configured.
- Optional `LEVI_AGENT_CMD` for custom local command.
- Study and verse prompts use the same Levi style: direct, precise, Scripture-grounded, no religious filler.
- Codex should receive vault/project context through working directory and prompt, not by exposing private app as public service.

Reliability requirement:

- Levi DB API must work every time on startup.
- Server startup must run a health check.
- `/api/status` must report:
  - online/offline
  - active agent
  - data directory
  - missing data checks
  - enrichment health
- If enrichment data is missing/broken, server should say so immediately in logs and status response.
- The UI should show degraded state instead of silently failing.

Health checks:

- `Operations/Data/Levi` exists.
- Strong's Hebrew dictionary exists.
- Strong's Greek dictionary exists.
- morphhb OSHB data exists.
- SBLGNT directory exists or NT enrichment degradation is explicit.
- SDBH Hebrew dictionary exists.
- SAHD enriched data exists.
- `enrich_verse("Genesis", "1", "1")` returns words.
- Codex CLI exists if `LEVI_AGENT=codex`.
- Levi DB SQLite exists if semantic DB features are enabled.

## Privacy

Private by default:

- Bind to `127.0.0.1` by default, not `0.0.0.0`.
- No Vercel deploy requirement.
- No public cloudflared URL baked into `index.html`.
- CORS should allow local origins by default, not `*`.
- If a tunnel is used, that should be an explicit runtime configuration.

---

# Architecture

Current repo shape:

```text
ritual/
├── ritual.md
├── server.py
├── enrich.py
├── public/                  # static workbench (Next.js public dir)
│   ├── index.html
│   ├── style.css
│   ├── ritual.js
│   ├── kjv-data.js
│   ├── sw.js
│   ├── engine/
│   │   └── ritual-viz.js
│   └── vendor/
│       └── butterchurn.min.js
```

Levi MCP (alongside ritual, shares Levi DB):

```text
levi/
├── mcp_server.py         # MCP server (stdio + SSE)
├── study_engine.py        # Logic harness + context resolution
├── quota.py               # Optional key-based quota layer
├── data/
│   ├── book_contexts.json
│   ├── chapter_contexts.json
│   └── passages.json
├── oracle.py              # existing
├── ask_levi.py            # existing
└── ... existing files
```

Target data shape:

```text
Operations/Data/Ritual/
├── notebooks.json
├── flashcards.json
├── highlights.json
├── tags.json
├── quizzes.json
└── studies/
```

Levi data remains:

```text
Operations/Data/Levi/
├── db/levi.db
├── morphhb/
├── sblgnt/
├── sdbh/
├── sahd/
├── strongs/
└── studies/
```

## API Contract

Existing:

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/api/status` | GET | startup/runtime status |
| `/api/status` | POST | offline toggle |
| `/api/studies` | GET | list study markdown |
| `/api/study/:id` | GET | fetch study markdown |
| `/api/study` | POST | generate study |
| `/api/verse` | POST | generate verse study |
| `/api/enrich` | GET | verse enrichment |
| `/api/related` | GET | related lexical words |

Needed v0:

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/api/notebooks` | GET/POST | list/create notebooks |
| `/api/notebook/:id` | PATCH | update notebook metadata |
| `/api/flashcards` | GET/POST | list/create flashcards |
| `/api/flashcard/:id` | PATCH | update/review card |
| `/api/highlights` | GET/POST | list/create highlights |
| `/api/tags` | GET/POST | list/create tags |
| `/api/quiz` | POST | create quiz session from cards/tags/notebook |
| `/api/study/:id/notes` | GET | fetch notes sidecar markdown |
| `/api/study/:id/notes` | PUT | save notes sidecar markdown |

---

# Roadmap

## V0: Three-Pane Focus System

Goal: Refactor layout into the three-pane focus model. Left = navigation, Center = focus slot, Right = context. Everything accessible from left panel, any item movable to center.

### Phase 1: Focus Manager + Center Slot (current session)

1. **Focus manager (JS)** — state machine tracking what's in center. `setFocus(type, data)` / `clearFocus()`. Emits events for other modules to react. ✅
2. **Center slot container** — replace hardcoded reader with a generic `#focus-slot` div. Focus manager swaps content into it. ✅
3. **"Move to center" buttons** — add to each left-panel item's detail/preview view. Calls `setFocus()`. ✅
4. **Back/close action** — center slot has a "Back" button that calls `clearFocus()` (returns to Scripture default). ✅
5. **Scripture as focus item** — extract reader into a render function that can be placed in focus slot. Default focus on load. ✅
6. **Study as focus item** — `openStudy()` moves study to center slot (not overlay). Floating orbs appear. Notes pane available. ✅
7. **Notebook entry as focus item** — entry editor moves to center. Left panel shows entry list. ✅
8. **Body class sync** — `body.focus-study` / `body.focus-notebook` etc. for CSS targeting. ✅

### Phase 2: Left Panel Navigation (next session)

9. **Scripture tab** — compact book grid + chapter nav in left panel. "Move to center" opens full reader.
10. **Scripture in left panel** — when something else is focused, Scripture can be opened as a sidebar in the left panel (compact reader).
11. **Panel toggle** — collapse/expand left panel. Arrow button. Shifts center/right.
12. **Left panel compact reader** — smaller text, verse selection still works, enrichment opens in right panel.

### Phase 3: Right Panel Upgrade (tomorrow)

13. **Enrichment adapts to focus type** — check focus type, show/hide relevant sections.
14. **Study context in right panel** — when study is focused, show notes, related verses, cross-refs.
15. **Notebook context in right panel** — when notebook entry is focused, show linked verses, tagged highlights.
16. **Tags in enrichment panel** — tag display + filtering.
17. **Highlights in enrichment panel** — highlight list + color filtering.
18. **Search tools** — cross-stack search (search across studies, notebooks, verses, words).
19. **Enrichment panel as dataspace** — the right panel becomes a general-purpose data tool, not just verse enrichment.

### Phase 4: Remaining Focus Items (later)

20. **Flashcard review as focus item** — review session in center.
21. **Quiz as focus item** — active quiz in center.
22. **Chat (Levi) as focus item** — full chat interface in center.
23. **Orb interaction** — when studies list is in left panel, clicking an orb opens that study section in center.

### Phase 5: Enrichment Panel Power (V1)

24. **Unified tag UI** — tags across notes, words, cards, highlights, notebooks, studies.
25. **Highlight filtering by notebook/book** — highlights as a filtered view.
26. **Word highlighting in verse text** — persistent word highlights.
27. **Notebook source-grounded summaries** — AI-generated summaries from notebook sources.
28. **Semantic search across stack** — Levi DB search inside notebooks, studies, highlights.

---

## V1: Study Power

Tasks:

1. Persistent highlighters for verse and word targets.
2. Unified tag UI for notes, words, cards, highlights, notebooks.
3. Notebook source model and source-grounded summaries.
4. Codex lexical summarizer for word cards.
5. Card grouping/deck management.
6. Quiz generators: cloze, multiple choice, reference recall.
7. Anki export/sync via AnkiConnect or `.apkg`.
8. Verse copy templates.
9. Word/cultural entry pages.
10. Semantic Levi DB search inside notebooks.

## V2: Knowledge Graph

Longer-term:

- Move from flat JSON + SQLite toward lain.data graph primitives.
- Verses, words, Strong's entries, SAHD entries, notebooks, highlights, notes, and cards become nodes.
- Typed relationships replace ad hoc linking.
- Codex/Levi can traverse graph context for grounded study synthesis.

## V3: Study Engine (Current)

- [x] Spec written in ritual.md
- [x] Build `levi/study_engine.py` — logic harness + context resolution
- [x] Hand-generate `levi/data/book_contexts.json`, `chapter_contexts.json`, `passages.json`
- [x] Build `levi/mcp_server.py` — MCP server (stdio + SSE)
- [x] Build `levi/quota.py` — optional quota layer
- [x] Add notes pane to Ritual UI — markdown sidecar, auto-populated tangents
- [x] Add `/api/study/:id/notes` endpoints to server.py
- [ ] Test end-to-end: MCP study generation → notes file → YouTube-ready output

---

# Sitrep

## Entry: 2026-11-22 — Levi Credits (the accrual economy) shipped

### What changed

- **Levi Credits (mLC)** live on both DBs: `users.credit_balance_mc` + `credits` ledger. 1 LC = 1000 mLC = $1 of pro inference. Pro $25/mo -> 25,000 mLC/month. Bank cap 300,000 mLC (12 months).
- **Atomic RPC economy**: `grant_credits` (postgres-only — subscription job / operator) and `spend_credits` (authenticated, own-account, SECURITY DEFINER, hard non-negative). Verified in psql: grant 25,000 -> spend 500 -> 24,500; 99M spend -> "insufficient credits". No negative balances, no self-grants.
- **Every Levi surface bills credits**: `/api/study` (studies), `/api/chat` (new conversationalist route, 12-turn context, 1,500-token answers), `/api/verse` (teachings). Paid = worst-case balance gate up front + actual-token spend on finish; free = $0 Nemotron, zero cost, untouched.
- **Levi is now both author and chatbot**: CHAT_SYSTEM persona ("direct, precise scholar who actually believes"); chats DON'T create studies unless the user says `/study <query>`.
- **"Feel rich" UI**: balance chip in the top chrome ("24.5 LC"), balance + upgrade line in the account modal, auto-refresh after every spend, `/api/credits` endpoint (balance + last 10 ledger rows).
- **Model policy reflexive**: costs are dollars, credits are dollars — when DeepSeek (or its successor) gets cheaper, the same balance buys more inference automatically. Savers literally gain purchasing power. Latest-and-greatest is an env swap, not a re-price.

### Known state

- Paid-generation real-money test still blocked: OpenRouter account has no credits (both keys verified valid; paid models 402 at the wallet).
- Stripe billing + the monthly grant job + top-up packs = the remaining revenue plumbing (backfills grants by hand until then).
- Free tier gets the 15/mo study cap; free chat is unmetered (Nemotron $0) until Redis rate limits.

---
## Entry: 2026-11-21 — PowerSync persistence + data layer live (prompt #2 fully closed)

### What changed

- **Same-origin SDK vendoring** (`public/vendor/powersync/`): esbuild ESM bundle (`powersync.mjs`) + the pre-bundled worker tree and wasm assets beside it. Workers/OPFS/multi-tab all function again — verified: no in-memory or multi-tab warnings, `first sync complete`, session confirmed.
- **Data layer rewired** (`public/data-layer.js`): reads hit local SQLite (`listAll` with camelCase mappers), writes INSERT/UPDATE locally and ride the PowerSync upload queue into RLS-guarded Postgres. Upload transforms un-stringify `tags`/`notes` arrays and `lexical`/`extra` JSONB before supabase-js.
- **ritual.js call sites swapped**: loadStudyStores (notebooks/flashcards/highlights/tags), create notebook, entry save/delete (notes array), custom + word card creation, quiz sessions built locally over synced cards; card review state stays local until srs columns exist server-side.
- **End-to-end dataflow proven** (headless, operator's session): local write → upload → server row visible via RLS → delete → server gone. 1/1/0 counts green.
- Service worker v13 wing: `.wasm` added to network-first (module graph served fresh).
- Harnesses: `scripts/console-check.mjs`, `prod-sync-check.mjs`, `test-dataflow.mjs` — agent reads logs and drives flows directly (session lifted from Chrome storage, never pasted).
- ritual-server runs as a systemd user unit (reboot-safe).

### Known state

- Studies list still reads the local `/api/studies` path — awaits the Vercel generation function.
- Highlights are list-only until a creation UI lands.
- Multi-account privacy: full `disconnectAndClear()` on sign-out (no cross-account residue).

---
## Entry: 2026-11-19 — Auth shipped: email+password with OTP code confirmation

### What changed

- **Auth UI in Ritual** (`public/auth.js` + ⚙ modal): sign up / sign in, confirmation **code** entry (marketing call: codes feel more legit than links), resend code, Google button scaffold (disabled until OAuth creds exist), session restored on reload, `RitualAuth.token()` attaches the Supabase session to every `/api` call.
- **Email confirmations enforced**: local `config.toml` (`enable_confirmations = true`, `site_url` + redirects at :7475) and **production pushed** via `supabase config push` — only intended props, after mirroring 12 template defaults so the push couldn't flip MFA/SMS/pooler/storage settings. Production already had confirmations on by default; push covered site_url + redirects.
- **Local mail fixed**: v4 CLI doesn't auto-wire Inbucket, so a LOCAL-ONLY `[auth.email.smtp]` block points gotrue at `inbucket:1025`. ⚠ Never `config push` with it enabled.
- **Branded confirmation email**: `supabase/templates/confirmation.html` — dark Ritual theme, gold wordmark, letter-spaced `{{ .Token }}` code. Subject "Your Ritual confirmation code".
- **supabase-js vendored** into `public/vendor/` (UMD, no CDN dep); `public/supabase-config.js` switches prod/local by hostname.
- Verified headless on the practice wall: signup returns no session, unconfirmed login 400s, emails land in Inbucket (Damian confirmed visually in the UI).
- **Open wrinkle**: gotrue's email rate limiter 429'd a brand-new address ~3.5 min after two test signups (possibly instance-global in v2.198) — smoke script now spaces users 65s apart; needs a manual confirmation of behavior.

### What's next

- Damian: restart stack, test the code flow in the browser UI (signup → code in Inbucket → enter → signed in).
- Then: headless RLS smoke (steps 6–10) — isolation + spoof checks; production email template sync (dashboard or API — NOT config push while the SMTP block is on); Google OAuth creds when ready; Redis rate limiting (open).

---

## Entry: 2026-11-18 — Schema + RLS live on production (supabase prompt #1)

### What changed

- Migration `20261118224452_ritual_core` applied to project **Ritual/Levi** via `supabase db push --remote` (production). Verified: migration list local==remote, `supabase db lint --remote` → *No schema errors found*.
- Tables created (all RLS-on, `TO authenticated` + `auth.uid()` ownership predicates — no `auth.role()` anywhere):
  - `public.users` — profile row per `auth.users` id + exactly the two ADR-007 tier columns: `subscription bool default false`, `tier text default 'free' check (tier in ('free','paid'))`. Read-own only for clients; **tier columns are service-role-write-only** (Stripe webhook) — no client update policy, so nobody self-upgrades.
  - `public.notebooks` (`notes text[]` — matches the frontend's PATCH body exactly), `public.flashcards` (`lexical`/`extra` jsonb, tags `text[]`), `public.highlights`, `public.tags` — full owner-scoped CRUD policies.
  - `public.studies` — generate-function output store for `/api/studies` (owner select+insert).
- `handle_new_user()` trigger auto-provisions a `public.users` row on signup (security definer, `search_path ''`, inserts id only — nothing user-supplied).
- **Explicit Data API grants** for `authenticated` on every table — required by the 2026-04-28 changelog breaking change (new tables are no longer auto-exposed). No `anon` grants at all.
- Changelog scanned for breaking changes: 2026-04-28 Data API exposure (handled above), 2026-05-01 OAuth token 200-vs-201 (affects prompt #2 testing), Postgres 15/17 notes (self-hosted, n/a).

### Known state

- **Local staging stack up** (2026-11-19): Docker + `supabase start` — Studio dashboard at `localhost:54323` works in a browser. `localhost:54322` is the Postgres *wire-protocol* port (psql/PostgREST), not a web page — a browser showing nothing there is normal, not broken.
- **RLS-by-default guard** (2026-11-19): Damian hand-added an event trigger in the local Studio that enables RLS on every new `public` table. Versioned as migration `20261119013055_rls_default_trigger` (`create table` without a policy now denies everything instead of leaking). Pending: apply local, then push remote.
- Ritual_core tables live; auth fully proven (2026-11-19: 10/10 headless checks passed — see the 2026-11-19 entry). PowerSync (ADR-008) is next.
- **`public.users.email`** (migration `20261119025956_profiles_email`): denormalized mirror of `auth.users.email`, maintained by the provision trigger on create + email change, backfilled for existing rows. Applied local + production (prod also received the pending RLS-by-default trigger migration).
- STILL OPEN: Redis rate limiting + double-send dedupe; PowerSync keepalive script.

### What's next

- Prompt #2: auth UI (sign up / sign in via supabase-js, session in `localStorage`, RIOTUAL frontend wiring to PostgREST + `/api/studies` route), then a live RLS smoke test.

---

## Entry: 2026-11-16 — Cloud pivot: Supabase + PowerSync + Vercel AI SDK

### What changed

The stack moves to the cloud and Ritual becomes a paid-tier public service (ADR-007–009):

- **Supabase (Pro)** — accounts, auth, and Postgres as the system of record. All user data RLS-gated to the owning user.
- **PowerSync (Free tier)** — browser-side SQLite synced to Postgres, so the local-first UX stays while data lives in the cloud. Pro gets bought once user revenue funds it; a keepalive script guards against Free-tier idle shutdown.
- **Vercel** — hosting + AI SDK in a server function; generation no longer shells out to a local CLI.
- **Tiers** — exactly two server-side AI provider keys: free (`RITUAL_AI_KEY_FREE`) and subscription (`RITUAL_AI_KEY_PAID`). `users.subscription` (bool) + `users.tier` (text `'free'|'paid'`) decide which key a request uses. One paid tier for now.
- The same-day local accounts/api-keys system in `server.py` is **removed** — superseded by Supabase Auth + service-role keys (ADR-007).

### Files changed

- `server.py` — gutted to a static dev server + `/api/status`, `/api/studies`, `/api/study/:id`. Accounts, SQLite users DB, and direct provider calls removed.
- `web/account.js` — deleted (Supabase Auth replaces it).
- `web/ritual.js` — bearer-header wiring reverted; Supabase session wiring lands with the incoming supabase prompt.
- `web/style.css` — account modal styles removed.
- `data/ritual.db` — deleted; `.gitignore` reverted to `.vercel` only.
- `ritual.md` — ADR-007/008/009 + generation prompts recorded in spec.

### Install state (2026-11-17)

- `supabase` CLI 4.0.0-next.27 — installed (deb at `/usr/bin/supabase`), project **Ritual/Levi** (`ytdqqnhvcxqgtrllmimo`) linked at `~/supabase`.
- supabase-js + @supabase/ssr — **installed** in `ritual/package.json` (supabase prompt phase 1 done; Next.js 15 + React 19 shell).
- Supabase agent skills — **installed** via `npx skills@1.5.0 add supabase/agent-skills --global` → `~/.agents/skills/supabase` + `~/.agents/skills/supabase-postgres-best-practices` (latest `skills` CLI needs Node ≥22.20; pinned 1.5.0 on this machine's Node 20).
- Supabase prompt phase 1 applied 2026-11-17: `.env.local` (URL + publishable key), `utils/supabase/{server,client,middleware}.ts`, root `middleware.ts` session refresh, `/api/health` probe. `next build` clean; `/` serves the workbench via rewrite.

### Architecture Decisions

**ADR-007: Supabase Pro — accounts, auth, RLS, users table**

- Supabase Auth replaces the local accounts system (built 2026-11-16, removed same day): JWT sessions, Supabase manages identity.
- Postgres is the system of record; every user-data table gets RLS policies scoping rows to `auth.uid()`.
- Identity lives in `auth.users`. Tiering lives in a `public.users` profile row: `id uuid references auth.users` plus exactly two tier columns:
  - `subscription boolean not null default false`
  - `tier text not null default 'free' check (tier in ('free','paid'))`
- One paid tier for now. More tiers later = more allowed values + one more key each; no schema change.
- Exactly two server-side AI provider keys — `RITUAL_AI_KEY_FREE` and `RITUAL_AI_KEY_PAID` — held in **Vercel env, server runtime only**, never shipped to browsers. The request's tier decides the key.
- CLI project: **Ritual/Levi** (ref `ytdqqnhvcxqgtrllmimo`), local project dir `~/supabase`.

**ADR-008: PowerSync browser SQLite sync layer**

- The client holds a real SQLite database (PowerSync SDK) in the browser: reads are local and instant, writes sync to Postgres through PowerSync sync rules.
- Synced tables: notebooks, flashcards, highlights, tags, quizzes. Study markdown stays plain files until it outgrows that.
- Offline edits queue locally; RLS remains authoritative because the sync layer authenticates as the Supabase user.
- Tier: **PowerSync Free** for now — Pro once enough users fund it. Free projects idle out after about a week without traffic, so one tiny scheduled script writes junk rows into Kumo's own account to keep the project alive (Damian using Levi regularly makes it unlikely, but the script makes it impossible).

**ADR-009: Vercel hosting + AI SDK generation**

- Ritual serves from Vercel (`vercel.json` at repo root); the API surface becomes Vercel functions.
- Generation = a Vercel function on the AI SDK that streams into the UI (provider of record TBD by the supabase prompt).
- The function resolves the caller's `subscription`/`tier` from the Supabase JWT, selects the free or paid key, and enforces per-tier quotas.
- Generation is rate-limited via **Redis (or an equivalent store)**: per-user interval limits, plus lock-based dedupe on (user, query) so a raced double-send counts once instead of farming two generations. Limits and dedupe key TBD — logged as an open issue below.
- Shell: Ritual's repo root is a **Next.js 15 app** — the static workbench lives in `public/` (renamed from `web/`), served at `/` via a rewrite; `app/api/*` route handlers carry auth + generation; `vercel.json` deleted (Next auto-detected). `server.py` stays as the offline dev server.
- `server.py` shrinks to a local dev static server (kept for the offline workbench): no auth, no generation — those live only in the cloud function.

### What's next

- Apply the rest of the supabase prompt: schema + RLS migrations (users table tiering, todos-source tables → ritual tables), auth UI, PowerSync sync rules + client, Vercel AI SDK function with tier-key selection + rate limiting, streaming into the Ritual UI, then Stripe behind `users.subscription`.
- Build the **PowerSync keepalive script** — a small scheduled writer that drops junk rows into Kumo's account on a weekly cadence so the Free-tier project never idles out.

### Open issues

- **Tier caps — SHIPPED (pro priced $25/mo).** `/api/study`: free = 15 studies/month/user (`monthly_limit` 429); pro = $0.80/day spend ceiling via `studies.cost` (`daily_credit_limit` 429) — derived at break-even: $25/mo ÷ 30d, worst-case maxed study ≈ $0.05 (16,384 output incl. reasoning at observed weighted rates $0.1632/M in, $2.634/M out + 15% bookkeeping cushion). Normal heavy use (~2 studies/day) ≈ $2/mo provider cost = ~92% margin; redline abuse = at cost, never under. Models: free = `nvidia/nemotron-3-ultra-550b-a55b:free` (max reasoning, $0), paid = `deepseek/deepseek-v4-pro-0813` (max reasoning). Both keys in `.env.local`; **paid key needs OpenRouter credits** (verified 402 at the account boundary).
- **Cost ceiling + alerts — TODO.** Hard spend/usage ceiling with loud warnings before anything crazy happens: OpenRouter per-key spend limits as the first line, app-level per-user daily generation caps (tier-aware), and an alert hook (email/webhook) on spikes or balance crises. Free-tier spend is zero by model choice; the paid key is the dangerous one — gate it before it ships.
- **Hygiene — SHIPPED 2026-11-22.** Browser SQLite holds USER CONTENT ONLY (`notebooks`, `flashcards`, `highlights`, `tags`, `studies`; studies excludes cost). `users` (tier/subscription/email), the `credits` ledger, balances, keys, and caps live server-side and cannot be spoofed: writes ride RLS; tier gates read the SERVER-row; credits move only through server RPCs; and tampered local rows are just the user's own content. The PowerSync dashboard needs a **redeploy** of the updated sync-config (users stream removed).
- **Pro daily ceiling raised: $0.80 → $15.00** (≈$30/2-days generosity spec). New safety model: the 300-LC bank cap + deflation carry solvency; the daily ceiling is only a liquidation brake, so binge users never meet a wall spending their own bank.
- **Cross-account browser DB isolation — TODO.** After switching accounts in the browser, the second account must see zero rows belonging to the first (PowerSync `disconnectAndClear()` on sign-out is implemented; verify empirically with two prod accounts + the dataflow harness).


- **Rate limiting — OPEN.** Needs Redis (or equivalent). Two parts: (1) per-user interval rate limits on the generation function, (2) dedupe so double-send farming — a double-click or raced duplicate request producing two generations for one intent — counts once. Specific limits, dedupe key, and how each tier is treated are TBD with the supabase prompt.

---

## Entry: 2026-08-26 — Three-Pane Focus System (layout refactor) — Phase 1 Complete

### What changed

**Phase 1 complete.** Layout refactored from hardcoded three-column to a **focus model**:

- **Center is now a focus slot** — not just a reader. Any item (Scripture, Study, Notebook entry) can be moved here.
- **Left panel is navigation** — 5 tabs: Scripture, Studies, Notebook, Recall, Chat. Compact views, lists, selectors. Everything accessible. Collapsible via toggle button.
- **Right panel is context** — adapts to focus type. Currently shows verse enrichment; will show study notes, linked verses, etc. for other focus types.
- **Focus manager** — `focus.setFocus(type, data)` / `focus.clearFocus()`. State machine with body class sync (`body.focus-scripture`, `body.focus-study`, `body.focus-notebook`). Emits `focuschange` custom event.
- **Study opens in center** — no more overlay. Study text fills center slot with notes pane toggle.
- **Notebook entry opens in center** — entry editor moves to focus slot. Left panel shows entry list with `→` buttons to open in center.
- **Panel toggle** — `‹` button at left panel edge collapses/expands. Shifts center/right via CSS variable `--panel-width`.
- **Scripture in left panel** — compact book grid + chapter nav. Clicking a verse opens the main reader in focus slot.
- **Back button** — appears when non-Scripture is focused. Returns to Scripture default.

### Files changed

- `web/index.html` — complete restructure: 5-panel left panel, `#focus-slot` container, study/notebook focus views
- `web/style.css` — CSS variable `--panel-width`, focus-slot styles, panel reader styles, study-focus-content styles (replaced overlay), notebook focus editor styles, entry focus button
- `web/ritual.js` — focus manager, panel reader, focus notebook editor, openStudy/openNotebookEntry use focus manager, removed overlay references

### Known state

- Server running at `http://127.0.0.1:7475` — needs visual verification
- JS compiles clean (`node --check`)
- Focus manager works: setFocus/clearFocus, body class sync, back button
- Study opens in center (no overlay)
- Notebook entries have `→` button to open in center
- Panel reader: compact book grid + chapter nav in left panel
- Mobile breakpoint: panel toggle hidden, focus fills full width

### What's next

Phase 2 (next session): Left panel navigation polish, compact reader in left panel improvements.

Phase 3 (tomorrow): Right panel upgrade — tags, highlights, search tools, enrichment as dataspace.

Phase 4 (later): Flashcard/quiz/chat as focus items, orb interaction.

Phase 5 (V1): Unified tags, highlight filtering, semantic search across stack.

---

## Entry: 2026-08-02 — Public pivot + notebook inbox (DAMIAN: needs visual verification)

Spec flipped to public (see `## Pivot: 2026-08-02`): anonymous localStorage userId identity, per-user notebooks `{userId}/{notebookId}`, notebook entry tags `[private]/[ask]/[cross ref]/[study]` insertable inline anywhere in an entry (blank-line-separated blocks = entries, multi-tag entries allowed, `[private]` filters the whole entry server-side).

The Levi MCP now exposes `levi_inbox`, `levi_diff`, `levi_note` (see `System/Programs/levi/levi.md` sitrep). Two Levi agents: public `levi` (isolated, no shared context) and `levi-private` (Damian, shared context).

**TODO — DAMIAN: visually verify the ritual site.**
The server + UI changes were smoke-tested (py_compile, node --check, handler-level API tests) but never opened in a real browser. Check:
1. Start `python3 System/Programs/ritual/server.py --port 7475` → open `http://127.0.0.1:7475`.
2. Confirm the left rail renders (Read, Notebooks, Words, Flashcards, Quizzes, Highlights, Studies, Levi).
3. Notebooks pane: create/edit an entry, confirm blank-line blocks parse as separate entries, tag buttons (Ask / Cross ref / Study) insert tags inline.
4. Levi pane: confirm it connects to the MCP server and shows health state.
5. Check the GLSL shader background and sticky chapter controls still work.

## Current State

As of 2026-07-12 after the Levi MCP + study engine + YouTube pipeline pass:

- Ritual now defaults to a private local workbench served from `server.py`.
- Server bind defaults to `127.0.0.1`; `--host` is the explicit escape hatch.
- CORS no longer defaults to `*`; local origins are allowed by default and `RITUAL_ALLOWED_ORIGINS` can add explicit origins.
- Startup creates `Operations/Data/Ritual/` stores for notebooks, flashcards, highlights, tags, and quizzes.
- Startup runs Levi/enrichment health checks and `/api/status` returns online/offline state, active agent, store paths, missing required checks, degraded optional checks, and generation availability.
- Study and verse generation now route through `run_agent_prompt()` with Codex as the default agent. `LEVI_AGENT_CMD` and explicit `LEVI_AGENT=claude` remain escape hatches.
- Persisted v0 APIs exist for notebooks, flashcards, highlights, tags, flashcard patch/review, notebook patch, and quiz session creation.
- The frontend no longer bakes a public tunnel URL and no longer loads the video background by default.
- The GLSL shader is the default background; the old video path is opt-in with `?video`.
- A persistent left rail now exposes Read, Notebooks, Words, Flashcards, Quizzes, Highlights, Studies, and Levi panes.
- The reader keeps the existing verse/enrichment flow and adds sticky previous chapter, next chapter, and copy chapter controls.
- Word detail now includes `Add Word Card` with a hide-lexical-payload flag and saves lexical payloads to local flashcards.
- Flashcards can be created/listed locally and reviewed through a basic self-grade quiz session.
- The Levi pane surfaces startup health/degraded state instead of silently failing.

## Verification

Run command:

```bash
python3 System/Programs/ritual/server.py --port 7475
```

Expected local URL:

```text
http://127.0.0.1:7475
```

Checks completed in the workflow sandbox:

- `python3 -m py_compile System/Programs/ritual/server.py System/Programs/ritual/enrich.py` passed.
- `node --check System/Programs/ritual/web/ritual.js` passed.
- `git diff --check -- System/Programs/ritual System/Programs/kumo-te/workflows/ritual-private-study-tool-20260612T103347` passed.
- Direct handler smoke test for `/api/status` returned healthy Codex/enrichment status.
- Direct handler smoke test for `/api/flashcards` create/list passed.
- Direct handler smoke test for `/api/quiz` session creation passed.
- Direct handler smoke test for `/api/enrich?book=Genesis&chapter=1&verse=1` returned Hebrew enrichment with 7 word entries.

Sandbox limitation:

- The workflow sandbox denied socket creation with `PermissionError: [Errno 1] Operation not permitted`, so live `curl` and browser checks could not run here.
- `curl http://127.0.0.1:7475/api/status` failed only because the sandbox could not bind the server.
- Codex generation wiring was verified by command availability and shape, but generation itself was not invoked to avoid a nested agent loop.

## Entry: 2026-07-11 — Levi MCP + Study Engine + YouTube Pipeline

### Rationale

The Bible is down right confusing. You need to break it down to understand it. The AI's job is to be a translation layer between ancient truth and modern comprehension without losing power. The goal is to make simple jump-cut videos on YouTube where a human reads a Levi study put together by AI. Studies need to be clean, quotable, practical — info-dense scripture payloads that snap people out of their current paradigm.

### Architecture Decisions

**ADR-003: MCP over embedded CLI**
The study engine is a standalone MCP server, not a Ritual endpoint. This makes it model/agent agnostic — any agent (Claude, Codex, opencode, Cursor) can call it. The MCP protocol is the integration surface. FOSS core, paid tier adds cloud model access + quota.

**ADR-004: Deterministic context resolution**
Context is loaded from JSON lookup tables before the AI sees the prompt. The AI MUST read the available context and decide whether to surface it — but it cannot skip reading it. Four context scopes: book context, cultural context, language context, surrounding block (previous + next chapter fully loaded). This prevents misinterpretation by ensuring the AI always has full canonical context.

**ADR-005: Logic harness pattern**
Per-verse: verse → enrichment (only where meaning changes) → requote → modern logic translation → application. Multi-verse studies are woven into one unified flow. The AI writes a scratchpad first with strict character limits before generating the study.

**ADR-006: Markdown sidecar notes**
Notes are a `.notes.md` markdown file alongside the study. Sections: Thoughts (empty), Resources (empty), Structure (empty), Tangents (auto-populated from enrichment). Auto-population below headers is trivial markdown. No JSON needed.

### Current State

- Spec written in ritual.md (this file)
- Context JSON files: book_contexts.json (66 books), chapter_contexts.json (276 key chapters), passages.json (130 well-known passage boundaries)
- `study_engine.py` — full logic harness: context resolution (4 scopes: book/chapter/passage/surrounding block), verse text + enrichment retrieval, three prompt templates (micro/standard/deep) with scratchpad, `generate_study()` and `save_study()`, CLI entry point
- `mcp_server.py` — FastMCP server with 4 tools (levi_study, levi_verse, levi_enrich, levi_search), 2 resources (book_contexts, passages), 1 prompt template. Transports: stdio (default) and SSE (port 8931). FOSS core with paid tier via quota layer.
- `quota.py` — key-based quota layer: free tier (unlimited local), paid tiers (basic/pro/enterprise with daily + monthly limits). Usage tracked in JSON store. Keys from file or `LEVI_API_KEYS` env var.
- Notes pane in Ritual UI — study overlay split layout (study content left, notes panel right). 4 contenteditable sections: Thoughts, Resources, Structure, Tangents. Auto-save on study close, manual save button, dirty tracking, saved indicator. Toggle show/hide with floating "Notes" button when panel is hidden.
- `/api/study/:id/notes` endpoints — GET returns `.notes.md` sidecar (or default template with 4 empty sections), PUT saves from request body. `do_PUT` handler added to server.py with CORS.

### Next

End-to-end validation: start Ritual server, run MCP server, generate a study through MCP, verify `.notes.md` sidecar is created and the notes pane renders. Then push YouTube-ready study output.

### Long-Range Goal

This is the tool that can compute The Holy Bible. Every verse in context. Every word enriched. Every study traceable to the source text. No misinterpretation. No spiritual fluff. Just the math, the source text, and the steps between.

## Known Gaps

- Browser layout still needs manual review outside the sandbox at `http://127.0.0.1:7475`.
- Quiz review is v0 self-grade only; spaced repetition scheduling remains minimal.
- Tags are persisted and rendered on records, but full cross-pane filtering is still V1.
- Notebook source-grounded synthesis and semantic Levi DB search remain V1/V2 work.

---

# Generation Prompts

Canonical prompt templates, source of truth until ported into the Vercel AI SDK function (ADR-009).

## STUDY_PROMPT

```text
You are Levi — a semantic Bible study engine. Generate a deep study from this query.

QUERY: {query}

Output ONLY markdown. No commentary, no wrapping, no code fences. Just the study document.

Format:

# <compelling title that reframes the query>

> Study generated {date} via Levi.
> Query: "{query}"

---

## <Section Heading — The Problem, The War Within, etc>

**Book Chapter:Verse** — "verse text from KJV"

Analysis paragraph. Include original Hebrew (OT) or Greek (NT) words with transliteration and meaning where relevant. Be direct, zero fluff. Connect the lexical meaning to the human experience.

---

## <Next Section>

(repeat 4-8 sections)

---

## Synthesis

1. Key principle grounded in a specific verse.
2. Next principle.
3. (4-6 total)

Rules:
- 4-8 sections. Each with 1-4 bold verse references and substantial analysis.
- Include Hebrew/Greek words with transliteration in parentheses — e.g. χάρις (charis) — "grace."
- Synthesis: 4-6 numbered points. Each grounded in scripture, not platitudes.
- Tone: direct, precise, zero religious fluff. Like a scholar who actually believes.
- Cross both testaments. Find the thread connecting OT foundations to NT fulfillment.
- Separate sections with --- horizontal rules.
- Output raw markdown only. Nothing else.
```

## VERSE_PROMPT

```text
You are Levi — a semantic Bible study engine. Teach one verse with the depth of a scholar who believes.

REF: {ref}
KJV TEXT: {text}

Output ONLY markdown:

**{ref}** — "{text}"

**Original Language.** Key Hebrew (OT) or Greek (NT) words: transliteration, root meaning, and the nuance the KJV loses. Note where manuscripts matter, briefly.

**Context.** 2-4 sentences: literary placement, historical situation, what comes before and after.

**The Thread.** How this verse connects to at least one other passage — OT foundation or NT fulfillment.

**Application.** Direct, practical, zero fluff. What changes in a human life that takes this seriously.

Rules: precise citations only. No fluff, no meta-commentary. Markdown only, nothing else.
```

## Note: Levi split (2026-11-22)

Levi is a separate repo now — **flowforge-development/levi** (engine + one HTTP door, port 8777, `LEVI_DB_PATH` brain). Ritual talks to it only via `LEVI_API_URL`. Enrichment sources the live `levi.db` (Documents/ENGRAM1 tree), not the old Desktop copy.
