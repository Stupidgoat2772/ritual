-- Highlight color + user tags (Ritual highlights feature, 2026-12-02)
-- tags is jsonb (array of strings), mirroring the notebooks/flashcards tags pattern.
alter table public.highlights
  add column if not exists color text default 'gold',
  add column if not exists tags jsonb default '[]';