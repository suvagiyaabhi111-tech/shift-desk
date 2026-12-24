-- Shift Desk: games you can challenge a colleague to (tic-tac-toe, Connect 4, five in a row, dots and boxes, checkers, reversi, battleship, Ludo, snakes and ladders, rock paper scissors), and the team high scores and best times of the games on your own (Tetris, Snake, 2048, Brick breaker, Minesweeper, Solitaire, Memory).
-- Run schema.sql and messages.sql first (the colleague names come from messages.sql). Then paste this whole file into the Supabase SQL Editor and press Run. It is safe to run more than once.
-- Until you run it, the Games card does not appear and nothing else changes.
-- If you ran an older copy before, run this one again: the newer games and their team high scores only work after that.

-- The green "here now" dot: each PC writes the time into the colleague's own row about once a minute while Shift Desk is open.
alter table public.shiftdesk_people add column if not exists seen_at timestamptz;

-- One row per game. It holds only the two players and the moves, never a guest name.
--   p1 sent the challenge and plays first, p2 was challenged.
--   board is shared by games where you take turns: 'a' is a piece of p1, 'b' a piece of p2, '.' is empty (tic-tac-toe 9 squares, Connect 4 42 squares, five in a row 81 squares).
--   Dots and boxes has 56: the first 40 are the lines (20 across, then 20 down) and the last 16 are the boxes. A box takes the mark of the person who drew its last line.
--   Checkers has 67: the 64 squares row by row ('a' and 'b' are men, 'A' and 'B' kings, p1 plays up the board), then the letter of the player whose turn it is, then two digits: the moves in a row without a jump or a man moving.
--   Reversi has 64 squares. Battleship has 128: the 64 squares of p1's sea (where p2 shoots), then the 64 of p2's sea. 'o' is a miss and 'x' a hit.
--   Snakes and ladders has 14 characters: the square of p1 and of p2 (three digits each, 000 is still at the start), who rolled last ('a', 'b' or '.'), what they rolled, the square they came from and the square the roll took them to before a snake or ladder (three digits each).
--   Ludo has 22: the four pieces of p1 and the four of p2 (two digits each, in order: 00 is in the yard, 01 to 51 on the way round, 52 to 56 in the home lane, 57 is home), a roll that is waiting for a piece to be chosen (0 when none), who rolled last, what they rolled, the piece they moved (two digits, the place it came from, 99 when none could move) and how many pieces it sent back to the yard.
--   The die is rolled by the database. In snakes and ladders and in Ludo a player sends only the request 'roll' (and in Ludo 'mv' and two digits to choose a piece); the board that is kept is the one the database works out.
--   turn says whose move it is. It is empty when both play at once (rock paper scissors, and placing the ships in battleship) and when the game is over.
--   m1 and m2 belong to one player each, and only that player can write there: the picks in rock paper scissors, the last move in checkers (the squares it went through), the hidden ships in battleship.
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
alter table public.shiftdesk_games add constraint shiftdesk_games_kind_check check (kind in ('tictactoe', 'connect4', 'rps', 'five', 'dots', 'checkers', 'reversi', 'battleship', 'snakes', 'ludo'));
alter table public.shiftdesk_games drop constraint if exists shiftdesk_games_status_check;
alter table public.shiftdesk_games add constraint shiftdesk_games_status_check check (status in ('invited', 'playing', 'done', 'declined'));
alter table public.shiftdesk_games drop constraint if exists shiftdesk_games_board_check;
alter table public.shiftdesk_games add constraint shiftdesk_games_board_check check (
  (kind = 'tictactoe' and board ~ '^[.ab]{9}$') or (kind = 'connect4' and board ~ '^[.ab]{42}$') or (kind = 'five' and board ~ '^[.ab]{81}$') or (kind = 'dots' and board ~ '^[.ab]{56}$')
  or (kind = 'checkers' and board ~ '^[.abAB]{64}[ab][0-9]{2}$') or (kind = 'reversi' and board ~ '^[.ab]{64}$') or (kind = 'battleship' and board ~ '^[.ox]{128}$')
  or (kind = 'snakes' and board ~ '^(0[0-9]{2}|100){2}[.ab][0-6](0[0-9]{2}|100){2}$') or (kind = 'ludo' and board ~ '^(0[0-9]|[1-4][0-9]|5[0-7]){8}[0-6][.ab][0-6][0-9]{2}[0-4]$') or (kind = 'rps' and board = ''));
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

-- Checkers: the squares (0 to 63) the piece on square k can go to, one step away or over a piece of the other side. Men only go forward, kings both ways.
create or replace function public.shiftdesk_checkers_to(b text, k int, jump boolean) returns int[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(t.y * 8 + t.x), '{}')
  from (values (-1, -1), (-1, 1), (1, -1), (1, 1)) d (dr, dc),
       lateral (select substr(b, k + 1, 1) as p, k / 8 + d.dr * (case when jump then 2 else 1 end) as y, k % 8 + d.dc * (case when jump then 2 else 1 end) as x) t
  where lower(t.p) in ('a', 'b') and not (t.p = 'a' and d.dr > 0) and not (t.p = 'b' and d.dr < 0)
    and t.y between 0 and 7 and t.x between 0 and 7 and substr(b, t.y * 8 + t.x + 1, 1) = '.'
    and (not jump or lower(substr(b, (k / 8 + d.dr) * 8 + k % 8 + d.dc + 1, 1)) = (case lower(t.p) when 'a' then 'b' else 'a' end))
$$;
-- Checkers: what the player whose turn it is can do. 2: has to jump, 1: can take a step, 0: cannot move, which loses the game.
create or replace function public.shiftdesk_checkers_can(b text) returns int
language sql immutable set search_path = '' as $$
  select coalesce(max(case when cardinality(public.shiftdesk_checkers_to(b, k, true)) > 0 then 2 when cardinality(public.shiftdesk_checkers_to(b, k, false)) > 0 then 1 else 0 end), 0)
  from generate_series(0, 63) k where lower(substr(b, k + 1, 1)) = substr(b, 65, 1)
$$;
-- Checkers: the board after a move, or null when the move is not allowed. A move is the squares it goes through, two digits each (row and column, 0 to 7).
create or replace function public.shiftdesk_checkers_play(b text, path text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  jump boolean := public.shiftdesk_checkers_can(b) = 2; -- who can jump has to jump
  side text := substr(b, 65, 1); quiet int := substr(b, 66)::int; p text; k int; t int; crowned boolean := false;
begin
  if path !~ '^([0-7][0-7]){2,10}$' or (char_length(path) > 4 and not jump) then return null; end if;
  k := substr(path, 1, 1)::int * 8 + substr(path, 2, 1)::int; p := substr(b, k + 1, 1);
  if lower(p) <> side then return null; end if;
  for i in 1 .. char_length(path) / 2 - 1 loop
    t := substr(path, 2 * i + 1, 1)::int * 8 + substr(path, 2 * i + 2, 1)::int;
    if crowned or t <> all (public.shiftdesk_checkers_to(b, k, jump)) then return null; end if;
    crowned := (p = 'a' and t < 8) or (p = 'b' and t > 55); -- a man that reaches the far side becomes a king, and that ends the move
    b := overlay(b placing '.' from k + 1 for 1);
    if jump then b := overlay(b placing '.' from (k + t) / 2 + 1 for 1); end if;
    b := overlay(b placing (case when crowned then upper(p) else p end) from t + 1 for 1);
    k := t;
  end loop;
  if jump and not crowned and cardinality(public.shiftdesk_checkers_to(b, k, true)) > 0 then return null; end if; -- the same piece goes on for as long as it can jump
  return left(b, 64) || (case side when 'a' then 'b' else 'a' end) || lpad((case when jump or p in ('a', 'b') then 0 else quiet + 1 end)::text, 2, '0');
end $$;

-- Reversi: the board once mark is put on square k (0 to 63, row by row), or null when that turns nothing over.
create or replace function public.shiftdesk_reversi_play(b text, k int, mark text) returns text
language plpgsql immutable set search_path = '' as $$
declare theirs text := case mark when 'a' then 'b' else 'a' end; res text := b; y int; x int; n int;
begin
  if substr(b, k + 1, 1) <> '.' then return null; end if;
  for dr in -1 .. 1 loop
    for dc in -1 .. 1 loop
      y := k / 8 + dr; x := k % 8 + dc; n := 0;
      while y between 0 and 7 and x between 0 and 7 and substr(b, y * 8 + x + 1, 1) = theirs loop y := y + dr; x := x + dc; n := n + 1; end loop;
      if n > 0 and y between 0 and 7 and x between 0 and 7 and substr(b, y * 8 + x + 1, 1) = mark then
        for j in 1 .. n loop res := overlay(res placing mark from (k / 8 + dr * j) * 8 + k % 8 + dc * j + 1 for 1); end loop;
      end if;
    end loop;
  end loop;
  if res = b then return null; end if;
  return overlay(res placing mark from k + 1 for 1);
end $$;
-- Reversi: is there any square where mark can play?
create or replace function public.shiftdesk_reversi_can(b text, mark text) returns boolean
language sql immutable set search_path = '' as $$
  select exists (select 1 from generate_series(0, 63) k where public.shiftdesk_reversi_play(b, k, mark) is not null)
$$;

-- Battleship: the 12 squares (0 to 63) a fleet lies on, or null when it is not a proper fleet. A fleet is four ships, of 4, 3, 3 and 2 squares, three characters each:
-- the row and the column of its first square, then h (it lies across) or v (it points down). Ships stay in the sea and do not lie over each other.
create or replace function public.shiftdesk_fleet(f text) returns int[]
language plpgsql immutable set search_path = '' as $$
declare sizes int[] := '{4,3,3,2}'; res int[] := '{}'; r int; c int; down boolean; k int;
begin
  if f !~ '^([0-7][0-7][hv]){4}$' then return null; end if;
  for n in 1 .. 4 loop
    r := substr(f, 3 * n - 2, 1)::int; c := substr(f, 3 * n - 1, 1)::int; down := substr(f, 3 * n, 1) = 'v';
    if (case when down then r else c end) + sizes[n] > 8 then return null; end if;
    for j in 0 .. sizes[n] - 1 loop
      k := case when down then (r + j) * 8 + c else r * 8 + c + j end;
      if k = any (res) then return null; end if;
      res := res || k;
    end loop;
  end loop;
  return res;
end $$;
-- Snakes and ladders: the square a piece ends on when it lands on square k. A ladder takes it up, a snake down, any other square keeps it.
create or replace function public.shiftdesk_snakes_jump(k int) returns int
language sql immutable set search_path = '' as $$
  select coalesce((select j.t from (values (1, 38), (4, 14), (9, 31), (21, 42), (28, 84), (36, 44), (51, 67), (71, 91), (80, 100),
    (16, 6), (47, 26), (49, 11), (56, 53), (62, 19), (64, 60), (87, 24), (93, 73), (95, 75), (98, 78)) j (f, t) where j.f = k), k)
$$;
-- Snakes and ladders: the board after player no (1 or 2) rolled roll. It takes the exact number to reach square 100, so a roll that is too big leaves the piece where it is.
create or replace function public.shiftdesk_snakes_play(b text, no int, roll int) returns text
language plpgsql immutable set search_path = '' as $$
declare was int := substr(b, case no when 1 then 1 else 4 end, 3)::int; lands int := was + roll; fin int; p1 int := substr(b, 1, 3)::int; p2 int := substr(b, 4, 3)::int;
begin
  if lands > 100 then lands := was; fin := was; else fin := public.shiftdesk_snakes_jump(lands); end if;
  if no = 1 then p1 := fin; else p2 := fin; end if;
  return lpad(p1::text, 3, '0') || lpad(p2::text, 3, '0') || (case no when 1 then 'a' else 'b' end) || roll || lpad(was::text, 3, '0') || lpad(lands::text, 3, '0');
end $$;

-- Ludo: a piece is a number. 0 is in the yard, 1 to 51 is on the way round the board (1 is the start square), 52 to 56 is the home lane and 57 is home. Each player keeps their four pieces in order.
-- The four pieces of player no (1 or 2) in board b.
create or replace function public.shiftdesk_ludo_tokens(b text, no int) returns int[]
language sql immutable set search_path = '' as $$
  select array_agg(substr(b, (no - 1) * 8 + 2 * i + 1, 2)::int order by i) from generate_series(0, 3) i
$$;
-- Four pieces as eight digits, in order.
create or replace function public.shiftdesk_ludo_sorted(t int[]) returns text
language sql immutable set search_path = '' as $$
  select string_agg(lpad(x::text, 2, '0'), '' order by x) from unnest(t) x
$$;
-- Ludo: the places (0 to 56) a piece of player no can move from with this roll. A piece leaves the yard on a 6, and it takes the exact number to get home.
create or replace function public.shiftdesk_ludo_moves(b text, no int, roll int) returns int[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(q order by q), '{}') from (select distinct q from unnest(public.shiftdesk_ludo_tokens(b, no)) q
    where case when q = 0 then roll = 6 else q < 57 and q + roll <= 57 end) x
$$;
-- Ludo: the board after the piece that stands at place q moves by roll, or null when that is not allowed. The squares with a star or a start square are safe, anywhere else the pieces of the other player on that square go back to the yard.
create or replace function public.shiftdesk_ludo_play(b text, no int, roll int, q int) returns text
language plpgsql immutable set search_path = '' as $$
declare mine int[] := public.shiftdesk_ludo_tokens(b, no); foe int[] := public.shiftdesk_ludo_tokens(b, 3 - no); dest int; ring int; caps int := 0;
begin
  if q is null or not q = any (public.shiftdesk_ludo_moves(b, no, roll)) then return null; end if;
  dest := case when q = 0 then 1 else q + roll end;
  mine[array_position(mine, q)] := dest;
  if dest between 1 and 51 then
    ring := ((no - 1) * 26 + dest - 1) % 52; -- the square on the ring of 52 (player 1 starts at 0 and player 2 at 26)
    if ring <> all ('{0,8,13,21,26,34,39,47}'::int[]) then
      for j in 1 .. 4 loop
        if foe[j] between 1 and 51 and ((2 - no) * 26 + foe[j] - 1) % 52 = ring then foe[j] := 0; caps := caps + 1; end if;
      end loop;
    end if;
  end if;
  return (case no when 1 then public.shiftdesk_ludo_sorted(mine) || public.shiftdesk_ludo_sorted(foe) else public.shiftdesk_ludo_sorted(foe) || public.shiftdesk_ludo_sorted(mine) end)
    || '0' || (case no when 1 then 'a' else 'b' end) || roll || lpad(q::text, 2, '0') || caps;
end $$;

revoke all on function public.shiftdesk_checkers_to(text, int, boolean), public.shiftdesk_checkers_can(text), public.shiftdesk_checkers_play(text, text), public.shiftdesk_reversi_play(text, int, text), public.shiftdesk_reversi_can(text, text), public.shiftdesk_fleet(text), public.shiftdesk_snakes_jump(int), public.shiftdesk_snakes_play(text, int, int), public.shiftdesk_ludo_tokens(text, int), public.shiftdesk_ludo_sorted(int[]), public.shiftdesk_ludo_moves(text, int, int), public.shiftdesk_ludo_play(text, int, int, int) from public, anon;
grant execute on function public.shiftdesk_checkers_to(text, int, boolean), public.shiftdesk_checkers_can(text), public.shiftdesk_checkers_play(text, text), public.shiftdesk_reversi_play(text, int, text), public.shiftdesk_reversi_can(text, text), public.shiftdesk_fleet(text), public.shiftdesk_snakes_jump(int), public.shiftdesk_snakes_play(text, int, int), public.shiftdesk_ludo_tokens(text, int), public.shiftdesk_ludo_sorted(int[]), public.shiftdesk_ludo_moves(text, int, int), public.shiftdesk_ludo_play(text, int, int, int) to authenticated;

-- The rules the database keeps, so a game cannot be bent from the browser by accident or on purpose:
-- only the two players can see or change a game, the players and the kind of game never change, and a challenge starts on an empty board.
-- Only the challenged person can accept or turn it down. In a game where you take turns, only the person whose turn it is can move,
-- a move puts one piece of their own on one empty square and passes the turn. In dots and boxes a line that closes a box also claims it, and then you go again.
-- In checkers, reversi and battleship the database works out for itself what a move does to the board, who goes next and whether the game is over, and accepts nothing else.
-- In snakes and ladders and in Ludo it also rolls the die, so nobody can pick their own number: a player only asks for a roll (or, in Ludo, picks which piece moves), and the database plays it.
-- Nobody can touch a game that is over (except to remove it).
create or replace function public.shiftdesk_games_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  other uuid; mark text; changed int := 0; i int; edges int; closed int := 0; wasclosed boolean; isclosed boolean; wantbox text; boxes text; wa int; wb int; fullboard boolean;
  mine text; had text; want text; spot int; sea int; again boolean := false; over boolean := false; champion uuid; no int; roll int; pend int; legal int[]; held boolean := false;
begin
  if tg_op = 'INSERT' then
    if new.board !~ '^[.]*$' then raise exception 'A new game starts with an empty board'; end if;
    -- these games do not start empty, so the database lays out the start itself
    new.board := case new.kind
      when 'checkers' then '.b.b.b.bb.b.b.b..b.b.b.b' || repeat('.', 16) || 'a.a.a.a..a.a.a.aa.a.a.a.' || 'a00'
      when 'reversi' then repeat('.', 27) || 'ba' || repeat('.', 6) || 'ab' || repeat('.', 27)
      when 'battleship' then repeat('.', 128)
      when 'snakes' then '000000.0000000'
      when 'ludo' then repeat('0', 16) || '0.099' || '0'
      else new.board end;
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
    if new.kind = 'battleship' then new.turn := null; end if; -- both place their ships first
  else -- playing
    if new.status not in ('playing', 'done') then raise exception 'That change is not allowed'; end if;
    mine := case when me = old.p1 then new.m1 else new.m2 end; had := case when me = old.p1 then old.m1 else old.m2 end;
    if new.board <> old.board and old.turn is distinct from me then raise exception 'It is not your turn'; end if;
    if old.kind in ('snakes', 'ludo') and (new.m1 <> old.m1 or new.m2 <> old.m2) then raise exception 'That change is not allowed'; end if;
    if new.board <> old.board and old.kind in ('snakes', 'ludo') then
      -- the database rolls the die and plays the move, whatever else the request said. The board it keeps is the one it worked out
      no := case when me = old.p1 then 1 else 2 end;
      if old.kind = 'snakes' then
        if new.board <> 'roll' then raise exception 'That move is not allowed'; end if;
        roll := 1 + floor(random() * 6)::int;
        want := public.shiftdesk_snakes_play(old.board, no, roll);
        over := substr(want, case no when 1 then 1 else 4 end, 3)::int = 100;
        again := roll = 6; -- a six means another roll
      else
        pend := substr(old.board, 17, 1)::int; -- a roll that is waiting for a piece to be chosen
        if pend = 0 then
          if new.board <> 'roll' then raise exception 'That move is not allowed'; end if;
          roll := 1 + floor(random() * 6)::int;
          legal := public.shiftdesk_ludo_moves(old.board, no, roll);
          if cardinality(legal) = 0 then want := left(old.board, 16) || '0' || mark || roll || '99' || '0'; -- nothing can move: the turn passes
          elsif cardinality(legal) > 1 then want := left(old.board, 16) || roll || mark || roll || '99' || '0'; held := true; -- a piece has to be chosen
          else want := public.shiftdesk_ludo_play(old.board, no, roll, legal[1]); again := roll = 6; end if; -- only one piece can move, so it moves
        else
          roll := pend;
          if new.board !~ '^mv[0-9]{2}$' then raise exception 'That move is not allowed'; end if;
          want := public.shiftdesk_ludo_play(old.board, no, roll, substr(new.board, 3, 2)::int);
          if want is null then raise exception 'That move is not allowed'; end if;
          again := roll = 6;
        end if;
        over := substr(want, (no - 1) * 8 + 1, 8) = '57575757';
      end if;
      new.board := want;
      new.status := case when over then 'done' else 'playing' end;
      new.turn := case when over then null when held or again then me else other end;
      new.winner := case when over then me end;
    elsif new.board <> old.board and old.kind in ('checkers', 'reversi', 'battleship') then
      if old.kind = 'checkers' then
        want := public.shiftdesk_checkers_play(old.board, mine);
      elsif old.kind = 'reversi' then
        for i in 0 .. 63 loop
          if substr(old.board, i + 1, 1) = '.' and substr(new.board, i + 1, 1) <> '.' then changed := changed + 1; spot := i; end if;
        end loop;
        if changed = 1 then want := public.shiftdesk_reversi_play(old.board, spot, mark); end if;
      else
        sea := case when me = old.p1 then 64 else 0 end; -- you shoot at the other player's half
        for i in 0 .. 127 loop
          if substr(old.board, i + 1, 1) <> substr(new.board, i + 1, 1) then changed := changed + 1; spot := i; end if;
        end loop;
        if changed = 1 and spot between sea and sea + 63 and substr(old.board, spot + 1, 1) = '.' then
          again := spot - sea = any (public.shiftdesk_fleet(case when me = old.p1 then old.m2 else old.m1 end)); -- a hit, so you shoot again
          want := overlay(old.board placing (case when again then 'x' else 'o' end) from spot + 1 for 1);
        end if;
      end if;
      if want is null or new.board <> want then raise exception 'That move is not allowed'; end if;
      if old.kind = 'checkers' then
        if public.shiftdesk_checkers_can(want) = 0 then over := true; champion := me; -- the other player has no piece left that can move
        elsif substr(want, 66)::int >= 50 then over := true; end if;                  -- fifty quiet moves in a row: a draw
      elsif old.kind = 'reversi' then
        again := not public.shiftdesk_reversi_can(want, case mark when 'a' then 'b' else 'a' end); -- the other player has no move, so you go again
        if again and not public.shiftdesk_reversi_can(want, mark) then
          over := true; wa := char_length(replace(replace(want, '.', ''), 'b', '')); wb := char_length(replace(replace(want, '.', ''), 'a', ''));
          champion := case when wa > wb then old.p1 when wb > wa then old.p2 else null end;
        end if;
      elsif char_length(replace(substr(want, sea + 1, 64), 'x', '')) = 52 then over := true; champion := me; -- all 12 squares of the fleet are hit
      end if;
      if over then
        if new.status <> 'done' or new.turn is not null or new.winner is distinct from champion then raise exception 'That move ends the game'; end if;
      elsif new.status = 'done' then raise exception 'That move cannot end the game that way';
      elsif again and new.turn is distinct from me then raise exception 'After that move you go again';
      elsif not again and new.turn is distinct from other then raise exception 'After your move it is the other player''s turn';
      end if;
    elsif new.board <> old.board then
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
    if (new.m1 <> old.m1 and me <> old.p1) or (new.m2 <> old.m2 and me <> old.p2) then raise exception 'You can only add your own pick'; end if;
    if mine <> had then
      if old.kind = 'checkers' then
        if new.board = old.board then raise exception 'That change is not allowed'; end if; -- the squares of your last move, checked with the move above
      elsif old.kind = 'battleship' then
        if had <> '' or public.shiftdesk_fleet(mine) is null then raise exception 'Those ships cannot lie there'; end if;
      elsif not starts_with(mine, had) or char_length(mine) <> char_length(had) + 1 then raise exception 'You can only add your own pick';
      end if;
    end if;
    -- when both fleets are in place, the person who sent the challenge shoots first
    if old.kind = 'battleship' and old.turn is null and new.status = 'playing' then new.turn := case when new.m1 <> '' and new.m2 <> '' then old.p1 end; end if;
    if new.status = 'done' then
      if new.winner is not null and new.winner not in (old.p1, old.p2) then raise exception 'The winner must be one of the players'; end if;
      -- stopping a game without a move is giving up: the other player wins (rock paper scissors has no last mover, so there either screen can close a game that is over)
      if new.board = old.board and old.kind <> 'rps' and new.winner is distinct from other then raise exception 'Giving up hands the game to the other player'; end if;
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

-- Team high scores: one row per person per game holding their best. The games themselves (Tetris, Snake, 2048, Brick breaker, Minesweeper, Solitaire, Memory) run in the browser and never need the cloud; this only lets everyone see who holds the record.
-- Everyone who has signed in can read the list (the names come from the colleague list), each person can only write their own row, and a best score only goes up. In Minesweeper and Memory the score is a time in seconds, so there the best only goes down.
-- It holds three numbers (score, lines, level) and nothing else. Lines counts what that game counts: lines in Tetris, bells in Snake, moves in 2048 (where the level is the best tile, 11 for 2048), bricks in Brick breaker, moves in Minesweeper, cards brought home in Solitaire and turns in Memory. Not tamper-proof: each PC reports its own best, so it is a friendly list between colleagues.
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
alter table public.shiftdesk_scores add constraint shiftdesk_scores_check check (game in ('tetris', 'snake', 'g2048', 'bricks', 'minesweeper', 'solitaire', 'memory') and score between 0 and 9999999 and lines between 0 and 99999 and level between 1 and 99
  and (score > 0 or game not in ('minesweeper', 'memory')));
alter table public.shiftdesk_scores enable row level security;

create or replace function public.shiftdesk_scores_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.user_id <> old.user_id or new.game <> old.game then raise exception 'The person and the game cannot be changed'; end if;
    if new.game in ('minesweeper', 'memory') then
      if new.score > old.score then raise exception 'A best time only goes down'; end if;
    elsif new.score < old.score then raise exception 'A best score only goes up'; end if;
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
