/**
 * The rules of Tetris: no drawing, no clock of its own, no DOM.
 *
 * Pieces, turns and nudges are the standard ones, and so is the scoring. Time is part of the rules here:
 * `advance` moves a game on by some milliseconds in fixed steps, so falling, locking and held keys do not
 * depend on the frame rate, and one check of the status is enough to stop everything while it is paused.
 * A game is plain data, so it can be copied, compared and taken back.
 */

export const COLS = 10;
/** Rows you can see, and the rows above them where a piece arrives and a tall stack can reach. */
export const VISIBLE = 20;
export const HIDDEN = 20;
export const ROWS = VISIBLE + HIDDEN;

/** Every rule that needs time works in steps of this many milliseconds. */
const TICK = 5;
/** A held direction repeats after this long, then this often. */
export const REPEAT_AFTER = 130;
export const REPEAT_EVERY = 30;
const SOFT_EVERY = 30;
/** How long a piece may rest before it locks, and how many moves may restart that. */
export const LOCK_MS = 500;
const LOCK_MOVES = 15;

export const MARATHON_LINES = 100;
export const SPRINT_LINES = 40;
export const ULTRA_MS = 120_000;
const LEVEL_LINES = 10;

/** 0 is empty, anything else is the piece type plus one. */
export type Cell = number;
type KickKind = 'I' | 'O' | 'JLSTZ';
type Offset = readonly [number, number];

export interface PieceDef {
  name: string;
  kind: KickKind;
  spawnX: number;
  /** Filled cells [x, y] in the piece's own box, for each of its four turns. */
  cells: readonly Offset[][];
}

// Turn 0 is how a piece arrives, 1 a quarter turn clockwise, and so on: the standard rotation system.
export const PIECES: readonly PieceDef[] = [
  // 0 — I
  {
    name: 'I',
    kind: 'I',
    spawnX: 3,
    cells: [
      [[0, 1], [1, 1], [2, 1], [3, 1]],
      [[2, 0], [2, 1], [2, 2], [2, 3]],
      [[0, 2], [1, 2], [2, 2], [3, 2]],
      [[1, 0], [1, 1], [1, 2], [1, 3]],
    ],
  },
  // 1 — O
  {
    name: 'O',
    kind: 'O',
    spawnX: 4,
    cells: [
      [[0, 0], [1, 0], [0, 1], [1, 1]],
      [[0, 0], [1, 0], [0, 1], [1, 1]],
      [[0, 0], [1, 0], [0, 1], [1, 1]],
      [[0, 0], [1, 0], [0, 1], [1, 1]],
    ],
  },
  // 2 — T
  {
    name: 'T',
    kind: 'JLSTZ',
    spawnX: 3,
    cells: [
      [[1, 0], [0, 1], [1, 1], [2, 1]],
      [[1, 0], [1, 1], [2, 1], [1, 2]],
      [[0, 1], [1, 1], [2, 1], [1, 2]],
      [[1, 0], [0, 1], [1, 1], [1, 2]],
    ],
  },
  // 3 — S
  {
    name: 'S',
    kind: 'JLSTZ',
    spawnX: 3,
    cells: [
      [[1, 0], [2, 0], [0, 1], [1, 1]],
      [[1, 0], [1, 1], [2, 1], [2, 2]],
      [[1, 1], [2, 1], [0, 2], [1, 2]],
      [[0, 0], [0, 1], [1, 1], [1, 2]],
    ],
  },
  // 4 — Z
  {
    name: 'Z',
    kind: 'JLSTZ',
    spawnX: 3,
    cells: [
      [[0, 0], [1, 0], [1, 1], [2, 1]],
      [[2, 0], [1, 1], [2, 1], [1, 2]],
      [[0, 1], [1, 1], [1, 2], [2, 2]],
      [[1, 0], [0, 1], [1, 1], [0, 2]],
    ],
  },
  // 5 — J
  {
    name: 'J',
    kind: 'JLSTZ',
    spawnX: 3,
    cells: [
      [[0, 0], [0, 1], [1, 1], [2, 1]],
      [[1, 0], [2, 0], [1, 1], [1, 2]],
      [[0, 1], [1, 1], [2, 1], [2, 2]],
      [[1, 0], [1, 1], [0, 2], [1, 2]],
    ],
  },
  // 6 — L
  {
    name: 'L',
    kind: 'JLSTZ',
    spawnX: 3,
    cells: [
      [[2, 0], [0, 1], [1, 1], [2, 1]],
      [[1, 0], [1, 1], [1, 2], [2, 2]],
      [[0, 1], [1, 1], [2, 1], [0, 2]],
      [[0, 0], [1, 0], [1, 1], [1, 2]],
    ],
  },
];

// Where a turned piece may be nudged to when it does not fit, tried in order. The standard tables, with y
// growing downward. The key is the turn it leaves and the turn it goes to.
const KICKS_JLSTZ: Record<string, Offset[]> = {
  '01': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  '10': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
  '12': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
  '21': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  '23': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
  '32': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  '30': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  '03': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
};
const KICKS_I: Record<string, Offset[]> = {
  '01': [[0, 0], [-2, 0], [1, 0], [-2, 1], [1, -2]],
  '10': [[0, 0], [2, 0], [-1, 0], [2, -1], [-1, 2]],
  '12': [[0, 0], [-1, 0], [2, 0], [-1, -2], [2, 1]],
  '21': [[0, 0], [1, 0], [-2, 0], [1, 2], [-2, -1]],
  '23': [[0, 0], [2, 0], [-1, 0], [2, -1], [-1, 2]],
  '32': [[0, 0], [-2, 0], [1, 0], [-2, 1], [1, -2]],
  '30': [[0, 0], [1, 0], [-2, 0], [1, 2], [-2, -1]],
  '03': [[0, 0], [-1, 0], [2, 0], [-1, -2], [2, 1]],
};

const NAMES = 'IOTSZJL';
const T = 2;

/** Milliseconds a piece takes to fall one row: the standard curve, which halves about every three levels. */
export function gravityMs(level: number): number {
  const n = Math.min(Math.max(level, 1), 20) - 1;
  return 1000 * (0.8 - n * 0.007) ** n;
}

export type Mode = 'marathon' | 'sprint' | 'ultra' | 'puzzle';
/** `won` is a run that reached its end; `over` is one that did not. */
export type Status = 'ready' | 'playing' | 'paused' | 'won' | 'over';
export type Action = 'left' | 'right' | 'soft' | 'cw' | 'ccw' | 'hard' | 'hold';

export interface Piece {
  type: number;
  rotation: number;
  x: number;
  y: number;
}
export interface ClearEvent {
  type: 'clear';
  name: string;
  /** Board rows that went, as they were numbered before they went. */
  rows: number[];
  /** What was in them. */
  cut: Cell[][];
  points: number;
  /** 0 for the first clear, 1 for a second piece in a row, and so on. */
  combo: number;
  backToBack: boolean;
  /** The board was left empty. */
  perfect: boolean;
}
export interface LockEvent {
  type: 'lock';
  piece: Piece;
  /** Rows a hard drop fell. */
  fell: number;
}
export type GameEvent = ClearEvent | LockEvent | { type: 'level'; level: number };

/** What happened so far in this run, which is all the small goals look at. */
interface Tally {
  most: number;
  tetrises: number;
  spins: number;
  spinLines: number;
  longest: number;
  repeats: number;
}

export interface GameState {
  mode: Mode;
  status: Status;
  board: Cell[][];
  /** For each block, which neighbors came down with it: 1 above, 2 right, 4 below, 8 left. */
  joins: number[][];
  current: Piece;
  queue: number[];
  hold: number | null;
  canHold: boolean;
  score: number;
  lines: number;
  level: number;
  /** Milliseconds played. Pauses do not count. */
  time: number;
  pieces: number;
  /** Clears in a row so far; -1 when the last piece cleared nothing. */
  combo: number;
  backToBack: boolean;
  tally: Tally;
  /** How hard the small goals are, 0 to 2. */
  tier: number;
  puzzle: number | null;
  /** The marathon was finished and is going on. */
  endless: boolean;
  /** What the drawing should know about; it empties this. */
  events: GameEvent[];
  random: number;
  carry: number;
  fall: number;
  rest: number;
  restMoves: number;
  deepest: number;
  /** The last thing that moved the piece was a turn, and which nudge it took. */
  turned: number | null;
  held: { left: boolean; right: boolean; soft: boolean; last: 'left' | 'right' };
  wait: number;
  softWait: number;
  /** A puzzle as it was when this piece arrived, and the same for each piece placed before it. */
  before: string;
  past: string[];
}

/** One number from the seeded generator, and the state it leaves behind. */
function random(game: GameState): number {
  game.random = (game.random + 0x6d2b79f5) | 0;
  let t = Math.imul(game.random ^ (game.random >>> 15), 1 | game.random);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** All seven pieces, shuffled, whenever fewer than seven are waiting. */
function refill(game: GameState): void {
  if (game.puzzle !== null) return;
  while (game.queue.length < 7) {
    const bag = [0, 1, 2, 3, 4, 5, 6];
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(random(game) * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    game.queue.push(...bag);
  }
}

export function collides(board: Cell[][], piece: Piece): boolean {
  return PIECES[piece.type].cells[piece.rotation].some(([cx, cy]) => {
    const x = piece.x + cx;
    const y = piece.y + cy;
    return x < 0 || x >= COLS || y < 0 || y >= ROWS || board[y][x] !== 0;
  });
}

/** The piece one step away, or null when something is there. */
export function moved(board: Cell[][], piece: Piece, dx: number, dy: number): Piece | null {
  const next = { ...piece, x: piece.x + dx, y: piece.y + dy };
  return collides(board, next) ? null : next;
}

/** The piece after a quarter turn and the first nudge that fits, or null when none does. */
export function turned(board: Cell[][], piece: Piece, dir: 1 | -1): { piece: Piece; kick: number } | null {
  const { kind } = PIECES[piece.type];
  if (kind === 'O') return null;
  const rotation = (piece.rotation + dir + 4) % 4;
  const kicks = (kind === 'I' ? KICKS_I : KICKS_JLSTZ)[`${piece.rotation}${rotation}`];
  for (let kick = 0; kick < kicks.length; kick++) {
    const next = { ...piece, rotation, x: piece.x + kicks[kick][0], y: piece.y + kicks[kick][1] };
    if (!collides(board, next)) return { piece: next, kick };
  }
  return null;
}

const emptyRow = () => new Array<number>(COLS).fill(0);
const emptyGrid = () => Array.from({ length: ROWS }, emptyRow);

/** Joins every block of a shape to those beside it. */
function join(joins: number[][], cells: readonly Offset[]): void {
  const inShape = new Set(cells.map(([x, y]) => y * COLS + x));
  for (const [x, y] of cells)
    joins[y][x] =
      (inShape.has((y - 1) * COLS + x) ? 1 : 0) +
      (x < COLS - 1 && inShape.has(y * COLS + x + 1) ? 2 : 0) +
      (inShape.has((y + 1) * COLS + x) ? 4 : 0) +
      (x > 0 && inShape.has(y * COLS + x - 1) ? 8 : 0);
}

const bottomOf = (piece: Piece) => piece.y + Math.max(...PIECES[piece.type].cells[piece.rotation].map(([, y]) => y));
const onGround = (game: GameState) => !moved(game.board, game.current, 0, 1);

const isEmpty = (game: GameState) => game.board.every((row) => row.every((cell) => cell === 0));

/** Puts a piece at the top, with its lowest row on the first row you can see. */
function arrive(game: GameState, type: number): void {
  const piece = { type, rotation: 0, x: PIECES[type].spawnX, y: 0 };
  piece.y = HIDDEN - bottomOf(piece);
  if (collides(game.board, piece)) {
    piece.y -= 1;
    if (collides(game.board, piece)) game.status = 'over';
  }
  game.current = piece;
  game.fall = game.rest = game.restMoves = 0;
  game.deepest = bottomOf(piece);
  game.turned = null;
}

/** Brings in the next piece. A puzzle with none left brings back the held one, then ends. */
function next(game: GameState): void {
  refill(game);
  let type = game.queue.shift();
  if (type === undefined && game.hold !== null) {
    type = game.hold;
    game.hold = null;
  }
  if (type === undefined) {
    game.status = 'over';
    return;
  }
  refill(game);
  arrive(game, type);
}

export function createGame(mode: Mode, seed: number, tier = 0): GameState {
  const game: GameState = {
    mode,
    status: 'ready',
    board: emptyGrid(),
    joins: emptyGrid(),
    current: { type: 0, rotation: 0, x: 0, y: 0 },
    queue: [],
    hold: null,
    canHold: true,
    score: 0,
    lines: 0,
    level: 1,
    time: 0,
    pieces: 0,
    combo: -1,
    backToBack: false,
    tally: { most: 0, tetrises: 0, spins: 0, spinLines: 0, longest: 0, repeats: 0 },
    tier,
    puzzle: null,
    endless: false,
    events: [],
    random: seed | 0,
    carry: 0,
    fall: 0,
    rest: 0,
    restMoves: 0,
    deepest: 0,
    turned: null,
    held: { left: false, right: false, soft: false, last: 'left' },
    wait: 0,
    softWait: 0,
    before: '',
    past: [],
  };
  next(game);
  return game;
}

export function createPuzzle(index: number): GameState {
  const puzzle = PUZZLES[index];
  const game = createGame('puzzle', 1);
  puzzle.board.forEach((row, i) => {
    game.board[ROWS - puzzle.board.length + i] = [...row].map((c) => (c === '.' ? 0 : 8));
  });
  join(game.joins, game.board.flatMap((row, y) => row.flatMap((cell, x) => (cell ? [[x, y] as const] : []))));
  game.puzzle = index;
  game.queue = [...puzzle.pieces].map((name) => NAMES.indexOf(name));
  next(game);
  game.before = snapshot(game);
  return game;
}

function letGo(game: GameState): void {
  game.held.left = game.held.right = game.held.soft = false;
  game.wait = game.softWait = 0;
}

export function start(game: GameState): void {
  if (game.status === 'ready') game.status = 'playing';
}
export function pause(game: GameState): void {
  if (game.status !== 'playing') return;
  game.status = 'paused';
  letGo(game);
}
export function resume(game: GameState): void {
  if (game.status === 'paused') game.status = 'playing';
}
/** After the last line of a marathon: the same board and score, with no end. */
export function keepGoing(game: GameState): void {
  if (game.mode !== 'marathon' || game.status !== 'won') return;
  game.endless = true;
  game.level = levelOf(game);
  game.status = 'playing';
  next(game);
}

/** The row the piece would stop on if it fell now. */
export function ghostY(game: GameState): number {
  let piece = game.current;
  for (let down = moved(game.board, piece, 0, 1); down; down = moved(game.board, piece, 0, 1)) piece = down;
  return piece.y;
}

/** A move on the ground restarts the wait, but only so many times before the piece gets lower. */
function settle(game: GameState): void {
  const bottom = bottomOf(game.current);
  if (bottom > game.deepest) {
    game.deepest = bottom;
    game.rest = game.restMoves = 0;
  } else if (game.restMoves < LOCK_MOVES && (game.rest > 0 || onGround(game))) {
    game.rest = 0;
    game.restMoves++;
  }
}

function shift(game: GameState, dx: number): void {
  const piece = moved(game.board, game.current, dx, 0);
  if (!piece) return;
  game.current = piece;
  game.turned = null;
  settle(game);
}

function turn(game: GameState, dir: 1 | -1): void {
  const result = turned(game.board, game.current, dir);
  if (!result) return;
  game.current = result.piece;
  game.turned = result.kick;
  settle(game);
}

/** One row down, if there is room. */
function drop(game: GameState, soft: boolean): boolean {
  const piece = moved(game.board, game.current, 0, 1);
  if (!piece) return false;
  game.current = piece;
  game.turned = null;
  if (soft) game.score += 1;
  const bottom = bottomOf(piece);
  if (bottom > game.deepest) {
    game.deepest = bottom;
    game.rest = game.restMoves = 0;
  }
  return true;
}

/** Three of the four corners around a T that has just been turned make a T-spin. */
function spinOf(game: GameState): '' | 'mini' | 'full' {
  const { type, rotation, x, y } = game.current;
  if (type !== T || game.turned === null) return '';
  const solid = (cx: number, cy: number) => {
    const [bx, by] = [x + cx, y + cy];
    return bx < 0 || bx >= COLS || by >= ROWS || (by >= 0 && game.board[by][bx] !== 0);
  };
  // Clockwise from the top left, so the two in front of the point are `rotation` and the one after it.
  const corners = [solid(0, 0), solid(2, 0), solid(2, 2), solid(0, 2)];
  if (corners.filter(Boolean).length < 3) return '';
  const front = corners[rotation] && corners[(rotation + 1) % 4];
  return front || game.turned === 4 ? 'full' : 'mini';
}

const COUNTS = ['', 'Single', 'Double', 'Triple', 'Tetris'];
const LINE_POINTS = [0, 100, 300, 500, 800];
const SPIN_POINTS = [400, 800, 1200, 1600];
const MINI_POINTS = [100, 200, 400];
const PERFECT_POINTS = [0, 800, 1200, 1800, 2000];
const PERFECT_AGAIN = 3200;

function lock(game: GameState, fell: number): void {
  if (game.puzzle !== null) game.past.push(game.before);
  const piece = game.current;
  const spin = spinOf(game);
  const cells = PIECES[piece.type].cells[piece.rotation].map(([x, y]) => [piece.x + x, piece.y + y] as const);
  for (const [x, y] of cells) game.board[y][x] = piece.type + 1;
  join(game.joins, cells);
  game.pieces++;
  game.events.push({ type: 'lock', piece, fell });

  const rows = game.board.flatMap((row, y) => (row.every(Boolean) ? [y] : []));
  const cut = rows.map((y) => game.board[y]);
  for (const y of rows) {
    // Nothing is joined to a row that is gone.
    if (y > 0) game.joins[y - 1] = game.joins[y - 1].map((sides) => sides & ~4);
    if (y < ROWS - 1) game.joins[y + 1] = game.joins[y + 1].map((sides) => sides & ~1);
    for (const grid of [game.board, game.joins]) {
      grid.splice(y, 1);
      grid.unshift(emptyRow());
    }
  }
  score(game, rows, cut, spin);

  if (cells.every(([, y]) => y < HIDDEN)) {
    game.status = 'over';
    return;
  }
  game.canHold = true;
  if (game.puzzle !== null && reached(game)) {
    game.status = 'won';
    return;
  }
  const goal = game.mode === 'marathon' ? MARATHON_LINES : game.mode === 'sprint' ? SPRINT_LINES : Infinity;
  if (!game.endless && game.lines >= goal) {
    game.status = 'won';
    return;
  }
  next(game);
  if (game.puzzle !== null) game.before = snapshot(game);
}

/** A new level every ten lines, and none past the last until the run goes on. */
const levelOf = ({ lines, endless }: GameState) =>
  1 + Math.floor((endless ? lines : Math.min(lines, MARATHON_LINES - 1)) / LEVEL_LINES);

function score(game: GameState, rows: number[], cut: Cell[][], spin: '' | 'mini' | 'full'): void {
  const n = rows.length;
  const { level, tally } = game;
  game.combo = n ? game.combo + 1 : -1;
  if (!n && !spin) return;

  const hard = n > 0 && (n === 4 || spin !== '');
  const backToBack = hard && game.backToBack;
  const perfect = n > 0 && isEmpty(game);
  let points = spin === 'full' ? SPIN_POINTS[n] : spin === 'mini' ? MINI_POINTS[n] : LINE_POINTS[n];
  if (backToBack) points *= 1.5;
  points += 50 * Math.max(0, game.combo);
  if (perfect) points += backToBack && n === 4 ? PERFECT_AGAIN : PERFECT_POINTS[n];
  points *= level;

  const name = [spin === 'mini' ? 'Mini T-spin' : spin ? 'T-spin' : '', spin ? COUNTS[n].toLowerCase() : COUNTS[n]]
    .filter(Boolean)
    .join(' ');
  game.score += points;
  game.lines += n;
  if (n) game.backToBack = hard;
  game.events.push({ type: 'clear', name, rows, cut, points, combo: Math.max(0, game.combo), backToBack, perfect });

  tally.most = Math.max(tally.most, n);
  tally.longest = Math.max(tally.longest, game.combo + 1);
  if (n === 4) tally.tetrises++;
  if (spin) tally.spins++;
  if (spin && n >= 2) tally.spinLines++;
  if (backToBack) tally.repeats++;

  if (game.mode === 'marathon') {
    game.level = levelOf(game);
    if (game.level > level) game.events.push({ type: 'level', level: game.level });
  }
}

/** A key or button goes down. Nothing answers unless the game is being played. */
export function press(game: GameState, action: Action): void {
  if (game.status !== 'playing') return;
  switch (action) {
    case 'left':
    case 'right':
      game.held[action] = true;
      game.held.last = action;
      game.wait = REPEAT_AFTER;
      shift(game, action === 'left' ? -1 : 1);
      break;
    case 'soft':
      game.held.soft = true;
      game.softWait = SOFT_EVERY;
      drop(game, true);
      break;
    case 'cw':
      turn(game, 1);
      break;
    case 'ccw':
      turn(game, -1);
      break;
    case 'hard': {
      const y = ghostY(game);
      const fell = y - game.current.y;
      if (fell) game.turned = null;
      game.current.y = y;
      game.score += fell * 2;
      lock(game, fell);
      break;
    }
    case 'hold': {
      if (!game.canHold) return;
      const { type } = game.current;
      const back = game.hold;
      if (back === null && !game.queue.length) return;
      game.hold = type;
      if (back === null) next(game);
      else arrive(game, back);
      game.canHold = false;
      break;
    }
  }
}

export function release(game: GameState, action: Action): void {
  if (action !== 'left' && action !== 'right' && action !== 'soft') return;
  game.held[action] = false;
  if (action === 'soft') return;
  const other = action === 'left' ? 'right' : 'left';
  if (game.held[other] && game.held.last === action) {
    game.held.last = other;
    game.wait = REPEAT_AFTER;
  }
}

/** Moves the game on by this many milliseconds. */
export function advance(game: GameState, ms: number): void {
  if (game.status !== 'playing') return;
  game.carry += ms;
  while (game.carry >= TICK && game.status === 'playing') {
    game.carry -= TICK;
    tick(game);
  }
  if (game.status !== 'playing') game.carry = 0;
}

function tick(game: GameState): void {
  const { held } = game;
  game.time += TICK;

  if (held[held.last]) {
    game.wait -= TICK;
    if (game.wait <= 0) {
      game.wait += REPEAT_EVERY;
      shift(game, held.last === 'left' ? -1 : 1);
    }
  }

  const step = gravityMs(game.level);
  if (held.soft && step > SOFT_EVERY) {
    game.softWait -= TICK;
    if (game.softWait <= 0) {
      game.softWait += SOFT_EVERY;
      drop(game, true);
    }
  }
  if (game.puzzle !== null) return;

  if (onGround(game)) {
    game.fall = 0;
    game.rest += TICK;
    if (game.rest >= LOCK_MS || game.restMoves >= LOCK_MOVES) lock(game, 0);
  } else {
    game.fall += TICK;
    while (game.fall >= step) {
      game.fall -= step;
      if (!drop(game, held.soft)) break;
    }
  }
  if (game.mode === 'ultra' && game.time >= ULTRA_MS && game.status === 'playing') game.status = 'won';
}

/** What a puzzle needs to go back to this point, as text. */
function snapshot(game: GameState): string {
  const { board, joins, current, queue, hold, score: points, lines, pieces, combo, backToBack, tally } = game;
  return JSON.stringify({ board, joins, queue, hold, score: points, lines, pieces, combo, backToBack, tally, type: current.type });
}

/** Undoes the last piece of a puzzle, also after it has ended. */
export function takeBack(game: GameState): void {
  const last = game.past.pop();
  if (!last) return;
  const { type, ...position } = JSON.parse(last);
  Object.assign(game, position);
  game.before = last;
  game.status = 'playing';
  game.canHold = true;
  game.events = [];
  letGo(game);
  arrive(game, type);
}

/** One number for a whole position, to tell two runs apart. */
export function hash(game: GameState): number {
  const text = JSON.stringify([game.board, game.current, game.queue, game.hold, game.score, game.time]);
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

export interface Goal {
  text: string;
  met: boolean;
}

const minutes = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const SPRINT_GOALS = [
  [360_000, 300_000, 240_000],
  [210_000, 180_000, 150_000],
  [120_000, 100_000, 80_000],
];
const ULTRA_GOALS = [
  [2000, 4000, 7000],
  [10_000, 14_000, 18_000],
  [24_000, 32_000, 45_000],
];

/** Three small goals for the run. Meeting all three makes the next set harder. */
export function goalsOf(game: GameState): Goal[] {
  const { tally, tier, status } = game;
  if (game.mode === 'sprint')
    return SPRINT_GOALS[tier].map((ms) => ({
      text: `Finish in ${minutes(ms)}`,
      met: status === 'won' && game.time <= ms,
    }));
  if (game.mode === 'ultra')
    return ULTRA_GOALS[tier].map((n) => ({ text: `Score ${n.toLocaleString('en-US')}`, met: game.score >= n }));
  return [
    [
      { text: 'Clear two lines at once', met: tally.most >= 2 },
      { text: 'Clear lines with three pieces in a row', met: tally.longest >= 3 },
      { text: 'Reach level 4', met: game.level >= 4 },
    ],
    [
      { text: 'Clear four lines at once', met: tally.tetrises >= 1 },
      { text: 'Make a T-spin', met: tally.spins >= 1 },
      { text: 'Reach level 8', met: game.level >= 8 },
    ],
    [
      { text: 'Clear four lines twice, with nothing smaller between', met: tally.repeats >= 1 },
      { text: 'Clear two lines with a T-spin', met: tally.spinLines >= 1 },
      { text: `Clear all ${MARATHON_LINES} lines`, met: game.lines >= MARATHON_LINES },
    ],
  ][tier];
}

/** What a puzzle asks for. */
export type Aim = { kind: 'empty' } | { kind: 'lines'; lines: number } | { kind: 'clear'; name: string } | { kind: 'combo'; clears: number };
export interface Puzzle {
  name: string;
  idea: string;
  /** From the top row down to the floor. */
  board: string[];
  pieces: string;
  aim: Aim;
  /** The move it cannot be solved without. */
  needs?: 'hold' | 'slide' | 'spin';
}

function reached(game: GameState): boolean {
  const { aim } = PUZZLES[game.puzzle!];
  if (aim.kind === 'empty') return isEmpty(game);
  if (aim.kind === 'lines') return game.lines >= aim.lines;
  if (aim.kind === 'combo') return game.tally.longest >= aim.clears;
  const last = game.events.at(-1);
  return last?.type === 'clear' && last.name === aim.name;
}

const well = (row: string, n: number) => Array<string>(n).fill(row);

/** Each adds one idea. The tests solve all of them, and check that `needs` is really needed. */
export const PUZZLES: readonly Puzzle[] = [
  {
    name: 'Two squares',
    idea: 'Nothing falls here until you drop it, so take your time.',
    board: ['#####..###', '###....###', '###..#####'],
    pieces: 'OO',
    aim: { kind: 'empty' },
  },
  {
    name: 'Mirror pair',
    idea: 'Two mirrored pieces fill one gap. Turn them before you drop them.',
    board: ['#####..###', '#####....#', '#####..###'],
    pieces: 'JL',
    aim: { kind: 'empty' },
  },
  {
    name: 'Under the ledge',
    idea: 'Lower a piece slowly beside the ledge, then slide it underneath.',
    board: ['###...####', '####..####', '####...###'],
    pieces: 'LL',
    aim: { kind: 'empty' },
    needs: 'slide',
  },
  {
    name: 'Wrong order',
    idea: 'The long piece came too early. Hold it, and use it last.',
    board: ['#####..##.', '#####..##.', '#########.', '#########.'],
    pieces: 'IO',
    aim: { kind: 'clear', name: 'Tetris' },
    needs: 'hold',
  },
  {
    name: 'Turned in',
    idea: 'Neither piece fits straight down. A turn at the bottom can nudge one into the gap.',
    board: ['#####..###', '####....##', '#####..###'],
    pieces: 'ZZ',
    aim: { kind: 'empty' },
    needs: 'spin',
  },
  {
    name: 'Long and longer',
    idea: 'Look for the place that only one piece can fill, and leave it open.',
    board: ['##....####', '##..######', '##.....###', '##.#######'],
    pieces: 'ILI',
    aim: { kind: 'empty' },
  },
  {
    name: 'Five in a row',
    idea: 'Every piece has to clear a line. Think about what each one leaves behind.',
    board: [...well('######....', 5), '########.#'],
    pieces: 'ITJOZ',
    aim: { kind: 'combo', clears: 5 },
  },
  {
    name: 'A ledge of your own',
    idea: 'Build a ledge over the gap first, then turn the T in under it.',
    board: ['###...####', '####.#####'],
    pieces: 'IT',
    aim: { kind: 'clear', name: 'T-spin double' },
    needs: 'spin',
  },
  {
    name: 'Keep one back',
    idea: 'Four pieces, and one of them comes too soon.',
    board: ['######....', '###..###..', '###.......', '#######.##'],
    pieces: 'JJJO',
    aim: { kind: 'empty' },
    needs: 'hold',
  },
  {
    name: 'The long way in',
    idea: 'The gap winds from one side to the other. Work out who goes in first.',
    board: ['#####....#', '##.....###', '####....##', '#####...##'],
    pieces: 'OJIL',
    aim: { kind: 'empty' },
    needs: 'slide',
  },
  {
    name: 'Three at once',
    idea: 'A T can drop two rows as it turns, if everything else is in its way.',
    board: ['##........', '##.#######', '##..######', '##.#######'],
    pieces: 'JT',
    aim: { kind: 'clear', name: 'T-spin triple' },
    needs: 'spin',
  },
  {
    name: 'Clean floor',
    idea: 'Six pieces, and nothing left over at the end.',
    board: ['#........#', '#..#.....#', '#######..#', '##.......#'],
    pieces: 'TLZOII',
    aim: { kind: 'empty' },
    needs: 'hold',
  },
];
