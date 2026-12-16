-- Shift Desk: games you can challenge a colleague to (tic-tac-toe, Connect 4, rock paper scissors).
-- Run schema.sql and messages.sql first (the colleague names come from messages.sql). Then paste this whole file into the Supabase SQL Editor and press Run. It is safe to run more than once.
-- Until you run it, the Games card does not appear and nothing else changes.

-- The green "here now" dot: each PC writes the time into the colleague's own row about once a minute while Shift Desk is open.
alter table public.shiftdesk_people add column if not exists seen_at timestamptz;

-- One row per game. It holds only the two players and the moves, never a guest name.
--   p1 sent the challenge and plays first, p2 was challenged.
--   board is shared by games where you take turns: 'a' is a piece of p1, 'b' a piece of p2, '.' is empty (tic-tac-toe 9 squares, Connect 4 42 squares).
--   turn says whose move it is. It is empty when both play at once (rock paper scissors) and when the game is over.
--   m1 and m2 are the picks each player made themselves in a game where both play at once. Each player can only add to their own.
create table if not exists public.shiftdesk_games (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null,
  p1         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  p2         uuid not null references public.shiftdesk_people (user_id) on delete cascade,
  status     text not null default 'invited',
  turn       uuid,
  board      text not null default '',
  m1         text not null default '',
  m2         text not null default '',
  winner     uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.shiftdesk_games drop constraint if exists shiftdesk_games_kind_check;
alter table public.shiftdesk_games add constraint shiftdesk_games_kind_check check (kind in ('tictactoe', 'connect4', 'rps'));
alter table public.shiftdesk_games drop constraint if exists shiftdesk_games_status_check;
alter table public.shiftdesk_games add constraint shiftdesk_games_status_check check (status in ('invited', 'playing', 'done', 'declined'));
alter table public.shiftdesk_games drop constraint if exists shiftdesk_games_board_check;
alter table public.shiftdesk_games add constraint shiftdesk_games_board_check check (
  board ~ '^[.ab]*$' and ((kind = 'tictactoe' and char_length(board) = 9) or (kind = 'connect4' and char_length(board) = 42) or (kind = 'rps' and board = '')));
alter table public.shiftdesk_games drop constraint if exists shiftdesk_games_moves_check;
alter table public.shiftdesk_games add constraint shiftdesk_games_moves_check check (m1 ~ '^[a-z0-9]{0,20}$' and m2 ~ '^[a-z0-9]{0,20}$');
alter table public.shiftdesk_games drop constraint if exists shiftdesk_games_players_check;
alter table public.shiftdesk_games add constraint shiftdesk_games_players_check check (p1 <> p2);
create index if not exists shiftdesk_games_p1 on public.shiftdesk_games (p1, updated_at);
create index if not exists shiftdesk_games_p2 on public.shiftdesk_games (p2, updated_at);
alter table public.shiftdesk_games enable row level security;

-- The rules the database keeps, so a game cannot be bent from the browser by accident or on purpose:
-- only the two players can see or change a game, the players and the kind of game never change, and a challenge starts on an empty board.
-- Only the challenged person can accept or turn it down. In a game where you take turns, only the person whose turn it is can move,
-- a move puts one piece of their own on one empty square and passes the turn. Nobody can touch a game that is over (except to remove it).
create or replace function public.shiftdesk_games_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  other uuid; mark text; changed int := 0; i int;
begin
  if tg_op = 'INSERT' then
    if new.board !~ '^[.]*$' then raise exception 'A new game starts with an empty board'; end if;
    new.status := 'invited'; new.turn := null; new.m1 := ''; new.m2 := ''; new.winner := null;
    new.created_at := now(); new.updated_at := now();
    return new;
  end if;

  if me is null or me not in (old.p1, old.p2) then raise exception 'This is not your game'; end if;
  if new.id <> old.id or new.kind <> old.kind or new.p1 <> old.p1 or new.p2 <> old.p2 or new.created_at <> old.created_at then
    raise exception 'The players and the game cannot be changed';
  end if;
  if old.status in ('done', 'declined') then raise exception 'This game is over'; end if;
  other := case when me = old.p1 then old.p2 else old.p1 end;
  mark := case when me = old.p1 then 'a' else 'b' end;

  if old.status = 'invited' then
    if new.status not in ('playing', 'declined') or me <> old.p2 then raise exception 'Only the person challenged can answer'; end if;
    if new.board <> old.board or new.m1 <> old.m1 or new.m2 <> old.m2 or new.winner is not null then raise exception 'Nothing can be played before the challenge is accepted'; end if;
    if new.status = 'playing' and new.turn is not null and new.turn <> old.p1 then raise exception 'The person who sent the challenge goes first'; end if;
    if new.status = 'declined' and new.turn is not null then raise exception 'That change is not allowed'; end if;
  else -- playing
    if new.status not in ('playing', 'done') then raise exception 'That change is not allowed'; end if;
    if new.board <> old.board then
      if old.turn is distinct from me then raise exception 'It is not your turn'; end if;
      if char_length(new.board) <> char_length(old.board) then raise exception 'That move is not allowed'; end if;
      for i in 1 .. char_length(old.board) loop
        if substr(old.board, i, 1) <> substr(new.board, i, 1) then
          changed := changed + 1;
          if substr(old.board, i, 1) <> '.' or substr(new.board, i, 1) <> mark then raise exception 'That move is not allowed'; end if;
        end if;
      end loop;
      if changed <> 1 then raise exception 'One move puts one piece on one square'; end if;
      if new.status = 'done' then
        if new.turn is not null or (new.winner is not null and new.winner <> me) then raise exception 'That move cannot end the game that way'; end if;
      elsif new.turn is distinct from other then raise exception 'After your move it is the other player''s turn';
      end if;
    elsif new.turn is distinct from old.turn and not (new.status = 'done' and new.turn is null) then
      raise exception 'Only a move can pass the turn';
    end if;
    if new.m1 <> old.m1 then
      if me <> old.p1 or not starts_with(new.m1, old.m1) or char_length(new.m1) <> char_length(old.m1) + 1 then raise exception 'You can only add your own pick'; end if;
    end if;
    if new.m2 <> old.m2 then
      if me <> old.p2 or not starts_with(new.m2, old.m2) or char_length(new.m2) <> char_length(old.m2) + 1 then raise exception 'You can only add your own pick'; end if;
    end if;
    if new.status = 'done' then
      if new.winner is not null and new.winner not in (old.p1, old.p2) then raise exception 'The winner must be one of the players'; end if;
      -- stopping a game where you take turns without a move is giving up: the other player wins
      if new.board = old.board and old.turn is not null and new.winner is distinct from other then raise exception 'Giving up hands the game to the other player'; end if;
    elsif new.winner is distinct from old.winner then raise exception 'There is no winner yet';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists shiftdesk_games_guard on public.shiftdesk_games;
create trigger shiftdesk_games_guard before insert or update on public.shiftdesk_games
  for each row execute function public.shiftdesk_games_guard();

drop policy if exists "see own games"    on public.shiftdesk_games;
drop policy if exists "challenge"        on public.shiftdesk_games;
drop policy if exists "play own games"   on public.shiftdesk_games;
drop policy if exists "remove own games" on public.shiftdesk_games;
-- A game that has had no move for three days is hidden, and deleted for real when anyone signs in.
create policy "see own games" on public.shiftdesk_games for select to authenticated
  using (updated_at > now() - interval '3 days' and (select auth.uid()) in (p1, p2));
create policy "challenge" on public.shiftdesk_games for insert to authenticated
  with check ((select auth.uid()) = p1);
create policy "play own games" on public.shiftdesk_games for update to authenticated
  using ((select auth.uid()) in (p1, p2)) with check ((select auth.uid()) in (p1, p2));
create policy "remove own games" on public.shiftdesk_games for delete to authenticated
  using ((select auth.uid()) in (p1, p2));
revoke all on public.shiftdesk_games from anon, authenticated;
grant select, insert, delete on public.shiftdesk_games to authenticated;
grant update (status, turn, board, m1, m2, winner) on public.shiftdesk_games to authenticated;

create or replace function public.shiftdesk_purge_games() returns void
language sql security definer set search_path = '' as $$
  delete from public.shiftdesk_games where updated_at < now() - interval '3 days'
$$;
revoke all on function public.shiftdesk_purge_games() from public, anon;
grant execute on function public.shiftdesk_purge_games() to authenticated;
