-- À lancer une fois dans Supabase (SQL Editor) pour synchroniser l'arène.
create table if not exists public.arena (
  user_id uuid primary key references auth.users (id) on delete cascade,
  state jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.arena enable row level security;

drop policy if exists "arena_owner" on public.arena;
create policy "arena_owner" on public.arena
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant select, insert, update, delete on public.arena to authenticated;
