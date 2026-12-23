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

return {tetris, snake, g2048, bricks};
})();
