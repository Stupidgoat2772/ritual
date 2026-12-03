# Friction

*Between-turns log. I read this at the top of every turn — empty means nothing to triage. One line per item; blunt is fine. Before filing, hard-refresh (Ctrl+Shift+R): most "still broken" reports are stale cache, since site updates use `?v=` busts that need a refresh.*

#bug - everything below this is a bug
_(nothing open)_

#annoy - everything below this is annoying
_(nothing open)_

#want - everything below this is a want
- Notes handoff, remaining: word embeds (`[[H7225]]`), note/notebook embeds beyond links, multi-note Levi retrieval (explicit, private-aware).
- Note-level tag editor (tags are inline `#tag` today).

#questions
what is SRS params? — the Anki-style scheduling knobs, per deck: **new/day** (unseen cards a session may introduce), **ease** (interval multiplier after a right answer), **max days** (interval ceiling). Stored in `deck.config`; due dates per card in `deck.config.srs`. Editable in the deck editor's SRS row.

#focus
Notes. They are .md files — no notebook/doc distinction in the UI.

#closed
- 2026-12-03 — `[bug]` center interlinear could not be highlighted: the word chips were `<button>`s, which Chrome refuses to drag-select. They are now `role="button"` divs (keyboard parity kept); verified with a real mouse drag — selection opens the highlight bar and saves verse-anchored. Side-panel chips already worked.
- 2026-12-03 — `[annoy]` "it's all just notes/md files": all UI language is Notes now (tabs, lists, empty states, toasts, titles); a note picker lives in the center header.
- 2026-12-03 — `[want]` left + right panels: both panels have a working Notes tab — search, New, list, and a read view per note, with Open-in-center. Panels no longer dead placeholders.
- 2026-12-03 — `[want]` reference routing: click a reference in a side-panel note → opens the center reader at the verse; click one in the center note → opens the LEFT panel's Scripture tab at the verse (panel stays open, verse scrolled into view). Note links route within their own panel.
- 2026-12-03 — `[want]` selecting notes: center picker (every note listed), plus searchable lists in both side panels.
- 2026-12-03 — Highlights are notes: note field on the highlight bar, opens on mark click, persists to `highlights.note`.
- 2026-12-03 — Recall feed from notes: To Recall, Send selection, Highlight in note; `[bug]` focus-container click reassertion fixed.
- 2026-12-03 — Word cards parsed live; Recall end-to-end with SRS + 777; Hebrew direction master config; interlinear highlighting.
