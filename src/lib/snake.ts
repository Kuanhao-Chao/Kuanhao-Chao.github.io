/**
 * Snake's rules: no page, no clock, no drawing. Everything that happens is decided here, one step at a
 * time, and a seed always gives the same run. `docs/snake.md` has the rules in words.
 *
 * A garden is drawn as text below. What you read there is what you see on the board and what you hit.
 */

export type Dir = 'up' | 'down' | 'left' | 'right';
export type Base = 'A' | 'C' | 'G' | 'T';
export interface Point { x: number; y: number }

export const COLS = 17;
export const ROWS = 17;
export const BASES: readonly Base[] = ['A', 'C', 'G', 'T'];
export const DELTA: Record<Dir, Point> = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };
export const OPPOSITE: Record<Dir, Dir> = { up: 'down', down: 'up', left: 'right', right: 'left' };
const DIRS = Object.keys(DELTA) as Dir[];

/** How many steps one pair of gates stays open. */
export const GATE_EVERY = 20;
/** A block moves on every second step. */
export const BLOCK_EVERY = 2;
/** The chip moves on every third step, and leaves after this many. */
const CHIP_EVERY = 3;
export const CHIP_LIFE = 48;
/** What a cutter takes off, what it always leaves, and how long it then rests. */
const CUT = 10;
const LEAST = 4;
export const CUTTER_REST = 24;
/** A base is quick when it takes no more than the shortest way plus this many steps. */
const SPARE = 8;

interface Track { cells: readonly (readonly [number, number])[]; axis: 'right' | 'down'; span: number; from?: 'end' }
export interface Garden {
  name: string;
  idea: string;
  /** `.` free, `#` wall, `a` and `b` the two sets of gates, `^v<>` arrows, `x` a cutter. */
  map: readonly string[];
  wrap?: boolean;
  tracks?: readonly Track[];
  start: Point & { dir: Dir; length: number };
  /** How many squares each base adds. */
  grow: number;
  /** Bases to win, milliseconds a step, and the three goals: quick ones in a row, chips, seconds. */
  bases: number;
  ms: number;
  quick: number;
  chips: number;
  par: number;
}

const FREE = '.'.repeat(COLS);
const free = (rows: number) => Array.from({ length: rows }, () => FREE);

export const GARDENS: readonly Garden[] = [
  {
    name: 'Open Bed',
    idea: 'Eat 12 bases. Keep off the edge and your own tail.',
    map: free(ROWS),
    start: { x: 8, y: 8, dir: 'right', length: 4 },
    grow: 1, bases: 12, ms: 150, quick: 4, chips: 1, par: 28,
  },
  {
    name: 'Garden Gates',
    idea: 'Gates take turns. When one pair closes, the other opens.',
    map: [
      '.....#.....#.....',
      '.....#.....#.....',
      '.....#.....#.....',
      '.....a.....b.....',
      '.....a.....b.....',
      ...Array.from({ length: 7 }, () => '.....#.....#.....'),
      '.....b.....a.....',
      '.....b.....a.....',
      '.....#.....#.....',
      '.....#.....#.....',
      '.....#.....#.....',
    ],
    start: { x: 8, y: 8, dir: 'up', length: 4 },
    grow: 2, bases: 12, ms: 145, quick: 3, chips: 1, par: 47,
  },
  {
    name: 'Four Corners',
    idea: 'The edges are open: go out on one side and come back on the other.',
    map: [
      ...Array.from({ length: 8 }, () => '........#........'),
      '#'.repeat(COLS),
      ...Array.from({ length: 8 }, () => '........#........'),
    ],
    wrap: true,
    start: { x: 5, y: 3, dir: 'right', length: 4 },
    grow: 2, bases: 14, ms: 145, quick: 5, chips: 2, par: 34,
  },
  {
    name: 'One Way',
    idea: 'Go with an arrow or cross it, but never against it.',
    map: [
      ...free(5),
      '##vv#########^^##',
      '........#........',
      '........>........',
      '........>........',
      '........>........',
      '........#........',
      '##^^#########vv##',
      ...free(5),
    ],
    start: { x: 4, y: 8, dir: 'right', length: 4 },
    grow: 2, bases: 14, ms: 140, quick: 5, chips: 2, par: 50,
  },
  {
    name: 'Rolling Logs',
    idea: 'Logs roll along their tracks. They wait for you, so cross behind them.',
    map: free(ROWS),
    tracks: [
      { cells: [[3, 1], [4, 1], [5, 1]], axis: 'down', span: 14 },
      { cells: [[11, 1], [12, 1], [13, 1]], axis: 'down', span: 14, from: 'end' },
      { cells: [[7, 2], [8, 2], [9, 2]], axis: 'down', span: 4 },
      { cells: [[7, 10], [8, 10], [9, 10]], axis: 'down', span: 4, from: 'end' },
    ],
    start: { x: 8, y: 8, dir: 'right', length: 3 },
    grow: 2, bases: 16, ms: 135, quick: 6, chips: 2, par: 45,
  },
  {
    name: 'The Trimmer',
    idea: 'You grow four at a time. A trimmer takes ten off your tail, then rests.',
    map: [
      ...free(2),
      '..##.........##..',
      '..#...........#..',
      '....x.......x....',
      FREE,
      '.......#.#.......',
      '.......#.#.......',
      FREE,
      '.......#.#.......',
      '.......#.#.......',
      FREE,
      '....x.......x....',
      '..#...........#..',
      '..##.........##..',
      ...free(2),
    ],
    start: { x: 10, y: 8, dir: 'right', length: 10 },
    grow: 4, bases: 18, ms: 135, quick: 6, chips: 3, par: 43,
  },
];

/** Real short sequences, each written 5′ to 3′ on DNA. */
export const MOTIFS: readonly { letters: string; name: string; fact: string }[] = [
  { letters: 'ATG', name: 'Start codon', fact: 'Where a cell starts to read most proteins.' },
  { letters: 'TAA', name: 'Stop codon', fact: 'One of the three words that end a protein.' },
  { letters: 'CCAAT', name: 'CCAAT box', fact: 'NF-Y holds on to it, ahead of many genes.' },
  { letters: 'GGCGG', name: 'GC box core', fact: 'SP1 holds on to it near many gene starts.' },
  { letters: 'TATAAA', name: 'TATA box', fact: 'Marks the start of some genes, about 30 bases ahead.' },
  { letters: 'AATAAA', name: 'Poly-A signal', fact: 'Shows where a gene’s message is cut to end it.' },
  { letters: 'CACGTG', name: 'E-box', fact: 'MYC binds here. It reads the same on both strands.' },
  { letters: 'AGATAA', name: 'GATA site', fact: 'GATA proteins bind here in blood cells.' },
  { letters: 'GTAAGT', name: 'Splice donor', fact: 'A strong start for an intron.' },
  { letters: 'GAATTC', name: 'EcoRI site', fact: 'A bacterial enzyme cuts DNA here.' },
  { letters: 'GGATCC', name: 'BamHI site', fact: 'Another cutting site, used in many labs.' },
  { letters: 'TTAGGG', name: 'Telomere repeat', fact: 'Repeated at the ends of human chromosomes.' },
  { letters: 'TGACTCA', name: 'AP-1 site', fact: 'FOS and JUN bind here as a pair.' },
];

export type GardenId = number | 'endless' | 'motif';
export type Status = 'ready' | 'playing' | 'paused' | 'won' | 'lost';
export type Hit = 'edge' | 'wall' | 'gate' | 'arrow' | 'block' | 'self';
export interface Food extends Point { base: Base; /** Steps by the shortest way when it was put down. */ reach: number }
export interface Chip extends Point { age: number }
export interface Gate extends Point { set: 0 | 1; open: boolean }
export interface Arrow extends Point { dir: Dir }
export interface Block { cells: Point[]; axis: 'right' | 'down'; span: number; at: number; way: 1 | -1 }
export interface Cutter extends Point { rest: number }
export interface Goal { kind: 'quick' | 'chips' | 'time'; label: string; target: number; done: number; met: boolean }

export type SnakeEvent =
  | { type: 'base'; base: Base; x: number; y: number; worth: number }
  | { type: 'chip'; x: number; y: number }
  | { type: 'motif'; name: string; letters: string; worth: number }
  | { type: 'cut'; count: number; x: number; y: number }
  | { type: 'chip-in' | 'chip-gone' | 'gates' | 'slip' | 'grace' | 'won' | 'lost' };

export interface GameState {
  garden: GardenId;
  seed: number;
  practice: boolean;
  status: Status;
  steps: number;
  time: number;
  /** Head first. */
  snake: Point[];
  /** The square the tail left on the last step, for a smooth picture; null when nothing left it. */
  left: Point | null;
  /** Whether the last step moved the snake. */
  moved: boolean;
  dir: Dir;
  turns: Dir[];
  /** Squares still to grow. */
  grow: number;
  wrap: boolean;
  walls: Point[];
  gates: Gate[];
  arrows: Arrow[];
  cutters: Cutter[];
  blocks: Block[];
  foods: Food[];
  chip: Chip | null;
  score: number;
  eaten: number;
  /** Steps since the last base, quick ones in a row, and the longest such row. */
  since: number;
  quick: number;
  bestQuick: number;
  chips: number;
  sequence: Base[];
  /** Motif hunt: which one, how much of it is spelled, how many are done, and where reading starts. */
  motif: number;
  matched: number;
  motifs: number;
  readFrom: number;
  recent: number[];
  goals: Goal[];
  /** One step is given to turn away before a crash counts. */
  grace: boolean;
  hit: Hit | null;
  random: number;
}

const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
const keyOf = (p: Point) => `${p.x},${p.y}`;

function rand(state: GameState): number {
  state.random = (state.random + 0x6d2b79f5) | 0;
  let t = Math.imul(state.random ^ (state.random >>> 15), 1 | state.random);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = <T>(state: GameState, from: readonly T[]): T => from[Math.floor(rand(state) * from.length)];

export const gardenOf = (id: GardenId): Garden => (typeof id === 'number' ? GARDENS[Math.max(1, Math.min(GARDENS.length, id)) - 1] : GARDENS[0]);
export const blockCells = (block: Block): Point[] => block.cells.map((c) => ({ x: c.x + DELTA[block.axis].x * block.at, y: c.y + DELTA[block.axis].y * block.at }));
/** Every square a block passes over. */
export const trackCells = (block: Block): Point[] => Array.from({ length: block.span + 1 }, (_, at) => blockCells({ ...block, at })).flat();
export const timesOf = (state: GameState): number => (state.quick >= 6 ? 3 : state.quick >= 3 ? 2 : 1);

export function stepMs(state: GameState): number {
  const ms = state.garden === 'endless' ? Math.max(74, 150 - state.eaten * 1.9) : state.garden === 'motif' ? Math.max(92, 150 - state.motifs * 5) : gardenOf(state.garden).ms;
  return state.practice ? ms * 1.4 : ms;
}

// -------------------------------------------------------------------- places

/** The next square in a direction, or null past a closed edge. */
export function ahead(state: GameState, from: Point, dir: Dir): Point | null {
  const [x, y] = [from.x + DELTA[dir].x, from.y + DELTA[dir].y];
  if (state.wrap) return { x: (x + COLS) % COLS, y: (y + ROWS) % ROWS };
  return x < 0 || y < 0 || x >= COLS || y >= ROWS ? null : { x, y };
}
/** Whether an arrow is against you, on the square you leave or the one you enter. */
const against = (state: GameState, from: Point, to: Point, dir: Dir) => state.arrows.some((one) => one.dir === OPPOSITE[dir] && (same(one, from) || same(one, to)));

/** What stops the snake from going that way now, or null. */
export function blockedBy(state: GameState, dir: Dir): Hit | null {
  const [head] = state.snake;
  const to = ahead(state, head, dir);
  if (!to) return 'edge';
  if (state.walls.some((one) => same(one, to))) return 'wall';
  if (state.gates.some((one) => !one.open && same(one, to))) return 'gate';
  if (against(state, head, to, dir)) return 'arrow';
  if (state.blocks.some((one) => blockCells(one).some((cell) => same(cell, to)))) return 'block';
  // The last square is free again by the time the head gets there, unless the snake is growing.
  const body = state.grow > 0 ? state.snake : state.snake.slice(0, -1);
  return body.some((part) => same(part, to)) ? 'self' : null;
}

/** Steps to every square by the shortest way, through walls and arrows as they are. */
export function distancesFrom(state: GameState, from: Point): Map<string, number> {
  const walls = new Set(state.walls.map(keyOf));
  const arrows = state.arrows.length > 0;
  const found = new Map([[keyOf(from), 0]]);
  const queue: Point[] = [from];
  for (const at of queue) for (const dir of DIRS) {
    const to = ahead(state, at, dir);
    if (!to || walls.has(keyOf(to)) || found.has(keyOf(to)) || (arrows && against(state, at, to, dir))) continue;
    found.set(keyOf(to), found.get(keyOf(at))! + 1);
    queue.push(to);
  }
  return found;
}

/** Squares that something stands on or passes over. They stay the same for a whole run. */
const grounds = new WeakMap<Point[], Set<string>>();
function groundOf(state: GameState): Set<string> {
  let found = grounds.get(state.walls);
  if (!found) grounds.set(state.walls, (found = new Set([...state.walls, ...state.gates, ...state.arrows, ...state.cutters, ...state.blocks.flatMap(trackCells)].map(keyOf))));
  return found;
}
/** Plain ground: nothing stands on it or passes over it. */
export const isOpen = (state: GameState, p: Point): boolean => !groundOf(state).has(keyOf(p));
const isFree = (state: GameState, p: Point): boolean => isOpen(state, p) && ![...state.snake, ...state.foods].some((one) => same(one, p)) && !(state.chip && same(state.chip, p));

function freeSquares(state: GameState): Point[] {
  const taken = new Set(groundOf(state));
  for (const one of [...state.snake, ...state.foods, ...(state.chip ? [state.chip] : [])]) taken.add(keyOf(one));
  const out: Point[] = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) if (!taken.has(`${x},${y}`)) out.push({ x, y });
  return out;
}

function addFood(state: GameState, base: Base): void {
  const reach = distancesFrom(state, state.snake[0]);
  const open = freeSquares(state).filter((p) => reach.has(keyOf(p)));
  // Not under the snake's nose when there is anywhere else.
  const away = open.filter((p) => reach.get(keyOf(p))! > 3);
  const spot = pick(state, away.length ? away : open);
  if (spot) state.foods.push({ ...spot, base, reach: reach.get(keyOf(spot))! });
}

function refill(state: GameState): void {
  if (state.garden !== 'motif') { if (!state.foods.length) addFood(state, pick(state, BASES)); return; }
  // Three different letters, and the one you need is always among them.
  while (state.foods.length < 3) {
    const shown = state.foods.map((food) => food.base);
    const need = MOTIFS[state.motif].letters[state.matched] as Base;
    const before = state.foods.length;
    addFood(state, shown.includes(need) ? pick(state, BASES.filter((base) => !shown.includes(base))) : need);
    if (state.foods.length === before) return;
  }
}

// ---------------------------------------------------------------------- runs

export function createGame({ garden = 1, seed = 1, practice = false }: { garden?: GardenId; seed?: number; practice?: boolean } = {}): GameState {
  const plan = gardenOf(garden);
  const find = (mark: string) => plan.map.flatMap((row, y) => [...row].flatMap((one, x) => (one === mark ? [{ x, y }] : [])));
  const back = DELTA[OPPOSITE[plan.start.dir]];
  const state: GameState = {
    garden, seed, practice, status: 'ready', steps: 0, time: 0,
    snake: Array.from({ length: plan.start.length }, (_, i) => ({ x: plan.start.x + back.x * i, y: plan.start.y + back.y * i })),
    left: null, moved: false, dir: plan.start.dir, turns: [], grow: 0, wrap: !!plan.wrap,
    walls: find('#'),
    gates: [...find('a').map((p) => ({ ...p, set: 0 as const, open: true })), ...find('b').map((p) => ({ ...p, set: 1 as const, open: false }))],
    arrows: ([['^', 'up'], ['v', 'down'], ['<', 'left'], ['>', 'right']] as const).flatMap(([mark, dir]) => find(mark).map((p) => ({ ...p, dir }))),
    cutters: find('x').map((p) => ({ ...p, rest: 0 })),
    blocks: (plan.tracks ?? []).map(({ cells, axis, span, from }) => ({ cells: cells.map(([x, y]) => ({ x, y })), axis, span, at: from === 'end' ? span : 0, way: from === 'end' ? -1 : 1 })),
    foods: [], chip: null, score: 0, eaten: 0, since: 0, quick: 0, bestQuick: 0, chips: 0, sequence: [],
    motif: 0, matched: 0, motifs: 0, readFrom: 0, recent: [0],
    goals: [], grace: false, hit: null, random: (seed ^ (typeof garden === 'number' ? garden * 0x9e3779b1 : garden === 'endless' ? 0x51ed27 : 0x7a3c11)) | 0,
  };
  if (typeof garden === 'number') state.goals = [
    { kind: 'quick', label: `${plan.quick} quick ones in a row`, target: plan.quick, done: 0, met: false },
    { kind: 'chips', label: plan.chips === 1 ? 'Catch a gold chip' : `Catch ${plan.chips} gold chips`, target: plan.chips, done: 0, met: false },
    { kind: 'time', label: `Finish in ${plan.par} seconds`, target: plan.par, done: 0, met: false },
  ];
  refill(state);
  return state;
}

export function startGame(state: GameState): void { if (state.status === 'ready' || state.status === 'paused') state.status = 'playing'; }
export function pauseGame(state: GameState): void { if (state.status === 'playing') state.status = 'paused'; }

/** Remembers a turn for the next free step: up to two, never a repeat and never straight back. */
export function turn(state: GameState, dir: Dir): boolean {
  if (state.status !== 'playing') return false;
  const last = state.turns.at(-1) ?? state.dir;
  // Standing before a crash, the way ahead is no use, so only turning back is refused.
  if (state.turns.length >= 2 || dir === last || dir === OPPOSITE[last]) return false;
  state.turns.push(dir);
  return true;
}

/** How many letters of the motif the end of the sequence already spells. */
export function matchedBy(sequence: readonly Base[], letters: string): number {
  for (let n = Math.min(letters.length, sequence.length); n > 0; n--) if (sequence.slice(-n).join('') === letters.slice(0, n)) return n;
  return 0;
}

function eat(state: GameState, food: Food, events: SnakeEvent[]): void {
  state.foods = state.foods.filter((one) => one !== food);
  state.quick = state.since <= food.reach + SPARE ? state.quick + 1 : 0;
  state.bestQuick = Math.max(state.bestQuick, state.quick);
  state.since = 0;
  const worth = 10 * timesOf(state);
  state.score += worth;
  state.eaten += 1;
  state.grow += typeof state.garden === 'number' ? gardenOf(state.garden).grow : 1;
  state.sequence.push(food.base);
  events.push({ type: 'base', base: food.base, x: food.x, y: food.y, worth });
  if (state.garden === 'motif') {
    const motif = MOTIFS[state.motif];
    const before = state.matched;
    state.matched = matchedBy(state.sequence.slice(state.readFrom), motif.letters);
    if (state.matched === motif.letters.length) {
      const bonus = motif.letters.length * 10 + 20;
      state.score += bonus;
      state.motifs += 1;
      state.matched = 0;
      state.readFrom = state.sequence.length;
      const next = MOTIFS.map((_, i) => i).filter((i) => !state.recent.includes(i) && (state.motifs > 2 || MOTIFS[i].letters.length < 6));
      state.motif = pick(state, next.length ? next : MOTIFS.map((_, i) => i).filter((i) => i !== state.motif));
      state.recent = [...state.recent, state.motif].slice(-6);
      events.push({ type: 'motif', name: motif.name, letters: motif.letters, worth: bonus });
    } else if (state.matched <= before) events.push({ type: 'slip' });
  }
}

/** Gates, blocks, cutters and the chip, after the snake has moved. */
function moveWorld(state: GameState, events: SnakeEvent[]): void {
  const next = ahead(state, state.snake[0], state.turns[0] ?? state.dir);
  const near = (p: Point) => state.snake.some((part) => same(part, p)) || (!!next && same(next, p));
  if (state.gates.length) {
    const set = Math.floor(state.steps / GATE_EVERY) % 2;
    if (state.steps % GATE_EVERY === 0) events.push({ type: 'gates' });
    // A gate never closes on the snake, or right in front of it.
    for (const gate of state.gates) gate.open = gate.set === set || (gate.open && near(gate));
  }
  if (state.steps % BLOCK_EVERY === 0) for (const block of state.blocks) {
    const way = block.at + block.way < 0 || block.at + block.way > block.span ? (-block.way as 1 | -1) : block.way;
    const moved = { ...block, way, at: block.at + way };
    if (!blockCells(moved).some(near)) Object.assign(block, moved);
  }
  for (const cutter of state.cutters) cutter.rest = Math.max(0, cutter.rest - 1);
  const { chip } = state;
  if (!chip) return;
  chip.age += 1;
  if (chip.age >= CHIP_LIFE) { state.chip = null; events.push({ type: 'chip-gone' }); return; }
  if (chip.age % CHIP_EVERY) return;
  const spots = DIRS.map((dir) => ahead(state, chip, dir)).filter((p): p is Point => !!p && isFree(state, p));
  if (spots.length) Object.assign(chip, pick(state, spots));
}

/** Moves everything one step on, and says what happened. */
export function step(state: GameState): SnakeEvent[] {
  if (state.status !== 'playing') return [];
  const events: SnakeEvent[] = [];
  state.time += stepMs(state) / 1000;
  state.steps += 1;
  state.since += 1;
  state.dir = state.turns.shift() ?? state.dir;
  state.moved = false;
  state.left = null;
  const hit = blockedBy(state, state.dir);
  if (hit) {
    if (state.grace && !state.practice) { state.status = 'lost'; state.hit = hit; return [{ type: 'lost' }]; }
    if (!state.grace) events.push({ type: 'grace' });
    state.grace = true;
    moveWorld(state, events);
    return events;
  }
  state.grace = false;
  const head = ahead(state, state.snake[0], state.dir)!;
  state.snake.unshift(head);
  state.moved = true;
  if (state.grow > 0) state.grow -= 1; else state.left = state.snake.pop()!;

  const food = state.foods.find((one) => same(one, head));
  if (food) eat(state, food, events);
  if (state.chip && same(state.chip, head)) { state.chip = null; state.chips += 1; state.score += 50; events.push({ type: 'chip', ...head }); }
  const cutter = state.cutters.find((one) => same(one, head) && one.rest === 0);
  if (cutter) {
    const count = Math.min(CUT, state.snake.length - LEAST);
    if (count > 0) { state.snake.length -= count; state.left = null; events.push({ type: 'cut', count, x: state.snake.at(-1)!.x, y: state.snake.at(-1)!.y }); }
    state.grow = 0;
    cutter.rest = CUTTER_REST + 1;
  }
  const plan = typeof state.garden === 'number' ? gardenOf(state.garden) : null;
  const done = plan ? state.eaten >= plan.bases : false;
  if (food && !done) {
    refill(state);
    if (state.eaten % 4 === 0 && !state.chip) {
      const spot = pick(state, freeSquares(state).filter((p) => Math.abs(p.x - head.x) + Math.abs(p.y - head.y) > 3));
      if (spot) { state.chip = { ...spot, age: 0 }; events.push({ type: 'chip-in' }); }
    }
  }
  if (done || !state.foods.length) { state.status = 'won'; events.push({ type: 'won' }); }
  else moveWorld(state, events);
  for (const goal of state.goals) {
    goal.done = goal.kind === 'time' ? Math.ceil(state.time) : Math.min(goal.target, goal.kind === 'quick' ? state.bestQuick : state.chips);
    goal.met = goal.kind === 'time' ? state.status === 'won' && state.time <= goal.target : goal.done >= goal.target;
  }
  return events;
}
