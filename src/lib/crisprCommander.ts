/**
 * CRISPR Commander: the rules. Pure and repeatable; drawing, input, sound and storage belong to
 * `src/scripts/crisprCommander.ts` and `crisprCommanderArt.ts`.
 *
 * Strands of DNA sink towards a line. Each shows the letters on both sides of the stretch the guide
 * matches, and those letters decide which enzyme can cut it. Places are shares of the board (0 to 1);
 * sizes are in board units, so a strand is the same size to the rules on a phone and a desktop. The
 * matching guide is assumed. The powers, the health and the falling are the game's own.
 */
import { mulberry32 } from './dino';

export type CasType = 'SpCas9' | 'AsCas12a';
export type TargetKind = 'phage' | 'cell' | 'mender' | 'escape' | 'blocker' | 'giant';
export type PowerId = 'slow' | 'repair' | 'wide' | 'both';
export type GameStatus = 'ready' | 'playing' | 'paused' | 'won' | 'lost';
export type MissReason = 'pam' | 'cell' | 'blocked' | 'done';

export const ENZYMES: readonly CasType[] = ['SpCas9', 'AsCas12a'];
export const ENZYME_NAMES: Record<CasType, string> = { SpCas9: 'Cas9', AsCas12a: 'Cas12a' };
/** The phage proteins that stop each enzyme. */
export const BLOCKERS: Record<CasType, string> = { SpCas9: 'AcrIIA4', AsCas12a: 'AcrVA1' };

/** A strand's size in board units: four letters, the matched stretch, three letters. */
export const STRAND = { w: 184, h: 52, left: 62, match: 74, right: 48, giant: 360 } as const;
export const LINE_Y = 0.9;
export const MEND_SECONDS = 4;
/** A wasted cut keeps an enzyme busy, and longer each time in a row, so swiping at everything is slow. */
export const MISS_SECONDS = 1;
const MISS_MORE = 1;
const MISS_MOST = 5;
/** Clear air above and below a strand. */
const GAP = 14;
const GIANT_Y = 0.15;
const GIANT_REST = 1.1;
export const GIANT_CUTS = 16;
/** How far outside a strand a swipe still counts, and how near the mark is clean. */
const REACH = { mouse: 6, touch: 13, wide: 16 } as const;
const CLEAN = { mouse: 16, touch: 26, wide: 36 } as const;

/** What the repeats beside the cell's own copies say. Neither is a PAM, which is what keeps the cell safe. */
export const CELL_FLANKS = { left: 'AGAT', right: 'GTT' } as const;

export const POWERS: Record<PowerId, { name: string; cost: number; seconds: number }> = {
  slow: { name: 'Slow', cost: 40, seconds: 6 },
  repair: { name: 'Repair', cost: 50, seconds: 0 },
  wide: { name: 'Wide cut', cost: 35, seconds: 8 },
  both: { name: 'Both enzymes', cost: 75, seconds: 6 },
};
const REPAIR = 30;
const FULL_ENERGY = 100;

const POINTS: Record<TargetKind, number> = { phage: 100, cell: 0, mender: 200, escape: 150, blocker: 200, giant: 100 };
const GIANT_BONUS = 1000;
const CLEAN_BONUS = 50;

export interface Target {
  id: number;
  kind: TargetKind;
  x: number;
  y: number;
  left: string;
  right: string;
  match: string;
  /** Which enzymes have already cut it, how many cuts are still needed, and how soon it mends. */
  cuts: CasType[];
  needs: number;
  mendsIn: number;
  blocks: CasType | null;
  /** A giant rests between cuts. */
  guard: number;
  /** The last swipe that touched it, so one swipe is one cut. */
  gesture: number;
}

interface Arrival { kind: TargetKind; enzyme: CasType | 'either'; wait: number }

export interface Mission {
  name: string;
  idea: string;
  /** Seconds a strand takes to reach the line, and between two strands. */
  fall: number;
  every: number;
  breach: number;
  enzyme: CasType;
  clean: number;
  wasted: number;
  arrivals: (random: () => number) => Arrival[];
}

const of = (count: number, kind: TargetKind, enzyme: Arrival['enzyme'] = 'either'): Arrival[] =>
  Array.from({ length: count }, () => ({ kind, enzyme, wait: 1 }));

/** Mixed up, but never four of a kind in a row, and never opening with something new. */
function shuffled(items: Arrival[], random: () => number): Arrival[] {
  const pool = [...items];
  const out: Arrival[] = [];
  const same = (a: Arrival, b?: Arrival) => !!b && a.kind === b.kind && a.enzyme === b.enzyme;
  while (pool.length) {
    const last = out.slice(-2);
    const open = pool.filter((item) => (out.length ? !(last.length === 2 && last.every((past) => same(item, past))) : item.kind === 'phage'));
    const choices = open.length ? open : pool;
    const pick = choices[Math.floor(random() * choices.length)];
    out.push(pick);
    pool.splice(pool.indexOf(pick), 1);
  }
  return out;
}
/** One phage that blocks an enzyme, with others close behind it that need that enzyme. */
const blockade = (blocked: CasType): Arrival[] => [
  { kind: 'blocker', enzyme: other(blocked), wait: 1.6 },
  { kind: 'phage', enzyme: blocked, wait: 0.9 },
  { kind: 'phage', enzyme: other(blocked), wait: 0.9 },
  { kind: 'phage', enzyme: blocked, wait: 0.9 },
];

export const MISSIONS: readonly Mission[] = [
  {
    name: 'First cut', idea: 'Cas9 cuts beside a letter and then GG, on the right.',
    fall: 10, every: 2.3, breach: 20, enzyme: 'SpCas9', clean: 4, wasted: 1,
    arrivals: () => of(8, 'phage', 'SpCas9'),
  },
  {
    name: 'The other end', idea: 'Cas12a reads the left: TTT, then A, C or G.',
    fall: 9.6, every: 2, breach: 20, enzyme: 'AsCas12a', clean: 5, wasted: 1,
    arrivals: () => of(10, 'phage', 'AsCas12a').map((item, i) => (i > 1 && i % 2 ? { ...item, wait: 0.5 } : item)),
  },
  {
    name: 'Read, then cut', idea: 'Either enzyme may be needed. Read both ends.',
    fall: 9.4, every: 1.9, breach: 20, enzyme: 'SpCas9', clean: 7, wasted: 2,
    arrivals: (random) => shuffled([...of(7, 'phage', 'SpCas9'), ...of(7, 'phage', 'AsCas12a')], random),
  },
  {
    name: 'Leave the cell alone', idea: 'The cell keeps copies of phage DNA. They have no PAM, so nothing cuts them. Trying wastes your enzyme’s time.',
    fall: 9, every: 1.5, breach: 20, enzyme: 'SpCas9', clean: 6, wasted: 2,
    arrivals: (random) => shuffled([...of(6, 'phage', 'SpCas9'), ...of(6, 'phage', 'AsCas12a'), ...of(7, 'cell')], random),
  },
  {
    name: 'It mends itself', idea: 'Some phages repair a cut. Use both enzymes before the ends rejoin.',
    fall: 9.4, every: 1.8, breach: 20, enzyme: 'SpCas9', clean: 9, wasted: 2,
    arrivals: (random) => shuffled([...of(4, 'phage', 'SpCas9'), ...of(4, 'phage', 'AsCas12a'), ...of(5, 'mender'), ...of(4, 'cell')], random),
  },
  {
    name: 'Changed letters', idea: 'Escape mutants have one letter of a PAM changed. The other end still works.',
    fall: 8.8, every: 1.7, breach: 20, enzyme: 'SpCas9', clean: 7, wasted: 2,
    arrivals: (random) => shuffled([
      ...of(4, 'phage', 'SpCas9'), ...of(4, 'phage', 'AsCas12a'), ...of(3, 'escape', 'SpCas9'), ...of(3, 'escape', 'AsCas12a'), ...of(2, 'cell'),
    ], random),
  },
  {
    name: 'A blocked enzyme', idea: 'One phage makes a protein that stops an enzyme everywhere. Cut that phage first, with the other one.',
    fall: 9.2, every: 1.8, breach: 20, enzyme: 'SpCas9', clean: 8, wasted: 2,
    arrivals: (random) => {
      const first = ENZYMES[Math.floor(random() * 2)];
      return [...of(2, 'phage', first), ...[first, other(first), first, other(first)].flatMap(blockade)];
    },
  },
  {
    name: 'The giant', idea: 'It blocks one enzyme, then the other. Watch which one still works.',
    fall: 8.2, every: 1.6, breach: 15, enzyme: 'SpCas9', clean: 9, wasted: 3,
    arrivals: () => of(1, 'giant'),
  },
];

export interface Goal { label: string; note: string; met: boolean }

export type GameEvent =
  | { type: 'cut' | 'half'; target: Target; enzyme: CasType; clean: boolean; points: number; x: number; last: boolean }
  | { type: 'miss'; target: Target; enzyme: CasType; reason: MissReason }
  | { type: 'busy' | 'freed' | 'turned'; enzyme: CasType }
  | { type: 'blocked'; enzyme: CasType; target: Target }
  | { type: 'mended' | 'safe'; target: Target }
  | { type: 'breach'; target: Target; damage: number }
  | { type: 'power'; power: PowerId }
  | { type: 'level'; level: number }
  | { type: 'won' | 'lost' };

export interface View { w: number; h: number }
export interface Swipe { x1: number; y1: number; x2: number; y2: number; gesture: number; touch?: boolean }

export interface GameState {
  seed: number;
  /** 1 to 8, or endless. */
  mission: number | 'endless';
  status: GameStatus;
  view: View;
  time: number;
  score: number;
  health: number;
  energy: number;
  combo: number;
  bestCombo: number;
  clean: number;
  wasted: number;
  /** Wasted cuts lately: a good one takes one away. */
  slips: number;
  cut: number;
  level: number;
  enzyme: CasType;
  busy: Record<CasType, number>;
  powers: Partial<Record<PowerId, number>>;
  targets: Target[];
  queue: Arrival[];
  wait: number;
  /** The target the keyboard is on. */
  chosen: number;
  met: TargetKind[];
  goals: Goal[];
  nextId: number;
  rng: number;
  /** The last swipe told that the enzyme is busy. */
  told: number;
}

const other = (enzyme: CasType): CasType => (enzyme === 'SpCas9' ? 'AsCas12a' : 'SpCas9');
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** Is this a PAM the enzyme can use? Cas9 looks right of the match (NGG), Cas12a left of it (TTTV). */
export function matchPam(enzyme: CasType, letters: string): boolean {
  return enzyme === 'SpCas9' ? /^[ACGT]GG$/.test(letters) : /^TTT[ACG]$/.test(letters);
}
export function enzymesFor({ left, right }: Pick<Target, 'left' | 'right'>): CasType[] {
  return ENZYMES.filter((enzyme) => matchPam(enzyme, enzyme === 'SpCas9' ? right : left));
}

export function explainMiss(target: Pick<Target, 'left' | 'right' | 'kind'>, enzyme: CasType, reason: MissReason): string {
  const name = ENZYME_NAMES[enzyme];
  if (reason === 'blocked') return `${name} is blocked by ${BLOCKERS[enzyme]}. Cut the phage that makes it first.`;
  if (reason === 'done') return `${name} has already cut this one. Use ${ENZYME_NAMES[other(enzyme)]} before it mends.`;
  if (reason === 'cell') return `That is the cell’s own DNA: ${target.left} and ${target.right} are not PAMs, so ${name} lets go.`;
  return enzyme === 'SpCas9'
    ? `Cas9 needs a letter and then GG on the right. This one ends ${target.right}.`
    : `Cas12a needs TTTA, TTTC or TTTG on the left. This one starts ${target.left}.`;
}

// ---------------------------------------------------------------- building strands

function random(state: GameState): number {
  state.rng = (state.rng + 1) >>> 0;
  return mulberry32((state.seed ^ Math.imul(state.rng, 0x9e3779b1)) >>> 0)();
}
const pickOf = <T>(state: GameState, items: readonly T[]): T => items[Math.floor(random(state) * items.length)];
const letters = (state: GameState, count: number) => Array.from({ length: count }, () => pickOf(state, [...'ACGT'])).join('');

/** Letters that are not a PAM, and do not look like one either. */
function plain(state: GameState, side: 'left' | 'right'): string {
  if (side === 'left') return pickOf(state, [...'ACG']) + pickOf(state, [...'ACG']) + letters(state, 2);
  return letters(state, 1) + pickOf(state, [...'ACT']) + pickOf(state, [...'ACT']);
}
const PAMS = { left: ['TTTA', 'TTTC', 'TTTG'], right: ['AGG', 'CGG', 'GGG', 'TGG'] } as const;
/** One letter away from a PAM. The weak near misses some enzymes still cut (NAG, NGA) are left out. */
const NEAR = { left: ['TTTT', 'TGTA', 'TTGC', 'GTTG'], right: ['TGC', 'ACG', 'AGT', 'CTG'] } as const;

function flanks(state: GameState, { kind, enzyme }: Arrival): Pick<Target, 'left' | 'right'> {
  if (kind === 'cell') return CELL_FLANKS;
  const cas9 = enzyme !== 'AsCas12a';
  const cas12 = enzyme !== 'SpCas9';
  const no = (side: 'left' | 'right') => (kind === 'escape' ? pickOf(state, NEAR[side]) : plain(state, side));
  return { left: cas12 ? pickOf(state, PAMS.left) : no('left'), right: cas9 ? pickOf(state, PAMS.right) : no('right') };
}

export const widthOf = ({ kind }: Pick<Target, 'kind'>): number => (kind === 'giant' ? STRAND.giant : STRAND.w);

/** Where an enzyme cuts, in board units: Cas9 three letters from its PAM, Cas12a at the far end from its own. */
export function markX(target: Pick<Target, 'x' | 'kind'>, enzyme: CasType, view: View): number {
  const width = widthOf(target);
  const match = width - STRAND.left - STRAND.right;
  const end = target.x * view.w + width / 2 - STRAND.right;
  return end - (enzyme === 'SpCas9' ? 3 / 20 : 2.5 / 23) * match;
}

/** A free place across the board at this height, or null while there is none. */
function freePlace(state: GameState, width: number, y: number): number | null {
  const { w, h } = state.view;
  const low = width / 2 + 4;
  const high = w - width / 2 - 4;
  if (high < low) return 0.5;
  let gaps: [number, number][] = [[low, high]];
  for (const target of state.targets) {
    if (Math.abs(target.y - y) * h >= STRAND.h + GAP) continue;
    const reach = (width + widthOf(target)) / 2 + 10;
    const [from, to] = [target.x * w - reach, target.x * w + reach];
    gaps = gaps.flatMap(([a, b]) => ([[a, Math.min(b, from)], [Math.max(a, to), b]] as [number, number][]).filter(([c, d]) => d >= c));
  }
  const total = gaps.reduce((sum, [a, b]) => sum + b - a + 1, 0);
  if (!gaps.length) return null;
  let at = random(state) * total;
  for (const [a, b] of gaps) {
    if (at <= b - a + 1) return clamp(a + at, a, b) / w;
    at -= b - a + 1;
  }
  return gaps[0][0] / w;
}

const giantOf = (state: GameState) => state.targets.find((target) => target.kind === 'giant');

function arrive(state: GameState, arrival: Arrival): Target | null {
  const giant = giantOf(state);
  const y = giant ? GIANT_Y + (STRAND.h + GAP + 1) / state.view.h : -(STRAND.h / 2 + 4) / state.view.h;
  const x = arrival.kind === 'giant' ? 0.5 : freePlace(state, STRAND.w, y);
  if (x === null) return null;
  const target: Target = {
    id: state.nextId++, kind: arrival.kind, x, y, ...flanks(state, arrival), match: letters(state, 23),
    cuts: [], needs: arrival.kind === 'giant' ? GIANT_CUTS : arrival.kind === 'mender' ? 2 : 1, mendsIn: 0,
    blocks: arrival.kind === 'blocker' ? other(arrival.enzyme as CasType) : arrival.kind === 'giant' ? 'SpCas9' : null,
    guard: 0, gesture: -1,
  };
  state.targets.push(target);
  if (!state.met.includes(target.kind)) state.met.push(target.kind);
  return target;
}

// ---------------------------------------------------------------- endless

const LEVEL_CUTS = 10;
const paceOf = (state: GameState) => {
  if (state.mission !== 'endless') return MISSIONS[state.mission - 1];
  const past = state.level - 1;
  return { fall: Math.max(4.6, 9.2 - past * 0.35), every: Math.max(0.8, 1.9 - past * 0.1), breach: 10 };
};

/** The next few arrivals of an endless run: each level brings one more kind, and every fifth a giant. */
function refill(state: GameState) {
  const { level } = state;
  const draw = random(state);
  const enzyme = pickOf(state, ENZYMES);
  if (level > 5 && draw < 0.1) state.queue.push(...blockade(enzyme));
  else if (level > 3 && draw < 0.24) state.queue.push(...of(1, 'mender'));
  else if (level > 2 && draw < 0.42) state.queue.push(...of(1, 'escape', enzyme));
  else if (level > 1 && draw < 0.6) state.queue.push(...of(1, 'cell'));
  else state.queue.push(...of(1, 'phage', enzyme));
}

// ---------------------------------------------------------------- the run

export function createGame({ mission, seed }: { mission: number | 'endless'; seed: number }): GameState {
  const plan = mission === 'endless' ? null : MISSIONS[mission - 1];
  const state: GameState = {
    seed: seed >>> 0, mission, status: 'ready', view: { w: 1000, h: 562 }, time: 0, score: 0, health: 100, energy: 40,
    combo: 0, bestCombo: 0, clean: 0, wasted: 0, slips: 0, cut: 0, level: 1, enzyme: plan?.enzyme ?? 'SpCas9',
    busy: { SpCas9: 0, AsCas12a: 0 }, powers: {}, targets: [], queue: plan?.arrivals(mulberry32((seed ^ 0x5eed) >>> 0)) ?? [],
    wait: 0.4, chosen: 0, met: [], goals: [], nextId: 1, rng: 0, told: -1,
  };
  updateGoals(state);
  return state;
}
export function setView(state: GameState, view: View) {
  state.view = { ...view };
  for (const target of state.targets) {
    const half = widthOf(target) / 2 / view.w;
    target.x = half >= 0.5 ? 0.5 : clamp(target.x, half, 1 - half);
  }
}
export function startGame(state: GameState) {
  if (state.status === 'ready' || state.status === 'paused') state.status = 'playing';
}
export function pauseGame(state: GameState) {
  if (state.status === 'playing') state.status = 'paused';
}

function updateGoals(state: GameState) {
  if (state.mission === 'endless') {
    state.goals = [
      { label: 'Reach level 4', note: `Level ${state.level}`, met: state.level >= 4 },
      { label: '20 clean cuts', note: `${state.clean} / 20`, met: state.clean >= 20 },
      { label: '15 cuts in a row', note: `${state.bestCombo} / 15`, met: state.bestCombo >= 15 },
    ];
    return;
  }
  const { clean, wasted } = MISSIONS[state.mission - 1];
  const won = state.status === 'won';
  state.goals = [
    { label: 'End with the cell at 80%', note: `${Math.round(state.health)}%`, met: won && state.health >= 80 },
    { label: `${clean} clean cuts`, note: `${state.clean} / ${clean}`, met: state.clean >= clean },
    { label: `At most ${wasted} wasted`, note: `${state.wasted} wasted`, met: won && state.wasted <= wasted },
  ];
}

export const isBlocked = (state: GameState, enzyme: CasType): boolean => state.targets.some((target) => target.blocks === enzyme);

export function switchEnzyme(state: GameState, enzyme: CasType): boolean {
  if (state.status !== 'playing' || state.enzyme === enzyme) return false;
  state.enzyme = enzyme;
  return true;
}

export function usePower(state: GameState, power: PowerId): GameEvent[] {
  const { cost, seconds } = POWERS[power];
  if (state.status !== 'playing' || state.energy < cost || state.powers[power]) return [];
  if (power === 'repair' && state.health >= 100) return [];
  state.energy -= cost;
  if (power === 'repair') state.health = Math.min(100, state.health + REPAIR);
  else state.powers[power] = seconds;
  updateGoals(state);
  return [{ type: 'power', power }];
}

const canCut = (state: GameState, target: Target, enzyme: CasType) =>
  enzymesFor(target).includes(enzyme) && !target.cuts.includes(enzyme) && !isBlocked(state, enzyme);

/** What a swipe that reached a strand does to it. `x` is where it crossed, in board units. */
function strike(state: GameState, target: Target, x: number | null, how: 'mouse' | 'touch' | 'wide' = 'mouse'): GameEvent[] {
  if (target.guard > 0) return [];
  let { enzyme } = state;
  const second = other(enzyme);
  if (state.powers.both && (!canCut(state, target, enzyme) || state.busy[enzyme]) && canCut(state, target, second)) enzyme = second;
  if (state.busy[enzyme] > 0) return [{ type: 'busy', enzyme }];
  if (!canCut(state, target, enzyme)) {
    const reason: MissReason = isBlocked(state, enzyme) ? 'blocked' : target.kind === 'cell' ? 'cell' : target.cuts.includes(enzyme) ? 'done' : 'pam';
    state.busy[enzyme] = Math.min(MISS_MOST, MISS_SECONDS + state.slips * MISS_MORE);
    state.slips++;
    state.combo = 0;
    state.wasted++;
    updateGoals(state);
    return [{ type: 'miss', target, enzyme, reason }];
  }
  const at = markX(target, enzyme, state.view);
  const clean = x === null || Math.abs(x - at) <= CLEAN[how];
  if (clean) state.clean++;
  state.slips = Math.max(0, state.slips - 1);
  state.combo++;
  state.bestCombo = Math.max(state.bestCombo, state.combo);
  state.energy = Math.min(FULL_ENERGY, state.energy + (clean ? 8 : 5));
  target.needs--;
  const events: GameEvent[] = [];
  const last = target.needs <= 0;
  const half = target.kind === 'mender' && !last;
  const points = half ? 0 : Math.round((POINTS[target.kind] + (clean ? CLEAN_BONUS : 0)) * Math.min(3, 1 + Math.floor(state.combo / 5) * 0.5)) + (target.kind === 'giant' && last ? GIANT_BONUS : 0);
  state.score += points;
  events.push({ type: half ? 'half' : 'cut', target, enzyme, clean, points, x: x ?? at, last });
  if (target.kind === 'mender') { target.cuts.push(enzyme); target.mendsIn = MEND_SECONDS; }
  if (target.kind === 'giant') {
    target.guard = GIANT_REST;
    if (!last && target.needs === GIANT_CUTS / 2) {
      target.blocks = other(target.blocks!);
      events.push({ type: 'turned', enzyme: target.blocks });
    }
  }
  if (last) {
    const { blocks } = target;
    state.targets.splice(state.targets.indexOf(target), 1);
    if (blocks && !isBlocked(state, blocks)) events.push({ type: 'freed', enzyme: blocks });
    state.cut++;
    if (state.mission === 'endless' && state.cut % LEVEL_CUTS === 0) {
      state.level++;
      state.health = Math.min(100, state.health + 10);
      if (state.level % 5 === 0 && !giantOf(state)) state.queue = [{ kind: 'giant', enzyme: 'either', wait: 1 }];
      events.push({ type: 'level', level: state.level });
    }
  }
  updateGoals(state);
  return events;
}

/** Where a swipe first meets a strand, or null. A swipe that only grazes the edge is read on to its middle. */
function crossing(swipe: Swipe, cx: number, cy: number, halfW: number, halfH: number): number | null {
  const dx = swipe.x2 - swipe.x1;
  const dy = swipe.y2 - swipe.y1;
  let from = 0;
  let to = 1;
  for (const [start, move, low, high] of [[swipe.x1, dx, cx - halfW, cx + halfW], [swipe.y1, dy, cy - halfH, cy + halfH]] as const) {
    if (Math.abs(move) < 1e-9) { if (start < low || start > high) return null; continue; }
    const [a, b] = [(low - start) / move, (high - start) / move].sort((p, q) => p - q);
    from = Math.max(from, a);
    to = Math.min(to, b);
    if (from > to) return null;
  }
  if (Math.abs(dy) > Math.abs(dx) * 0.5) return clamp(swipe.x1 + ((cy - swipe.y1) / dy) * dx, cx - halfW, cx + halfW);
  return swipe.x1 + dx * from;
}

export function cutAlong(state: GameState, swipe: Swipe): GameEvent[] {
  if (state.status !== 'playing') return [];
  const { w, h } = state.view;
  const how = state.powers.wide ? 'wide' : swipe.touch ? 'touch' : 'mouse';
  const reach = REACH[how];
  const hits = state.targets
    .filter((target) => target.gesture !== swipe.gesture)
    .map((target) => ({ target, x: crossing(swipe, target.x * w, target.y * h, widthOf(target) / 2 + reach, STRAND.h / 2 + reach) }))
    .filter((hit): hit is { target: Target; x: number } => hit.x !== null)
    .sort((a, b) => Math.hypot(a.target.x * w - swipe.x1, a.target.y * h - swipe.y1) - Math.hypot(b.target.x * w - swipe.x1, b.target.y * h - swipe.y1));
  const tap = swipe.x1 === swipe.x2 && swipe.y1 === swipe.y2;
  const events: GameEvent[] = [];
  for (const { target, x } of tap ? hits.slice(0, 1) : hits) {
    target.gesture = swipe.gesture;
    for (const event of strike(state, target, x, how)) {
      if (event.type === 'busy') {
        if (state.told === swipe.gesture) continue;
        state.told = swipe.gesture;
      }
      events.push(event);
    }
  }
  return events;
}
/** The keyboard's cut: always at the mark. */
export function cutTarget(state: GameState, id: number): GameEvent[] {
  const target = state.targets.find((one) => one.id === id);
  return state.status === 'playing' && target ? strike(state, target, null) : [];
}

/** The target the keyboard is on: the one last chosen, or whichever is nearest the line. */
export function chosenTarget(state: GameState): Target | null {
  const chosen = state.targets.find((target) => target.id === state.chosen);
  if (chosen) return chosen;
  return state.targets.filter((target) => target.kind !== 'cell').sort((a, b) => b.y - a.y)[0] ?? null;
}
export function chooseNext(state: GameState, direction: 1 | -1) {
  const across = [...state.targets].sort((a, b) => a.x - b.x || a.id - b.id);
  if (!across.length) return;
  const at = across.findIndex((target) => target.id === chosenTarget(state)?.id);
  state.chosen = across[(at + direction + across.length) % across.length].id;
}

export function step(state: GameState, dt: number): GameEvent[] {
  if (state.status !== 'playing') return [];
  const events: GameEvent[] = [];
  state.time += dt;
  for (const enzyme of ENZYMES) state.busy[enzyme] = Math.max(0, state.busy[enzyme] - dt);
  const flow = state.powers.slow ? dt * 0.4 : dt;
  for (const power of Object.keys(state.powers) as PowerId[]) {
    const left = state.powers[power]! - dt;
    if (left > 0) state.powers[power] = left; else delete state.powers[power];
  }

  const pace = paceOf(state);
  const sink = (LINE_Y / pace.fall) * flow;
  for (const target of [...state.targets]) {
    target.guard = Math.max(0, target.guard - dt);
    if (target.kind === 'giant') { target.y = Math.min(GIANT_Y, target.y + sink); continue; }
    target.y += sink;
    if (target.mendsIn > 0) {
      target.mendsIn = Math.max(0, target.mendsIn - flow);
      if (!target.mendsIn) { target.cuts = []; target.needs = 2; events.push({ type: 'mended', target }); }
    }
    if (target.y < LINE_Y) continue;
    state.targets.splice(state.targets.indexOf(target), 1);
    if (target.kind === 'cell') { events.push({ type: 'safe', target }); continue; }
    state.health = Math.max(0, state.health - pace.breach);
    state.combo = 0;
    events.push({ type: 'breach', target, damage: pace.breach });
    if (target.blocks && !isBlocked(state, target.blocks)) events.push({ type: 'freed', enzyme: target.blocks });
  }

  const giant = giantOf(state);
  if (state.mission === 'endless' && !state.queue.length && !giant) refill(state);
  // A giant sends its own. Both ends of a phage work then, so there is always an enzyme for it; one in
  // three is the cell's, stirred up.
  if (giant && !state.queue.length) state.queue = random(state) < 0.33 ? of(1, 'cell') : of(1, 'phage');
  state.wait -= flow;
  const next = state.queue[0];
  const clear = next?.kind === 'giant' ? !state.targets.length : !giant || giant.y >= GIANT_Y;
  if (next && state.wait <= 0 && clear) {
    const target = arrive(state, next);
    if (target) {
      state.queue.shift();
      state.wait = pace.every * (state.queue[0]?.wait ?? 1);
      if (target.blocks) events.push({ type: 'blocked', enzyme: target.blocks, target });
    }
  }

  if (state.health <= 0) { state.status = 'lost'; events.push({ type: 'lost' }); }
  else if (state.mission !== 'endless' && !state.queue.length && !state.targets.some((target) => target.kind !== 'cell')) {
    state.status = 'won';
    state.score += Math.round(state.health) * 5;
    events.push({ type: 'won' });
  }
  updateGoals(state);
  return events;
}
