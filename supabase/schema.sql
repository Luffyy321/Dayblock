create table if not exists public.blocks (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  type text not null check (type in ('task', 'moment')),
  start_time time not null,
  end_time time not null,
  category text not null,
  color text not null,
  icon text not null,
  difficulty text,
  repeat_type text not null check (repeat_type in ('weekly', 'date')),
  days integer[] not null default '{}',
  date date,
  updated_at timestamptz not null default now()
);

create table if not exists public.exceptions (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  block_id uuid not null,
  date date not null,
  deleted boolean not null default false,
  block_data jsonb,
  updated_at timestamptz not null default now(),
  unique (block_id, date)
);

create index if not exists exceptions_block_date_idx
  on public.exceptions (block_id, date);

alter table public.blocks enable row level security;
alter table public.exceptions enable row level security;

create table if not exists public.courses_cache (
  id text primary key,
  payload jsonb not null,
  fetched_at timestamptz not null default now()
);

create table if not exists public.completions (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  block_id uuid not null,
  date date not null,
  status text not null check (status in ('todo', 'done', 'partial', 'passed')),
  xp integer not null default 0,
  updated_at timestamptz not null default now(),
  unique (block_id, date)
);

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.notification_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  block_id uuid not null,
  date date not null,
  sent_at timestamptz not null default now(),
  unique (block_id, date)
);

create table if not exists public.settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  notifications_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.courses_cache enable row level security;
alter table public.completions enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.notification_log enable row level security;
alter table public.settings enable row level security;

grant select, insert, update, delete on public.courses_cache to service_role;

grant select, insert, update, delete on public.blocks to authenticated;
grant select, insert, update, delete on public.exceptions to authenticated;
grant select, insert, update, delete on public.completions to authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant select, insert, update, delete on public.settings to authenticated;
grant select, insert, update, delete on public.push_subscriptions to service_role;
grant select, insert, update, delete on public.notification_log to service_role;
grant select, insert, update, delete on public.settings to service_role;
grant select, insert, update, delete on public.blocks to service_role;
grant select on public.exceptions to service_role;
grant select, insert, update, delete on public.completions to service_role;

drop policy if exists "Users can read their blocks" on public.blocks;
drop policy if exists "Users can insert their blocks" on public.blocks;
drop policy if exists "Users can update their blocks" on public.blocks;
drop policy if exists "Users can delete their blocks" on public.blocks;
drop policy if exists "Users can read their exceptions" on public.exceptions;
drop policy if exists "Users can insert their exceptions" on public.exceptions;
drop policy if exists "Users can update their exceptions" on public.exceptions;
drop policy if exists "Users can delete their exceptions" on public.exceptions;
drop policy if exists "Users can read their completions" on public.completions;
drop policy if exists "Users can insert their completions" on public.completions;
drop policy if exists "Users can update their completions" on public.completions;
drop policy if exists "Users can delete their completions" on public.completions;
drop policy if exists "Users can read their push subscriptions" on public.push_subscriptions;
drop policy if exists "Users can insert their push subscriptions" on public.push_subscriptions;
drop policy if exists "Users can delete their push subscriptions" on public.push_subscriptions;
drop policy if exists "Users can read their settings" on public.settings;
drop policy if exists "Users can insert their settings" on public.settings;
drop policy if exists "Users can update their settings" on public.settings;

create policy "Users can read their blocks"
  on public.blocks for select
  to authenticated
  using (auth.uid() = user_id);

create policy "Users can insert their blocks"
  on public.blocks for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "Users can update their blocks"
  on public.blocks for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete their blocks"
  on public.blocks for delete
  to authenticated
  using (auth.uid() = user_id);

create policy "Users can read their exceptions"
  on public.exceptions for select
  to authenticated
  using (auth.uid() = user_id);

create policy "Users can insert their exceptions"
  on public.exceptions for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "Users can update their exceptions"
  on public.exceptions for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete their exceptions"
  on public.exceptions for delete
  to authenticated
  using (auth.uid() = user_id);

create policy "Users can read their completions"
  on public.completions for select
  to authenticated
  using (auth.uid() = user_id);

create policy "Users can insert their completions"
  on public.completions for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "Users can update their completions"
  on public.completions for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete their completions"
  on public.completions for delete
  to authenticated
  using (auth.uid() = user_id);

create policy "Users can read their push subscriptions"
  on public.push_subscriptions for select
  to authenticated
  using (auth.uid() = user_id);

create policy "Users can insert their push subscriptions"
  on public.push_subscriptions for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "Users can delete their push subscriptions"
  on public.push_subscriptions for delete
  to authenticated
  using (auth.uid() = user_id);

create policy "Users can read their settings"
  on public.settings for select
  to authenticated
  using (auth.uid() = user_id);

create policy "Users can insert their settings"
  on public.settings for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "Users can update their settings"
  on public.settings for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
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
