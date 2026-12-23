-- Shift Desk: games you can challenge a colleague to (tic-tac-toe, Connect 4, rock paper scissors, five in a row, dots and boxes), and the team high scores of the games on your own (Tetris, Snake, 2048, Brick breaker).
-- Run schema.sql and messages.sql first (the colleague names come from messages.sql). Then paste this whole file into the Supabase SQL Editor and press Run. It is safe to run more than once.
-- Until you run it, the Games card does not appear and nothing else changes.
-- If you ran an older copy before, run this one again: the newer games and their team high scores only work after that.

-- The green "here now" dot: each PC writes the time into the colleague's own row about once a minute while Shift Desk is open.
alter table public.shiftdesk_people add column if not exists seen_at timestamptz;

-- One row per game. It holds only the two players and the moves, never a guest name.
--   p1 sent the challenge and plays first, p2 was challenged.
--   board is shared by games where you take turns: 'a' is a piece of p1, 'b' a piece of p2, '.' is empty (tic-tac-toe 9 squares, Connect 4 42 squares, five in a row 81 squares).
--   Dots and boxes has 56: the first 40 are the lines (20 across, then 20 down) and the last 16 are the boxes. A box takes the mark of the person who drew its last line.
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
alter table public.shiftdesk_games add constraint shiftdesk_games_kind_check check (kind in ('tictactoe', 'connect4', 'rps', 'five', 'dots'));
alter table public.shiftdesk_games drop constraint if exists shiftdesk_games_status_check;
alter table public.shiftdesk_games add constraint shiftdesk_games_status_check check (status in ('invited', 'playing', 'done', 'declined'));
alter table public.shiftdesk_games drop constraint if exists shiftdesk_games_board_check;
alter table public.shiftdesk_games add constraint shiftdesk_games_board_check check (
  board ~ '^[.ab]*$' and ((kind = 'tictactoe' and char_length(board) = 9) or (kind = 'connect4' and char_length(board) = 42) or (kind = 'five' and char_length(board) = 81) or (kind = 'dots' and char_length(board) = 56) or (kind = 'rps' and board = '')));
alter table public.shiftdesk_games drop constraint if exists shiftdesk_games_moves_check;
alter table public.shiftdesk_games add constraint shiftdesk_games_moves_check check (m1 ~ '^[a-z0-9]{0,20}$' and m2 ~ '^[a-z0-9]{0,20}$');
alter table public.shiftdesk_games drop constraint if exists shiftdesk_games_players_check;
alter table public.shiftdesk_games add constraint shiftdesk_games_players_check check (p1 <> p2);
create index if not exists shiftdesk_games_p1 on public.shiftdesk_games (p1, updated_at);
create index if not exists shiftdesk_games_p2 on public.shiftdesk_games (p2, updated_at);
alter table public.shiftdesk_games enable row level security;

-- Dots and boxes: is box number k (0 to 15, row by row) closed, meaning all four of its lines are drawn? Lines 0-19 go across (row r of dots, column c is r*4+c), lines 20-39 go down (row r of boxes, dot column c is 20+r*5+c).
create or replace function public.shiftdesk_dots_closed(b text, k int) returns boolean
language sql immutable set search_path = '' as $$
  select substr(b, k + 1, 1) <> '.'                                  -- top
     and substr(b, k + 5, 1) <> '.'                                  -- bottom (the line one row of dots further down)
     and substr(b, 21 + (k / 4) * 5 + k % 4, 1) <> '.'               -- left
     and substr(b, 22 + (k / 4) * 5 + k % 4, 1) <> '.'               -- right
$$;
revoke all on function public.shiftdesk_dots_closed(text, int) from public, anon;
grant execute on function public.shiftdesk_dots_closed(text, int) to authenticated;

-- The rules the database keeps, so a game cannot be bent from the browser by accident or on purpose:
-- only the two players can see or change a game, the players and the kind of game never change, and a challenge starts on an empty board.
-- Only the challenged person can accept or turn it down. In a game where you take turns, only the person whose turn it is can move,
-- a move puts one piece of their own on one empty square and passes the turn. In dots and boxes a line that closes a box also claims it, and then you go again.
-- Nobody can touch a game that is over (except to remove it).
create or replace function public.shiftdesk_games_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  other uuid; mark text; changed int := 0; i int; edges int; closed int := 0; wasclosed boolean; isclosed boolean; wantbox text; boxes text; wa int; wb int; fullboard boolean;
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
      edges := case when old.kind = 'dots' then 40 else char_length(old.board) end; -- the squares a move is made on (in dots and boxes the boxes after them follow from the lines)
      for i in 1 .. char_length(old.board) loop
        if substr(old.board, i, 1) <> substr(new.board, i, 1) then
          if substr(old.board, i, 1) <> '.' or substr(new.board, i, 1) <> mark then raise exception 'That move is not allowed'; end if;
          if i <= edges then changed := changed + 1; end if;
        end if;
      end loop;
      if changed <> 1 then raise exception 'One move puts one piece on one square'; end if;
      if old.kind = 'dots' then
        -- a box that this line closed is the mover's, every other box is as it was
        for i in 0 .. 15 loop
          wasclosed := public.shiftdesk_dots_closed(old.board, i); isclosed := public.shiftdesk_dots_closed(new.board, i);
          wantbox := case when wasclosed then substr(old.board, 41 + i, 1) when isclosed then mark else '.' end;
          if substr(new.board, 41 + i, 1) <> wantbox then raise exception 'That move is not allowed'; end if;
          if isclosed and not wasclosed then closed := closed + 1; end if;
        end loop;
        boxes := substr(new.board, 41); fullboard := position('.' in boxes) = 0;
        if new.status = 'done' then
          if not fullboard or new.turn is not null then raise exception 'That move cannot end the game that way'; end if;
          wa := char_length(boxes) - char_length(replace(boxes, 'a', '')); wb := char_length(boxes) - char_length(replace(boxes, 'b', ''));
          if new.winner is distinct from (case when wa > wb then old.p1 when wb > wa then old.p2 else null end) then raise exception 'The winner is the player with more boxes'; end if;
        elsif fullboard then raise exception 'The last box ends the game';
        elsif closed > 0 and new.turn is distinct from me then raise exception 'Closing a box means you go again';
        elsif closed = 0 and new.turn is distinct from other then raise exception 'After your move it is the other player''s turn';
        end if;
      elsif new.status = 'done' then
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

-- Team high scores: one row per person per game holding their best. The games themselves (Tetris, Snake, 2048, Brick breaker) run in the browser and never need the cloud; this only lets everyone see who holds the record.
-- Everyone who has signed in can read the list (the names come from the colleague list), each person can only write their own row, and a best score only goes up.
-- It holds three numbers (score, lines, level) and nothing else. Lines counts what that game counts: lines in Tetris, bells in Snake, moves in 2048 (where the level is the best tile, 11 for 2048) and bricks in Brick breaker. Not tamper-proof: each PC reports its own best, so it is a friendly list between colleagues.
create table if not exists public.shiftdesk_scores (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  game       text not null,
  score      int  not null default 0,
  lines      int  not null default 0,
  level      int  not null default 1,
  updated_at timestamptz not null default now(),
  primary key (user_id, game)
);
alter table public.shiftdesk_scores drop constraint if exists shiftdesk_scores_check;
alter table public.shiftdesk_scores add constraint shiftdesk_scores_check check (game in ('tetris', 'snake', 'g2048', 'bricks') and score between 0 and 9999999 and lines between 0 and 99999 and level between 1 and 99);
alter table public.shiftdesk_scores enable row level security;

create or replace function public.shiftdesk_scores_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.user_id <> old.user_id or new.game <> old.game then raise exception 'The person and the game cannot be changed'; end if;
    if new.score < old.score then raise exception 'A best score only goes up'; end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists shiftdesk_scores_guard on public.shiftdesk_scores;
create trigger shiftdesk_scores_guard before insert or update on public.shiftdesk_scores
  for each row execute function public.shiftdesk_scores_guard();

drop policy if exists "see scores"       on public.shiftdesk_scores;
drop policy if exists "add own score"    on public.shiftdesk_scores;
drop policy if exists "raise own score"  on public.shiftdesk_scores;
drop policy if exists "remove own score" on public.shiftdesk_scores;
create policy "see scores" on public.shiftdesk_scores for select to authenticated using (true);
create policy "add own score" on public.shiftdesk_scores for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "raise own score" on public.shiftdesk_scores for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "remove own score" on public.shiftdesk_scores for delete to authenticated using ((select auth.uid()) = user_id);
revoke all on public.shiftdesk_scores from anon, authenticated;
grant select, insert, delete on public.shiftdesk_scores to authenticated;
grant update (score, lines, level) on public.shiftdesk_scores to authenticated;
