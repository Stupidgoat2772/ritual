# Ritual

Bible-study software. The study client you use to read, annotate, search, and
review Scripture — it calls **Levi** (a separate repo/service) as its scripture
interpreter and counselor.

## Folders

```
ritual/
├── app/                  Next.js API routes (thin proxies)
├── public/               the UI — shell, reader, notes, recall, studies, styles
├── supabase/             database migrations (CLI-tracked)
├── mobile/               Capacitor mobile app
├── deploy/               systemd unit + Caddy config + host runbook
├── scripts/              build/vendor/console checks
├── data/                 local dev seed data
├── friction.md           operator's between-turns bug/want log
└── README.md
```

The UI is mostly hand-authored JS/CSS in `public/`, not React:

- `public/index.html` — shell, panels, modals, cache-bust tags
- `public/ritual.js` — reader, enrichment, highlights, Recall, Notes, studies
- `public/style.css` — all styling
- `public/auth.js` — account card + release notes
- `public/data-layer.js` — PowerSync CRUD (`window.RitualData`)
- `public/powersync.js` — local schema + upload bridge
- `public/brain-viz.js` — background visualization

## Run locally

Requires Node 20+.

```bash
npm install
npm run dev          # http://localhost:7475
npm run build && npm start
```

`.env.local` is untracked and holds keys — keep it that way. Public
Supabase/PowerSync keys live in `public/supabase-config.js` and
`public/powersync-config.js`; never put a service key in the client.

## Cache busting

JS/CSS are referenced with `?v=YYYYMMDDx` in `public/index.html`. Bump the tag
for any changed public asset and hard-refresh (Ctrl+Shift+R). Stale cache looks
like "nothing changed". New `public/` files require a build/restart.

## Deploy

See `deploy/`. Production is `next start -p 7475` on the host, fronted by Caddy.
The unit rebuilds on start, so restart after pulling. `levi-sync.service` on the
host is currently failed — deploys are manual.

## Guardrails

- **Don't touch `mobile/`** unless you own the mobile workstream.
- **Never commit** `.env*`, keys, tokens, or `/run/levi/env` material.
- **Migrations:** add timestamped files in `supabase/migrations/`; never edit
  applied ones. Ask before running anything against production.
- Prefer a feature branch + PR into `main`.
- Update `friction.md` when you fix something from it.

## Checks

```bash
npm run console-check -- http://localhost:7475/   # console/network errors
npm run build                                    # build check
```

Known signed-out noise: `401 /api/studies`, `404 /api/quizzes`.

## Status

Notes (Markdown, side-panel editing, search, embeds), Recall (decks, SRS, study
session), highlights, enrichment/interlinear, studies, and accounts are live.
`friction.md` carries the current UI focus.
