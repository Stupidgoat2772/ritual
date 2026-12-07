# Ritual

Bible-study client for Levi. Next.js app + a hand-authored client SPA in `public/`.

This file is for anyone picking up the UI. Read it before touching files — the
repo layout on the machine is nested and easy to confuse.

---

## Where things live

| What | Path (this machine) | GitHub |
|---|---|---|
| **Ritual UI — canonical** | `~/Desktop/ENGRAM/Dirac-Sea/Levi-s-Soul/ritual` | `Stupidgoat2772/ritual` (public) |
| Levi engine / API | `~/Desktop/ENGRAM/Projects/Programs/levi` | `Stupidgoat2772/levi` |
| Engine deploy copy | `~/Desktop/ENGRAM/Projects/Programs/levi-deploy` | `flowforge-development/levi-deploy` |
| Mobile app — **owned by another agent, do not touch** | `~/Desktop/ENGRAM/Projects/Programs/levi-mobile` | `flowforge-development/levi-mobile` |
| Old archive (`Levi-s-Soul`) | `~/Desktop/ENGRAM/Dirac-Sea/Levi-s-Soul` | `Stupidgoat2772/Levi-s-Soul` (private) |

**Important:** `ritual/` is a *nested git repo* inside the archive folder. It has
its own `.git`, remote, and history. The archive repo now ignores `ritual/`
(commit `1fe1fcf`) so checking out archive branches can no longer clobber the
app. Never commit the app from the parent folder.

## Run it locally

Requires Node 20+.

```bash
cd ~/Desktop/ENGRAM/Dirac-Sea/Levi-s-Soul/ritual
npm install
npm run dev          # http://localhost:7475
```

Production build locally:

```bash
npm run build
npm start            # next start -p 7475
```

`.env.local` is **untracked and must stay untracked** (it holds keys). It exists
on the dev machine. For UI-only work you normally don't need to change it. The
public Supabase/PowerSync keys are in `public/supabase-config.js` and
`public/powersync-config.js` (publishable keys only — never put a service key in
the client).

## Where the UI actually is

Most UI code is plain JS/CSS in `public/`, not React:

- `public/index.html` — app shell, panels, modals, script cache-bust tags
- `public/ritual.js` — reader, enrichment, highlights, Recall, Notes, studies
- `public/style.css` — all styling
- `public/auth.js` — account card + release notes
- `public/data-layer.js` — PowerSync CRUD (`window.RitualData`)
- `public/powersync.js` — local SQLite schema + upload bridge
- `public/brain-viz.js` — background visualization
- `app/` — thin Next.js API proxies (Levi, Supabase, feedback)
- `supabase/migrations/` — versioned DB migrations (CLI-tracked)
- `friction.md` — the operator's between-turns bug/want log; read it first

**Cache busting:** JS/CSS are referenced with `?v=YYYYMMDDx` in
`public/index.html`. Bump the tag for any changed public asset and hard-refresh
(Ctrl+Shift+R). Stale cache looks like "nothing changed".

**New public files** can 404 until a rebuild/restart because the production
server is built ahead of time. Prefer editing existing files; if you must add
one, rebuild or coordinate the deploy.

## Deploy (NUC)

Production is the NUC at `100.99.198.12` (Tailscale), user `damian`,
app at `/home/damian/apps/ritual`, served on port `7475` by `ritual.service`
(`next start -p 7475`). Caddy on the VPS fronts it.

Current manual loop for UI-only changes:

```bash
# from ritual/public
scp -i ~/.ssh/levi-host ritual.js style.css index.html \
  damian@100.99.198.12:/home/damian/apps/ritual/public/
```

Then bump `?v=` and hard-refresh. `levi-sync.service` (git-poll deploy) is
currently **failed** on the NUC — deploys are manual until its deploy key is
sorted. Do not assume pushing to GitHub deploys.

Backend services: `levi-api.service` (docker), `levi-relay.service`,
`ritual.service`, `levi-watchdog.service`.

## Guardrails

- **Do not touch `mobile/`** or the `levi-mobile` repo — another agent owns it.
- **Never commit** `.env`, `.env.local`, keys, tokens, or `/run/levi/env`
  material. The repo is public.
- **Migrations:** add new timestamped files in `supabase/migrations/`; never
  edit applied ones. The project is linked with the Supabase CLI
  (`ytdqqnhvcxqgtrllmimo`). Ask before running anything against production.
- **Don't rename top-level paths or script filenames** casually; production
  serves only what exists at build time and the cache-bust tags are manual.
- UI copy is plain English; keep the dark study aesthetic and existing class
  conventions. Notes/Recall are the active surface.
- Prefer a feature branch + PR into `main` for review. If committing directly,
  keep messages specific.
- Update `friction.md` when you fix something from it.

## Handy checks

```bash
npm run console-check -- http://localhost:7475/   # console/network errors
npm run build                                    # type/build check
git status -sb                                   # confirm branch/remote
```

Known console noise when signed out: `401 /api/studies`, `404 /api/quizzes`.

## Status

Notes (Markdown notes, side-panel editing, search, embeds), Recall (decks, SRS,
study session), highlights, enrichment/interlinear, studies, and the account
card are live. The immediate UI focus is in `friction.md`.
