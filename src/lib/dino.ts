/**
 * Pure Dino Run engine: no DOM, no timers, no rendering.
 *
 * A run goes along a gene: five places, each adding one thing to deal with, and
 * then the next gene, faster and more mixed. The whole track is laid out from
 * the seed in world coordinates, so two people with one seed run the same course
 * whatever the size of their screen.
 */

export type DinoStatus = 'ready' | 'playing' | 'over';
export type ObstacleKind = 'variant-block' | 'repeat-stack' | 'splice-arch' | 'track-gap';
export type PlaceId = 'promoter' | 'exon' | 'intron' | 'splice-site' | 'poly-a';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Place {
  id: PlaceId;
  name: string;
  /** What the player meets here for the first time. */
  adds: ObstacleKind | null;
  /** The letters its bases spell, in the order they are collected. */
  motif: string;
  /** How often each obstacle turns up here. */
  mix: Partial<Record<ObstacleKind, number>>;
}

export const PLACES: readonly Place[] = [
  { id: 'promoter', name: 'Promoter', adds: 'variant-block', motif: 'TATAAA', mix: { 'variant-block': 1 } },
  { id: 'exon', name: 'Exon', adds: 'repeat-stack', motif: 'ATGGCC', mix: { 'variant-block': 2, 'repeat-stack': 3 } },
  { id: 'intron', name: 'Intron', adds: 'splice-arch', motif: 'GTAAGT', mix: { 'variant-block': 2, 'repeat-stack': 1, 'splice-arch': 4 } },
  { id: 'splice-site', name: 'Splice site', adds: 'track-gap', motif: 'TTTCAG', mix: { 'variant-block': 1, 'repeat-stack': 1, 'splice-arch': 2, 'track-gap': 4 } },
  { id: 'poly-a', name: 'Poly-A tail', adds: null, motif: 'AATAAA', mix: { 'variant-block': 2, 'repeat-stack': 2, 'splice-arch': 3, 'track-gap': 2 } },
];

/** World units. Ten of them are one "bp" on the counter. */
export const PLACE_LENGTH = 4800;
export const GENE_LENGTH = PLACE_LENGTH * PLACES.length;
export const UNITS_PER_BP = 10;
export const BASES_PER_REPAIR = 12;

/** The box that can be hit: the body, not the tail or the snout. */
export const STANDING = { width: 46, height: 66 } as const;
export const DUCKING = { width: 46, height: 42 } as const;
/** Room under an arch. An arch has no top that a jump could reach. */
export const ARCH_CLEARANCE = 50;

const JUMP_VELOCITY = -760;
const GRAVITY = 2200;
/** Letting go early makes the rest of the climb this much heavier. */
const RELEASED_CLIMB = 1.6;
const DROP_VELOCITY = 1100;
const JUMP_BUFFER_MS = 120;
/** How far ahead the track is laid. More than any screen shows. */
const LOOKAHEAD = 1700;
const FULL_AIRTIME = (2 * Math.abs(JUMP_VELOCITY)) / GRAVITY;
/** The feet may hang this far over an edge before the runner falls. */
const EDGE = 14;

export interface Pace {
  start: number;
  max: number;
  /** Extra speed per unit of track. */
  ramp: number;
  /** Stretches the space between obstacles. */
  space: number;
}
export const RANKED: Pace = { start: 320, max: 660, ramp: 160 / GENE_LENGTH, space: 1 };
export const PRACTICE: Pace = { start: 250, max: 400, ramp: 70 / GENE_LENGTH, space: 1.25 };

export interface RunnerState {
  /** Left edge of the body, measured from the point `distance` is counted from. */
  x: number;
  /** Bottom y coordinate. */
  y: number;
  vy: number;
  grounded: boolean;
  ducking: boolean;
  /** Going down on purpose. */
  diving: boolean;
}

export interface Obstacle {
  id: number;
  kind: ObstacleKind;
  /** World position of its left edge. */
  x: number;
  width: number;
  /** How far it stands up from the track. An arch and a gap have none. */
  height: number;
  /** Index into PLACES. */
  place: number;
  passed: boolean;
  /** A repair was spent here, so it no longer hurts. */
  mended?: boolean;
}

export interface Base {
  id: number;
  letter: string;
  /** World position of its centre. */
  x: number;
  y: number;
}

export type GoalKind = 'place' | 'blocks' | 'arches' | 'gaps' | 'bases' | 'drops' | 'earned';
export interface Goal {
  kind: GoalKind;
  target: number;
  label: string;
}

export interface DinoState {
  seed: number;
  pace: Pace;
  height: number;
  groundY: number;
  status: DinoStatus;
  runner: RunnerState;
  obstacles: Obstacle[];
  bases: Base[];
  goals: Goal[];
  /** Where the next obstacle goes. */
  courseX: number;
  rng: RNG;
  nextId: number;
  lastKind: ObstacleKind | null;
  letters: number;
  elapsedMs: number;
  distance: number;
  score: number;
  speed: number;
  ticks: number;
  jumpHeld: boolean;
  duckHeld: boolean;
  jumpBufferedMs: number;
  landedAt: number;
  jumps: number;
  blocks: number;
  arches: number;
  gaps: number;
  drops: number;
  collected: number;
  /** Bases towards the next repair. */
  charge: number;
  repairReady: boolean;
  /** Repairs earned, and repairs spent. */
  earned: number;
  repairs: number;
  endedBy: ObstacleKind | null;
}

/** Deterministic RNG returning a float in [0, 1). Same seed -> same sequence. */
export type RNG = () => number;

export function mulberry32(seed: number): RNG {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n));

export function placeAt(distance: number): { index: number; lap: number; place: Place; from: number } {
  const step = Math.max(0, Math.floor(distance / PLACE_LENGTH));
  const index = step % PLACES.length;
  return { index, lap: Math.floor(step / PLACES.length), place: PLACES[index], from: step * PLACE_LENGTH };
}

export const speedAt = (distance: number, pace: Pace = RANKED): number =>
  Math.min(pace.max, pace.start + Math.max(0, distance) * pace.ramp);

const ORDINALS = ['', 'second ', 'third ', 'fourth '];
const placeName = (step: number): string =>
  `${ORDINALS[Math.floor(step / PLACES.length)] ?? 'next '}${PLACES[step % PLACES.length].name.replace(/^[A-Z]/, (c) => c.toLowerCase())}`;

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** Three different goals, harder once the player has been further. */
export function pickGoals(seed: number, furthest = 0): Goal[] {
  const rng = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  const tier = furthest >= GENE_LENGTH ? 2 : furthest >= PLACE_LENGTH * 2 ? 1 : 0;
  const pick = (...options: number[]) => options[Math.floor(rng() * options.length)];
  const place = [pick(2, 3), pick(3, 4), pick(5, 6, 7)][tier];
  const blocks = [pick(8, 12), pick(15, 20), pick(30, 40)][tier];
  const arches = [pick(2, 3), pick(5, 8), pick(12, 16)][tier];
  const gaps = [1, pick(3, 4), pick(8, 10)][tier];
  const bases = [pick(10, 15), pick(25, 30), pick(45, 60)][tier];
  const drops = [2, pick(3, 5), pick(8, 10)][tier];
  const earned = [1, 2, pick(3, 4)][tier];
  const all: Goal[] = [
    { kind: 'place', target: place, label: `Reach the ${placeName(place)}` },
    { kind: 'blocks', target: blocks, label: `Clear ${blocks} blocks` },
    { kind: 'arches', target: arches, label: `Duck ${count(arches, 'arch', 'arches')}` },
    { kind: 'gaps', target: gaps, label: `Leap ${count(gaps, 'gap', 'gaps')}` },
    { kind: 'bases', target: bases, label: `Collect ${bases} bases` },
    { kind: 'drops', target: drops, label: `Drop fast ${count(drops, 'time', 'times')}` },
    { kind: 'earned', target: earned, label: `Earn ${count(earned, 'repair', 'repairs')}` },
  ];
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  return all.slice(0, 3);
}

export function goalProgress(state: DinoState, goal: Goal): { done: number; met: boolean } {
  const value = goal.kind === 'place' ? Math.floor(state.distance / PLACE_LENGTH)
    : goal.kind === 'bases' ? state.collected
    : state[goal.kind];
  return { done: Math.min(goal.target, value), met: value >= goal.target };
}

export function createGame(seed = 1, pace: Pace = RANKED, furthest = 0): DinoState {
  const height = 420;
  const groundY = 318;
  const state: DinoState = {
    seed, pace, height, groundY,
    status: 'ready',
    runner: { x: 110, y: groundY, vy: 0, grounded: true, ducking: false, diving: false },
    obstacles: [], bases: [], goals: pickGoals(seed, furthest),
    courseX: 0, rng: mulberry32(seed), nextId: 1, lastKind: null, letters: 0,
    elapsedMs: 0, distance: 0, score: 0, speed: pace.start, ticks: 0,
    jumpHeld: false, duckHeld: false, jumpBufferedMs: 0, landedAt: -1000,
    jumps: 0, blocks: 0, arches: 0, gaps: 0, drops: 0, collected: 0, charge: 0,
    repairReady: false, earned: 0, repairs: 0, endedBy: null,
  };
  layTrack(state);
  return state;
}

export function start(state: DinoState): void {
  if (state.status === 'ready') state.status = 'playing';
}

export function jump(state: DinoState): boolean {
  if (state.status === 'over') return false;
  start(state);
  state.jumpHeld = true;
  if (!state.runner.grounded) {
    state.jumpBufferedMs = JUMP_BUFFER_MS;
    return false;
  }
  Object.assign(state.runner, { vy: JUMP_VELOCITY, grounded: false, ducking: false, diving: false });
  state.jumpBufferedMs = 0;
  state.jumps++;
  return true;
}

export function releaseJump(state: DinoState): void {
  state.jumpHeld = false;
}

/** Down in the air: come down now, and land already ducking. */
export function dropFast(state: DinoState): boolean {
  if (state.status !== 'playing' || state.runner.grounded) return false;
  state.duckHeld = true;
  if (state.runner.diving) return false;
  state.runner.diving = true;
  state.runner.vy = Math.max(state.runner.vy, DROP_VELOCITY);
  state.drops++;
  return true;
}

export function duck(state: DinoState): boolean {
  if (state.status === 'over') return false;
  start(state);
  if (!state.runner.grounded) return dropFast(state);
  state.duckHeld = true;
  state.runner.ducking = true;
  return true;
}

export function releaseDuck(state: DinoState): void {
  state.duckHeld = false;
  state.runner.ducking = false;
}

/** The runner's box in world coordinates. */
export function playerHitbox(state: DinoState): Rect {
  const box = state.runner.ducking ? DUCKING : STANDING;
  return { x: state.distance + state.runner.x, y: state.runner.y - box.height, width: box.width, height: box.height };
}

function hits(state: DinoState, obstacle: Obstacle): boolean {
  if (obstacle.mended) return false;
  const box = playerHitbox(state);
  const left = obstacle.x;
  const right = obstacle.x + obstacle.width;
  if (obstacle.kind === 'track-gap') {
    const feet = box.x + box.width / 2;
    return state.runner.grounded && feet > left + EDGE && feet < right - EDGE;
  }
  // The drawn edge is a little wider than the edge that counts.
  const forgive = obstacle.kind === 'splice-arch' ? 9 : 3;
  if (box.x + box.width <= left + forgive || box.x >= right - forgive) return false;
  return obstacle.kind === 'splice-arch'
    ? box.y < state.groundY - ARCH_CLEARANCE
    : box.y + box.height > state.groundY - obstacle.height + 3;
}

function chooseKind(state: DinoState, place: Place, lap: number): ObstacleKind {
  const mix = Object.entries(place.mix) as [ObstacleKind, number][];
  // From the second gene on, everything can turn up anywhere.
  if (lap > 0) for (const { adds } of PLACES) if (adds && !place.mix[adds]) mix.push([adds, 1]);
  let roll = state.rng() * mix.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [kind, weight] of mix) if ((roll -= weight) < 0) return kind;
  return mix[0][0];
}

/** Seconds from the end of one obstacle to the start of the next. */
function pause(state: DinoState, prev: ObstacleKind, next: ObstacleKind, index: number, lap: number): number {
  // What it takes: come down from the last jump, then see and answer the next thing.
  const landing = prev === 'splice-arch' ? 0.1 : prev === 'variant-block' ? 0.36 : 0.5;
  const needed = landing + (next === 'splice-arch' ? 0.3 : 0.34);
  const combo = index === PLACES.length - 1 || lap > 0;
  if (combo && state.rng() < 0.4) return needed;
  const ease = Math.max(0.12, 0.5 - index * 0.05 - lap * 0.12);
  return needed + ease + state.rng() * (0.55 - Math.min(0.25, lap * 0.1));
}

function addBases(state: DinoState, place: Place, obstacle: Obstacle, speed: number): void {
  if (state.rng() > 0.55) return;
  const middle = obstacle.x + obstacle.width / 2;
  for (let i = -1; i <= 1; i++) {
    const letter = place.motif[state.letters++ % place.motif.length];
    // They trace the move that gets you past: over a block or a gap, low under an arch.
    const x = middle + i * (obstacle.kind === 'splice-arch' ? 46 : speed * 0.13);
    const y = obstacle.kind === 'splice-arch' ? state.groundY - 20
      : state.groundY - Math.max(obstacle.height, 24) - 46 - (i === 0 ? 20 : 0);
    state.bases.push({ id: state.nextId++, letter, x, y });
  }
}

/** Extends the course until it reaches past the furthest thing any screen shows. */
function layTrack(state: DinoState): void {
  const { rng, runner } = state;
  while (state.courseX < state.distance + LOOKAHEAD) {
    let at = placeAt(state.courseX - runner.x);
    let entering = state.lastKind === null;
    const speed = speedAt(state.courseX - runner.x, state.pace);
    let kind = chooseKind(state, at.place, at.lap);
    let x = state.courseX;
    if (state.lastKind !== null) x += pause(state, state.lastKind, kind, at.index, at.lap) * speed * state.pace.space;
    const next = placeAt(x + speed * 0.7 - runner.x);
    if (next.from !== at.from) {
      at = next;
      entering = true;
    }
    // Every place opens with a clear stretch, then with the thing it adds.
    if (entering) {
      x = at.from + runner.x + speed * (state.lastKind === null ? 2 : 1.7);
      if (at.lap === 0 && at.place.adds) kind = at.place.adds;
    }
    const roll = rng();
    const width = kind === 'variant-block' ? 28 + Math.floor(roll * 3) * 3
      : kind === 'repeat-stack' ? 56 + Math.floor(roll * 3) * 10
      : kind === 'splice-arch' ? 46 + Math.floor(roll * 3) * 12
      : Math.round(speed * (0.3 + roll * 0.12));
    const height = kind === 'variant-block' ? 32 + Math.floor(rng() * 3) * 4 : kind === 'repeat-stack' ? 58 + Math.floor(rng() * 2) * 6 : 0;
    const obstacle: Obstacle = { id: state.nextId++, kind, x, width, height, place: at.index, passed: false };
    state.obstacles.push(obstacle);
    addBases(state, at.place, obstacle, speed);
    state.lastKind = kind;
    state.courseX = x + width;
  }
}

function moveRunner(state: DinoState, dt: number): void {
  const { runner } = state;
  if (runner.grounded) {
    runner.y = state.groundY;
    runner.vy = 0;
    return;
  }
  const heavy = runner.vy < 0 && !state.jumpHeld ? RELEASED_CLIMB : 1;
  runner.vy += GRAVITY * heavy * dt;
  runner.y += runner.vy * dt;
  if (runner.y < state.groundY) return;
  Object.assign(runner, { y: state.groundY, vy: 0, grounded: true, diving: false, ducking: state.duckHeld });
  state.landedAt = state.elapsedMs;
  if (state.jumpBufferedMs > 0) {
    const held = state.jumpHeld;
    jump(state);
    state.jumpHeld = held;
  }
}

function collectBases(state: DinoState): void {
  const box = playerHitbox(state);
  const reach = 10;
  state.bases = state.bases.filter((base) => {
    const taken = base.x > box.x - reach && base.x < box.x + box.width + reach
      && base.y > box.y - reach && base.y < box.y + box.height + reach;
    if (!taken) return base.x > state.distance - 100;
    state.collected++;
    if (!state.repairReady && ++state.charge >= BASES_PER_REPAIR) {
      state.charge = 0;
      state.repairReady = true;
      state.earned++;
    }
    return false;
  });
}

function meetObstacles(state: DinoState): void {
  const feet = state.distance + state.runner.x;
  for (const obstacle of state.obstacles) {
    if (hits(state, obstacle)) {
      if (!state.repairReady) {
        state.status = 'over';
        state.endedBy = obstacle.kind;
        state.runner.ducking = false;
        return;
      }
      state.repairReady = false;
      state.repairs++;
      obstacle.mended = true;
    }
    if (obstacle.passed || obstacle.x + obstacle.width > feet) continue;
    obstacle.passed = true;
    if (obstacle.mended) continue;
    if (obstacle.kind === 'splice-arch') state.arches++;
    else if (obstacle.kind === 'track-gap') state.gaps++;
    else state.blocks++;
  }
  state.obstacles = state.obstacles.filter((o) => o.x + o.width > state.distance - 200);
}

export function step(state: DinoState, dtMs = 1000 / 60): DinoState {
  if (state.status !== 'playing') return state;
  const dt = clamp(dtMs, 0, 100) / 1000;
  state.ticks++;
  state.elapsedMs += dt * 1000;
  state.jumpBufferedMs = Math.max(0, state.jumpBufferedMs - dt * 1000);
  state.speed = speedAt(state.distance, state.pace);
  state.distance += state.speed * dt;
  state.score = Math.floor(state.distance / UNITS_PER_BP);
  moveRunner(state, dt);
  layTrack(state);
  collectBases(state);
  meetObstacles(state);
  return state;
}
