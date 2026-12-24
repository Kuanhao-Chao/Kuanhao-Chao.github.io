/**
 * Genome Jumper: the rules. Pure and deterministic; drawing, input, sound and storage belong to
 * `src/scripts/genomeJumper.ts` and `genomeJumperArt.ts`.
 *
 * World coordinates point up. The climber's position is the centre of its feet, and a rung's y is its
 * top. Everything the climb is made of comes from the seed alone, never from how it is played, so a
 * shared climb is the same climb. What moves, moves by the clock.
 */

export const WORLD_WIDTH = 420;
export const VIEW_HEIGHT = 600;
export const UNITS_PER_METRE = 5;
export const CHAPTER_METRES = 600;
export const BASES_PER_CAP = 12;
export const HAZARD_RADIUS = 15;
export const TORPEDO_WARNING = 1.15;
const START_Y = 60;

export const PHYSICS = {
  width: 34,
  height: 42,
  gravity: 1400,
  jumpVelocity: 810,
  springVelocity: 1060,
  boostVelocity: 660,
  boostSeconds: 1.7,
  acceleration: 2300,
  drag: 2700,
  maxSpeed: 335,
  fastestFall: 960,
  shotSpeed: 820,
  shotPause: 0.26,
  torpedoSpeed: 560,
} as const;

export type GameStatus = 'ready' | 'playing' | 'paused' | 'over';
export type Base = 'A' | 'C' | 'G' | 'U';
export type RungKind = 'solid' | 'false-start' | 'slider' | 'bead' | 'bubble';
export type HazardKind = 'lesion' | 'crosser' | 'torpedo';
export type Cause = HazardKind | 'fall';
export type ChapterId = 'initiation' | 'elongation' | 'chromatin' | 'runway';

export interface Chapter {
  id: ChapterId;
  name: string;
  /** The kind of rung and the hazard this chapter adds. */
  rung: RungKind;
  hazard: HazardKind | null;
}

export const CHAPTERS: readonly Chapter[] = [
  { id: 'initiation', name: 'Initiation', rung: 'false-start', hazard: null },
  { id: 'elongation', name: 'Elongation', rung: 'slider', hazard: 'lesion' },
  { id: 'chromatin', name: 'Chromatin traffic', rung: 'bead', hazard: 'crosser' },
  { id: 'runway', name: 'Beyond the runway', rung: 'bubble', hazard: 'torpedo' },
];

export interface Rung {
  id: number;
  kind: RungKind;
  y: number;
  /** The middle, and for a slider how far it goes to each side and where in its swing it starts. */
  home: number;
  reach: number;
  phase: number;
  width: number;
  spring: boolean;
  landedAt: number | null;
}
export interface Pickup { id: number; x: number; y: number; base: Base }
export interface Boost { id: number; x: number; y: number }
export interface Hazard {
  id: number;
  kind: HazardKind;
  x: number;
  y: number;
  /** A crosser's place in its sweep, and its speed. */
  phase: number;
  rate: number;
  /** When a torpedo stops warning and comes up. */
  rises: number;
  alive: boolean;
  passed?: boolean;
}
export interface Shot { id: number; x: number; y: number; alive: boolean }

export type GoalKind = 'bases' | 'lesions' | 'beads' | 'torpedoes';
export interface Goal { kind: GoalKind; label: string; target: number; done: number; met: boolean }

export type GameEvent =
  | { type: 'bounce'; rung: RungKind; spring: boolean; x: number; y: number }
  | { type: 'base'; base: Base; points: number; x: number; y: number }
  | { type: 'boost'; x: number; y: number }
  | { type: 'shot' }
  | { type: 'clear'; hazard: HazardKind; x: number; y: number }
  | { type: 'warn'; x: number }
  | { type: 'cap' }
  | { type: 'save'; cause: Cause }
  | { type: 'goal'; goal: Goal }
  | { type: 'chapter'; index: number; lap: number }
  | { type: 'over'; cause: Cause };

/** What the climb is built from as it is built. Nothing about the player may be in here. */
interface Builder {
  rng: number;
  y: number;
  x: number;
  /** Where the rung before the last one was. */
  before: number;
  width: number;
  gap: number;
  /** The last rung may not be there when it is needed, so the one after it must be near. */
  unsure: boolean;
  still: boolean;
  section: number;
  count: number;
  /** Rungs since this chapter's own kind, since the last hazard and since the last boost. */
  sinceOwn: number;
  calm: number;
  sinceBoost: number;
  clearUntil: number;
  /** Set by a crosser, which needs room to pass between two rungs. */
  nextGap: number;
  letters: Base[];
  boosted: boolean;
}

export interface GameState {
  seed: number;
  status: GameStatus;
  time: number;
  player: { x: number; y: number; vx: number; vy: number };
  steering: -1 | 0 | 1;
  /** Where a finger is, in world units, while one is down. */
  target: number | null;
  slideUntil: number;
  cameraY: number;
  top: number;
  height: number;
  bonus: number;
  score: number;
  sequence: Base[];
  collected: number;
  streak: number;
  lastBaseAt: number;
  charge: number;
  capReady: boolean;
  rungs: Rung[];
  bases: Pickup[];
  boosts: Boost[];
  hazards: Hazard[];
  projectiles: Shot[];
  shotPause: number;
  boostUntil: number;
  graceUntil: number;
  nextTorpedoAt: number | null;
  torpedoes: number;
  cleared: number;
  dodged: number;
  section: number;
  goals: Goal[];
  goalsMet: number;
  endedBy: Cause | null;
  events: GameEvent[];
  nextId: number;
  builder: Builder;
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const metresAt = (y: number) => Math.max(0, (y - START_Y) / UNITS_PER_METRE);

export function chapterAt(metres: number): { index: number; lap: number; section: number; into: number; chapter: Chapter } {
  const section = Math.max(0, Math.floor(metres / CHAPTER_METRES));
  const index = section % CHAPTERS.length;
  return { index, lap: Math.floor(section / CHAPTERS.length), section, into: metres - section * CHAPTER_METRES, chapter: CHAPTERS[index] };
}
/** 0 at the start, 1 from the third lap. */
const hardness = (section: number) => Math.min(1, section / 9);

export function goalsFor(lap: number): Goal[] {
  const n = [10 + lap * 4, 2 + lap, 5 + lap * 2, 2 + lap];
  const goal = (kind: GoalKind, target: number, label: string): Goal => ({ kind, label, target, done: 0, met: false });
  return [
    goal('bases', n[0], `Collect ${n[0]} bases`),
    goal('lesions', n[1], `Clear ${n[1]} lesions`),
    goal('beads', n[2], `Bounce on ${n[2]} beads`),
    goal('torpedoes', n[3], `Dodge ${n[3]} torpedoes`),
  ];
}

// ------------------------------------------------------------------ the climb

function random(builder: Builder): number {
  let x = builder.rng || 0x6d2b79f5;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  builder.rng = x >>> 0;
  return builder.rng / 4294967296;
}
/** A repeatable number for things that happen during play, which may not touch the builder. */
function chance(seed: number, n: number): number {
  let t = (seed + Math.imul(n + 1, 0x9e3779b9)) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Two gaps in a row never add up to more than one jump can rise. */
const ONE_JUMP = 206;
const CROSSING = 112;

/** Adds the next rung and whatever belongs with it. */
function build(state: GameState): void {
  const b = state.builder;
  const at = chapterAt(metresAt(b.y));
  if (at.section !== b.section) {
    b.section = at.section;
    b.count = 0;
    b.boosted = false;
    b.letters = at.chapter.id === 'runway' ? ['A', 'A', 'U', 'A', 'A', 'A'] : [];
  }
  const { index, lap } = at;
  const hard = hardness(at.section);
  let gap = b.nextGap || 80 + random(b) * (34 + 16 * hard);
  if (b.unsure) gap = Math.min(gap, ONE_JUMP - b.gap);
  const y = b.y + gap;
  const here = chapterAt(metresAt(y));
  // The rung that lands in a new chapter opens it.
  const fresh = here.section !== at.section;
  const opening = fresh || b.count < 3;
  const crossed = b.nextGap > 0;
  b.nextGap = 0;

  // Which rung.
  let kind: RungKind = 'solid';
  if (!opening) {
    const own = CHAPTERS[index].rung;
    const known = CHAPTERS.filter((_, i) => (lap > 0 ? i !== index : i < index)).map((chapter) => chapter.rung);
    const roll = random(b);
    if (roll < 0.36 || b.sinceOwn >= 3) kind = own;
    else if (known.length && roll < 0.36 + 0.1 + 0.14 * hard) kind = known[Math.floor(random(b) * known.length)];
    if (b.unsure && (kind === 'bubble' || kind === 'false-start')) kind = 'solid';
  }
  b.sinceOwn = kind === CHAPTERS[index].rung ? 0 : b.sinceOwn + 1;
  const base = kind === 'bead' ? 60 - 8 * hard : kind === 'bubble' ? 84 - 14 * hard : 82 - 20 * hard + random(b) * 12;
  const width = Math.round(base);
  const reach = kind === 'slider' ? 46 + 40 * hard : 0;
  const room = width / 2 + reach + 4;
  // Clear of the last two rungs, which are all that one jump can reach: going up always takes steering.
  let home = b.x;
  let clearest = -1;
  for (let i = 0; i < 6 && clearest < 1; i++) {
    const x = room + random(b) * (WORLD_WIDTH - room * 2);
    const side = Math.min(Math.abs(x - b.x), Math.abs(x - b.before)) / (width / 2 + 24);
    const far = Math.abs(x - b.x) - (170 + 30 * hard);
    const fit = far > 0 ? -far / WORLD_WIDTH : Math.min(1, side);
    if (fit > clearest || i === 0) { clearest = fit; home = x; }
  }
  const rung: Rung = { id: state.nextId++, kind, y, home, reach, phase: reach ? random(b) * Math.PI * 2 : 0, width, spring: false, landedAt: null };
  state.rungs.push(rung);

  // The boost that ends the pause: always near the end of Initiation, and rarely elsewhere.
  const free = kind === 'solid' && !crossed;
  const release = index === 0 && !b.boosted && here.section === at.section && here.into > CHAPTER_METRES * 0.82 && free;
  const boost = release || (!opening && free && b.sinceBoost > 26 && y > b.clearUntil && random(b) < 0.06);
  if (boost) {
    state.boosts.push({ id: state.nextId++, x: home, y: y + 34 });
    if (release) b.boosted = true;
    b.sinceBoost = 0;
  } else b.sinceBoost += 1;
  if (!boost && !opening && free && y > b.clearUntil && random(b) < 0.09) {
    rung.spring = true;
    // Nobody can steer round something they are thrown into.
    b.clearUntil = y + 430;
  }

  // What stands in the way.
  let blocked = false;
  const roomy = !opening && chapterAt(metresAt(y + CROSSING)).section === at.section && b.calm >= 2 && y > b.clearUntil && !rung.spring && !boost;
  if (roomy && kind === 'solid' && !b.unsure) {
    const roll = random(b);
    const chances = [CHAPTERS[1], CHAPTERS[2]].map((chapter, i) => (index === i + 1 ? (b.calm >= 5 ? 1 : 0.62) : lap > 0 || index > i + 1 ? 0.1 + 0.12 * hard : 0));
    if (roll < chances[0]) {
      state.hazards.push({ id: state.nextId++, kind: 'lesion', x: home, y: y + HAZARD_RADIUS, phase: 0, rate: 0, rises: 0, alive: true });
      blocked = true;
    } else if (roll < chances[0] + chances[1] && metresAt(y + CROSSING * 2) < (at.section + 1) * CHAPTER_METRES) {
      state.hazards.push({ id: state.nextId++, kind: 'crosser', x: home, y: y + 77, phase: random(b) * 2, rate: 76 + 60 * hard, rises: 0, alive: true });
      b.nextGap = CROSSING;
    }
  }
  b.calm = blocked || b.nextGap ? 0 : b.calm + 1;

  // Bases: sometimes a line of three up to this rung, sometimes one on it.
  const letter = () => b.letters.shift() ?? (['A', 'C', 'G', 'U'] as const)[Math.floor(random(b) * 4)];
  const add = (x: number, height: number) => state.bases.push({ id: state.nextId++, x: clamp(x, 16, WORLD_WIDTH - 16), y: height, base: letter() });
  const roll = random(b);
  // A base stands above its rung, so near a boundary it could belong to the chapter after.
  if (!blocked && !boost && !fresh && chapterAt(metresAt(y + 36)).section === at.section) {
    if (!crossed && b.still && kind !== 'slider' && (roll < 0.2 || b.letters.length > 0)) {
      for (const t of [0.4, 0.7, 1]) add(b.x + (home - b.x) * t, b.y + 56 + (gap - 22) * t);
    } else if (roll < 0.56 && kind !== 'slider' && !rung.spring) add(home, y + 30);
  }

  if (fresh) {
    b.section = here.section;
    b.count = 0;
    b.boosted = false;
    b.letters = here.chapter.id === 'runway' ? ['A', 'A', 'U', 'A', 'A', 'A'] : [];
  }
  Object.assign(b, { y, before: b.x, x: home, width, gap, unsure: blocked || kind === 'bubble' || kind === 'false-start', still: kind !== 'slider' });
  b.count += 1;
}

export function createGame(seed = 1): GameState {
  const start = seed >>> 0 || 1;
  const state: GameState = {
    seed: start,
    status: 'ready',
    time: 0,
    player: { x: WORLD_WIDTH / 2, y: START_Y, vx: 0, vy: 0 },
    steering: 0,
    target: null,
    slideUntil: 0,
    cameraY: 0,
    top: START_Y,
    height: 0,
    bonus: 0,
    score: 0,
    sequence: [],
    collected: 0,
    streak: 0,
    lastBaseAt: -10,
    charge: 0,
    capReady: false,
    rungs: [{ id: 1, kind: 'solid', y: START_Y, home: WORLD_WIDTH / 2, reach: 0, phase: 0, width: 150, spring: false, landedAt: null }],
    bases: [],
    boosts: [],
    hazards: [],
    projectiles: [],
    shotPause: 0,
    boostUntil: 0,
    graceUntil: 0,
    nextTorpedoAt: null,
    torpedoes: 0,
    cleared: 0,
    dodged: 0,
    section: 0,
    goals: goalsFor(0),
    goalsMet: 0,
    endedBy: null,
    events: [],
    nextId: 2,
    builder: { rng: start, y: START_Y, x: WORLD_WIDTH / 2, before: WORLD_WIDTH / 2, width: 150, gap: 0, unsure: false, still: true, section: 0, count: 0, sinceOwn: 0, calm: 0, sinceBoost: 0, clearUntil: 0, nextGap: 0, letters: [], boosted: false },
  };
  // A small seed gives a run of small numbers until the generator has turned over a few times.
  for (let i = 0; i < 8; i++) random(state.builder);
  populate(state);
  return state;
}

function populate(state: GameState): void {
  while (state.builder.y < state.cameraY + VIEW_HEIGHT * 1.65) build(state);
}

// ------------------------------------------------------------------- controls

export function start(state: GameState): void {
  if (state.status === 'ready' || state.status === 'paused') state.status = 'playing';
}
export function pause(state: GameState): void {
  if (state.status === 'playing') state.status = 'paused';
}
export function setSteering(state: GameState, direction: number): void {
  state.steering = direction < -0.1 ? -1 : direction > 0.1 ? 1 : 0;
}
/** Go to where a finger is, or nowhere in particular when it lifts. */
export function follow(state: GameState, x: number | null): void {
  state.target = x === null ? null : clamp(x, 0, WORLD_WIDTH);
}
export function fire(state: GameState): boolean {
  if (state.status !== 'playing' || state.shotPause > 0) return false;
  state.projectiles.push({ id: state.nextId++, x: state.player.x, y: state.player.y + PHYSICS.height + 4, alive: true });
  state.shotPause = PHYSICS.shotPause;
  return true;
}

// ------------------------------------------------------------------ questions

export function rungX(rung: Rung, time: number): number {
  return rung.reach ? rung.home + Math.sin(time * 1.15 + rung.phase) * rung.reach : rung.home;
}
const BUBBLE_TURN = 2.7;
const BUBBLE_OPEN = 1.85;
/** 1 while a bubble is open, falling to 0 as it closes, which is the warning. */
export function bubbleOpenness(rung: Rung, time: number): number {
  const t = (time + rung.id * 0.37) % BUBBLE_TURN;
  return t < BUBBLE_OPEN ? Math.min(1, t / 0.18, (BUBBLE_OPEN - t) / 0.5) : 0;
}
export function bubbleIsOpen(rung: Rung, time: number): boolean {
  return bubbleOpenness(rung, time) > 0;
}
export function isBoosting(state: GameState): boolean {
  return state.status === 'playing' && state.time < state.boostUntil;
}
const holds = (rung: Rung, time: number) =>
  rung.kind === 'false-start' ? rung.landedAt === null : rung.kind !== 'bubble' || bubbleIsOpen(rung, time);

/** The short way round: the left and right edges are the same place. */
const across = (a: number, b: number) => {
  const d = Math.abs(a - b) % WORLD_WIDTH;
  return Math.min(d, WORLD_WIDTH - d);
};
const touching = (ax: number, ay: number, bx: number, by: number, reach: number) => across(ax, bx) ** 2 + (ay - by) ** 2 <= reach * reach;

// ---------------------------------------------------------------- consequences

function advanceGoal(state: GameState, kind: GoalKind): void {
  const goal = state.goals.find((item) => item.kind === kind)!;
  if (goal.met) return;
  goal.done += 1;
  if (goal.done < goal.target) return;
  goal.met = true;
  state.goalsMet += 1;
  state.bonus += 300;
  state.events.push({ type: 'goal', goal });
}

function clear(state: GameState, hazard: Hazard): void {
  hazard.alive = false;
  state.cleared += 1;
  state.bonus += 100;
  state.events.push({ type: 'clear', hazard: hazard.kind, x: hazard.x, y: hazard.y });
  if (hazard.kind === 'lesion') advanceGoal(state, 'lesions');
}

/** A mistake. A cap mends it; without one the run is over. */
function mistake(state: GameState, cause: Cause): boolean {
  if (state.capReady) {
    state.capReady = false;
    state.graceUntil = state.time + 1.4;
    state.player.vy = cause === 'fall' ? 1120 : PHYSICS.jumpVelocity;
    if (cause === 'fall') state.player.y = Math.max(state.player.y, state.cameraY + 2);
    state.events.push({ type: 'save', cause });
    return false;
  }
  state.status = 'over';
  state.endedBy = cause;
  state.steering = 0;
  state.target = null;
  state.events.push({ type: 'over', cause });
  return true;
}

// ----------------------------------------------------------------------- step

function land(state: GameState, from: number): void {
  const { player } = state;
  if (player.vy > 0) return;
  const foot = PHYSICS.width * 0.42;
  let hit: Rung | null = null;
  for (const rung of state.rungs) {
    if (from < rung.y || player.y > rung.y || !holds(rung, state.time)) continue;
    if (across(player.x, rungX(rung, state.time)) > rung.width / 2 + foot) continue;
    if (!hit || rung.y > hit.y) hit = rung;
  }
  if (!hit) return;
  player.y = hit.y;
  player.vy = hit.spring ? PHYSICS.springVelocity : PHYSICS.jumpVelocity;
  hit.landedAt = state.time;
  if (hit.kind === 'bead') {
    // A bead is round: its shoulders throw the climber off to the side.
    let off = player.x - hit.home;
    if (Math.abs(off) > WORLD_WIDTH / 2) off -= Math.sign(off) * WORLD_WIDTH;
    player.vx = clamp(player.vx + clamp(off / (hit.width / 2), -1, 1) * 230, -PHYSICS.maxSpeed, PHYSICS.maxSpeed);
    state.slideUntil = state.time + 0.22;
    advanceGoal(state, 'beads');
  }
  state.events.push({ type: 'bounce', rung: hit.kind, spring: hit.spring, x: player.x, y: hit.y });
}

function collect(state: GameState): void {
  const { player } = state;
  const y = player.y + 22;
  state.bases = state.bases.filter((item) => {
    if (!touching(player.x, y, item.x, item.y, 30)) return true;
    state.streak = state.time - state.lastBaseAt <= 3 ? Math.min(5, state.streak + 1) : 1;
    state.lastBaseAt = state.time;
    const points = 20 + state.streak * 5;
    state.bonus += points;
    state.collected += 1;
    state.sequence.push(item.base);
    if (state.sequence.length > 60) state.sequence.shift();
    state.events.push({ type: 'base', base: item.base, points, x: item.x, y: item.y });
    advanceGoal(state, 'bases');
    if (!state.capReady && ++state.charge >= BASES_PER_CAP) {
      state.charge = 0;
      state.capReady = true;
      state.events.push({ type: 'cap' });
    }
    return false;
  });
  state.boosts = state.boosts.filter((item) => {
    if (!touching(player.x, y, item.x, item.y, 32)) return true;
    state.boostUntil = state.time + PHYSICS.boostSeconds;
    // The climber comes out of a boost blind, so nothing hurts for a moment after it.
    state.graceUntil = state.boostUntil + 0.7;
    state.bonus += 50;
    state.events.push({ type: 'boost', x: item.x, y: item.y });
    return false;
  });
}

function sendTorpedoes(state: GameState): void {
  const { index, lap } = chapterAt(metresAt(state.player.y));
  const own = CHAPTERS[index].hazard === 'torpedo';
  if (!own && lap === 0) { state.nextTorpedoAt = null; return; }
  const hard = hardness(state.section);
  const wait = (own ? 3 - 0.9 * hard : 7.5 - 2 * hard) * (0.85 + chance(state.seed, state.torpedoes) * 0.3);
  if (state.nextTorpedoAt === null) state.nextTorpedoAt = state.time + wait * 0.6;
  if (state.time < state.nextTorpedoAt || isBoosting(state)) return;
  state.torpedoes += 1;
  state.nextTorpedoAt = state.time + wait;
  const x = state.player.x;
  state.hazards.push({ id: state.nextId++, kind: 'torpedo', x, y: state.cameraY - 30, phase: 0, rate: 0, rises: state.time + TORPEDO_WARNING, alive: true });
  state.events.push({ type: 'warn', x });
}

/** Moves the hazards. Returns whether one of them ended the run. */
function meetHazards(state: GameState, dt: number): boolean {
  const { player } = state;
  const y = player.y + PHYSICS.height / 2;
  for (const hazard of state.hazards) {
    if (!hazard.alive) continue;
    if (hazard.kind === 'crosser' && hazard.rate) {
      const span = WORLD_WIDTH - HAZARD_RADIUS * 2;
      const t = (hazard.phase + (state.time * hazard.rate) / span) % 2;
      hazard.x = HAZARD_RADIUS + span * (t < 1 ? t : 2 - t);
    } else if (hazard.kind === 'torpedo') {
      if (state.time < hazard.rises) hazard.y = state.cameraY - 30;
      else hazard.y += PHYSICS.torpedoSpeed * dt;
      if (!hazard.passed && hazard.y > player.y + 100) {
        hazard.passed = true;
        state.dodged += 1;
        advanceGoal(state, 'torpedoes');
      }
      if (hazard.y > state.cameraY + VIEW_HEIGHT + 80) { hazard.alive = false; continue; }
    }
    if (!touching(player.x, y, hazard.x, hazard.y, 15 + HAZARD_RADIUS * 0.85)) continue;
    if (state.time < Math.max(state.boostUntil, state.graceUntil)) { clear(state, hazard); continue; }
    if (hazard.kind !== 'torpedo' && player.vy < 0 && player.y > hazard.y) {
      clear(state, hazard);
      player.vy = PHYSICS.jumpVelocity;
      continue;
    }
    if (mistake(state, hazard.kind)) return true;
    clear(state, hazard);
  }
  return false;
}

function moveShots(state: GameState, dt: number): void {
  for (const shot of state.projectiles) {
    const from = shot.y;
    shot.y += PHYSICS.shotSpeed * dt;
    for (const hazard of state.hazards) {
      if (!hazard.alive || across(shot.x, hazard.x) > HAZARD_RADIUS + 5) continue;
      if (hazard.y + HAZARD_RADIUS < from || hazard.y - HAZARD_RADIUS > shot.y) continue;
      shot.alive = false;
      clear(state, hazard);
      break;
    }
    if (shot.y > state.cameraY + VIEW_HEIGHT + 60) shot.alive = false;
  }
}

/** Moves the game on by `dt` seconds. */
export function step(state: GameState, dt: number): GameState {
  if (state.status !== 'playing') return state;
  const time = clamp(dt, 0, 1 / 30);
  const { player } = state;
  state.time += time;
  state.events = [];
  state.shotPause = Math.max(0, state.shotPause - time);

  const wanted = state.target === null ? state.steering * PHYSICS.maxSpeed : clamp((state.target - player.x) * 11, -PHYSICS.maxSpeed, PHYSICS.maxSpeed);
  const rate = state.time < state.slideUntil ? 500 : wanted === 0 ? PHYSICS.drag : PHYSICS.acceleration;
  player.vx += clamp(wanted - player.vx, -rate * time, rate * time);
  player.x = (((player.x + player.vx * time) % WORLD_WIDTH) + WORLD_WIDTH) % WORLD_WIDTH;

  const from = player.y;
  const boosting = isBoosting(state);
  player.vy = boosting ? PHYSICS.boostVelocity : Math.max(-PHYSICS.fastestFall, player.vy - PHYSICS.gravity * time);
  player.y += player.vy * time;
  if (!boosting) land(state, from);

  collect(state);
  sendTorpedoes(state);
  if (meetHazards(state, time)) return state;
  moveShots(state, time);

  state.top = Math.max(state.top, player.y);
  state.height = Math.floor(metresAt(state.top));
  const at = chapterAt(state.height);
  if (at.section > state.section) {
    if (at.lap > chapterAt(state.section * CHAPTER_METRES).lap) state.goals = goalsFor(at.lap);
    state.section = at.section;
    state.events.push({ type: 'chapter', index: at.index, lap: at.lap });
  }
  state.cameraY = Math.max(state.cameraY, player.y - VIEW_HEIGHT * 0.5);
  populate(state);

  if (player.y + PHYSICS.height < state.cameraY - 20 && !mistake(state, 'fall')) state.cameraY = Math.min(state.cameraY, player.y);
  state.score = state.height + state.bonus;

  const floor = state.cameraY - 220;
  state.rungs = state.rungs.filter((item) => item.y >= floor);
  state.bases = state.bases.filter((item) => item.y >= floor);
  state.boosts = state.boosts.filter((item) => item.y >= floor);
  state.hazards = state.hazards.filter((item) => item.alive && item.y >= floor);
  state.projectiles = state.projectiles.filter((item) => item.alive);
  return state;
}
