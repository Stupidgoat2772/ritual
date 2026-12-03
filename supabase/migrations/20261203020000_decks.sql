-- Recall decks (Ritual Recall feature, 2026-12-02)
-- cards = jsonb array of { type: "flashcard"|"highlight"|"verse"|"word", ref: string }
-- config = jsonb SRS params (interval/ease/etc.), per-deck custom rules.
create table if not exists public.decks (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Untitled deck',
  description text default '',
  config jsonb default '{}',
  cards jsonb default '[]',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table public.decks enable row level security;

drop policy if exists "own decks" on public.decks;
create policy "own decks" on public.decks
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);