-- Shift Desk: one private row of data per signed-in user.
-- Paste this whole file into the Supabase SQL Editor and press Run. It is safe to run more than once.

create table if not exists public.shiftdesk_state (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data       jsonb  not null,
  version    bigint not null default 1,
  updated_at timestamptz not null default now()
);

-- Row level security: a signed-in user can only ever see and change their own row.
alter table public.shiftdesk_state enable row level security;

drop policy if exists "read own row"   on public.shiftdesk_state;
drop policy if exists "create own row" on public.shiftdesk_state;
drop policy if exists "change own row" on public.shiftdesk_state;

create policy "read own row"   on public.shiftdesk_state for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "create own row" on public.shiftdesk_state for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "change own row" on public.shiftdesk_state for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Nobody who is not signed in can touch the table, and nobody can delete the row through the web API.
revoke all on public.shiftdesk_state from anon, authenticated;
grant select, insert, update on public.shiftdesk_state to authenticated;

create or replace function public.shiftdesk_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists shiftdesk_touch on public.shiftdesk_state;
create trigger shiftdesk_touch before update on public.shiftdesk_state
  for each row execute function public.shiftdesk_touch();
