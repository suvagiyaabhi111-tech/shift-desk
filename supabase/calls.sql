-- Shift Desk: wake-up calls and taxis that the whole team shares.
-- Run schema.sql first. Then paste this whole file into the Supabase SQL Editor and press Run. It is safe to run more than once.
-- Until you run it, the "Wake-up calls and taxis" card does not appear and nothing else changes.

-- One row per call or taxi: what it is, the room number (or the block code for a group), when, and who added it.
-- It holds no guest names. Anyone signed in can add one and mark one done; nobody can change one after it is added.
create table if not exists public.shiftdesk_calls (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null check (kind in ('wake', 'taxi')),
  grp        boolean not null default false,
  code       text not null check (char_length(code) between 1 and 20),
  due_at     timestamptz not null,
  note       text not null default '' check (char_length(note) <= 80),
  added_by   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  check (due_at > created_at - interval '1 day' and due_at < created_at + interval '60 days')
);
create index if not exists shiftdesk_calls_due on public.shiftdesk_calls (due_at);
alter table public.shiftdesk_calls enable row level security;

drop policy if exists "see calls"      on public.shiftdesk_calls;
drop policy if exists "add a call"     on public.shiftdesk_calls;
drop policy if exists "finish a call"  on public.shiftdesk_calls;
-- Two days after the time it was for, a call is hidden, and it is deleted for real when anyone signs in.
create policy "see calls" on public.shiftdesk_calls for select to authenticated
  using (due_at > now() - interval '2 days');
create policy "add a call" on public.shiftdesk_calls for insert to authenticated
  with check ((select auth.uid()) = added_by);
create policy "finish a call" on public.shiftdesk_calls for delete to authenticated using (true);
revoke all on public.shiftdesk_calls from anon, authenticated;
grant select, insert, delete on public.shiftdesk_calls to authenticated;

create or replace function public.shiftdesk_purge_calls() returns void
language sql security definer set search_path = '' as $$
  delete from public.shiftdesk_calls where due_at < now() - interval '2 days'
$$;
revoke all on function public.shiftdesk_purge_calls() from public, anon;
grant execute on function public.shiftdesk_purge_calls() to authenticated;
