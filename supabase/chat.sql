-- Shift Desk: team chat. One Team room that everyone signed in can read and write, and private chats between two people.
-- Run schema.sql and messages.sql first (the list of names comes from messages.sql). Then paste this whole file into the Supabase SQL Editor and press Run. It is safe to run more than once.
--
-- Keep guest names and card numbers out of chat. Shift Desk reminds people in the chat window and hides anything that looks like a card number,
-- but the database cannot tell a guest's name from a colleague's, so that part is up to the people typing.

-- The messages. to_id empty means the Team room. A private chat is only ever seen by the two people in it. Everything is hidden after 7 days and deleted when anyone signs in.
create table if not exists public.shiftdesk_chat (
  id         uuid primary key default gen_random_uuid(),
  from_id    uuid not null default auth.uid() references public.shiftdesk_people (user_id) on delete cascade,
  to_id      uuid references public.shiftdesk_people (user_id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 500 and btrim(body) <> ''),
  created_at timestamptz not null default now(),
  check (to_id is null or from_id <> to_id)
);
create index if not exists shiftdesk_chat_when on public.shiftdesk_chat (created_at);
create index if not exists shiftdesk_chat_to on public.shiftdesk_chat (to_id, created_at);
alter table public.shiftdesk_chat enable row level security;

drop policy if exists "read the team room and own chats" on public.shiftdesk_chat;
drop policy if exists "write a message"                  on public.shiftdesk_chat;
drop policy if exists "take back own messages"           on public.shiftdesk_chat;
create policy "read the team room and own chats" on public.shiftdesk_chat for select to authenticated
  using (created_at > now() - interval '7 days' and (to_id is null or (select auth.uid()) in (from_id, to_id)));
create policy "write a message" on public.shiftdesk_chat for insert to authenticated
  with check ((select auth.uid()) = from_id);
create policy "take back own messages" on public.shiftdesk_chat for delete to authenticated
  using ((select auth.uid()) = from_id);
-- Nobody can edit a message after it is sent: there is no update right at all. A person can only take back their own.
revoke all on public.shiftdesk_chat from anon, authenticated;
grant select, insert, delete on public.shiftdesk_chat to authenticated;

-- How far each person has read each chat, so the "unread" counts agree on the PC and the phone. conv is 'room' or the other person's id.
create table if not exists public.shiftdesk_chat_reads (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  conv    text not null check (conv = 'room' or conv ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  read_at timestamptz not null,
  primary key (user_id, conv)
);
alter table public.shiftdesk_chat_reads enable row level security;

drop policy if exists "read own marks"   on public.shiftdesk_chat_reads;
drop policy if exists "add own marks"    on public.shiftdesk_chat_reads;
drop policy if exists "change own marks" on public.shiftdesk_chat_reads;
create policy "read own marks" on public.shiftdesk_chat_reads for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "add own marks" on public.shiftdesk_chat_reads for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "change own marks" on public.shiftdesk_chat_reads for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.shiftdesk_chat_reads from anon, authenticated;
grant select, insert, update on public.shiftdesk_chat_reads to authenticated;

-- A read mark only moves forward, so an older screen cannot make a read message unread again.
create or replace function public.shiftdesk_chat_reads_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.user_id := old.user_id; new.conv := old.conv;
  new.read_at := greatest(old.read_at, new.read_at);
  return new;
end $$;
drop trigger if exists shiftdesk_chat_reads_guard on public.shiftdesk_chat_reads;
create trigger shiftdesk_chat_reads_guard before update on public.shiftdesk_chat_reads
  for each row execute function public.shiftdesk_chat_reads_guard();

-- Shift Desk calls this when someone signs in, so messages older than 7 days are really deleted and not only hidden.
create or replace function public.shiftdesk_purge_chat() returns void
language sql security definer set search_path = '' as $$
  delete from public.shiftdesk_chat where created_at < now() - interval '7 days'
$$;
revoke all on function public.shiftdesk_purge_chat() from public, anon;
grant execute on function public.shiftdesk_purge_chat() to authenticated;
