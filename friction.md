# Friction

*The operator's between-turns log. I read this at the top of every turn — empty means nothing to triage. One line per item is plenty; be blunt. Tags help me triage: `[bug]` `[annoy]` `[idea]` `[want]`. Newest at the top of OPEN. When I handle an item I move it to CLOSED with what was done, so OPEN shrinks to the live list.*

**Before filing: hard-refresh (Ctrl+Shift+R).** Most "still broken" reports are stale-cache artifacts — the site updates use `?v=` cache busts and need a refresh to pick up.

## OPEN

- [ ] `[from fix.md]` **Levi balance: unavailable on sign-in** — free users should see `0 LC (free plan)`. Shows when the credits fetch fails or the python dev server 404s `/api/*`. Fix: friendlier fallback text + route hardening.
- [ ] `[from fix.md]` **Move to center doesn't work** — `data-focus` button delegation may have broken after panel edits. Audit `bindFocusMoveButtons`.
- [ ] `[from fix.md]` **Card ✕ buttons don't close; backdrop click does** — focus-slot / study-focus close handlers missing. Audit `.study-focus-*` + notebook focus chrome.
- [ ] `[from fix.md]` **No way to write in notebooks** — entry editor exists but there's no visible path to it. Add an "Add entry" affordance into `nb-focus-editor` (Notebooks is the milestone after Recall).
- [ ] `[from fix.md]` **Fresh sign-in email/UX chain** — run the full signup → verify → land flow once in prod and log every janky step here.

## CLOSED this week

- 2026-12-02 — `[bug]` highlight re-click-to-edit didn't fire — listener was bound to the verse-list node, which is rebuilt per chapter; now delegated on `document`. (`?v=20261202e`)
- 2026-12-02 — `[bug]` brain viz replaced by "old gpu shader fallback" — the fog-disabling edit produced an illegal GLSL `float × int`; fixed by hardcoding a literal `float fog = 1.0`. (`?v=20261202c`)
- 2026-12-02 — `[annoy]` account card closed on backdrop click and wiped typed input — now only ✕ closes; default mode signup; existing credentials just sign in. (`?v=20261202d`)
