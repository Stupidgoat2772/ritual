# Friction

*Between-turns log. I read this at the top of every turn — empty means nothing to triage. One line per item; blunt is fine. Before filing, hard-refresh (Ctrl+Shift+R): most "still broken" reports are stale cache, since site updates use `?v=` busts that need a refresh.*

#bug - everything below this is a bug
_(nothing open)_

#annoy - everything below this is annoying
_(nothing open)_

#want - everything below this is a want
- Word embeds inside notes (`[[H7225]]` → lexical popover).
- Notebook-level tag editor (tags are read from inline `#tags` today).
- Note-to-Levi retrieval across multiple notebooks (currently only the open document/selection, on explicit ask).

#questions
what is SRS params? — the Anki-style scheduling knobs, per deck: **new/day** (unseen cards a session may introduce), **ease** (interval multiplier after a right answer), **max days** (interval ceiling). Stored in `deck.config`; due dates per card in `deck.config.srs`. Editable in the deck editor's SRS row.

#focus
Notebooks — continuous documents are live (write/read, references, embeds, links, autosave, privacy, Recall feed). Keep polishing.

#closed
- 2026-12-03 — Notebooks v1 per handoff: one continuous markdown document per notebook (`notebooks.body`), live parsed Read view (headings, lists, quotes, code, bold/italic, links), clickable scripture references, `[[John 1:1]]` verse embeds, `[[nb:Title]]` notebook links, autosave + word/char counts, panel search by title or body, private lock, Copy MD, To Recall.
- 2026-12-03 — Highlights are notes: the highlight bar has a note field that expands when you click any mark, saved to `highlights.note`; note commentary also shows on Recall highlight cards.
- 2026-12-03 — Privacy: per-notebook Private toggle (plus `[private]`/`private` tag detection). Levi is only invoked explicitly from the context menu and refuses private notebooks; nothing is auto-sent.
- 2026-12-03 — Recall feed from notes: "To Recall" saves the document as a note card; selecting text → Highlight in note creates a note highlight that decks can consume; "Send selection to Recall" saves just the selection.
- 2026-12-03 — Right-click context menu in the editor (no toolbar sprawl): Embed verse, Open reference, Ask Levi about selection, Send selection to Recall, Highlight in note, Copy.
- 2026-12-03 — `[bug]` any click inside a center document re-asserted focus and stomped cross-panel navigation — `bindFocusMoveButtons` was binding the focus-content containers (`[data-focus]`), not just the move buttons. Now `button[data-focus]` only.
- 2026-12-03 — `[bug]` `?v=` note: highlight/text selection surfaces are user-selectable; Word cards parsed live (render-time, DB untouched); Recall end-to-end with SRS + 777; Hebrew direction master config; interlinear highlighting.
