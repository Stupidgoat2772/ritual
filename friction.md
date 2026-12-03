# Friction

*Between-turns log. I read this at the top of every turn — empty means nothing to triage. One line per item; blunt is fine. Before filing, hard-refresh (Ctrl+Shift+R): most "still broken" reports are stale cache, since site updates use `?v=` busts that need a refresh.*

#bug - everything below this is a bug
_(nothing open)_

#annoy - everything below this is annoying
_(nothing open)_

#want - everything below this is a want
- Notes cards (deck editor shows the "Notes — coming soon" placeholder).
- A dedicated singular-word picker (word cards already flow in as flashcards from Enrichment → Add Word Card).

#questions
what is SRS params? — the Anki-style scheduling knobs, per deck: **new/day** (how many unseen cards a session may introduce), **ease** (interval multiplier after a right answer), **max days** (interval ceiling). Stored in `deck.config`; due dates per card in `deck.config.srs`. Editable in the deck editor's SRS row.

#focus
Recall panel, lets make it wonderful for the user — study session is live end-to-end now (launch, flip, edit, grade, SRS persist, golden 777). Keep polishing.

#closed
- 2026-12-03 — `#bug` highlight enrichment/interlinear — text is selectable; selections open the highlight bar and save as verse-anchored highlights; chips re-tint on render from stored text (no offsets, no DB rewrite).
- 2026-12-03 — `#bug` Hebrew direction — master config (`window.RitualConfig`, localStorage `ritual.config`) with a Settings card (gear in the top bar). Default LTR for English readers; one switch drives both the center interlinear and the side panels.
- 2026-12-03 — `#annoy` cramped deck editor — editor is now full-height with a sticky head, SRS row, and breathing room; deck list scrolls independently.
- 2026-12-03 — `#annoy` search for adds — highlight search by text or `#tag`, flashcard search, "Add all" bulk import, and an "Add verse" reference box.
- 2026-12-03 — `#annoy` no way to run Recall — study session shipped: deck launch + Random Deck, front/back flip, inline edit persisted to the account, Again/Hard/Good/Easy grading, per-deck SRS, session summary, golden slot-machine 777 on right answers.
- 2026-12-03 — `#annoy` word cards are long strings — live lexicon-outline parser (render-time only; DB text untouched) turns `1) 1a) 1a1)` chains into indented, scrollable lines in word details and Recall cards.
