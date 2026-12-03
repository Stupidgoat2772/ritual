# Friction

*Between-turns log. I read this at the top of every turn — empty means nothing to triage. One line per item; blunt is fine. Before filing, hard-refresh (Ctrl+Shift+R): most "still broken" reports are stale cache, since site updates use `?v=` busts that need a refresh.*

#bug - everything below this is a bug
_(nothing open)_

#annoy - everything below this is annoying
_(nothing open)_

#want - everything below this is a want
- Note-level tag editor (tags are inline `#tag` today).
- Levi retrieval across multiple notes (explicit ask only, private-aware) and preserving embedded references structurally in the prompt.
- Highlight embeds (`[[highlight:…]]`) — not implemented; verses, words, notes, notebooks are.

#questions
_(nothing open)_

#focus
Notes. Everything is an .md file.

## Handoff checklist — verified in the browser
- [x] Continuous markdown notes: write/read, autosave, copy MD, word/char counts
- [x] Notes in **both** side panels: search, new, list, read **and write** (autosaves to account), Open-in-center
- [x] Notes picker: searchable, scrollable column under the search bar; narrows as you type
- [x] Search across notes: string + `#tags`; highlights hidden unless `#highlight` / `#gold|#blue|#violet|#green|#red` / the search-bar chips
- [x] Clickable scripture refs; routing center→left panel, side→center
- [x] Verse embeds `[[John 1:1]]` and word embeds `[[H7225]]` (live lexical chip, click for definition)
- [x] Note links `[[nb:Title]]`; right-click actions (embed / open ref / ask Levi / send to Recall / highlight / copy)
- [x] Studies: live refs + `[[ref]]` embeds, and text highlights on studies (persist, searchable under `#highlight`, feed Recall)
- [x] Highlights are notes: note field on the bar, opens on mark click
- [x] Privacy: explicit-only Levi; private notes refuse; nothing auto-sent
- [ ] Note-level tag editor
- [ ] Multi-note Levi retrieval with exclusions
- [ ] Highlight embeds; structured (not text) embed refs in Levi prompts

#closed
- 2026-12-03 — Word embeds: `[[H7225]]` hydrates from Levi into a lemma/translit/gloss chip; click opens the shared word tooltip. Also fixed a false-positive: arbitrary `[[...]]` no longer becomes an empty verse embed — only real references do. Same decoration applies to studies and chat.
- 2026-12-03 — Side panels editable: Read/Write per panel, autosave, center sync when idle.
- 2026-12-03 — Search: notes + `#tag`, highlights only on request (`#highlight`, colors, or chips/dots on the bar); highlight results open their note/study/passage.
- 2026-12-03 — Studies highlightable; refs live; study highlights re-render.
- 2026-12-03 — Markdown: nested/task lists, strikethrough, code, quotes, rules, tables.
- 2026-12-03 — Center interlinear selection fixed (chips are divs).
- 2026-12-03 — Recall end-to-end (SRS + 777), highlights-as-notes, Hebrew direction config.
