-- Shift Desk: a note sent to one colleague, several colleagues or everyone (one row per person, so each person taps Done on their own).
-- Run schema.sql first. Then paste this whole file into the Supabase SQL Editor and press Run. It is safe to run more than once.

-- The names colleagues see. Everyone signed in can read the list of names; you can only add or change your own.
create table if not exists public.shiftdesk_people (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  name    text not null check (char_length(name) between 1 and 40)
);
create unique index if not exists shiftdesk_people_name on public.shiftdesk_people (lower(name));
alter table public.shiftdesk_people enable row level security;

drop policy if exists "see names"       on public.shiftdesk_people;
drop policy if exists "add own name"    on public.shiftdesk_people;
drop policy if exists "change own name" on public.shiftdesk_people;
create policy "see names" on public.shiftdesk_people for select to authenticated using (true);
create policy "add own name" on public.shiftdesk_people for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "change own name" on public.shiftdesk_people for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.shiftdesk_people from anon, authenticated;
grant select, insert, update on public.shiftdesk_people to authenticated;

-- The notes. Only the person who sent a note and the person it is for can see it, and only for 14 days.
-- The person it is for deletes it with Done, and the sender can take it back. Nobody can change a note after it is sent.
create table if not exists public.shiftdesk_messages (
  id         uuid primary key default gen_random_uuid(),
  from_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  to_id      uuid not null references public.shiftdesk_people (user_id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  check (from_id <> to_id)
);
-- A note can name a room (two to four digits) so the Rooms tab can flag it. This is added after the table was first made, so running this file again on an existing table adds it.
alter table public.shiftdesk_messages add column if not exists room text;
alter table public.shiftdesk_messages drop constraint if exists shiftdesk_messages_room_check;
alter table public.shiftdesk_messages add constraint shiftdesk_messages_room_check check (room is null or room ~ '^[0-9]{2,4}$');
create index if not exists shiftdesk_messages_to on public.shiftdesk_messages (to_id, created_at);
alter table public.shiftdesk_messages enable row level security;

drop policy if exists "read own notes"   on public.shiftdesk_messages;
drop policy if exists "send a note"      on public.shiftdesk_messages;
drop policy if exists "remove own notes" on public.shiftdesk_messages;
create policy "read own notes" on public.shiftdesk_messages for select to authenticated
  using (created_at > now() - interval '14 days' and (select auth.uid()) in (from_id, to_id));
create policy "send a note" on public.shiftdesk_messages for insert to authenticated
  with check ((select auth.uid()) = from_id);
create policy "remove own notes" on public.shiftdesk_messages for delete to authenticated
  using ((select auth.uid()) in (from_id, to_id));
revoke all on public.shiftdesk_messages from anon, authenticated;
grant select, insert, delete on public.shiftdesk_messages to authenticated;

-- Shift Desk calls this when someone signs in, so notes older than 14 days are really deleted and not only hidden.
create or replace function public.shiftdesk_purge() returns void
language sql security definer set search_path = '' as $$
  delete from public.shiftdesk_messages where created_at < now() - interval '14 days'
$$;
revoke all on function public.shiftdesk_purge() from public, anon;
grant execute on function public.shiftdesk_purge() to authenticated;
