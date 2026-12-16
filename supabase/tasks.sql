-- Shift Desk: a task you share with one or more colleagues. Everyone it is shared with sees it, and anyone of them can tick it done.
-- Run schema.sql and messages.sql first (the colleague names come from messages.sql). Then paste this whole file into the Supabase SQL Editor and press Run. It is safe to run more than once.
-- Until you run it, the "Share with a colleague" tick does not appear and your own tasks work as before.

-- One row per shared task, with the list of people it is shared with (the person who shared it is on the list too).
-- It holds the task text, an optional room number and whether it repeats every day. Keep guest names out of it: the app says so in its window.
create table if not exists public.shiftdesk_shared_tasks (
  id         uuid primary key default gen_random_uuid(),
  owner      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  members    uuid[] not null,
  text       text not null check (char_length(text) between 1 and 200),
  room       text check (room is null or room ~ '^[0-9]{2,4}$'),
  daily      boolean not null default false,
  done_on    text check (done_on is null or done_on ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  done_by    uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (cardinality(members) between 1 and 20 and owner = any (members))
);
alter table public.shiftdesk_shared_tasks enable row level security;

-- The rules the database keeps. A new task is shared with colleagues who have signed in, and nobody can claim to be someone else.
-- Everyone on the task can tick it (and untick it). Only the person who shared it can turn "every day" on or off, add or remove people, or delete it.
-- Anyone else on it can take themselves off the list (shiftdesk_leave_task below). Nobody can edit the words: delete the task and add it again.
create or replace function public.shiftdesk_shared_tasks_guard() returns trigger
language plpgsql set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if tg_op = 'INSERT' then
    if me is null or new.owner <> me then raise exception 'A task can only be shared in your own name'; end if;
    if cardinality(new.members) < 2 then raise exception 'Choose at least one colleague to share it with'; end if;
    if (select count(distinct m) from unnest(new.members) m) <> cardinality(new.members) then raise exception 'Each person can be on the list once'; end if;
    if (select count(*) from public.shiftdesk_people p where p.user_id = any (new.members)) <> cardinality(new.members) then raise exception 'You can only share with colleagues who have signed in'; end if;
    new.done_on := null; new.done_by := null; new.created_at := now(); new.updated_at := now();
    return new;
  end if;

  if me is null or not (me = any (old.members)) then raise exception 'This is not your task'; end if;
  if new.id <> old.id or new.owner <> old.owner or new.created_at <> old.created_at then raise exception 'The task and who shared it cannot be changed'; end if;
  if new.text <> old.text or new.room is distinct from old.room then raise exception 'A shared task cannot be edited. Delete it and add it again'; end if;
  if new.daily <> old.daily and me <> old.owner then raise exception 'Only the person who shared the task can change how often it repeats'; end if;
  if new.done_by is distinct from old.done_by and new.done_by is not null and new.done_by <> me then raise exception 'You can only tick a task as yourself'; end if;
  if new.members is distinct from old.members then
    if me = old.owner then
      if cardinality(new.members) < 1 or not (old.owner = any (new.members)) then raise exception 'The person who shared the task stays on it'; end if;
      if (select count(distinct m) from unnest(new.members) m) <> cardinality(new.members) then raise exception 'Each person can be on the list once'; end if;
      if (select count(*) from public.shiftdesk_people p where p.user_id = any (new.members)) <> cardinality(new.members) then raise exception 'You can only share with colleagues who have signed in'; end if;
    elsif new.members is distinct from array_remove(old.members, me) then
      raise exception 'You can only take yourself off a task';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists shiftdesk_shared_tasks_guard on public.shiftdesk_shared_tasks;
create trigger shiftdesk_shared_tasks_guard before insert or update on public.shiftdesk_shared_tasks
  for each row execute function public.shiftdesk_shared_tasks_guard();

drop policy if exists "see shared tasks"    on public.shiftdesk_shared_tasks;
drop policy if exists "share a task"        on public.shiftdesk_shared_tasks;
drop policy if exists "tick shared tasks"   on public.shiftdesk_shared_tasks;
drop policy if exists "delete own shared"   on public.shiftdesk_shared_tasks;
-- Only the people on a task see it. A finished task that does not repeat is hidden 3 days after it was ticked, and any task 60 days after its last change. Anyone signing in deletes them for real.
create policy "see shared tasks" on public.shiftdesk_shared_tasks for select to authenticated
  using ((select auth.uid()) = any (members) and updated_at > now() - interval '60 days' and (done_on is null or daily or updated_at > now() - interval '3 days'));
create policy "share a task" on public.shiftdesk_shared_tasks for insert to authenticated
  with check ((select auth.uid()) = owner);
create policy "tick shared tasks" on public.shiftdesk_shared_tasks for update to authenticated
  using ((select auth.uid()) = any (members)) with check ((select auth.uid()) = any (members));
create policy "delete own shared" on public.shiftdesk_shared_tasks for delete to authenticated
  using ((select auth.uid()) = owner);
revoke all on public.shiftdesk_shared_tasks from anon, authenticated;
grant select, insert, delete on public.shiftdesk_shared_tasks to authenticated;
grant update (members, daily, done_on, done_by) on public.shiftdesk_shared_tasks to authenticated;

-- Taking yourself off a task. A plain update cannot do it (the task would no longer be visible to you afterwards), so it goes through this function.
create or replace function public.shiftdesk_leave_task(task uuid) returns void
language sql security definer set search_path = '' as $$
  update public.shiftdesk_shared_tasks set members = array_remove(members, (select auth.uid()))
  where id = task and (select auth.uid()) = any (members) and owner <> (select auth.uid())
$$;
revoke all on function public.shiftdesk_leave_task(uuid) from public, anon;
grant execute on function public.shiftdesk_leave_task(uuid) to authenticated;

create or replace function public.shiftdesk_purge_tasks() returns void
language sql security definer set search_path = '' as $$
  delete from public.shiftdesk_shared_tasks
  where updated_at < now() - interval '60 days' or (done_on is not null and not daily and updated_at < now() - interval '3 days')
$$;
revoke all on function public.shiftdesk_purge_tasks() from public, anon;
grant execute on function public.shiftdesk_purge_tasks() to authenticated;
