-- Notebooks become continuous documents (handoff Round 1, 2026-12-03)
-- body:      the one canonical markdown document per notebook
-- is_private: never sent to Levi (explicit privacy exclusion)
-- highlights.note: a highlight IS a note (commentary edited by clicking the mark)
alter table public.notebooks add column if not exists body text default '';
alter table public.notebooks add column if not exists is_private boolean default false;
alter table public.highlights add column if not exists note text default '';
