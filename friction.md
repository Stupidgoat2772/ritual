# Friction

*Between-turns log. I read this at the top of every turn — empty means nothing to triage. One line per item; blunt is fine. Before filing, hard-refresh (Ctrl+Shift+R): most "still broken" reports are stale cache, since site updates use `?v=` busts that need a refresh.*

#bug - everything below this is a bug
_(nothing open)_

#annoy - everything below this is annoying
_(nothing open)_

#want - everything below this is a want
_(nothing open — inline tags are the tag model; no tag editor needed. Tags usually live on the first line and search reads them anywhere.)_

#questions
_(nothing open)_

#focus
Notes. Everything is an .md file.

## Handoff checklist — verified in the browser
- [x] Continuous markdown notes: write/read, autosave, copy MD, word/char counts
- [x] Notes in **both** side panels: search, new, list, read **and write** (autosaves), Open-in-center
- [x] Notes picker: searchable, scrollable column; narrows as you type
- [x] Search across notes: string + `#tags`; highlights hidden unless `#highlight` / colors / search-bar chips
- [x] Clickable refs; routing center→left panel, side→center
- [x] Embeds: verses `[[John 1:1]]`, words `[[H7225]]`, notes `[[nb:Title]]`, highlights `[[highlight:…]]`
- [x] Right-click actions (embed / open ref / ask Levi / send to Recall / highlight / copy) + Embed button on any highlight
- [x] Studies: live refs, `[[ref]]` embeds, highlights on studies (persist, searchable, feed Recall)
- [x] Highlights are notes: note field on the bar, opens on mark click
- [x] Ask Levi across notes: explicit, checkbox selection, private notes disabled/excluded, linked embeds resolved into structured read-only context
- [x] Privacy: nothing auto-sent; private notes never included (even when linked)

#closed
- 2026-12-03 — Ask Levi across notes: center-header button opens a note picker (search, checkboxes, private disabled), question field, and sends an explicit structured prompt. Embeds inside notes are resolved into a read-only "Linked context" block (verses quoted, highlights expanded, linked notes pulled one level, private linked notes flagged and skipped). Unchecked notes are exclusions.
- 2026-12-03 — Highlight embeds: `[[highlight:<id>|ref|Note: title|Study: title]]` renders a color-edged card with ref, text, and note; clicking opens the source. Any highlight's bar has an **Embed** button that copies its embed string.
- 2026-12-03 — Word embeds `[[H7225]]` hydrate from Levi (lemma/translit/gloss chip → tooltip); arbitrary `[[text]]` no longer mis-renders as a verse embed.
- 2026-12-03 — Side panels editable; searchable picker; search + highlight filters; studies highlightable; markdown nesting/tasks/strikethrough; center interlinear selection; Recall end-to-end; Hebrew direction config.
