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

alter table public.blocks enable row level security;
alter table public.exceptions enable row level security;

create table if not exists public.courses_cache (
  id text primary key,
  payload jsonb not null,
  fetched_at timestamptz not null default now()
);

alter table public.courses_cache enable row level security;

grant select, insert, update, delete on public.courses_cache to service_role;

grant select, insert, update, delete on public.blocks to authenticated;
grant select, insert, update, delete on public.exceptions to authenticated;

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
