-- Shift Desk: the shared list of links, for colleagues to pick from.
-- Run schema.sql first. Then paste this whole file into the Supabase SQL Editor, change the email in the last statement to the one you sign in with, and press Run.
-- It is safe to run more than once.

-- Who may edit the shared list. Nobody can add themselves: this table can only be filled here in the SQL Editor.
create table if not exists public.shiftdesk_admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);
alter table public.shiftdesk_admins enable row level security;
drop policy if exists "see own editor row" on public.shiftdesk_admins;
create policy "see own editor row" on public.shiftdesk_admins for select to authenticated
  using ((select auth.uid()) = user_id);
revoke all on public.shiftdesk_admins from anon, authenticated;
grant select on public.shiftdesk_admins to authenticated;

-- The links. Every signed-in colleague can read them; only an editor can add, change or remove one.
create table if not exists public.shiftdesk_catalog (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 1 and 120),
  target     text not null check (char_length(target) between 1 and 2000),
  grp        text not null default '' check (char_length(grp) <= 80),
  via        text not null default '' check (via in ('', 'excel', 'word', 'ppt')),
  icon       text not null default '' check (char_length(icon) <= 80000 and (icon = '' or icon like 'data:image/%')),
  updated_at timestamptz not null default now()
);
alter table public.shiftdesk_catalog enable row level security;

drop policy if exists "read the list"   on public.shiftdesk_catalog;
drop policy if exists "editor adds"     on public.shiftdesk_catalog;
drop policy if exists "editor changes"  on public.shiftdesk_catalog;
drop policy if exists "editor removes"  on public.shiftdesk_catalog;

create policy "read the list" on public.shiftdesk_catalog for select to authenticated using (true);
create policy "editor adds" on public.shiftdesk_catalog for insert to authenticated
  with check (exists (select 1 from public.shiftdesk_admins a where a.user_id = (select auth.uid())));
create policy "editor changes" on public.shiftdesk_catalog for update to authenticated
  using (exists (select 1 from public.shiftdesk_admins a where a.user_id = (select auth.uid())))
  with check (exists (select 1 from public.shiftdesk_admins a where a.user_id = (select auth.uid())));
create policy "editor removes" on public.shiftdesk_catalog for delete to authenticated
  using (exists (select 1 from public.shiftdesk_admins a where a.user_id = (select auth.uid())));

revoke all on public.shiftdesk_catalog from anon, authenticated;
grant select, insert, update, delete on public.shiftdesk_catalog to authenticated;

drop trigger if exists shiftdesk_touch on public.shiftdesk_catalog;
create trigger shiftdesk_touch before update on public.shiftdesk_catalog
  for each row execute function public.shiftdesk_touch();

-- Make yourself the editor: put the email you sign in to Shift Desk with between the quotes.
insert into public.shiftdesk_admins (user_id)
  select id from auth.users where email = 'you@example.com'
  on conflict do nothing;
