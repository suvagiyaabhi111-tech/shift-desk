// Shift Desk: the games you play on your own. Only the rules and the drawing are here, as plain functions of how a game stands (t).
// index.html has the window around them: the keys, the pause, the library and the score list. Nothing in this file saves, loads or sends anything.
//
// To add a game, write an object like the ones below and add it to the list at the end (and to the list of games in supabase/games.sql). It needs:
//   name, blurb, how      the words in the library and on the start screen
//   cover                 its picture in the library: what goes inside an <svg viewBox="0 0 160 90">, on the dark board colour
//   size, cell, min       the board in squares [across, down], and the most and the fewest pixels a square may take
//   clock                 true when time matters, so the game pauses by itself when you look away
//   keys                  the hints under the board: [[keys, what they do], ...]
//   fresh(), start(t)     a new game, and setting it going
//   tick(t, ms)           time passes
//   key(t, k, held)       a key went down (held: it is repeating). True when the game uses that key
//   draw(g, t, s)         paints the board on a canvas. s is the size of a square in pixels
//   stats(t)              the small boxes beside the board: [[label, value], ...]
// and, when it wants them:
//   keyup(t, k), rest(t)  a key came up, and letting go of every key
//   point(t, what, x, y)  the mouse or a finger on the board: 'move', 'down' or 'up', measured in squares
//   still(t)              true when nothing is moving, so the picture can rest
//   side                  more boxes beside the board: [[label, height, draw(g, t, width, height)], ...]
//   low                   true when the shortest time is the best: score is then the time in seconds (t.ms has it in ms), set only when the game is solved (t.won)
//   alt                   true when the game uses the right mouse button: point(t, 'alt', x, y)
//   undo(t), canUndo(t)   one step back, and whether there is one
// point may answer true for a 'move' that changes the picture, and set t.hot when a click there does something. t.calm is true for someone who wants less motion.
// Every game has state ('ready', 'playing', 'paused', 'over'), score, lines and level (both go into the score list beside the score), note (words for a screen reader) and why (how it ended).
window.SHIFTDESK_SOLO = (() => {
'use strict';
const INK = '#0d1424', CREAM = '#f2ecdd', BRASS = '#d4b06a', SANS = 'Figtree, "Segoe UI", system-ui, sans-serif', SERIF = 'Fraunces, Georgia, serif';
const SEA = '#5ec8d8', BLUE = '#6d9cf0', PLUM = '#b69cf0', RED = '#e5786d', COPPER = '#f0a35c', GREEN = '#6fcf97';
const newGame = more => ({state: 'ready', score: 0, lines: 0, level: 1, note: '', why: '', result: null, uid: '', ...more});
const over = (t, why) => { t.state = 'over'; t.why = why; };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const any = n => Math.floor(Math.random() * n);

function block(g, x, y, w, h, color) { // a square or a brick with a lit top edge and a shaded bottom one
  const e = Math.max(2, Math.round(Math.min(w, h) * .14));
  g.fillStyle = color; g.fillRect(x + 1, y + 1, w - 2, h - 2);
  g.fillStyle = 'rgba(255,255,255,.3)'; g.fillRect(x + 1, y + 1, w - 2, e); g.fillRect(x + 1, y + 1, e, h - 2);
  g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(x + 1, y + h - 1 - e, w - 2, e); g.fillRect(x + w - 1 - e, y + 1, e, h - 2);
}
const tiles = (rows, w, h, x, y, colors) => Object.entries(colors).map(([k, color]) => `<path fill="${color}" d="${rows.map((row, r) => [...row].map((ch, c) => ch === k ? `M${x + c * w} ${y + r * h}h${w - 1}v${h - 1}h${1 - w}z` : '').join('')).join('')}"/>`).join(''); // blocks for a cover, from a little map with a letter for each colour
const disc = (g, x, y, r, color) => { g.fillStyle = color; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
const slab = (g, x, y, w, h, r, color) => { g.fillStyle = color; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
function words(g, text, x, y, size, color, font = SANS, weight = 500) { g.font = `${weight} ${size}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = color; g.fillText(text, x, y); }

/* ---------- Tetris ---------- */
// shortcut: wall kicks are a simple shuffle (one or two squares sideways, or up), not the full official table, and there are no T-spins or back-to-back bonuses.
const tetris = (() => {
  const W = 10, H = 20, ROWS = H + 2; // two hidden rows above the 20 you see: a new piece appears there
  const SHAPES = {I: ['....', 'XXXX', '....', '....'], J: ['X..', 'XXX', '...'], L: ['..X', 'XXX', '...'], O: ['XX', 'XX'], S: ['.XX', 'XX.', '...'], T: ['.X.', 'XXX', '...'], Z: ['XX.', '.XX', '...']};
  const COLORS = {I: SEA, J: BLUE, L: COPPER, O: BRASS, S: GREEN, T: PLUM, Z: RED};
  const turnCw = m => m[0].map((_, c) => m.map(row => row[c]).reverse());
  const TURNS = Object.fromEntries(Object.entries(SHAPES).map(([k, rows]) => { let m = rows.map(r => [...r].map(ch => ch === 'X' ? 1 : 0)); const all = [m]; for (let i = 0; i < 3; i++) all.push(m = turnCw(m)); return [k, all]; })); // the four ways each piece can face
  const POINTS = [0, 100, 300, 500, 800], SPEED = [800, 720, 630, 550, 470, 380, 300, 220, 140, 100, 80, 70, 60, 50, 40, 30], LOCK_MS = 500, RESETS = 15; // points per 1 to 4 lines (times the level), ms per row by level, time on the ground before a piece locks, how often a move on the ground gives more time
  const bag = () => { const b = Object.keys(SHAPES); for (let i = b.length - 1; i > 0; i--) { const j = any(i + 1); [b[i], b[j]] = [b[j], b[i]]; } return b; }; // all seven pieces in a random order, so you never wait long for the long one
  const fresh = () => newGame({board: Array.from({length: ROWS}, () => Array(W).fill('')), queue: [...bag(), ...bag()], piece: null, hold: '', canHold: true, acc: 0, lock: 0, resets: 0});
  const cells = p => { const out = []; TURNS[p.k][p.r].forEach((row, i) => row.forEach((v, j) => { if (v) out.push([p.y + i, p.x + j]); })); return out; }; // [row, column] of the four squares of a piece
  const fits = (t, p) => cells(p).every(([row, col]) => col >= 0 && col < W && row < ROWS && (row < 0 || !t.board[row][col]));
  const grounded = t => !fits(t, {...t.piece, y: t.piece.y + 1}), top = t => over(t, 'The stack reached the top');
  function spawn(t, k) { t.piece = {k, r: 0, x: k === 'O' ? 4 : 3, y: 1}; t.acc = 0; t.lock = 0; t.resets = 0; return fits(t, t.piece); } // false when there is no room for it
  function next(t) { const k = t.queue.shift(); if (t.queue.length < 7) t.queue.push(...bag()); t.canHold = true; if (!spawn(t, k)) top(t); }
  function touched(t, wasGrounded) { // a move or a turn on the ground gives a little more time, up to 15 times, so a piece can be slid into place
    if (wasGrounded && grounded(t)) { if (t.resets < RESETS) { t.lock = 0; t.resets++; } } else t.lock = 0;
  }
  function move(t, dx, dy) {
    if (t.state !== 'playing' || !t.piece) return false;
    const q = {...t.piece, x: t.piece.x + dx, y: t.piece.y + dy}; if (!fits(t, q)) return false;
    const was = grounded(t); t.piece = q; touched(t, was); return true;
  }
  const KICKS = [[0, 0], [-1, 0], [1, 0], [0, -1], [-1, -1], [1, -1]], KICKS_I = [[0, 0], [-1, 0], [1, 0], [-2, 0], [2, 0], [0, -1], [0, -2], [-1, -2], [1, -2]]; // the long piece may need up to two squares up, to stand up from the floor
  function rotate(t, dir) { // dir 1 turns clockwise, -1 the other way
    if (t.state !== 'playing' || !t.piece) return false;
    const p = t.piece, was = grounded(t);
    for (const [dx, dy] of p.k === 'I' ? KICKS_I : KICKS) { const q = {...p, r: (p.r + dir + 4) % 4, x: p.x + dx, y: p.y + dy}; if (fits(t, q)) { t.piece = q; touched(t, was); return true; } }
    return false;
  }
  function soft(t) { if (move(t, 0, 1)) t.score += 1; } // one square down by hand: a point
  function lockPiece(t) { // the piece stays where it is, full rows go, and the next piece comes
    const at = cells(t.piece); for (const [row, col] of at) if (row >= 0) t.board[row][col] = t.piece.k;
    const outOfSight = at.every(([row]) => row < ROWS - H);
    const keep = t.board.filter(row => row.some(v => !v)), n = ROWS - keep.length;
    if (n) {
      t.board = [...Array.from({length: n}, () => Array(W).fill('')), ...keep];
      t.score += POINTS[n] * t.level; t.lines += n; const was = t.level; t.level = 1 + Math.floor(t.lines / 10);
      t.note = `${n === 4 ? 'Four lines. ' : n === 1 ? '1 line. ' : `${n} lines. `}${t.level > was ? `Level ${t.level}. ` : ''}Score ${t.score}`;
    }
    t.piece = null;
    if (outOfSight && !n) return top(t); // locked completely above the board
    next(t);
  }
  function drop(t) { // straight down and locked, two points a square
    if (t.state !== 'playing' || !t.piece) return;
    let d = 0; while (move(t, 0, 1)) d++;
    t.score += 2 * d; lockPiece(t);
  }
  function hold(t) { // put the piece aside and take the one that was waiting (or the next one), once per piece
    if (t.state !== 'playing' || !t.piece || !t.canHold) return;
    const cur = t.piece.k, then = t.hold || t.queue.shift(); if (!t.hold && t.queue.length < 7) t.queue.push(...bag());
    t.hold = cur; if (!spawn(t, then)) top(t); t.canHold = false;
  }
  function tick(t, ms) { // the piece falls a square every so often and locks after half a second on the ground
    if (t.state !== 'playing' || !t.piece) return;
    t.acc += ms; const gap = SPEED[Math.min(t.level, SPEED.length) - 1];
    while (t.acc >= gap) { t.acc -= gap; const q = {...t.piece, y: t.piece.y + 1}; if (!fits(t, q)) { t.acc = 0; break; } t.piece = q; t.lock = 0; }
    if (grounded(t)) { t.lock += ms; if (t.lock >= LOCK_MS) lockPiece(t); }
  }
  const ghost = t => { let y = t.piece.y; while (fits(t, {...t.piece, y: y + 1})) y++; return y; }; // the row where the piece would land
  function shape(g, k, y, w, h) { // a piece in the middle of a box beside the board
    const s = 14, at = cells({k, r: 0, x: 0, y: 0}), ys = at.map(c => c[0]), xs = at.map(c => c[1]), r0 = Math.min(...ys), c0 = Math.min(...xs);
    const ox = (w - (Math.max(...xs) - c0 + 1) * s) / 2, oy = y + (h - (Math.max(...ys) - r0 + 1) * s) / 2;
    for (const [i, j] of at) block(g, ox + (j - c0) * s, oy + (i - r0) * s, s, s, COLORS[k]);
  }
  const KEYS = {ArrowLeft: t => move(t, -1, 0), ArrowRight: t => move(t, 1, 0), ArrowDown: soft, ArrowUp: t => rotate(t, 1), x: t => rotate(t, 1), z: t => rotate(t, -1), ' ': drop, c: hold};
  return {
    name: 'Tetris', blurb: 'Stack the falling pieces and clear lines', how: 'Clear lines to score. The longer you last, the faster it falls.',
    cover: tiles(['......TTT.......', '.......T........', '', '', '...............J', '..LOO....J...SSJ', 'LLLOOIIIIJJJSSJJ'], 10, 10, .5, 20, COLORS) + `<path d="M61 61h28v8h-9v10h-10v-10h-9z" fill="none" stroke="${PLUM}" stroke-opacity=".6" stroke-width="1.5"/>`,
    size: [W, H], cell: 28, min: 16, clock: true, cells, fits, ghost, turns: TURNS,
    keys: [['← →', 'move'], ['↑ or X', 'turn'], ['Z', 'turn back'], ['↓', 'soft drop'], ['Space', 'drop'], ['C', 'hold']],
    fresh, start: next, tick,
    key(t, k, held) { // holding a key slides or drops, but does not turn or drop again and again
      const f = KEYS[k.length === 1 ? k.toLowerCase() : k]; if (!f) return false;
      if (!held || ['ArrowLeft', 'ArrowRight', 'ArrowDown'].includes(k)) f(t); return true;
    },
    stats: t => [['Level', t.level], ['Lines', t.lines]],
    side: [['Next', 124, (g, t, w) => t.queue.slice(0, 3).forEach((k, i) => shape(g, k, 2 + i * 40, w, 40))], ['Hold', 44, (g, t, w) => { if (!t.hold) return; g.globalAlpha = t.canHold ? 1 : .4; shape(g, t.hold, 2, w, 40); g.globalAlpha = 1; }]],
    draw(g, t, s) {
      g.fillStyle = INK; g.fillRect(0, 0, W * s, H * s);
      g.strokeStyle = 'rgba(242,236,221,.07)'; g.lineWidth = 1; g.beginPath();
      for (let i = 1; i < W; i++) { g.moveTo(i * s + .5, 0); g.lineTo(i * s + .5, H * s); }
      for (let j = 1; j < H; j++) { g.moveTo(0, j * s + .5); g.lineTo(W * s, j * s + .5); }
      g.stroke();
      for (let r = 2; r < ROWS; r++) for (let c = 0; c < W; c++) { const k = t.board[r][c]; if (k) block(g, c * s, (r - 2) * s, s, s, COLORS[k]); }
      const p = t.piece; if (!p || t.state === 'over') return;
      const gy = ghost(t); g.strokeStyle = COLORS[p.k]; g.globalAlpha = .6; g.lineWidth = 2;
      if (gy > p.y) for (const [row, col] of cells({...p, y: gy})) if (row >= 2) g.strokeRect(col * s + 2, (row - 2) * s + 2, s - 4, s - 4);
      g.globalAlpha = 1;
      for (const [row, col] of cells(p)) if (row >= 2) block(g, col * s, (row - 2) * s, s, s, COLORS[p.k]);
    },
  };
})();

/* ---------- Snake ---------- */
const snake = (() => {
  const W = 20, H = 16, DIRS = {ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0]}, WASD = {w: 'ArrowUp', s: 'ArrowDown', a: 'ArrowLeft', d: 'ArrowRight'};
  const gap = level => Math.max(60, 158 - level * 8); // ms per step: 150 to begin with, a little less for every five bells
  function putBell(t) { // on any free square. False when the snake covers the whole board
    const free = []; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!t.body.some(b => b[0] === x && b[1] === y)) free.push([x, y]);
    t.bell = free.length ? free[any(free.length)] : null; return !!t.bell;
  }
  function step(t) {
    t.dir = t.turns.shift() || t.dir; t.eaten = null;
    const [dx, dy] = DIRS[t.dir], x = t.body[0][0] + dx, y = t.body[0][1] + dy, end = t.body.length - 1;
    if (x < 0 || y < 0 || x >= W || y >= H) return over(t, 'You hit the wall');
    if (t.body.some((b, i) => i < end && b[0] === x && b[1] === y)) return over(t, 'You ran into yourself'); // the last square is free by the time the head gets there
    t.tail = t.body[end]; t.body.unshift([x, y]);
    if (x !== t.bell[0] || y !== t.bell[1]) { t.body.pop(); return; }
    t.eaten = t.bell; t.score += 10 * t.level; t.lines++; const was = t.level; t.level = 1 + Math.floor(t.lines / 5);
    t.note = `${t.level > was ? `Level ${t.level}. ` : ''}Score ${t.score}`;
    if (!putBell(t)) over(t, 'You filled the whole board');
  }
  function bell(g, x, y, s) { // a brass reception bell, s wide
    disc(g, x, y - s * .36, s * .08, '#efd7a1');
    g.fillStyle = BRASS; g.beginPath(); g.arc(x, y + s * .14, s * .4, Math.PI, 0); g.fill();
    g.strokeStyle = '#efd7a1'; g.lineWidth = Math.max(1, s * .07); g.lineCap = 'round'; g.beginPath(); g.arc(x, y + s * .14, s * .28, Math.PI * 1.12, Math.PI * 1.42); g.stroke();
    slab(g, x - s * .5, y + s * .2, s, s * .16, s * .08, '#efd7a1');
  }
  return {
    name: 'Snake', blurb: 'Collect the bells and keep growing', how: 'Steer to the brass bells. Each bell makes you longer, and every five make you faster. Do not hit the wall or your own tail.',
    cover: `<g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M10 67h26q8 0 8-8V31q0-8 8-8h14q8 0 8 8v14q0 8 8 8h20" stroke="${GREEN}" stroke-width="12"/><path d="M10 67h26q8 0 8-8V31q0-8 8-8h14q8 0 8 8v14q0 8 8 8h20" stroke="#fff" stroke-opacity=".2" stroke-width="3"/></g><circle cx="103" cy="53" r="8.5" fill="#8be0ad"/><circle cx="106" cy="49.5" r="2" fill="${INK}"/><circle cx="106" cy="56.5" r="2" fill="${INK}"/><path d="M125 57a10 10 0 0 1 20 0z" fill="${BRASS}"/><path d="M122 59h26v3h-26zM133 44h4v3h-4z" fill="#efd7a1"/>`,
    size: [W, H], cell: 27, min: 14, clock: true,
    keys: [['← ↑ ↓ →', 'steer']],
    fresh: () => newGame({body: [[7, 8], [6, 8], [5, 8], [4, 8]], tail: [3, 8], dir: 'ArrowRight', turns: [], bell: [13, 8], eaten: null, acc: 0}),
    start() {},
    tick(t, ms) { t.acc += ms; while (t.state === 'playing' && t.acc >= gap(t.level)) { t.acc -= gap(t.level); step(t); } },
    key(t, k, held) { // up to two turns wait their turn, so a quick left-then-up is not lost. Turning back onto yourself is not a turn
      const to = WASD[k.toLowerCase()] || k; if (!DIRS[to]) return false;
      const from = t.turns[t.turns.length - 1] || t.dir; if (!held && t.turns.length < 2 && !DIRS[to][0] !== !DIRS[from][0]) t.turns.push(to); return true;
    },
    stats: t => [['Level', t.level], ['Bells', t.lines]],
    draw(g, t, s) {
      g.fillStyle = INK; g.fillRect(0, 0, W * s, H * s); g.fillStyle = 'rgba(242,236,221,.03)';
      for (let y = 0; y < H; y++) for (let x = y % 2; x < W; x += 2) g.fillRect(x * s, y * s, s, s);
      for (const b of [t.bell, t.eaten]) if (b) bell(g, (b[0] + .5) * s, (b[1] + .5) * s, s * .74); // a bell stays until the head has glided onto it
      const f = Math.min(1, t.acc / gap(t.level)), mid = b => [(b[0] + .5) * s, (b[1] + .5) * s], mix = (a, b) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; // between two steps the snake glides, so the head is on its way to the first square
      const at = t.body.map(mid), head = mix(at[1], at[0]), path = [head, ...at.slice(1), mix(mid(t.tail), at[at.length - 1])];
      g.lineJoin = g.lineCap = 'round'; g.beginPath(); path.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y));
      g.strokeStyle = GREEN; g.lineWidth = s * .7; g.stroke(); g.strokeStyle = 'rgba(255,255,255,.2)'; g.lineWidth = s * .16; g.stroke();
      const [dx, dy] = DIRS[t.dir]; disc(g, head[0], head[1], s * .42, '#8be0ad');
      for (const side of [-1, 1]) { const ex = head[0] + dx * s * .12 - dy * side * s * .18, ey = head[1] + dy * s * .12 + dx * side * s * .18; disc(g, ex, ey, s * .11, '#fff'); disc(g, ex + dx * s * .04, ey + dy * s * .04, s * .06, INK); }
    },
  };
})();

/* ---------- 2048 ---------- */
const g2048 = (() => {
  const N = 4, SLIDE = 110, POP = 120, WASD = {w: 'ArrowUp', s: 'ArrowDown', a: 'ArrowLeft', d: 'ArrowRight'};
  const COLORS = {2: '#ece5d3', 4: '#e8d6a8', 8: '#e0bd78', 16: '#e3a566', 32: '#e58f62', 64: RED, 128: '#d98bb0', 256: PLUM, 512: '#93a2f4', 1024: BLUE, 2048: SEA, 4096: GREEN};
  const four = [0, 1, 2, 3], LINES = {ArrowLeft: four.map(r => four.map(c => r * N + c)), ArrowUp: four.map(c => four.map(r => r * N + c))}; // the squares of each row or column, starting at the side the tiles slide to
  LINES.ArrowRight = LINES.ArrowLeft.map(l => [...l].reverse()); LINES.ArrowDown = LINES.ArrowUp.map(l => [...l].reverse());
  function slide(grid, dir) { // the board after a slide, the points it made, and where every tile went. Each tile joins at most once
    const next = Array(N * N).fill(0), moves = []; let gained = 0;
    for (const line of LINES[dir]) {
      let at = 0, last = 0;
      for (const from of line) {
        const v = grid[from]; if (!v) continue;
        if (v === last) { const to = line[at - 1]; next[to] = v * 2; gained += v * 2; last = 0; moves.push({v, from, to, joins: true}); }
        else { const to = line[at++]; next[to] = v; last = v; moves.push({v, from, to}); }
      }
    }
    return {grid: next, gained, moves, moved: moves.some(m => m.from !== m.to)};
  }
  const stuck = grid => !Object.keys(LINES).some(d => slide(grid, d).moved);
  function add(t) { const free = t.grid.map((v, i) => v ? -1 : i).filter(i => i >= 0), at = free[any(free.length)]; t.grid[at] = Math.random() < .9 ? 2 : 4; t.born.push(at); } // a new tile: mostly a 2, sometimes a 4
  const top = t => Math.max(...t.grid);
  function go(t, dir) {
    const r = slide(t.grid, dir); if (!r.moved) return;
    const was = top(t); t.grid = r.grid; t.moves = r.moves; t.born = []; t.anim = 0; t.score += r.gained; t.lines++; add(t);
    const now = top(t); t.level = Math.log2(now); // the best tile, as a power of two: 11 is 2048
    if (now > was && now >= 128) t.note = `You made ${now}. Score ${t.score}`;
    if (now > was && now === 2048) { t.say = 'You made 2048!'; t.sayMs = 2600; }
  }
  return {
    name: '2048', blurb: 'Slide the tiles and join equal numbers', how: 'Slide all the tiles with the arrow keys. Two tiles with the same number join into one. Make 2048, then see how far you get.',
    cover: [['2', 11, '#e8d6a8'], ['0', 47, '#e3a566'], ['4', 83, RED], ['8', 119, SEA]].map(([n, x, color]) => `<rect x="${x}" y="30" width="30" height="30" rx="5" fill="${color}"/><text x="${x + 15}" y="51.5" text-anchor="middle" font-family="Figtree,sans-serif" font-size="19" font-weight="600" fill="#14110a">${n}</text>`).join(''),
    size: [N, N], cell: 112, min: 56, clock: false, slide, stuck,
    keys: [['← ↑ ↓ →', 'or drag with the mouse, to slide the tiles']],
    fresh: () => newGame({grid: Array(N * N).fill(0), moves: [], born: [], anim: SLIDE + POP, say: '', sayMs: 0, from: null}),
    start(t) { add(t); add(t); t.level = Math.log2(top(t)); t.anim = SLIDE; },
    tick(t, ms) { t.anim += ms; t.sayMs = Math.max(0, t.sayMs - ms); if (t.anim >= SLIDE + POP && stuck(t.grid)) over(t, 'No more moves'); }, // the last slide is shown to its end first
    still: t => t.anim >= SLIDE + POP && !t.sayMs,
    key(t, k, held) { const to = WASD[k.toLowerCase()] || k; if (!LINES[to]) return false; if (!held) go(t, to); return true; }, // a held key does not slide again and again: one press, one move
    point(t, what, x, y) { // drag across the board, any way: it slides the way you dragged
      if (what === 'down') t.from = [x, y];
      if (what !== 'up' || !t.from) return;
      const dx = x - t.from[0], dy = y - t.from[1]; t.from = null;
      if (Math.max(Math.abs(dx), Math.abs(dy)) > .3) go(t, Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'ArrowRight' : 'ArrowLeft') : dy > 0 ? 'ArrowDown' : 'ArrowUp');
    },
    stats: t => [['Tile', String(top(t) || '-')], ['Moves', t.lines]], // the biggest one, as text: a tile has no comma in its number
    draw(g, t, s) {
      const all = N * s, gap = s * .09, w = (all - gap * (N + 1)) / N, at = i => [gap + (i % N) * (w + gap), gap + Math.floor(i / N) * (w + gap)];
      g.fillStyle = INK; g.fillRect(0, 0, all, all); for (let i = 0; i < N * N; i++) slab(g, ...at(i), w, w, s * .08, 'rgba(242,236,221,.07)');
      const tile = (v, x, y, k = 1) => { const n = String(v).length, z = w * k; slab(g, x + (w - z) / 2, y + (w - z) / 2, z, z, s * .08 * k, COLORS[v] || CREAM); words(g, String(v), x + w / 2, y + w / 2 + w * .02, w * k * [.48, .48, .48, .4, .32, .26, .22][Math.min(n, 6)], '#14110a', SANS, 600); };
      if (t.anim < SLIDE) { // on their way: every tile between the square it left and the one it goes to
        const f = 1 - (1 - t.anim / SLIDE) ** 2; for (const m of t.moves) { const [ax, ay] = at(m.from), [bx, by] = at(m.to); tile(m.v, ax + (bx - ax) * f, ay + (by - ay) * f); }
      } else {
        const f = Math.min(1, (t.anim - SLIDE) / POP), joined = new Set(t.moves.filter(m => m.joins).map(m => m.to));
        t.grid.forEach((v, i) => { if (v) tile(v, ...at(i), t.born.includes(i) ? .4 + .6 * f : joined.has(i) ? 1 + .1 * Math.sin(Math.PI * f) : 1); });
      }
      if (t.sayMs) { g.globalAlpha = Math.min(1, t.sayMs / 500); slab(g, all * .1, all * .4, all * .8, all * .2, s * .12, 'rgba(7,11,22,.92)'); words(g, t.say, all / 2, all / 2, s * .34, CREAM, SERIF); g.globalAlpha = 1; }
    },
  };
})();

/* ---------- Brick breaker ---------- */
const bricks = (() => {
  const W = 16, H = 18, TOP = 2, COLS = 8, R = .28, PAD_Y = 16.8, PAD_H = .5, ROW_COLORS = [RED, COPPER, BRASS, GREEN, SEA, BLUE, PLUM];
  const WALLS = [ // one row of text for each row of bricks: 1 breaks at once, 2 needs two hits
    ['11111111', '11111111', '11111111', '11111111'],
    ['1.1.1.1.', '.1.1.1.1', '1.1.1.1.', '.1.1.1.1', '11111111'],
    ['...22...', '..1111..', '.111111.', '.111111.', '11111111', '22222222', '...11...'], // a bell
    ['.222222.', '.1.11.1.', '.111111.', '.1.11.1.', '.111111.', '.1.22.1.'], // a hotel
    ['.11.....', '1..1....', '1..22222', '1..1.1.1', '.11..1.1'], // a room key
    ['1111....', '.1111...', '..1111..', '...1111.', '....1111', '22222222'],
  ];
  const wall = level => WALLS[(level - 1) % WALLS.length].map(row => [...row].map(ch => ch === '.' ? 0 : level > WALLS.length ? 2 : +ch)); // after the last wall they come round again, with every brick a strong one
  const left = t => t.wall.reduce((n, row) => n + row.reduce((a, b) => a + b, 0), 0), wide = t => Math.max(2.4, 3.3 - .1 * t.level); // hits still to go, and the width of the bat
  const speed = t => Math.min(17, 9.5 + .8 * t.level) * (1 + .25 * (1 - left(t) / t.all)); // squares a second: a little faster each level, and as the wall comes down
  const say = (t, text) => { t.say = text; t.sayMs = 1600; };
  function build(t) { t.wall = wall(t.level); t.all = left(t); t.held = true; t.px = clamp(t.px, 0, W - wide(t)); say(t, `Level ${t.level}`); }
  function serve(t) { if (!t.held) return; const a = (t.right - t.left || (Math.random() < .5 ? -1 : 1)) * .4; t.vx = Math.sin(a); t.vy = -Math.cos(a); t.held = false; t.sayMs = 0; }
  function hit(t, x, y) { // does the ball touch a brick here? The nearest one takes the hit
    let best = null;
    for (let r = Math.floor(y - R - TOP); r <= Math.floor(y + R - TOP); r++) for (let c = Math.floor((x - R) / 2); c <= Math.floor((x + R) / 2); c++) {
      if (!t.wall[r]?.[c]) continue; const dx = Math.max(c * 2 - x, 0, x - c * 2 - 2), dy = Math.max(TOP + r - y, 0, y - TOP - r - 1), d = dx * dx + dy * dy;
      if (d < R * R && (!best || d < best.d)) best = {r, c, d};
    }
    if (!best) return false;
    t.score += 10 * t.level; if (!--t.wall[best.r][best.c]) { t.lines++; t.puffs.push([best.r, best.c, 180]); }
    return true;
  }
  function roll(t, n) { // the ball goes n squares. Sideways first, then up or down, so it turns on the side it hit
    let x = t.x + t.vx * n, y = t.y + t.vy * n;
    if (x < R || x > W - R || hit(t, x, t.y)) { t.vx = -t.vx; x = t.x; }
    if (y < R || hit(t, x, y)) { t.vy = -t.vy; y = t.y; }
    const w = wide(t);
    if (t.vy > 0 && y + R >= PAD_Y && t.y + R <= PAD_Y + .2 && x > t.px - R && x < t.px + w + R) { const a = clamp((x - t.px - w / 2) / (w / 2), -1, 1) * 1.05; t.vx = Math.sin(a); t.vy = -Math.cos(a); y = PAD_Y - R; } // the further from the middle of the bat, the flatter it leaves
    t.x = x; t.y = y;
    if (!left(t)) { t.score += 100 * t.level; t.level = Math.min(99, t.level + 1); t.balls = Math.min(5, t.balls + 1); build(t); t.note = `Level ${t.level}. Score ${t.score}`; }
    else if (y - R > H) { t.balls--; t.held = true; say(t, t.balls === 1 ? 'Last ball' : `${t.balls} balls left`); t.note = `${t.say}. Score ${t.score}`; if (!t.balls) over(t, 'No balls left'); }
  }
  return {
    name: 'Brick breaker', blurb: 'Keep the ball up and break the wall', how: 'Move the bat with the mouse or the arrow keys and break every brick. You start with 3 balls and win one more for each wall you clear.',
    cover: tiles(['RRRRRRRR', 'CCCCCC.C', 'BBB.B..B', 'GG..G...'], 20, 10, .5, 10, {R: RED, C: COPPER, B: BRASS, G: GREEN}) + `<path d="M118 47 104 61" stroke="${CREAM}" stroke-opacity=".3" stroke-width="4" stroke-linecap="round"/><circle cx="101" cy="64" r="4.5" fill="${CREAM}"/><rect x="74" y="77" width="40" height="6" rx="3" fill="${BRASS}"/>`,
    size: [W, H], cell: 28, min: 15, clock: true, WALLS,
    keys: [['← →', 'or the mouse to move the bat'], ['Space', 'or a click to serve']],
    fresh: () => { const t = newGame({wall: [], all: 1, px: 6.4, x: 8, y: PAD_Y - R, vx: 0, vy: 0, held: true, balls: 3, left: 0, right: 0, puffs: [], say: '', sayMs: 0}); build(t); return t; },
    start() {},
    tick(t, ms) {
      t.sayMs = Math.max(0, t.sayMs - ms); t.puffs = t.puffs.map(([r, c, n]) => [r, c, n - ms]).filter(p => p[2] > 0);
      t.px = clamp(t.px + (t.right - t.left) * 17 * ms / 1000, 0, W - wide(t));
      for (let far = t.held ? 0 : speed(t) * ms / 1000; far > 0 && !t.held && t.state === 'playing'; far -= .12) roll(t, Math.min(far, .12)); // in small steps, so a fast ball never jumps over a brick
      if (t.held) { t.x = t.px + wide(t) / 2; t.y = PAD_Y - R; }
    },
    key(t, k, held) {
      const to = {a: 'ArrowLeft', d: 'ArrowRight', w: 'ArrowUp'}[k.toLowerCase()] || k;
      if (to === 'ArrowLeft') t.left = 1; else if (to === 'ArrowRight') t.right = 1; else if (to === ' ' || to === 'ArrowUp') { if (!held) serve(t); } else return false;
      return true;
    },
    keyup(t, k) { const to = {a: 'ArrowLeft', d: 'ArrowRight'}[k.toLowerCase()] || k; if (to === 'ArrowLeft') t.left = 0; if (to === 'ArrowRight') t.right = 0; },
    rest(t) { t.left = t.right = 0; },
    point(t, what, x) { if (what !== 'up') t.px = clamp(x - wide(t) / 2, 0, W - wide(t)); if (what === 'down') serve(t); },
    stats: t => [['Level', t.level], ['Balls', t.balls]],
    draw(g, t, s) {
      g.fillStyle = INK; g.fillRect(0, 0, W * s, H * s);
      const color = r => ROW_COLORS[r % ROW_COLORS.length];
      t.wall.forEach((row, r) => row.forEach((hp, c) => { if (!hp) return; const x = c * 2 * s, y = (TOP + r) * s; block(g, x, y, 2 * s, s, color(r)); if (hp > 1) { g.strokeStyle = CREAM; g.lineWidth = Math.max(2, s * .09); g.strokeRect(x + s * .16, y + s * .16, 1.68 * s, .68 * s); } })); // a frame means it needs two hits
      for (const [r, c, n] of t.puffs) { g.globalAlpha = n / 180 * .7; const grow = (1 - n / 180) * .25 * s; slab(g, c * 2 * s - grow, (TOP + r) * s - grow, 2 * s + 2 * grow, s + 2 * grow, s * .2, color(r)); g.globalAlpha = 1; }
      const w = wide(t) * s; slab(g, t.px * s, PAD_Y * s, w, PAD_H * s, PAD_H * s / 2, BRASS); slab(g, t.px * s + s * .2, (PAD_Y + .08) * s, w - s * .4, s * .1, s * .05, '#efd7a1');
      disc(g, t.x * s, t.y * s, R * s, CREAM);
      if (t.sayMs) { g.globalAlpha = Math.min(1, t.sayMs / 400); words(g, t.say, W * s / 2, 11.4 * s, s * 1.5, CREAM, SERIF); g.globalAlpha = 1; }
      if (t.held && t.state === 'playing') words(g, 'Click or press Space to serve', W * s / 2, 13.4 * s, Math.max(12, s * .62), '#b3b7c4');
    },
  };
})();

/* ---------- the quiet games: Minesweeper, Solitaire and Memory ---------- */
const WAY = {ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0]}, WASD = {a: 'ArrowLeft', d: 'ArrowRight', w: 'ArrowUp', s: 'ArrowDown'};
const secs = t => Math.max(1, Math.floor(t.ms / 1000)); // a time counts in whole seconds
const clock = ms => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const mix = list => { for (let i = list.length - 1; i > 0; i--) { const j = any(i + 1); [list[i], list[j]] = [list[j], list[i]]; } return list; };
const pens = {}, pen = d => pens[d] ||= new Path2D(d);
function stamp(g, d, x, y, size, color, solid) { // a small picture (a Lucide icon, 24 by 24), its middle at x, y
  g.save(); g.translate(x - size / 2, y - size / 2); g.scale(size / 24, size / 24); g.lineWidth = 2; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = g.fillStyle = color;
  if (solid) g.fill(pen(d)); g.stroke(pen(d)); g.restore();
}
const ring = (g, x, y, w, h, r, color, line) => { g.strokeStyle = color; g.lineWidth = line; g.beginPath(); g.roundRect(x, y, w, h, r); g.stroke(); };
const svgStamp = (d, x, y, size, color, solid) => `<path transform="translate(${x - size / 2} ${y - size / 2}) scale(${size / 24})" d="${d}" fill="${solid ? color : 'none'}" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;
const BELL = 'M3 20a1 1 0 0 1-1-1v-1a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v1a1 1 0 0 1-1 1ZM20 16a8 8 0 1 0-16 0M12 4v4M10 4h4';
const FLAG = 'M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528';

/* ---------- Minesweeper ---------- */
const minesweeper = (() => {
  const W = 14, H = 10, N = W * H, MINES = 20, HOLD = 450, SHOW = 1600; // HOLD: the mouse or a finger down this long puts a flag. SHOW: the finished board stays in view before the words come
  const COLORS = ['', BLUE, GREEN, RED, PLUM, COPPER, SEA, CREAM, '#b3b7c4'];
  const NEAR = Array.from({length: N}, (_, i) => { const r = Math.floor(i / W), c = i % W, out = []; for (let y = r - 1; y <= r + 1; y++) for (let x = c - 1; x <= c + 1; x++) if ((y !== r || x !== c) && y >= 0 && y < H && x >= 0 && x < W) out.push(y * W + x); return out; });
  const number = (mines, i) => NEAR[i].filter(j => mines[j]).length, opened = t => t.open.filter(Boolean).length;
  function fair(mines, first) { // can this board be cleared from its first square by thinking alone? Tried the way a person does it: what one number says, then what two numbers say together
    const open = new Set(), sure = new Set(); // sure: that is a mine
    const lift = i => { if (open.has(i)) return; open.add(i); if (!number(mines, i)) NEAR[i].forEach(lift); };
    lift(first);
    for (let more = true; more;) {
      more = false; const learn = (cells, mine) => { more = true; for (const j of cells) if (mine) sure.add(j); else lift(j); };
      const says = [...open].map(i => ({cells: NEAR[i].filter(j => !open.has(j) && !sure.has(j)), n: number(mines, i) - NEAR[i].filter(j => sure.has(j)).length})).filter(s => s.cells.length); // so many mines among these squares
      for (const s of says) if (!s.n || s.n === s.cells.length) learn(s.cells, s.n > 0);
      if (!more) for (const a of says) for (const b of says) {
        const both = b.cells.filter(j => a.cells.includes(j)), rest = b.cells.filter(j => !a.cells.includes(j)); if (more || !both.length || !rest.length) continue;
        const least = Math.max(0, a.n - a.cells.length + both.length), most = Math.min(both.length, a.n); // how many mines the squares they share can hold, going by a
        if (b.n === least || b.n - most === rest.length) learn(rest, b.n > least);
      }
    }
    return open.size === N - MINES;
  }
  function lay(first) { // mines anywhere but on and round the first square, so it always opens a space, and only on a board that never needs a guess
    const free = Array.from({length: N}, (_, i) => i).filter(i => i !== first && !NEAR[first].includes(i));
    for (let tries = 0; ; tries++) { const mines = Array(N).fill(false); mix(free).slice(0, MINES).forEach(i => { mines[i] = true; }); if (tries > 500 || fair(mines, first)) return mines; }
  }
  const at = i => `Row ${Math.floor(i / W) + 1}, column ${i % W + 1}`, says = (t, i) => `${at(i)}: ${t.flag[i] ? 'flag' : !t.open[i] ? 'closed' : number(t.mines, i) || 'empty'}`;
  const lift = (t, i) => { if (t.open[i] || t.flag[i]) return; t.open[i] = true; if (!number(t.mines, i)) NEAR[i].forEach(j => lift(t, j)); }; // an empty square opens everything round it
  function open(t, i) {
    if (t.end || t.flag[i]) return; if (!t.mines) t.mines = lay(i);
    const go = !t.open[i] ? [i] : NEAR[i].filter(j => t.flag[j]).length === number(t.mines, i) ? NEAR[i].filter(j => !t.flag[j] && !t.open[j]) : []; // an open number that has all its flags opens the rest round it
    const bad = go.find(j => t.mines[j]); if (!go.length) return; t.lines++;
    if (bad !== undefined) { t.boom = bad; t.end = SHOW; return; }
    go.forEach(j => lift(t, j)); if (t.keys) t.note = says(t, i);
    if (opened(t) === N - MINES) { t.won = true; t.score = secs(t); t.flag = [...t.mines]; t.end = SHOW; }
  }
  const mark = (t, i) => { if (t.end || t.open[i]) return; t.flag[i] = !t.flag[i]; if (t.keys) t.note = says(t, i); };
  return {
    name: 'Minesweeper', blurb: 'Open every square but the mines', how: `A number says how many mines touch that square. Open every other square and leave the ${MINES} mines alone. You never have to guess.`,
    cover: '<path fill="#2b3f74" d="M0 0h159v90H0z"/>' + [[2, 1, ''], [3, 1, ''], [4, 1, '1', BLUE], [1, 1, '1', BLUE], [1, 2, '2', GREEN], [2, 2, ''], [3, 2, ''], [4, 2, '2', GREEN], [5, 2, '1', BLUE], [2, 3, '1', BLUE], [3, 3, '1', BLUE], [4, 3, ''], [5, 3, ''], [6, 3, '1', BLUE], [2, 0, '1', BLUE], [3, 0, '1', BLUE], [4, 0, '2', GREEN], [5, 1, '3', RED], [6, 2, '2', GREEN]].map(([c, r, n, color]) => `<path fill="#111b34" d="M${c * 20} ${r * 22.5}h20v22.5h-20z"/><text x="${c * 20 + 10}" y="${r * 22.5 + 16.5}" text-anchor="middle" font-family="Figtree,sans-serif" font-size="14" font-weight="600" fill="${color || INK}">${n}</text>`).join('')
      + `<path d="M20 0v90M40 0v90M60 0v90M80 0v90M100 0v90M120 0v90M140 0v90M0 22.5h160M0 45h160M0 67.5h160" stroke="${INK}" stroke-width="1.5"/>` + svgStamp(FLAG, 11, 34, 13, RED, true) + svgStamp(FLAG, 111, 11.5, 13, RED, true) + svgStamp(FLAG, 151, 56, 13, RED, true),
    size: [W, H], cell: 40, min: 22, clock: true, low: true, alt: true, fair, lay, NEAR, MINES,
    keys: [['Click', 'to open'], ['Right click', 'or hold for a flag'], ['Arrows, Enter, F', 'on the keyboard']],
    fresh: () => newGame({mines: null, open: Array(N).fill(false), flag: Array(N).fill(false), boom: -1, ms: 0, end: 0, at: 62, keys: false, over: -1, hold: null}),
    start() {},
    tick(t, ms) {
      if (t.end) { if ((t.end -= ms) <= 0) { t.end = 0; over(t, t.won ? 'You found every mine' : 'That was a mine'); } return; }
      if (t.mines) t.ms += ms; // the clock starts with the first square, and stops with the last one
      if (t.hold && (t.hold.ms += ms) >= HOLD) { mark(t, t.hold.i); t.hold = null; }
    },
    still: t => !t.hold && !t.end,
    key(t, k, held) {
      const way = WAY[WASD[k.toLowerCase()] || k];
      if (way) { t.at = clamp(Math.floor(t.at / W) + way[0], 0, H - 1) * W + clamp(t.at % W + way[1], 0, W - 1); t.keys = true; t.note = says(t, t.at); return true; }
      if (k !== ' ' && k !== 'Enter' && k.toLowerCase() !== 'f') return false;
      if (!held) { t.keys = true; (k.toLowerCase() === 'f' ? mark : open)(t, t.at); } return true;
    },
    rest(t) { t.hold = null; },
    point(t, what, x, y) { // true when the picture has to change
      const c = Math.floor(x), r = Math.floor(y), i = c >= 0 && c < W && r >= 0 && r < H ? r * W + c : -1;
      if (what === 'move') { const was = t.over; t.over = i; t.hot = i >= 0 && !t.open[i] && !t.end; if (t.hold && t.hold.i !== i) t.hold = null; return was !== i; }
      t.keys = false; if (i >= 0) t.at = i;
      if (what === 'alt') { if (i >= 0) mark(t, i); } else if (what === 'down') t.hold = i < 0 ? null : {i, ms: 0}; else if (t.hold) { const same = t.hold.i === i; t.hold = null; if (same) open(t, i); }
      t.hot = i >= 0 && !t.open[i] && !t.end; return true;
    },
    stats: t => [['Mines', MINES - t.flag.filter(Boolean).length], ['Open', `${Math.floor(opened(t) / (N - MINES) * 100)}%`]],
    draw(g, t, s) {
      g.fillStyle = INK; g.fillRect(0, 0, W * s, H * s); const lost = t.boom >= 0, r = s * .12;
      for (let i = 0; i < N; i++) {
        const x = i % W * s, y = Math.floor(i / W) * s, mx = x + s / 2, my = y + s / 2, hid = t.state === 'paused', mine = !hid && lost && t.mines[i] && !t.flag[i]; // a pause covers the board, so nobody can stop the clock to think
        if (!hid && (t.open[i] || mine)) {
          slab(g, x + 1, y + 1, s - 2, s - 2, r, i === t.boom ? '#c2453a' : '#16203a'); const n = t.open[i] ? number(t.mines, i) : 0;
          if (n) words(g, String(n), mx, my + s * .03, s * .56, COLORS[n], SANS, 600);
          if (mine) { g.strokeStyle = CREAM; g.lineWidth = Math.max(1.5, s * .07); g.lineCap = 'round'; g.beginPath(); for (let a = 0; a < 4; a++) { const u = Math.cos(a * Math.PI / 4) * s * .32, v = Math.sin(a * Math.PI / 4) * s * .32; g.moveTo(mx - u, my - v); g.lineTo(mx + u, my + v); } g.stroke(); disc(g, mx, my, s * .22, CREAM); }
        } else {
          slab(g, x + 1, y + 1, s - 2, s - 2, r, t.over === i && t.hot ? '#40579a' : '#2f4580'); slab(g, x + 1, y + 1, s - 2, s * .12, r / 2, 'rgba(255,255,255,.14)');
          if (!hid && t.flag[i]) { stamp(g, FLAG, mx, my, s * .56, t.won ? GREEN : '#f08a7e', true); if (lost && !t.mines[i]) { g.strokeStyle = CREAM; g.lineWidth = Math.max(2, s * .08); g.lineCap = 'round'; g.beginPath(); g.moveTo(x + s * .22, y + s * .22); g.lineTo(x + s * .78, y + s * .78); g.stroke(); } } // a flag that was wrong gets a line through it
        }
        if (t.keys && i === t.at && !hid) ring(g, x + 2, y + 2, s - 4, s - 4, r, '#e8d6a8', Math.max(2, s * .07));
      }
    },
  };
})();

/* ---------- Memory ---------- */
const memory = (() => {
  const W = 6, H = 4, N = W * H, FLIP = 160, LOOK = 900, SETTLE = 800, SHOW = 900; // ms a card takes to turn, ms a wrong pair stays open, ms until a pair you found has become a quiet brass plate, ms the finished board stays in view
  const PICS = [
    ['bell', '#8a5f14', BELL], ['key', '#1f3a7a', 'M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4zM16 7.5a.5 .5 0 1 0 1 0a.5 .5 0 1 0 -1 0'],
    ['bed', '#a83a2c', 'M2 20v-8a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v8M4 10V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4M12 4v6M2 18h20'], ['suitcase', '#0f6b78', 'M6 20a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2M8 18V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v14M10 20h4M14 20a2 2 0 1 0 4 0a2 2 0 1 0 -4 0M6 20a2 2 0 1 0 4 0a2 2 0 1 0 -4 0'],
    ['coffee', '#6a44a8', 'M10 2v2M14 2v2M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1M6 2v2'], ['umbrella', '#a83a2c', 'M12 13v7a2 2 0 0 0 4 0M12 2v2M20.992 13a1 1 0 0 0 .97-1.274 10.284 10.284 0 0 0-19.923 0A1 1 0 0 0 3 13z'],
    ['lamp', '#1f6b47', 'M12 12v6M4.077 10.615A1 1 0 0 0 5 12h14a1 1 0 0 0 .923-1.385l-3.077-7.384A2 2 0 0 0 15 2H9a2 2 0 0 0-1.846 1.23ZM8 20a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v1a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1z'],
    ['plane', '#1f3a7a', 'M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2'],
    ['moon', '#6a44a8', 'M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401'], ['sun', '#8a5f14', 'M8 12a4 4 0 1 0 8 0a4 4 0 1 0 -8 0M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41'],
    ['taxi', '#1f6b47', 'M10 2h4M21 8l-2 2-1.5-3.7A2 2 0 0 0 15.646 5H8.4a2 2 0 0 0-1.903 1.257L5 10 3 8M7 14h.01M17 14h.01M5 10h14a2 2 0 0 1 2 2v4a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-4a2 2 0 0 1 2 -2zM5 18v2M19 18v2'],
    ['camera', '#0f6b78', 'M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4zM9 13a3 3 0 1 0 6 0a3 3 0 1 0 -6 0'],
  ];
  const shown = (t, i) => t.done[i] || t.up.includes(i), says = (t, i) => `Row ${Math.floor(i / W) + 1}, column ${i % W + 1}: ${shown(t, i) ? PICS[t.deck[i]][0] : 'closed'}`;
  const hide = t => { t.up = []; t.wait = 0; };
  function flip(t, i) {
    if (t.end || shown(t, i)) return;
    if (t.up.length > 1) hide(t); // nobody has to wait until a wrong pair has turned back
    t.on = true; t.up.push(i); t.note = says(t, i); if (t.up.length < 2) return;
    const [a, b] = t.up; t.lines++;
    if (t.deck[a] !== t.deck[b]) { t.wait = LOOK; return; }
    t.done[a] = t.done[b] = true; t.up = []; t.note += '. A pair';
    if (t.done.every(Boolean)) { t.won = true; t.score = secs(t); t.end = SHOW; }
  }
  return {
    name: 'Memory', blurb: 'Turn two cards and find the pairs', how: 'Turn two cards at a time. Two the same stay open. Remember where the others were, and find all 12 pairs as fast as you can.',
    cover: [0, 1, 2, 3, 4, 5].map(c => [0, 1, 2].map(r => { const x = 13 + c * 23, y = 8 + r * 26, open = (c === 1 && r === 1) || (c === 4 && r === 0); return `<rect x="${x}" y="${y}" width="19" height="22" rx="3" fill="${open ? CREAM : '#2b3f74'}"${open ? '' : ` stroke="${BRASS}" stroke-opacity=".55"`}/>` + (open ? svgStamp(BELL, x + 9.5, y + 11, 13, '#8a5f14') : ''); }).join('')).join(''),
    size: [W, H], cell: 112, min: 52, clock: true, low: true, PICS,
    keys: [['Click', 'a card'], ['Arrows, Enter', 'on the keyboard']],
    fresh: () => newGame({deck: [], up: [], done: Array(N).fill(false), turn: Array(N).fill(0), found: Array(N).fill(0), wait: 0, ms: 0, on: false, end: 0, at: 0, keys: false, over: -1}),
    start(t) { t.deck = mix(Array.from({length: N}, (_, i) => i % PICS.length)); },
    tick(t, ms) {
      if (t.on && !t.won) t.ms += ms; // the clock starts with the first card, and stops with the last one
      if (t.wait && (t.wait -= ms) <= 0) hide(t);
      t.turn = t.turn.map((v, i) => t.calm ? +shown(t, i) : clamp(v + (shown(t, i) ? ms : -ms) / FLIP, 0, 1));
      t.found = t.found.map((v, i) => !t.done[i] ? 0 : t.calm ? SETTLE : Math.min(SETTLE, v + ms));
      if (t.end && (t.end -= ms) <= 0) { t.end = 0; over(t, `All 12 pairs in ${t.lines} turns`); }
    },
    still: t => !t.wait && !t.end && t.turn.every((v, i) => v === +shown(t, i)) && t.done.every((d, i) => !d || t.found[i] === SETTLE),
    key(t, k, held) {
      const way = WAY[WASD[k.toLowerCase()] || k];
      if (way) { t.at = clamp(Math.floor(t.at / W) + way[0], 0, H - 1) * W + clamp(t.at % W + way[1], 0, W - 1); t.keys = true; t.note = says(t, t.at); return true; }
      if (k !== ' ' && k !== 'Enter') return false; if (!held) { t.keys = true; flip(t, t.at); } return true;
    },
    point(t, what, x, y) {
      const c = Math.floor(x), r = Math.floor(y), i = c >= 0 && c < W && r >= 0 && r < H ? r * W + c : -1;
      if (what === 'move') { const was = t.over; t.over = i; t.hot = i >= 0 && !shown(t, i) && !t.end; return was !== i; }
      if (what === 'down' && i >= 0) { t.keys = false; t.at = i; flip(t, i); t.hot = false; } return true;
    },
    stats: t => [['Turns', t.lines], ['Pairs', `${t.done.filter(Boolean).length / 2}/${PICS.length}`]],
    draw(g, t, s) {
      g.fillStyle = INK; g.fillRect(0, 0, W * s, H * s); const pad = s * .06, all = s - 2 * pad, r = s * .09;
      for (let i = 0; i < N; i++) {
        const p = t.state === 'paused' && !t.done[i] ? 0 : t.turn[i], face = p > .5, w = all * Math.abs(1 - 2 * p), x = i % W * s + s / 2, y = Math.floor(i / W) * s + pad; // a pause turns the open cards round, so nobody can stop the clock to look
        if (w > 1) {
          const old = clamp((t.found[i] - 500) / (SETTLE - 500), 0, 1), coat = (fill, color, much) => { if (!much) return; g.globalAlpha = much; slab(g, -all / 2, -all / 2, all, all, r, fill); stamp(g, PICS[t.deck[i]][2], 0, 0, s * .52, color); g.globalAlpha = 1; };
          g.save(); g.translate(x, y + all / 2); g.scale(w / all, 1);
          if (face) { coat('#16203a', BRASS, old); coat(CREAM, PICS[t.deck[i]][1], 1 - old); } else { slab(g, -all / 2, -all / 2, all, all, r, t.over === i && t.hot ? '#40579a' : '#2b3f74'); ring(g, -all / 2 + s * .07, -all / 2 + s * .07, all - s * .14, all - s * .14, r * .6, 'rgba(212,176,106,.6)', Math.max(1, s * .014)); stamp(g, BELL, 0, 0, s * .22, 'rgba(212,176,106,.8)'); }
          g.restore(); if (t.done[i]) ring(g, x - w / 2 + 1, y + 1, w - 2, all - 2, r, BRASS, Math.max(1.5, s * .02));
        }
        if (t.keys && i === t.at) ring(g, i % W * s + 2, y - pad + 2, s - 4, s - 4, r, '#e8d6a8', Math.max(2, s * .03));
      }
    },
  };
})();

/* ---------- Solitaire ---------- */
const solitaire = (() => {
  const W = 43, H = 32, CW = 5, CH = 7, TOP = 1, LOW = 9.5, SLIDE = 150, FLY = 60, SHOW = 700, TWICE = 350, FINISH = 500, FAST = 600; // the board in small units: a card is 5 by 7, the top row starts at 1 and the seven piles at 9.5
  const HEART = 'M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5', SPADE = 'M12 18v4M2 14.499a5.5 5.5 0 0 0 9.591 3.675.6.6 0 0 1 .818.001A5.5 5.5 0 0 0 22 14.5c0-2.29-1.5-4-3-5.5l-5.492-5.312a2 2 0 0 0-3-.02L5 8.999c-1.5 1.5-3 3.2-3 5.5';
  const DIAMOND = 'M2.7 10.3a2.41 2.41 0 0 0 0 3.41l7.59 7.59a2.41 2.41 0 0 0 3.41 0l7.59-7.59a2.41 2.41 0 0 0 0-3.41L13.7 2.71a2.41 2.41 0 0 0-3.41 0Z', CLUB = 'M17.28 9.05a5.5 5.5 0 1 0-10.56 0A5.5 5.5 0 1 0 12 17.66a5.5 5.5 0 1 0 5.28-8.6ZM12 17.66V22', AGAIN = 'M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5';
  const SUITS = [['spades', SPADE], ['hearts', HEART], ['clubs', CLUB], ['diamonds', DIAMOND]], RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'], WORDS = {A: 'ace', J: 'jack', Q: 'queen', K: 'king'};
  const suit = c => Math.floor(c / 13), rank = c => c % 13, red = c => suit(c) % 2 === 1, last = a => a[a.length - 1], col = k => 1 + 6 * k; // a card is a number: 13 for each suit, from the ace to the king
  const called = c => `${WORDS[RANKS[rank(c)]] || RANKS[rank(c)]} of ${SUITS[suit(c)][0]}`;
  // A deal is a number from 1 to 500, and the same number always gives the same cards. A solver went through them all. It found no way to win the ones in NO_WAY, so those are never dealt, and every game you get can be won.
  const DEALS = 500, NO_WAY = new Set('3 29 40 42 64 65 72 89 93 96 99 101 127 129 143 148 150 153 155 159 163 165 166 171 176 178 185 186 196 197 200 208 217 227 230 232 234 236 240 244 245 246 252 260 262 266 269 272 283 296 297 305 311 313 323 325 335 337 344 348 359 366 370 374 375 376 386 392 394 400 405 408 409 418 419 442 449 454 462 464 470 495 498'.split(' ').map(Number));
  function deal(seed) {
    let a = seed | 0; const next = () => { a = a + 0x6D2B79F5 | 0; let x = Math.imul(a ^ a >>> 15, 1 | a); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; };
    const pack = Array.from({length: 52}, (_, i) => i); for (let i = 51; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [pack[i], pack[j]] = [pack[j], pack[i]]; }
    return {piles: [0, 1, 2, 3, 4, 5, 6].map(k => ({hid: k, cards: pack.splice(0, k + 1)})), stock: pack, waste: [], home: [0, 0, 0, 0]}; // hid: so many cards of the pile lie face down. home: so many cards of each suit are home
  }
  const homes = t => t.home.reduce((a, b) => a + b, 0), hidden = t => t.piles.reduce((n, p) => n + p.hid, 0);
  const lifted = (t, from) => from.at === 'waste' ? t.waste.slice(-1) : from.at === 'home' ? (t.home[from.k] ? [from.k * 13 + t.home[from.k] - 1] : []) : t.piles[from.k].cards.slice(from.i); // the cards that come along from there
  function goes(t, cards, from, to) { // may they go there?
    const c = cards[0]; if (c === undefined || (from.at === to.at && from.k === to.k)) return false;
    if (to.at === 'home') return from.at !== 'home' && cards.length === 1 && suit(c) === to.k && t.home[to.k] === rank(c);
    const top = last(t.piles[to.k].cards); return top === undefined ? rank(c) === 12 : rank(top) === rank(c) + 1 && red(top) !== red(c);
  }
  const tight = p => Math.min(1, (H - LOW - CH - .5) / (p.hid * .9 + Math.max(0, p.cards.length - p.hid - 1) * 2.1 || 1)); // a long pile is pushed together, so it stays on the board. 1 is not at all
  const rows = p => { // how far down each card of a pile lies
    const f = tight(p); let y = LOW; return p.cards.map((_, i) => { const at = y; y += (i < p.hid ? .9 : 2.1) * f; return at; });
  };
  function spots(t) { // where every card is now
    const at = {}, put = (c, x, y) => { at[c] = [x, y]; };
    t.stock.forEach(c => put(c, col(0), TOP)); t.waste.forEach(c => put(c, col(1), TOP)); t.home.forEach((n, k) => { for (let r = 0; r < n; r++) put(k * 13 + r, col(3 + k), TOP); });
    t.piles.forEach((p, k) => { const y = rows(p); p.cards.forEach((c, i) => put(c, col(k), y[i])); });
    t.drag?.cards.forEach((c, i) => put(c, t.drag.x, t.drag.y + i * 2.1)); return at;
  }
  const tally = t => { t.lines = homes(t); t.score = 10 * t.lines + 5 * (21 - hidden(t)); }; // 10 for a card that is home, 5 for a card turned over
  function change(t, act, back = true) { // does something to the cards: it can be undone, and what moved glides to its new place
    if (back) t.past.push(JSON.stringify([t.piles, t.stock, t.waste, t.home])); t.old = spots(t); t.drag = null; act(); t.anim = t.calm ? SLIDE : 0; tally(t);
  }
  function takeOff(t, from) { // lifts the cards off, and turns over the one that is on top then
    if (from.at === 'waste') t.waste.pop(); else if (from.at === 'home') t.home[from.k]--; else { const p = t.piles[from.k]; p.cards.length = from.i; if (p.hid && p.hid === from.i) p.hid--; }
  }
  function move(t, from, to) {
    const cards = lifted(t, from); if (t.auto || !goes(t, cards, from, to)) return false;
    change(t, () => { takeOff(t, from); if (to.at === 'home') t.home[to.k]++; else t.piles[to.k].cards.push(...cards); }); t.idle = 0; t.note = `${called(cards[0])} ${to.at === 'home' ? 'home' : `to pile ${to.k + 1}`}`;
    if (!hidden(t)) { t.auto = true; t.past = []; t.note = 'Every card is open. The rest goes home by itself'; } // the game is won from here on
    return true;
  }
  function turn(t) { // the next card of the pack, or the whole pack turned round when it is through
    if (t.auto || !(t.stock.length + t.waste.length)) return;
    change(t, () => { if (t.stock.length) t.waste.push(t.stock.pop()); else { t.stock = t.waste.reverse(); t.waste = []; } }); t.idle++; t.note = t.waste.length ? called(last(t.waste)) : 'The pack starts again';
  }
  function send(t, from) { // a click: home when the card fits there, otherwise to the next pile where it fits. Clicking it again takes it to the one after that
    const cards = lifted(t, from); if (!cards.length || t.auto) return false; if (move(t, from, {at: 'home', k: suit(cards[0])})) return true;
    for (let j = 1; j <= 7; j++) { const to = {at: 'pile', k: ((from.at === 'pile' ? from.k : -1) + j) % 7}; if (!(from.i === 0 && !t.piles[to.k].cards.length) && move(t, from, to)) return true; } // (a king that already has a pile to itself stays there)
    t.no = cards; t.noMs = 300; t.note = `${called(cards[0])} cannot go anywhere`; return false;
  }
  function undo(t) { if (t.auto || !t.past.length) return; change(t, () => { [t.piles, t.stock, t.waste, t.home] = JSON.parse(t.past.pop()); }, false); t.idle = 0; t.note = 'Undone'; }
  function flyHome(t) { // every card is open: the lowest one that is not home yet is always free to go
    const k = t.home.indexOf(Math.min(...t.home)), c = k * 13 + t.home[k], drop = a => { const i = a.indexOf(c); if (i >= 0) a.splice(i, 1); }; change(t, () => { t.piles.forEach(p => drop(p.cards)); drop(t.stock); drop(t.waste); t.home[k]++; }, false);
    if (homes(t) === 52) { t.won = true; t.score += FINISH + Math.max(0, FAST - secs(t)); t.end = SHOW; }
  }
  function hit(t, x, y) { // what lies at this point of the board
    const on = (cx, cy) => x >= cx && x < cx + CW && y >= cy && y < cy + CH; if (on(col(0), TOP)) return {at: 'stock'}; if (on(col(1), TOP)) return t.waste.length ? {at: 'waste'} : null;
    for (let k = 0; k < 4; k++) if (on(col(3 + k), TOP)) return t.home[k] ? {at: 'home', k} : null;
    for (let k = 0; k < 7; k++) { const p = t.piles[k], ys = rows(p); for (let i = p.cards.length - 1; i >= 0; i--) if (on(col(k), ys[i])) return i >= p.hid ? {at: 'pile', k, i} : null; }
    return null;
  }
  function drop(t) { // lets go of the cards in your hand: they go to the place they cover most, or back
    const d = t.drag; let best = null, most = 0;
    for (const [at, n] of [['home', 4], ['pile', 7]]) for (let k = 0; k < n; k++) {
      const to = {at, k}; if (!goes(t, d.cards, d.from, to)) continue; const p = t.piles[k], x = col(at === 'home' ? 3 + k : k), y = at === 'home' ? TOP : LOW, end = at === 'home' ? TOP + CH : (last(rows(p)) ?? LOW) + CH + 3;
      const area = Math.max(0, Math.min(x, d.x) + CW - Math.max(x, d.x)) * Math.max(0, Math.min(end, d.y + CH) - Math.max(y, d.y)); if (area > most) { most = area; best = to; }
    }
    if (!best || !move(t, d.from, best)) change(t, () => {}, false);
  }
  const says = t => { // where the arrow keys are, in words
    const [k, i] = t.at, p = t.piles[k]; if (i >= 0) return `Pile ${k + 1}: ${p.cards.length ? called(p.cards[i]) : 'empty'}`;
    const so = n => `${n || 'no'} ${n === 1 ? 'card' : 'cards'}`; return k === 0 ? `The pack: ${so(t.stock.length)} left` : k === 1 ? `Open card: ${t.waste.length ? called(last(t.waste)) : 'none'}` : `Home, ${SUITS[k - 3][0]}: ${so(t.home[k - 3])}`;
  };
  const tidy = t => { const [k, i] = t.at, p = t.piles[k]; if (i >= 0) t.at = [k, clamp(i, p.hid, Math.max(p.hid, p.cards.length - 1))]; }; // the place of the arrow keys stays on a card you can take
  function press(t) { // Enter or Space
    const [k, i] = t.at, c = i < 0 ? last(t.waste) : t.piles[k].cards[i]; if (i < 0 && k === 0) return turn(t); if (c === undefined || (i < 0 && k > 1)) return;
    if (send(t, i < 0 ? {at: 'waste'} : {at: 'pile', k, i})) { const to = t.piles.findIndex(p => p.cards.includes(c)); if (to >= 0) t.at = [to, t.piles[to].cards.indexOf(c)]; } // it goes along with the card
  }
  function card(g, c, x, y, s, open, snug = 1) { // snug: how far its pile is pushed together. The letter and the suit on top get smaller with it, so they stay whole
    if (!open) { slab(g, x, y, CW * s, CH * s, s * .45, '#2b3f74'); ring(g, x + s * .3, y + s * .3, (CW - .6) * s, (CH - .6) * s, s * .3, 'rgba(212,176,106,.6)', Math.max(1, s * .09)); ring(g, x, y, CW * s, CH * s, s * .45, INK, 1); return stamp(g, BELL, x + CW * s / 2, y + CH * s / 2, s * 2.2, 'rgba(212,176,106,.8)'); }
    const [, d] = SUITS[suit(c)], color = red(c) ? '#b0362a' : '#14213d', name = RANKS[rank(c)], face = 'JQK'.includes(name);
    slab(g, x, y, CW * s, CH * s, s * .45, CREAM); ring(g, x, y, CW * s, CH * s, s * .45, 'rgba(13,20,36,.55)', 1);
    words(g, name, x + (name === '10' ? 1.35 : 1.15) * s, y + 1.2 * snug * s, s * 1.75 * snug, color, SANS, 600); stamp(g, d, x + 3.95 * s, y + 1.1 * snug * s, s * 1.35 * snug, color, true);
    if (face) words(g, name, x + 2.5 * s, y + 4.5 * s, s * 3.5, color, SERIF, 500); else stamp(g, d, x + 2.5 * s, y + 4.5 * s, s * 2.7, color, true);
  }
  return {
    name: 'Solitaire', blurb: 'Bring all four suits home', how: 'Lay cards on the piles in turns of red and black, going down. Bring each suit home from ace to king. Click a card and it goes where it fits, or drag it. Every game can be won.',
    cover: [[14, 22, 'K', 1], [44, 30, 'Q', 0], [74, 38, 'J', 3], [104, 22, 'A', 0]].map(([x, y, n, s]) => `<rect x="${x}" y="${y}" width="42" height="80" rx="4" fill="${CREAM}" stroke="${INK}"/><text x="${x + 9}" y="${y + 16}" text-anchor="middle" font-family="Figtree,sans-serif" font-size="14" font-weight="600" fill="${s % 2 ? '#b0362a' : '#14213d'}">${n}</text>` + svgStamp(SUITS[s][1], x + 33, y + 11, 11, s % 2 ? '#b0362a' : '#14213d', true) + svgStamp(SUITS[s][1], x + 21, y + 40, 22, s % 2 ? '#b0362a' : '#14213d', true)).join(''),
    size: [W, H], cell: 18, min: 8, clock: true, DEALS, NO_WAY, deal, move, turn, send, goes, hit, spots, hidden, homes,
    keys: [['Click', 'or drag a card'], ['D', 'next card'], ['Z', 'undo'], ['Arrows, Enter', 'on the keyboard']],
    fresh: () => newGame({piles: Array.from({length: 7}, () => ({hid: 0, cards: []})), stock: [], waste: [], home: [0, 0, 0, 0], past: [], old: null, anim: SLIDE, drag: null, auto: false, step: 0, idle: 0, no: [], noMs: 0, sent: null, ms: 0, end: 0, at: [0, -1], keys: false}),
    start(t) { let n; do n = 1 + any(DEALS); while (NO_WAY.has(n)); Object.assign(t, deal(n)); },
    tick(t, ms) {
      t.anim = Math.min(SLIDE, t.anim + ms); t.noMs = Math.max(0, t.noMs - ms);
      if (t.end) { if ((t.end -= ms) <= 0) { t.end = 0; over(t, `All 52 cards home in ${clock(t.ms)}`); } }
      else if (t.auto) { for (t.step += ms; t.step >= FLY && !t.end; t.step -= FLY) flyHome(t); } else t.ms += ms;
    },
    still: t => t.anim >= SLIDE && !t.drag && !t.auto && !t.end && !t.noMs,
    key(t, k, held) {
      const way = WAY[k], low = k.toLowerCase();
      if (way) {
        t.keys = true; tidy(t); const [c, i] = t.at, p = t.piles[c];
        if (way[1]) { const to = clamp(c + way[1], 0, 6); t.at = i >= 0 ? [to, Math.max(0, t.piles[to].cards.length - 1)] : [to === 2 ? 2 + way[1] : to, -1]; } // there is nothing above the third pile
        else if (way[0] < 0) t.at = i > p.hid ? [c, i - 1] : [c === 2 ? 1 : c, -1]; else t.at = [c, i < 0 ? p.hid : Math.min(i + 1, Math.max(0, p.cards.length - 1))];
        tidy(t); t.note = says(t); return true;
      }
      if (k === ' ' || k === 'Enter') { if (!held) { t.keys = true; tidy(t); press(t); tidy(t); } return true; }
      if (low === 'd') { if (!held) turn(t); return true; }
      if (low === 'z' || low === 'u') { undo(t); return true; }
      return false;
    },
    undo, canUndo: t => t.past.length > 0,
    rest(t) { if (t.drag) change(t, () => {}, false); },
    point(t, what, x, y) {
      if (what === 'move') { const d = t.drag, on = d ? null : hit(t, x, y); t.hot = !t.auto && (!!d || !!on); if (!d) return false; d.x = x - d.dx; d.y = y - d.dy; d.far ||= Math.hypot(x - d.x0, y - d.y0) > .4; return true; }
      if (what === 'down') {
        t.keys = false; const from = hit(t, x, y); if (t.auto || !from) return true; if (from.at === 'stock') { turn(t); return true; }
        if (t.sent && t.ms - t.sent[0] < TWICE && Math.hypot(x - t.sent[1], y - t.sent[2]) < 1) return true; // the second half of a double click leaves the card underneath alone
        const cards = lifted(t, from), [cx, cy] = spots(t)[cards[0]]; t.drag = {from, cards, x: cx, y: cy, dx: x - cx, dy: y - cy, x0: x, y0: y, far: false};
      } else if (what === 'up' && t.drag) { const d = t.drag; if (d.far) drop(t); else { t.drag = null; if (d.from.at !== 'home' && send(t, d.from)) t.sent = [t.ms, x, y]; } }
      return true;
    },
    stats: t => [['Time', clock(t.ms)], ['Home', `${homes(t)}/52`]],
    draw(g, t, s) {
      g.fillStyle = INK; g.fillRect(0, 0, W * s, H * s); const now = spots(t), f = 1 - (1 - Math.min(1, t.anim / (t.auto ? FLY : SLIDE))) ** 3, late = [];
      const place = (k, y, d, solid) => { ring(g, col(k) * s, y * s, CW * s, CH * s, s * .45, 'rgba(242,236,221,.28)', 1.5); if (d) stamp(g, d, (col(k) + CW / 2) * s, (y + CH / 2) * s, s * 2.4, 'rgba(242,236,221,.28)', solid); };
      place(0, TOP, t.stock.length || !t.waste.length ? '' : AGAIN); place(1, TOP); for (let k = 0; k < 4; k++) place(3 + k, TOP, SUITS[k][1], true); for (let k = 0; k < 7; k++) place(k, LOW);
      const show = (c, open, snug) => { // a card on its way, in your hand or shaking its head comes last, so it lies on top
        const [x, y] = now[c], was = t.old?.[c] || now[c], going = f < 1 && (was[0] !== x || was[1] !== y), shake = t.noMs && t.no.includes(c) ? Math.sin(t.noMs / 22) * .22 : 0;
        const at = [c, (going ? was[0] + (x - was[0]) * f : x) * s + shake * s, (going ? was[1] + (y - was[1]) * f : y) * s, s, open, snug]; if (going || shake || t.drag?.cards.includes(c)) late.push(at); else card(g, ...at);
      };
      if (t.stock.length) card(g, 0, col(0) * s, TOP * s, s, false); t.waste.slice(-2).forEach(c => show(c, true)); t.home.forEach((n, k) => { for (let r = Math.max(0, n - 2); r < n; r++) show(k * 13 + r, true); });
      t.piles.forEach(p => p.cards.forEach((c, i) => show(c, i >= p.hid, i < p.cards.length - 1 ? tight(p) : 1))); late.forEach(at => card(g, ...at));
      if (t.keys && !t.auto) { const [k, i] = t.at, y = i < 0 ? TOP : rows(t.piles[k])[i] ?? LOW; ring(g, col(k) * s - 1, y * s - 1, CW * s + 2, CH * s + 2, s * .5, '#e8d6a8', Math.max(2.5, s * .22)); }
      if (t.idle > t.stock.length + t.waste.length + 1 && t.state === 'playing') { const z = Math.max(12, s * .8); slab(g, W * s * .1, (H - 2.4) * s, W * s * .8, 2 * s, s * .5, 'rgba(7,11,22,.94)'); words(g, 'Stuck? Undo some moves, or start a new game', W * s / 2, (H - 1.4) * s, z, CREAM); }
    },
  };
})();

return {tetris, snake, g2048, bricks, minesweeper, solitaire, memory};
})();
