/**
 * The rules of Proofreader Classic: a first-person view over a flat floor plan. No page, no clock, no drawing.
 *
 * Every enemy asks for a different answer. A substitution comes straight at you: shoot it first. An insertion
 * charges: step aside and it stuns itself on the wall. A deletion hides behind a shutter: wait until it opens.
 * A repeat falls into two when it is shot: send a pulse. It is a picture of proofreading, not a model of it.
 *
 * Squares are one unit wide, and angle 0 looks along +x. Anything random comes from the state, so the same
 * number always gives the same run.
 */
import { CAMPAIGNS, type RunOptions, type RunResult } from './arcade';
import {
  ARENA, BRIDGE, CRACKED, FLOOR, GAP, GATE, PAIR, PLANS, readPlan,
  type Base, type EnemyKind, type Place,
} from './proofreaderClassicMaps';

export type { Base, EnemyKind } from './proofreaderClassicMaps';
export type Status = 'ready' | 'playing' | 'paused' | 'over' | 'won';
export type Mode = 'asleep' | 'hunt' | 'windup' | 'act' | 'rest' | 'stunned' | 'panic';
export type GameEvent =
  | 'fire' | 'pulse' | 'empty' | 'hit' | 'block' | 'split' | 'kill' | 'hurt' | 'pickup' | 'relay' | 'gate'
  | 'crack' | 'stun' | 'warn' | 'shell' | 'wave' | 'won' | 'over';

export interface Enemy extends Place {
  id: number;
  kind: EnemyKind;
  /** Half of a repeat. */
  small: boolean;
  hp: number;
  mode: Mode;
  /** Seconds in this mode, and until the next attack. */
  t: number;
  ready: number;
  heading: number;
  home: Place;
  /** Seconds since it was last hit, for the picture. */
  struck: number;
}
export interface Supply extends Place { id: number; kind: 'charge' | 'health'; base: Base; back: number }
export interface Shell extends Place { id: number; vx: number; vy: number; life: number }
export interface Gate { x: number; y: number; by: number; bridge: boolean; open: number }
export interface StepInput { forward: number; strafe: number; turn: number; fire: boolean; pulse?: boolean }

export interface GameState {
  status: Status;
  seed: number;
  rng: number;
  time: number;
  map: number[][];
  cols: number;
  rows: number;
  player: Place & { angle: number; health: number; ammo: number };
  aimAssist: boolean;
  enemies: Enemy[];
  /** Insertions on their way back, because a cracked wall still needs one. */
  returning: (Place & { wait: number })[];
  supplies: Supply[];
  consoles: (Place & { on: boolean; base?: Base })[];
  gates: Gate[];
  shells: Shell[];
  /** Where somebody fell or a wall broke, for the picture. */
  marks: (Place & { kind: EnemyKind | 'crack'; small: boolean; t: number })[];
  exit: Place | null;
  exitOpen: boolean;
  dark: boolean;
  /** 0 is dark and 1 is fully lit. */
  light: number;
  wave: number;
  nextWave: number;
  kills: number;
  score: number;
  cooldown: number;
  pulseCooldown: number;
  /** Seconds left of the flash, the knock, and the noise of a shot. */
  flash: number;
  knock: number;
  loud: boolean;
  hurtFrom: number;
  shots: number;
  hits: number;
  damageTaken: number;
  nextId: number;
  events: GameEvent[];
  run: RunOptions;
  navigation?: { cell: number; until: number; distance: number[][] };
}

export const TUNING = {
  fov: Math.PI / 3,
  playerRadius: 0.22,
  moveSpeed: 3.2,
  strafeSpeed: 2.9,
  turnSpeed: 2.7,
  maxHealth: 100,
  startAmmo: 24,
  maxAmmo: 40,
  chargesPerSupply: 10,
  healthPerSupply: 25,
  supplyBack: 20,
  cooldown: 0.28,
  pulseCooldown: 1,
  range: 16,
  cone: 0.1,
  assistCone: 0.19,
  sight: 11,
  hearing: 10,
  biteRange: 1,
  shellSpeed: 4.2,
  comesBack: 4,
  betweenWaves: 1.6,
  hp: { substitution: 1, insertion: 3, deletion: 2, repeat: 2, guardian: 28 } as Record<EnemyKind, number>,
  speed: { substitution: 2, insertion: 1.3, deletion: 0, repeat: 1.2, guardian: 0.9 } as Record<EnemyKind, number>,
  damage: { substitution: 12, insertion: 20, deletion: 10, repeat: 8, guardian: 20 } as Record<EnemyKind, number>,
  windup: { substitution: 0.4, insertion: 0.7, deletion: 0.8, repeat: 0.35, guardian: 0.9 } as Record<EnemyKind, number>,
  points: { substitution: 10, insertion: 20, deletion: 30, repeat: 15, guardian: 500 } as Record<EnemyKind, number>,
} as const;

export const radiusOf = (enemy: Pick<Enemy, 'kind' | 'small'>) => (enemy.kind === 'guardian' ? 0.48 : enemy.small ? 0.2 : 0.3);

/** Stops a shot, a shell and a look. */
export const solid = (cell: number) => (cell > FLOOR && cell < GAP) || (cell >= GATE && cell < BRIDGE);
export const walkable = (cell: number) => cell === FLOOR;

function random(state: GameState): number {
  state.rng = (state.rng + 0x6d2b79f5) | 0;
  let t = Math.imul(state.rng ^ (state.rng >>> 15), 1 | state.rng);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const emit = (state: GameState, event: GameEvent) => { if (state.events.length < 32) state.events.push(event); };
export const wrapAngle = (angle: number) => {
  const turn = Math.PI * 2;
  return ((((angle + Math.PI) % turn) + turn) % turn) - Math.PI;
};
const gap = (a: Place, b: Place) => Math.hypot(a.x - b.x, a.y - b.y);
const toward = (from: Place, to: Place) => Math.atan2(to.y - from.y, to.x - from.x);

export function createGame(seed: number, options?: RunOptions): GameState {
  const run: RunOptions = options ? { ...options } : { mode: 'classic', stage: 1, difficulty: 'standard', seed: seed >>> 0 };
  const staged = run.mode !== 'classic';
  const plan = staged ? PLANS[run.stage - 1] : ARENA;
  if (staged) seed = CAMPAIGNS['proofreader-classic'][run.stage - 1].seed;
  const floor = readPlan(plan);
  let id = 1;
  const bases: Base[] = ['A', 'C', 'G', 'T'];
  const gates: Gate[] = floor.map.flatMap((row, y) => row.flatMap((cell, x) =>
    cell >= GATE ? [{ x, y, by: cell % 10, bridge: cell >= BRIDGE, open: 0 }] : []));
  return {
    status: 'ready', seed: seed >>> 0, rng: seed | 0, time: 0,
    map: floor.map, cols: floor.map[0].length, rows: floor.map.length,
    player: { ...floor.start, health: TUNING.maxHealth, ammo: TUNING.startAmmo },
    aimAssist: false,
    enemies: floor.enemies.map((at) => enemyAt(id++, at.kind, at, 'asleep')),
    returning: [],
    supplies: floor.supplies.map((at, i) => ({ ...at, id: id++, base: bases[i % 4], back: 0 })),
    consoles: floor.consoles.map((at, i) => ({ ...at, on: false, base: plan.packets?.[i] })),
    gates, shells: [], marks: [],
    exit: floor.exit, exitOpen: false,
    dark: Boolean(plan.dark), light: plan.dark ? 0.15 : 1,
    wave: 0, nextWave: TUNING.betweenWaves,
    kills: 0, score: 0, cooldown: 0, pulseCooldown: 0, flash: 0, knock: 0, loud: false, hurtFrom: 0,
    shots: 0, hits: 0, damageTaken: 0, nextId: id, events: [], run,
  };
}

function enemyAt(id: number, kind: EnemyKind, at: Place, mode: Mode, small = false): Enemy {
  return { id, kind, x: at.x, y: at.y, small, hp: small ? 1 : TUNING.hp[kind], mode, t: 0, ready: 0.4, heading: Math.PI / 2, home: { x: at.x, y: at.y }, struck: 9 };
}

export function start(state: GameState): void {
  if (state.status === 'ready' || state.status === 'paused') state.status = 'playing';
}
export function pause(state: GameState): void {
  if (state.status === 'playing') state.status = 'paused';
}
export function setAimAssist(state: GameState, on: boolean): void {
  state.aimAssist = on;
}
export function turnBy(state: GameState, angle: number): void {
  state.player.angle = wrapAngle(state.player.angle + angle);
}

export function collides(map: number[][], x: number, y: number, r: number): boolean {
  for (let cy = Math.floor(y - r); cy <= Math.floor(y + r); cy++)
    for (let cx = Math.floor(x - r); cx <= Math.floor(x + r); cx++)
      if (!walkable(map[cy]?.[cx] ?? 1)) return true;
  return false;
}
/** One axis at a time, so a circle slides along a wall. */
function slide(map: number[][], at: Place, dx: number, dy: number, r: number): boolean {
  const { x, y } = at;
  if (!collides(map, x + dx, y, r)) at.x = x + dx;
  if (!collides(map, at.x, y + dy, r)) at.y = y + dy;
  return Math.hypot(at.x - x, at.y - y) > 1e-5;
}

export interface RayHit { distance: number; cell: number; side: 0 | 1; u: number; mapX: number; mapY: number }
/** The first square along a ray that `stops` it, with the exact distance to its face. */
export function castRay(map: number[][], ox: number, oy: number, angle: number, far = 40, stops: (cell: number) => boolean = solid): RayHit {
  const dirX = Math.cos(angle), dirY = Math.sin(angle);
  let mapX = Math.floor(ox), mapY = Math.floor(oy);
  const perX = dirX ? Math.abs(1 / dirX) : Infinity, perY = dirY ? Math.abs(1 / dirY) : Infinity;
  const stepX = dirX < 0 ? -1 : 1, stepY = dirY < 0 ? -1 : 1;
  let nextX = (dirX < 0 ? ox - mapX : mapX + 1 - ox) * perX;
  let nextY = (dirY < 0 ? oy - mapY : mapY + 1 - oy) * perY;
  for (;;) {
    const side: 0 | 1 = nextX < nextY ? 0 : 1;
    const distance = side ? nextY : nextX;
    if (side) { nextY += perY; mapY += stepY; } else { nextX += perX; mapX += stepX; }
    const cell = map[mapY]?.[mapX];
    if (distance > far || cell === undefined) return { distance: far, cell: 0, side, u: 0, mapX, mapY };
    if (!stops(cell)) continue;
    const along = side ? ox + dirX * distance : oy + dirY * distance;
    return { distance, cell, side, u: along - Math.floor(along), mapX, mapY };
  }
}
function clear(map: number[][], from: Place, to: Place, stops: (cell: number) => boolean): boolean {
  const distance = gap(from, to);
  return distance < 1e-6 || castRay(map, from.x, from.y, toward(from, to), distance, stops).cell === 0;
}
export const hasLineOfSight = (map: number[][], x1: number, y1: number, x2: number, y2: number) =>
  clear(map, { x: x1, y: y1 }, { x: x2, y: y2 }, solid);
/** Whether somebody this wide can walk there in a straight line, by the same test that stops them on the way. */
export function fits(map: number[][], from: Place, to: Place, r: number): boolean {
  const steps = Math.ceil(gap(from, to) / 0.1);
  for (let i = 1; i < steps; i++) if (collides(map, from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps, r)) return false;
  return true;
}
/** A straight way to the player, wide enough for this body. The last bit may be narrower, beside a wall. */
function wayIsFree(state: GameState, enemy: Enemy, spare: number): boolean {
  const { map, player } = state, near = { x: enemy.x + (player.x - enemy.x) * 0.8, y: enemy.y + (player.y - enemy.y) * 0.8 };
  return fits(map, enemy, player, Math.min(radiusOf(enemy), TUNING.playerRadius)) && fits(map, enemy, near, radiusOf(enemy) + spare);
}
const sees = (state: GameState, enemy: Place) => clear(state.map, enemy, state.player, solid);

/** Whether a shot can hurt it right now. */
export function exposed(enemy: Enemy): boolean {
  if (enemy.kind === 'deletion') return ['windup', 'rest', 'panic'].includes(enemy.mode);
  if (enemy.kind === 'guardian') return enemy.mode === 'rest' || enemy.mode === 'stunned';
  return true;
}
export const phaseOf = (guardian: Enemy) => (guardian.hp > TUNING.hp.guardian * (2 / 3) ? 1 : guardian.hp > TUNING.hp.guardian / 3 ? 2 : 3);

function damage(state: GameState, enemy: Enemy, amount: number, pulse: boolean): boolean {
  enemy.struck = 0;
  if (enemy.kind === 'repeat' && !enemy.small && !pulse) { split(state, enemy); return false; }
  enemy.hp -= enemy.kind === 'insertion' && enemy.mode === 'stunned' ? amount * 3 : amount;
  if (enemy.hp > 0) {
    emit(state, 'hit');
    if (enemy.mode === 'asleep') wake(enemy);
    return false;
  }
  state.kills += 1;
  state.score += enemy.small ? 5 : TUNING.points[enemy.kind];
  emit(state, 'kill');
  return true;
}
/** A repeat that is shot falls into two halves, one to each side where there is room. */
function split(state: GameState, enemy: Enemy): void {
  enemy.hp = 0;
  const angle = toward(state.player, enemy) + Math.PI / 2;
  for (const side of [-1, 1]) {
    const half = enemyAt(state.nextId++, 'repeat', enemy, 'hunt', true);
    slide(state.map, half, Math.cos(angle) * 0.45 * side, Math.sin(angle) * 0.45 * side, 0.2);
    half.home = { ...enemy.home };
    half.ready = 0.5;
    state.enemies.push(half);
  }
  emit(state, 'split');
}

const inCross = (state: GameState, enemy: Enemy, cone: number) => {
  const distance = gap(enemy, state.player);
  const off = Math.abs(wrapAngle(toward(state.player, enemy) - state.player.angle));
  return distance <= TUNING.range && off <= cone + Math.asin(Math.min(1, radiusOf(enemy) / Math.max(distance, 1e-4))) && sees(state, enemy);
};
/** The nearest enemy in the cross, which is the one a shot would reach. */
export function aimedAt(state: GameState): Enemy | null {
  const cone = state.aimAssist ? TUNING.assistCone : TUNING.cone;
  return state.enemies.filter((enemy) => enemy.hp > 0 && inCross(state, enemy, cone)).sort((a, b) => gap(a, state.player) - gap(b, state.player))[0] ?? null;
}
function spend(state: GameState, charges: number): boolean {
  if (state.player.ammo < charges) { emit(state, 'empty'); return false; }
  if (state.run.mode !== 'practice') state.player.ammo -= charges;
  else state.player.ammo = TUNING.maxAmmo;
  state.shots += 1;
  state.loud = true;
  return true;
}

export interface FireResult { fired: boolean; hitId: number | null; killed: boolean }
export function fire(state: GameState): FireResult {
  const nothing = { fired: false, hitId: null, killed: false };
  if (state.status !== 'playing' || state.cooldown > 0) return nothing;
  state.cooldown = TUNING.cooldown;
  if (!spend(state, 1)) return nothing;
  state.flash = 0.09;
  emit(state, 'fire');
  const target = aimedAt(state);
  if (!target) return { ...nothing, fired: true };
  if (!exposed(target)) { emit(state, 'block'); return { ...nothing, fired: true }; }
  state.hits += 1;
  return { fired: true, hitId: target.id, killed: damage(state, target, 1, false) };
}
/** Three charges, and twice the force on everybody in one line. */
export function firePulse(state: GameState): boolean {
  if (state.status !== 'playing' || state.pulseCooldown > 0) return false;
  if (!spend(state, 3)) return false;
  state.pulseCooldown = TUNING.pulseCooldown;
  state.flash = 0.18;
  emit(state, 'pulse');
  let hit = false;
  for (const enemy of [...state.enemies]) {
    if (enemy.hp <= 0 || !inCross(state, enemy, 0.12)) continue;
    if (!exposed(enemy)) { emit(state, 'block'); continue; }
    hit = true;
    damage(state, enemy, 2, true);
  }
  if (hit) state.hits += 1;
  return true;
}

function hurt(state: GameState, amount: number, from: Place): void {
  if (state.run.mode === 'practice' || state.status !== 'playing') return;
  const damage = Math.round(amount * (state.run.difficulty === 'expert' ? 1.5 : 1));
  state.player.health = Math.max(0, state.player.health - damage);
  state.damageTaken += damage;
  state.hurtFrom = toward(state.player, from);
  state.knock = 0.4;
  emit(state, 'hurt');
}

/** Steps from every square to the player, walking. -1 where there is no way. */
function navigate(state: GameState): number[][] {
  const x = Math.floor(state.player.x), y = Math.floor(state.player.y), cell = y * state.cols + x;
  if (state.navigation && state.navigation.cell === cell && state.navigation.until > state.time) return state.navigation.distance;
  const distance = state.map.map((row) => row.map(() => -1));
  const queue: [number, number][] = [[x, y]];
  distance[y][x] = 0;
  for (const [cx, cy] of queue)
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const nx = cx + dx, ny = cy + dy;
      if (!walkable(state.map[ny]?.[nx] ?? 1) || distance[ny][nx] >= 0) continue;
      distance[ny][nx] = distance[cy][cx] + 1;
      queue.push([nx, ny]);
    }
  state.navigation = { cell, until: state.time + 0.5, distance };
  return distance;
}

const wake = (enemy: Enemy) => { enemy.mode = 'hunt'; enemy.t = 0; };
const turnTo = (enemy: Enemy, mode: Mode) => { enemy.mode = mode; enemy.t = 0; };

/** Close enough to bite, with nothing in between. */
export function bites(state: GameState, enemy: Enemy): boolean {
  return gap(enemy, state.player) <= TUNING.biteRange && sees(state, enemy);
}

/** Walks an enemy one step nearer, straight if it can and round the corners if not. */
function chase(state: GameState, enemy: Enemy, dt: number, speed: number): void {
  const { player, map } = state, distance = gap(enemy, player);
  if (distance < 0.7) return;
  if (wayIsFree(state, enemy, 0)) {
    enemy.heading = toward(enemy, player);
    // A substitution weaves on its way in, so it is not a target standing still.
    if (enemy.kind === 'substitution' && distance > 2) enemy.heading += Math.sin(state.time * 4 + enemy.id * 2) * 0.6;
  } else {
    const steps = navigate(state), cx = Math.floor(enemy.x), cy = Math.floor(enemy.y);
    let best = steps[cy]?.[cx] ?? -1, to: Place | null = null;
    if (best < 0) return;
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const value = steps[cy + dy]?.[cx + dx] ?? -1;
      if (value >= 0 && value < best) { best = value; to = { x: cx + dx + 0.5, y: cy + dy + 0.5 }; }
    }
    if (!to) return;
    enemy.heading = toward(enemy, to);
  }
  slide(map, enemy, Math.cos(enemy.heading) * speed * dt, Math.sin(enemy.heading) * speed * dt, radiusOf(enemy));
}

/** Runs along the lane it chose until something stops it. */
function charge(state: GameState, enemy: Enemy, dt: number, speed: number): void {
  const r = radiusOf(enemy), x = enemy.x + Math.cos(enemy.heading) * speed * dt, y = enemy.y + Math.sin(enemy.heading) * speed * dt;
  if (gap(enemy, state.player) < r + 0.36) {
    hurt(state, TUNING.damage[enemy.kind], enemy);
    return turnTo(enemy, 'rest');
  }
  if (!collides(state.map, x, y, r)) { enemy.x = x; enemy.y = y; return; }
  for (const cx of [Math.floor(x - r), Math.floor(x + r)]) for (const cy of [Math.floor(y - r), Math.floor(y + r)])
    if (state.map[cy]?.[cx] === CRACKED) breakWall(state, cx, cy);
  emit(state, 'stun');
  turnTo(enemy, 'stunned');
}
/** A cracked wall falls as a whole. */
function breakWall(state: GameState, x: number, y: number): void {
  if (state.map[y]?.[x] !== CRACKED) return;
  state.map[y][x] = FLOOR;
  state.marks.push({ x: x + 0.5, y: y + 0.5, kind: 'crack', small: false, t: 0 });
  state.navigation = undefined;
  emit(state, 'crack');
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) breakWall(state, x + dx, y + dy);
}
function shoot(state: GameState, enemy: Enemy, spread: number[]): void {
  for (const off of spread) {
    const angle = toward(enemy, state.player) + off;
    if (state.shells.length < 24)
      state.shells.push({ id: state.nextId++, x: enemy.x, y: enemy.y, vx: Math.cos(angle) * TUNING.shellSpeed, vy: Math.sin(angle) * TUNING.shellSpeed, life: 6 });
  }
  emit(state, 'shell');
}

function stepEnemy(state: GameState, enemy: Enemy, dt: number, quick: number): void {
  enemy.t += dt;
  enemy.struck += dt;
  enemy.ready = Math.max(0, enemy.ready - dt);
  const distance = gap(enemy, state.player);
  const windup = TUNING.windup[enemy.kind] * (state.run.difficulty === 'expert' ? 0.8 : 1);
  if (enemy.mode === 'asleep') {
    const heard = state.loud && (navigate(state)[Math.floor(enemy.y)][Math.floor(enemy.x)] + 1 || 99) <= TUNING.hearing + 1;
    if (heard || (distance < (state.dark ? 4 + 7 * state.light : TUNING.sight) && sees(state, enemy))) wake(enemy);
    return;
  }
  const warn = () => { turnTo(enemy, 'windup'); enemy.heading = toward(enemy, state.player); emit(state, 'warn'); };
  switch (enemy.kind) {
    case 'substitution':
    case 'repeat':
      if (enemy.mode === 'windup') {
        if (enemy.t < windup) return;
        if (bites(state, enemy)) hurt(state, TUNING.damage[enemy.kind] * (enemy.small ? 0.5 : 1), enemy);
        enemy.ready = 0.8;
        return turnTo(enemy, 'hunt');
      }
      if (enemy.ready <= 0 && distance < TUNING.biteRange - 0.05 && sees(state, enemy)) return warn();
      return chase(state, enemy, dt, (enemy.small ? 2.3 : TUNING.speed[enemy.kind]) * quick);
    case 'insertion':
      if (enemy.mode === 'windup') { if (enemy.t >= windup) turnTo(enemy, 'act'); return; }
      if (enemy.mode === 'act') { if (enemy.t > 2.5) turnTo(enemy, 'rest'); else charge(state, enemy, dt, 7); return; }
      if (enemy.mode === 'stunned' || enemy.mode === 'rest') {
        if (enemy.t > (enemy.mode === 'rest' ? 1.1 : 1.8)) { enemy.ready = 0.6; turnTo(enemy, 'hunt'); }
        return;
      }
      if (enemy.ready <= 0 && distance < 10 && wayIsFree(state, enemy, 0.04)) return warn();
      return chase(state, enemy, dt, TUNING.speed.insertion * quick);
    case 'deletion': {
      const looks = distance < 14 && sees(state, enemy);
      if (looks) enemy.heading = toward(enemy, state.player);
      if (distance < 1.9 && looks) { if (enemy.mode !== 'panic') turnTo(enemy, 'panic'); return; }
      if (enemy.mode === 'panic') return turnTo(enemy, 'hunt');
      if (enemy.mode === 'windup') {
        if (enemy.t < windup) return;
        if (looks) shoot(state, enemy, [0]);
        return turnTo(enemy, 'rest');
      }
      if (enemy.mode === 'rest') { if (enemy.t > 0.8) turnTo(enemy, 'hunt'); return; }
      if (looks && enemy.t > 1.1) warn();
      return;
    }
    case 'guardian': {
      const phase = phaseOf(enemy);
      if (enemy.mode === 'windup') {
        if (enemy.t < windup) return;
        if (phase === 2) return turnTo(enemy, 'act');
        if (phase === 3 && state.enemies.length < 4) for (const side of [-1, 1]) {
          const helper = enemyAt(state.nextId++, 'repeat', enemy, 'hunt');
          slide(state.map, helper, Math.cos(enemy.heading + side * 1.4) * 0.9, Math.sin(enemy.heading + side * 1.4) * 0.9, 0.3);
          state.enemies.push(helper);
        }
        shoot(state, enemy, phase === 1 ? [-0.22, 0, 0.22] : [-0.5, -0.25, 0, 0.25, 0.5]);
        return turnTo(enemy, 'rest');
      }
      if (enemy.mode === 'act') { if (enemy.t > 3) turnTo(enemy, 'rest'); else charge(state, enemy, dt, 7.5); return; }
      if (enemy.mode === 'rest' || enemy.mode === 'stunned') { if (enemy.t > (enemy.mode === 'stunned' ? 2.4 : 2)) turnTo(enemy, 'hunt'); return; }
      if (enemy.t > 1.4 && sees(state, enemy)) return warn();
      return chase(state, enemy, dt, TUNING.speed.guardian * quick);
    }
  }
}

/** Nobody stands inside anybody else. */
function apart(state: GameState): void {
  const { enemies, map } = state;
  for (let i = 0; i < enemies.length; i++) for (let j = i + 1; j < enemies.length; j++) {
    const a = enemies[i], b = enemies[j], distance = gap(a, b), least = radiusOf(a) + radiusOf(b);
    if (distance < 0.01 || distance >= least || a.mode === 'act' || b.mode === 'act') continue;
    const push = Math.min(0.04, (least - distance) / 2);
    slide(map, b, ((b.x - a.x) / distance) * push, ((b.y - a.y) / distance) * push, radiusOf(b));
  }
}

/** Whether a cracked wall can still be reached from here, so an insertion is still needed. */
function needsBreaker(state: GameState, home: Place): boolean {
  const seen = new Set<number>(), queue: [number, number][] = [[Math.floor(home.x), Math.floor(home.y)]];
  let cracked = false;
  for (const [x, y] of queue) {
    const cell = state.map[y]?.[x] ?? 1;
    cracked ||= cell === CRACKED;
    if (!walkable(cell) || seen.has(y * state.cols + x)) continue;
    seen.add(y * state.cols + x);
    queue.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  const here = (at: Place) => seen.has(Math.floor(at.y) * state.cols + Math.floor(at.x));
  return cracked && !state.enemies.some((enemy) => enemy.kind === 'insertion' && enemy.hp > 0 && here(enemy)) && !state.returning.some(here);
}
function bury(state: GameState): void {
  const fallen = state.enemies.filter((enemy) => enemy.hp <= 0);
  if (!fallen.length) return;
  state.enemies = state.enemies.filter((enemy) => enemy.hp > 0);
  for (const enemy of fallen) {
    state.marks.push({ x: enemy.x, y: enemy.y, kind: enemy.kind, small: enemy.small, t: 0 });
    if (enemy.kind === 'insertion' && needsBreaker(state, enemy.home)) state.returning.push({ ...enemy.home, wait: TUNING.comesBack });
  }
}
function comeBack(state: GameState, dt: number): void {
  for (const one of state.returning) one.wait -= dt;
  state.returning = state.returning.filter((one) => {
    if (one.wait > 0 || gap(one, state.player) < 1.2) return true;
    state.enemies.push(enemyAt(state.nextId++, 'insertion', one, 'rest'));
    return false;
  });
}

function stepShells(state: GameState, dt: number): void {
  for (const shell of state.shells) {
    shell.x += shell.vx * dt;
    shell.y += shell.vy * dt;
    shell.life -= dt;
    if (solid(state.map[Math.floor(shell.y)]?.[Math.floor(shell.x)] ?? 1)) shell.life = 0;
    else if (gap(shell, state.player) < 0.3) { shell.life = 0; hurt(state, TUNING.damage.deletion, { x: shell.x - shell.vx, y: shell.y - shell.vy }); }
  }
  state.shells = state.shells.filter((shell) => shell.life > 0);
}

function takeSupplies(state: GameState, dt: number): void {
  const { player } = state;
  for (const supply of state.supplies) {
    if (supply.back > 0) { supply.back = Math.max(0, supply.back - dt); continue; }
    const full = supply.kind === 'charge' ? player.ammo >= TUNING.maxAmmo : player.health >= TUNING.maxHealth;
    if (full || gap(supply, player) > 0.6) continue;
    if (supply.kind === 'charge') player.ammo = Math.min(TUNING.maxAmmo, player.ammo + TUNING.chargesPerSupply);
    else player.health = Math.min(TUNING.maxHealth, player.health + TUNING.healthPerSupply);
    supply.back = TUNING.supplyBack;
    state.score += 5;
    emit(state, 'pickup');
  }
}

function stepBuilding(state: GameState, dt: number): void {
  const { player, consoles } = state;
  for (const one of consoles) if (!one.on && gap(one, player) < 0.8) {
    one.on = true;
    state.score += 50;
    emit(state, 'relay');
  }
  const on = consoles.filter((one) => one.on).length;
  for (const gate of state.gates) {
    if (gate.open >= 1) continue;
    const packet = consoles[gate.by]?.base;
    const free = gate.by === 3 ? on === consoles.length
      : consoles[gate.by].on && (!packet || gap({ x: gate.x + 0.5, y: gate.y + 0.5 }, player) < 1.7 || gate.open > 0);
    if (!free) continue;
    if (!gate.open) emit(state, 'gate');
    gate.open = Math.min(1, gate.open + dt / 0.6);
    if (gate.open < 1) continue;
    state.map[gate.y][gate.x] = FLOOR;
    state.navigation = undefined;
  }
  if (state.dark) state.light = Math.min(0.15 + (0.85 * on) / consoles.length, state.light + dt * 0.5);
  if (state.run.mode !== 'classic')
    state.exitOpen = on === consoles.length && !state.enemies.some((enemy) => enemy.kind === 'guardian') && state.gates.every((gate) => gate.open >= 1);
}

/** Four kinds, one more with each of the first waves, on free squares far from the player. */
function stepWaves(state: GameState, dt: number): void {
  if (state.enemies.length) return;
  if (state.nextWave <= 0) { state.nextWave = TUNING.betweenWaves; state.score += 25 * state.wave; }
  state.nextWave -= dt;
  if (state.nextWave > 0) return;
  state.wave += 1;
  const kinds: EnemyKind[] = ['substitution', 'insertion', 'deletion', 'repeat'];
  const spots = state.map.flatMap((row, y) => row.flatMap((cell, x) => (walkable(cell) && Math.hypot(x + 0.5 - state.player.x, y + 0.5 - state.player.y) > 6.5 ? [{ x: x + 0.5, y: y + 0.5 }] : [])));
  for (let i = 0; i < Math.min(2 + state.wave, 12); i++) {
    const [at] = spots.splice(Math.floor(random(state) * spots.length), 1);
    state.enemies.push(enemyAt(state.nextId++, kinds[i % Math.min(state.wave, 4)], at, 'hunt'));
  }
  emit(state, 'wave');
}

/** Moves everything on by `dt` seconds. Does nothing unless the run is on. */
export function step(state: GameState, dt: number, input: StepInput): GameState {
  if (state.status !== 'playing') return state;
  state.events = [];
  state.time += dt;
  for (const timer of ['cooldown', 'pulseCooldown', 'flash', 'knock'] as const) state[timer] = Math.max(0, state[timer] - dt);
  for (const mark of state.marks) mark.t += dt;
  state.marks = state.marks.filter((mark) => mark.t < 0.6);

  if (input.turn) turnBy(state, input.turn * TUNING.turnSpeed * dt);
  const { player } = state, push = Math.max(1, Math.hypot(input.forward, input.strafe));
  const ahead = (input.forward / push) * TUNING.moveSpeed * dt, across = (input.strafe / push) * TUNING.strafeSpeed * dt;
  const cos = Math.cos(player.angle), sin = Math.sin(player.angle);
  slide(state.map, player, cos * ahead - sin * across, sin * ahead + cos * across, TUNING.playerRadius);
  if (input.fire) fire(state);
  if (input.pulse) firePulse(state);

  const quick = (state.run.difficulty === 'expert' ? 1.2 : 1) * (state.run.mode === 'classic' ? Math.min(1.4, 1 + 0.04 * Math.max(0, state.wave - 1)) : 1);
  for (const enemy of [...state.enemies]) if (enemy.hp > 0) stepEnemy(state, enemy, dt, quick);
  state.loud = false;
  bury(state);
  comeBack(state, dt);
  apart(state);
  stepShells(state, dt);
  takeSupplies(state, dt);
  stepBuilding(state, dt);
  if (state.run.mode === 'classic') stepWaves(state, dt);

  if (state.player.health <= 0) { state.status = 'over'; emit(state, 'over'); }
  else if (state.exit && state.exitOpen && gap(state.exit, player) < 0.7) {
    state.status = 'won';
    state.score += 100 + 2 * Math.max(0, Math.round(CAMPAIGNS['proofreader-classic'][state.run.stage - 1].par - state.time));
    emit(state, 'won');
  }
  return state;
}

/** What to do next, and where. */
export function objective(state: GameState): { text: string; at: Place | null } {
  if (state.run.mode === 'classic') return { text: state.wave ? `Wave ${state.wave}` : 'Get ready', at: null };
  const left = state.consoles.filter((one) => !one.on), on = state.consoles.length - left.length;
  if (left.length) {
    const steps = navigate(state), away = (one: Place) => steps[Math.floor(one.y)][Math.floor(one.x)];
    const near = left.filter((one) => away(one) >= 0).sort((a, b) => away(a) - away(b))[0];
    const count = `${on} of ${state.consoles.length}`;
    const cracks = near ? [] : state.map.flatMap((row, y) => row.flatMap((cell, x) => (cell === CRACKED ? [{ x: x + 0.5, y: y + 0.5 }] : [])));
    if (cracks.length) {
      const beside = (one: Place) => Math.min(...[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => away({ x: one.x + dx, y: one.y + dy })).filter((n) => n >= 0));
      return { text: 'Let an insertion break the cracked wall', at: cracks.sort((a, b) => beside(a) - beside(b))[0] };
    }
    if (left[0].base) {
      const held = [...state.consoles].reverse().find((one) => one.on);
      return near ? { text: `Packets · ${count}`, at: near } : { text: `${held!.base} opens the door marked ${PAIR[held!.base!]}`, at: gateOf(state, on - 1) };
    }
    return { text: `Consoles · ${count}`, at: near ?? left[0] };
  }
  const guardian = state.enemies.find((enemy) => enemy.kind === 'guardian');
  if (guardian) return { text: 'Bring down the guardian', at: guardian };
  const door = state.gates.find((gate) => gate.open < 1 && !gate.bridge && state.consoles[gate.by]?.base);
  if (door) return { text: `${state.consoles[door.by].base} opens the door marked ${PAIR[state.consoles[door.by].base!]}`, at: gateOf(state, door.by) };
  return { text: 'The way out is open', at: state.exit };
}
function gateOf(state: GameState, by: number): Place | null {
  const gate = state.gates.find((one) => one.by === by);
  return gate ? { x: gate.x + 0.5, y: gate.y + 0.5 } : null;
}

export function proofResult(state: GameState): RunResult {
  const accuracy = state.shots ? state.hits / state.shots : 0, won = state.status === 'won';
  return {
    score: state.score,
    seconds: state.time,
    won,
    medals: [won, won && accuracy >= 0.7, won && state.damageTaken < 50],
    detail: `${state.kills} cleared · ${Math.round(accuracy * 100)}% of shots hit · ${Math.round(state.damageTaken)} health lost`,
  };
}
