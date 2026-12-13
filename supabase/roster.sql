-- Shift Desk: one roster for the whole team. Only the editor can publish it; everyone who signs in can read it.
-- Run schema.sql and catalog.sql first (catalog.sql is where you become the editor). Then paste this whole file into the Supabase SQL Editor and press Run.
-- It is safe to run more than once. Until you run it, each person keeps their own roster as before.

-- The roster is one row that is replaced as a whole. It holds staff names and the text of each shift, never guest details.
create table if not exists public.shiftdesk_roster (
  id         int primary key default 1 check (id = 1),
  data       jsonb not null check (pg_column_size(data) < 400000),
  updated_at timestamptz not null default now()
);
alter table public.shiftdesk_roster enable row level security;

drop policy if exists "read the roster"   on public.shiftdesk_roster;
drop policy if exists "editor adds"       on public.shiftdesk_roster;
drop policy if exists "editor changes"    on public.shiftdesk_roster;
drop policy if exists "editor removes"    on public.shiftdesk_roster;

create policy "read the roster" on public.shiftdesk_roster for select to authenticated using (true);
create policy "editor adds" on public.shiftdesk_roster for insert to authenticated
  with check (exists (select 1 from public.shiftdesk_admins a where a.user_id = (select auth.uid())));
create policy "editor changes" on public.shiftdesk_roster for update to authenticated
  using (exists (select 1 from public.shiftdesk_admins a where a.user_id = (select auth.uid())))
  with check (exists (select 1 from public.shiftdesk_admins a where a.user_id = (select auth.uid())));
create policy "editor removes" on public.shiftdesk_roster for delete to authenticated
  using (exists (select 1 from public.shiftdesk_admins a where a.user_id = (select auth.uid())));

revoke all on public.shiftdesk_roster from anon, authenticated;
grant select, insert, update, delete on public.shiftdesk_roster to authenticated;

drop trigger if exists shiftdesk_touch on public.shiftdesk_roster;
create trigger shiftdesk_touch before update on public.shiftdesk_roster
  for each row execute function public.shiftdesk_touch();
