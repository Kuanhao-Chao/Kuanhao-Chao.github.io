/** Proofreader, rules version 4: deterministic, serializable 3D gameplay. No DOM, GPU, clocks, or audio. */
import type { RunOptions, RunResult, RunStatus } from './arcade';
import { createLevel, type EnemyKind, type EnemyStart, type ObjectiveDefinition, type ProofLevel } from './proofreaderLevels';
import {
  add,
  compileWorld,
  direction,
  distance,
  findWorldPath,
  rayBox,
  rayDistance,
  resolveBody,
  moveBody,
  scale,
  subtract,
  unit,
  v3,
  visible,
  type DynamicBox,
  type Vec3,
} from './proofreaderWorld';
export { createLevel } from './proofreaderLevels';
export { compileWorld, direction, distance, findWorldPath, v3 } from './proofreaderWorld';
export type { Vec3, ProofLevel, EnemyKind };

export type WeaponId = 'carbine' | 'scatter' | 'pulse';
export const WEAPONS = {
  carbine: {
    name: 'Precision carbine',
    capacity: 24,
    reserve: 120,
    damage: 18,
    pellets: 1,
    cooldown: 0.16,
    reload: 1.2,
    range: 46,
    spread: 0.004,
  },
  scatter: {
    name: 'Scatter emitter',
    capacity: 6,
    reserve: 30,
    damage: 9,
    pellets: 7,
    cooldown: 0.8,
    reload: 1.6,
    range: 15,
    spread: 0.075,
  },
  pulse: {
    name: 'Pulse caster',
    capacity: 3,
    reserve: 15,
    damage: 75,
    pellets: 1,
    cooldown: 1.1,
    reload: 1.8,
    range: 40,
    spread: 0,
  },
} as const;
export const WEAPON_IDS: WeaponId[] = ['carbine', 'scatter', 'pulse'];
export const TUNING = {
  playerRadius: 0.3,
  playerHeight: 1.75,
  eyeHeight: 1.58,
  moveSpeed: 4.5,
  sprintSpeed: 6.5,
  gravity: 22,
  jumpSpeed: 7,
  turnSpeed: 2.1,
  maxHealth: 100,
  maxEnemies: 16,
  maxProjectiles: 48,
  maxEffects: 48,
  maxPickups: 24,
} as const;
export interface Player {
  position: Vec3;
  previous: Vec3;
  velocity: Vec3;
  yaw: number;
  pitch: number;
  health: number;
  grounded: boolean;
  coyote: number;
  jumpBuffer: number;
  jumpHeld: boolean;
  /** Thrown by a pad: the flight keeps its own course until the feet touch down. */
  thrown: boolean;
  /** The last place with floor all round it, for anyone who falls out of the building. */
  safe: Vec3;
  weapon: WeaponId;
  magazines: Record<WeaponId, number>;
  reserves: Record<WeaponId, number>;
  reloading: number;
  cooldown: number;
}
export interface Enemy {
  id: number;
  kind: EnemyKind;
  position: Vec3;
  previous: Vec3;
  velocity: Vec3;
  hp: number;
  maxHp: number;
  alive: boolean;
  yaw: number;
  attackIn: number;
  windup: number;
  attacking: boolean;
  /** Where a flyer's beam is locked. Null while it is still following the player. */
  aim: Vec3 | null;
  /** A charger's lane, fixed when the warning starts. */
  charge: Vec3 | null;
  chargeFor: number;
  stunFor: number;
  /** Which way a scout is stepping, and which attack of its round the guardian is on. */
  side: 1 | -1;
  beat: number;
  hurtFor: number;
  path: Vec3[];
  pathIn: number;
  phase: number;
}
export interface ProofProjectile {
  id: number;
  position: Vec3;
  previous: Vec3;
  velocity: Vec3;
  life: number;
  hostile: boolean;
  damage: number;
  radius: number;
  shot: number;
}
/** A shell in the air. The ring on the floor is where it will land. */
export interface Blast {
  id: number;
  from: Vec3;
  position: Vec3;
  radius: number;
  fuse: number;
  life: number;
}
/** A ring that runs outward along the floor from the guardian. */
export interface Wave {
  id: number;
  center: Vec3;
  age: number;
  hit: boolean;
}
export interface ProofEffect {
  id: number;
  kind: 'tracer' | 'impact' | 'blast' | 'hit' | 'pickup';
  position: Vec3;
  end: Vec3;
  life: number;
  duration: number;
  hostile: boolean;
}
export interface ProofPickup {
  id: number;
  position: Vec3;
  kind: 'ammo' | 'health';
  taken: boolean;
}
export interface StepInput {
  forward: number;
  strafe: number;
  turn: number;
  fire: boolean;
  look?: number;
  jump?: boolean;
  sprint?: boolean;
  reload?: boolean;
  interact?: boolean;
  weapon?: WeaponId;
}
export const IDLE_INPUT: StepInput = { forward: 0, strafe: 0, turn: 0, fire: false };
interface MissionState {
  triggered: number[];
  objectives: number[];
  checkpoints: number[];
  crates: { id: number; hp: number }[];
  /** The console being worked, how many seconds of it are done, and how many waves it has brought. */
  working: number;
  work: number;
  workWaves: number;
  exitOpen: boolean;
  objectiveTimes: Record<number, number>;
}
export interface GameState {
  status: RunStatus;
  run: RunOptions;
  level: ProofLevel;
  seed: number;
  rngState: number;
  time: number;
  runTime: number;
  player: Player;
  enemies: Enemy[];
  projectiles: ProofProjectile[];
  blasts: Blast[];
  waves: Wave[];
  pickups: ProofPickup[];
  effects: ProofEffect[];
  mission: MissionState;
  score: number;
  kills: number;
  shots: number;
  hits: number;
  damageTaken: number;
  wave: number;
  aimAssist: boolean;
  events: string[];
  lastEvent: string;
  nextId: number;
  muzzleFor: number;
  hitFor: number;
  killFor: number;
  damageFor: number;
  retries: number;
  checkpoint: { label: string; data: Snapshot } | null;
  notice: string;
  intermission: number;
  lastDamageYaw: number;
  context: string;
  interactHeld: boolean;
}
type Snapshot = Omit<GameState, 'level' | 'checkpoint' | 'runTime' | 'retries'>;

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function random(s: GameState) {
  s.rngState = (s.rngState + 0x6d2b79f5) | 0;
  let t = Math.imul(s.rngState ^ (s.rngState >>> 15), 1 | s.rngState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const normalizeAngle = (a: number) =>
  ((((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
export const eye = (s: GameState) => add(s.player.position, v3(0, TUNING.eyeHeight, 0));
export const enemyCenter = (e: Enemy) =>
  add(e.position, v3(0, e.kind === 'guardian' ? 1.7 : e.kind === 'flyer' ? 0.35 : 0.8, 0));
const radius = (e: Enemy) =>
  e.kind === 'guardian' ? 1.3 : e.kind === 'charger' ? 0.6 : e.kind === 'flyer' ? 0.55 : 0.45;
const maxHp: Record<EnemyKind, number> = { scout: 54, charger: 126, sentry: 180, flyer: 54, guardian: 900 };
/** How fast each turns to face the player, in radians a second. A sentry is slow enough to run round. */
const turnRate: Record<EnemyKind, number> = { scout: 7, charger: 6, sentry: 0.6, flyer: 7, guardian: 2.5 };
export const WAVE = { speed: 7, height: 0.5, reach: 26 } as const;
export const waveRadius = (w: Pick<Wave, 'age'>) => 1.5 + w.age * WAVE.speed;
/** How full the ring on the floor is: 0 when the shell leaves, 1 when it lands. */
export const blastRing = (b: Pick<Blast, 'fuse' | 'life'>) => 1 - Math.max(0, b.fuse) / b.life;
function emit(s: GameState, event: string) {
  s.lastEvent = event;
  if (s.events.length < 32) s.events.push(event);
}
function effect(
  s: GameState,
  kind: ProofEffect['kind'],
  position: Vec3,
  end = position,
  hostile = false
) {
  const duration = kind === 'blast' ? 0.5 : kind === 'tracer' ? (hostile ? 0.28 : 0.085) : 0.25;
  if (s.effects.length >= TUNING.maxEffects) s.effects.shift();
  s.effects.push({
    id: s.nextId++,
    kind,
    position: { ...position },
    end: { ...end },
    duration,
    life: duration,
    hostile,
  });
}
export function createGame(seed = 1, options?: Partial<RunOptions>, level?: ProofLevel): GameState {
  const run: RunOptions = {
    mode: 'campaign',
    stage: 1,
    difficulty: 'standard',
    seed: seed >>> 0,
    ...options,
  };
  const world = level ?? createLevel(run.mode === 'classic' ? (seed % 6) + 1 : run.stage);
  const position = { ...world.spawn };
  const magazines = {
    carbine: WEAPONS.carbine.capacity,
    scatter: WEAPONS.scatter.capacity,
    pulse: WEAPONS.pulse.capacity,
  };
  const reserves = {
    carbine: WEAPONS.carbine.reserve,
    scatter: WEAPONS.scatter.reserve,
    pulse: WEAPONS.pulse.reserve,
  };
  compileWorld(world);
  return {
    status: 'ready',
    run,
    level: world,
    seed: run.seed,
    rngState: run.seed | 0,
    time: 0,
    runTime: 0,
    player: {
      position,
      previous: { ...position },
      velocity: v3(),
      yaw: 0,
      pitch: 0,
      health: 100,
      grounded: false,
      coyote: 0,
      jumpBuffer: 0,
      jumpHeld: false,
      thrown: false,
      safe: { ...position },
      weapon: 'carbine',
      magazines,
      reserves,
      reloading: 0,
      cooldown: 0,
    },
    enemies: [],
    projectiles: [],
    blasts: [],
    waves: [],
    pickups: [],
    effects: [],
    mission: {
      triggered: [],
      // Endless has no consoles to work, so every bridge is out and every pad is awake.
      objectives: run.mode === 'classic' ? world.objectives.map((o) => o.id) : [],
      checkpoints: [],
      crates: world.crates.map((_, i) => ({ id: i, hp: 36 })),
      working: 0,
      work: 0,
      workWaves: 0,
      exitOpen: false,
      objectiveTimes: {},
    },
    score: 0,
    kills: 0,
    shots: 0,
    hits: 0,
    damageTaken: 0,
    wave: 0,
    aimAssist: false,
    events: [],
    lastEvent: 'none',
    nextId: 1,
    muzzleFor: 0,
    hitFor: 0,
    killFor: 0,
    damageFor: 0,
    retries: 0,
    checkpoint: null,
    notice: world.trick,
    intermission: 0,
    lastDamageYaw: 0,
    context: '',
    interactHeld: false,
  };
}
export function start(s: GameState) {
  if (s.status !== 'ready' && s.status !== 'paused') return;
  const fresh = s.status === 'ready';
  s.status = 'playing';
  if (fresh) {
    saveCheckpoint(s, 'Mission entry');
    if (s.run.mode === 'classic') spawnWave(s);
  }
}
export function pause(s: GameState) {
  if (s.status === 'playing') s.status = 'paused';
}
export function turnBy(s: GameState, yaw: number, pitch = 0) {
  if (s.status !== 'playing') return;
  if (Number.isFinite(yaw))
    s.player.yaw = normalizeAngle(s.player.yaw + Math.max(-Math.PI, Math.min(Math.PI, yaw)));
  if (Number.isFinite(pitch))
    s.player.pitch = Math.max(-1.38, Math.min(1.38, s.player.pitch + pitch));
}
export function setAimAssist(s: GameState, on: boolean) {
  s.aimAssist = Boolean(on);
}
/** How far a moving part has gone from its first place (0) to its second (1). */
export function moverPlace(s: GameState, index: number): number {
  const m = s.level.movers[index];
  const ease = (t: number) => {
    const u = Math.max(0, Math.min(1, t));
    return u * u * (3 - 2 * u);
  };
  if (m.cycle) {
    const { up, down, offset } = m.cycle;
    const t = (s.time + offset) % (up + down + 2 * m.travel);
    return t < up + m.travel ? ease((t - up) / m.travel) : 1 - ease((t - up - m.travel - down) / m.travel);
  }
  if (m.relay === undefined || !s.mission.objectives.includes(m.relay)) return 0;
  const since = s.mission.objectiveTimes[m.relay];
  return since === undefined ? 1 : ease((s.time - since) / m.travel);
}
export function dynamicBoxes(s: GameState): DynamicBox[] {
  const boxes: DynamicBox[] = [];
  s.level.movers.forEach((m, i) => {
    const place = moverPlace(s, i);
    if (place >= 1 && (m.gone || m.cycle)) return;
    boxes.push({ id: -i - 1, position: add(scale(m.at[0], 1 - place), scale(m.at[1], place)), size: m.size, rotation: m.rotation });
  });
  for (const c of s.mission.crates)
    if (c.hp > 0) boxes.push({ id: c.id, position: add(s.level.crates[c.id], v3(0, 0.55, 0)), size: v3(1.1, 1.1, 1.1) });
  return boxes;
}
/** How near you can stand to the middle of a console, in metres. */
const STAND_OFF = 0.95;
const bridgeOut = (s: GameState) => (i: number) => moverPlace(s, i) >= 1;
export const shortcutOpen = (s: GameState, i: number) => {
  const relay = s.level.shortcuts[i].relay;
  return relay === undefined || s.mission.objectives.includes(relay);
};
export function pathTo(s: GameState, to: Vec3, from = s.player.position): Vec3[] {
  return findWorldPath(compileWorld(s.level), from, to, dynamicBoxes(s), {
    bridge: bridgeOut(s),
    shortcut: (i) => shortcutOpen(s, i),
  });
}
/** Whether there is floor under a point, within a short step down. */
export function floorAt(s: GameState, p: Vec3, boxes = dynamicBoxes(s)): boolean {
  return rayDistance(compileWorld(s.level), add(p, v3(0, 0.6, 0)), v3(0, -1, 0), 1.5, boxes) < 1.5;
}
export function hasLineOfSight(s: GameState, a: Vec3, b: Vec3) {
  return visible(compileWorld(s.level), a, b, dynamicBoxes(s));
}
export function switchWeapon(s: GameState, id: WeaponId) {
  if (s.status !== 'playing' || !WEAPON_IDS.includes(id) || s.player.weapon === id) return;
  s.player.weapon = id;
  s.player.reloading = 0;
  s.player.cooldown = Math.max(s.player.cooldown, 0.18);
  emit(s, 'switch');
}
export function reload(s: GameState) {
  const p = s.player,
    w = WEAPONS[p.weapon];
  if (
    s.status !== 'playing' ||
    p.reloading > 0 ||
    p.magazines[p.weapon] >= w.capacity ||
    p.reserves[p.weapon] <= 0
  )
    return false;
  p.reloading = w.reload;
  emit(s, 'reload');
  return true;
}
function refill(s: GameState) {
  for (const id of WEAPON_IDS) {
    s.player.magazines[id] = WEAPONS[id].capacity;
    s.player.reserves[id] = WEAPONS[id].reserve;
  }
}
function sphereRay(origin: Vec3, dir: Vec3, center: Vec3, r: number): number {
  const delta = subtract(center, origin),
    along = delta.x * dir.x + delta.y * dir.y + delta.z * dir.z;
  const d2 = delta.x ** 2 + delta.y ** 2 + delta.z ** 2 - along ** 2;
  if (d2 > r * r || along < 0) return Infinity;
  return Math.max(0, along - Math.sqrt(Math.max(0, r * r - d2)));
}
/** Whether a sentry's plate is between it and a shot that comes from `from`. */
export function plateFaces(e: Enemy, from: Vec3): boolean {
  if (e.kind !== 'sentry' || e.attacking) return false;
  const toward = unit(v3(from.x - e.position.x, 0, from.z - e.position.z)),
    facing = direction(e.yaw);
  return toward.x * facing.x + toward.z * facing.z > 0.5;
}
function hurtEnemy(s: GameState, e: Enemy, damage: number, from = s.player.position) {
  if (!e.alive) return false;
  if (e.kind === 'guardian' && !s.mission.objectives.includes(e.phase + 1)) {
    emit(s, 'block');
    return false;
  }
  if (plateFaces(e, from)) {
    damage *= 0.25;
    emit(s, 'block');
  }
  if (e.kind === 'charger' && e.stunFor > 0) damage *= 2;
  e.hp -= damage;
  e.hurtFor = 0.16;
  s.hitFor = 0.13;
  emit(s, 'hit');
  if (e.hp > 0) return true;
  if (e.kind === 'guardian' && e.phase < 2) {
    e.phase++;
    e.hp = e.maxHp;
    e.attacking = false;
    e.windup = 0;
    e.attackIn = 2;
    e.beat = 0;
    s.score += 100;
    s.notice = e.phase === 1 ? 'A new shield is up. Watch the floor: it sends waves now.' : 'The last shield is up, and it calls for help.';
    emit(s, 'wave');
  } else {
    e.alive = false;
    s.killFor = 0.4;
    s.kills++;
    s.score += e.kind === 'guardian' ? 500 : e.kind === 'scout' ? 30 : 50;
    emit(s, 'kill');
    effect(s, 'blast', enemyCenter(e));
    if (s.pickups.length < TUNING.maxPickups && e.kind !== 'flyer' && e.kind !== 'guardian')
      s.pickups.push({
        id: s.nextId++,
        position: { ...e.position },
        kind: random(s) < 0.3 ? 'health' : 'ammo',
        taken: false,
      });
  }
  return true;
}
function damageCrate(s: GameState, id: number, damage: number) {
  const crate = s.mission.crates.find((c) => c.id === id);
  if (!crate || crate.hp <= 0) return;
  crate.hp -= damage;
  if (crate.hp <= 0) {
    if (s.pickups.length < TUNING.maxPickups)
      s.pickups.push({
        id: s.nextId++,
        position: { ...s.level.crates[id] },
        kind: 'ammo',
        taken: false,
      });
    effect(s, 'blast', add(s.level.crates[id], v3(0, 0.5, 0)));
    emit(s, 'pickup');
  }
}
export function fire(s: GameState): boolean {
  const p = s.player,
    w = WEAPONS[p.weapon];
  if (s.status !== 'playing' || p.cooldown > 0 || p.reloading > 0) return false;
  if (p.magazines[p.weapon] <= 0) {
    if (!reload(s)) {
      p.cooldown = 0.25;
      emit(s, 'empty');
    }
    return false;
  }
  if (s.run.mode !== 'practice') p.magazines[p.weapon]--;
  p.cooldown = w.cooldown;
  s.muzzleFor = 0.08;
  s.shots++;
  emit(s, p.weapon === 'pulse' ? 'pulse' : p.weapon === 'scatter' ? 'scatter' : 'fire');
  const origin = eye(s),
    world = compileWorld(s.level),
    boxes = dynamicBoxes(s);
  let central = direction(p.yaw, p.pitch);
  if (s.aimAssist) {
    const targets = s.enemies
      .filter(
        (e) =>
          e.alive &&
          distance(origin, enemyCenter(e)) < w.range &&
          hasLineOfSight(s, origin, enemyCenter(e))
      )
      .map((e) => ({ e, d: unit(subtract(enemyCenter(e), origin)) }))
      .filter(({ d }) => d.x * central.x + d.y * central.y + d.z * central.z > Math.cos(0.075))
      .sort((a, b) => distance(origin, enemyCenter(a.e)) - distance(origin, enemyCenter(b.e)));
    if (targets[0]) central = targets[0].d;
  }
  if (p.weapon === 'pulse') {
    if (s.projectiles.length < TUNING.maxProjectiles)
      s.projectiles.push({
        id: s.nextId++,
        position: { ...origin },
        previous: { ...origin },
        velocity: scale(central, 19),
        life: 2.5,
        hostile: false,
        damage: w.damage,
        radius: 0.16,
        shot: s.shots,
      });
    return true;
  }
  let connected = false;
  for (let i = 0; i < w.pellets; i++) {
    const dir =
      w.pellets === 1
        ? central
        : unit(
            add(
              central,
              v3(
                (random(s) - 0.5) * w.spread * 2,
                (random(s) - 0.5) * w.spread * 2,
                (random(s) - 0.5) * w.spread * 2
              )
            )
          );
    let limit = rayDistance(world, origin, dir, w.range, boxes),
      target: Enemy | null = null,
      crateId: number | null = null;
    for (const box of boxes)
      if (box.id >= 0 && Math.abs(rayBox(origin, dir, box, w.range) - limit) < 0.001)
        crateId = box.id;
    for (const enemy of s.enemies) {
      if (!enemy.alive) continue;
      const d = sphereRay(origin, dir, enemyCenter(enemy), radius(enemy));
      if (d < limit) {
        limit = d;
        target = enemy;
        crateId = null;
      }
    }
    const end = add(origin, scale(dir, limit));
    if (i < 3) effect(s, 'tracer', origin, end);
    effect(s, 'impact', end);
    if (target) connected = hurtEnemy(s, target, w.damage) || connected;
    else if (crateId !== null) damageCrate(s, crateId, w.damage);
  }
  if (connected) s.hits++;
  return true;
}
function hurtPlayer(s: GameState, damage: number, source: Vec3) {
  if (s.run.mode === 'practice' || s.status !== 'playing') return;
  const amount = damage * (s.run.difficulty === 'expert' ? 1.4 : 1),
    announce = s.damageFor <= 0;
  s.player.health = Math.max(0, s.player.health - amount);
  s.damageTaken += amount;
  s.damageFor = 0.35;
  s.lastDamageYaw = Math.atan2(source.x - s.player.position.x, -(source.z - s.player.position.z));
  if (announce) emit(s, 'hurt');
  if (s.player.health <= 0) {
    s.status = 'over';
    s.notice = 'Out of health. Go back to your checkpoint, or start the mission again.';
    emit(s, 'over');
  }
}
function spawn(s: GameState, kind: EnemyKind, position: Vec3) {
  if (s.enemies.filter((e) => e.alive).length >= TUNING.maxEnemies) return;
  const resolved =
    kind === 'flyer'
      ? position
      : resolveBody(
          compileWorld(s.level),
          position,
          v3(),
          kind === 'guardian' ? 3.4 : 1.6,
          kind === 'guardian' ? 1.1 : 0.4,
          dynamicBoxes(s)
        ).position;
  s.enemies.push({
    id: s.nextId++,
    kind,
    position: { ...resolved },
    previous: { ...resolved },
    velocity: v3(),
    hp: maxHp[kind],
    maxHp: maxHp[kind],
    alive: true,
    yaw: Math.atan2(s.player.position.x - resolved.x, -(s.player.position.z - resolved.z)),
    attackIn: kind === 'guardian' ? 2.5 : 1.1 + (s.nextId % 4) * 0.25,
    windup: 0,
    attacking: false,
    aim: null,
    charge: null,
    chargeFor: 0,
    stunFor: 0,
    side: s.nextId % 2 ? 1 : -1,
    beat: 0,
    hurtFor: 0,
    path: [],
    pathIn: 0,
    phase: 0,
  });
}
function spawnWave(s: GameState) {
  s.wave++;
  const nodes = compileWorld(s.level).nodes.filter((n) => distance(n, s.player.position) > 10);
  for (let i = 0; i < Math.min(12, 3 + s.wave); i++) {
    const node = nodes[Math.floor(random(s) * nodes.length)];
    const kind = (['scout', 'charger', 'sentry', 'flyer'] as const)[i % Math.min(4, 1 + s.wave)];
    if (node) spawn(s, kind, v3(node.x, node.y + (kind === 'flyer' ? 1 : 0), node.z));
  }
  s.intermission = 0;
  emit(s, 'wave');
}
function hostileShot(s: GameState, e: Enemy, dir: Vec3, offset = 0) {
  if (s.projectiles.length >= TUNING.maxProjectiles) return;
  const heading = direction(Math.atan2(dir.x, -dir.z) + offset, Math.asin(dir.y));
  const origin = add(enemyCenter(e), scale(heading, radius(e) + 0.15));
  s.projectiles.push({
    id: s.nextId++,
    position: origin,
    previous: { ...origin },
    velocity: scale(heading, e.kind === 'guardian' ? 10 : 11),
    life: 5,
    hostile: true,
    damage: e.kind === 'guardian' ? 14 : 10,
    radius: 0.16,
    shot: 0,
  });
}
/** What the guardian does next. Waves arrive with its second shield, helpers with its last. */
export function guardianMove(e: Enemy): 'fan' | 'wave' | 'call' {
  const moves = (['fan', 'wave', 'call'] as const).slice(0, e.phase + 1);
  return moves[e.beat % moves.length];
}
const windupOf = (e: Enemy) =>
  e.kind === 'guardian'
    ? { fan: 0.9, wave: 1.2, call: 0.8 }[guardianMove(e)]
    : { scout: 0.55, charger: 0.8, sentry: 0.9, flyer: 1.1 }[e.kind];
const pauseOf: Record<EnemyKind, number> = { scout: 1.5, charger: 1.6, sentry: 2.4, flyer: 2.2, guardian: 1.5 };
const FLYER_LOCK = 0.55;

/** The end of a warning: the attack itself. */
function attack(s: GameState, e: Enemy, canSee: boolean, world: ReturnType<typeof compileWorld>, boxes: DynamicBox[]) {
  const center = enemyCenter(e),
    toPlayer = unit(subtract(add(s.player.position, v3(0, 0.95, 0)), center));
  if (e.kind === 'charger') {
    e.chargeFor = 1.2;
  } else if (e.kind === 'scout') {
    if (canSee) hostileShot(s, e, toPlayer);
  } else if (e.kind === 'sentry') {
    const drop = rayDistance(world, eye(s), v3(0, -1, 0), 8, boxes);
    s.blasts.push({ id: s.nextId++, from: center, position: add(eye(s), v3(0, -drop, 0)), radius: 2.2, fuse: 1.25, life: 1.25 });
    emit(s, 'lob');
  } else if (e.kind === 'flyer' && e.aim) {
    const dir = unit(subtract(e.aim, center)),
      reach = rayDistance(world, center, dir, 34, boxes),
      hit = sphereRay(center, dir, add(s.player.position, v3(0, 0.9, 0)), 0.55);
    effect(s, 'tracer', center, add(center, scale(dir, Math.min(reach, hit))), true);
    emit(s, 'zap');
    if (hit < reach) hurtPlayer(s, 14, center);
    e.aim = null;
  } else if (e.kind === 'guardian') {
    const move = guardianMove(e);
    if (move === 'fan') {
      const wide = e.phase ? 2 : 1;
      if (canSee) for (let i = -wide; i <= wide; i++) hostileShot(s, e, toPlayer, i * 0.17);
    } else if (move === 'wave') {
      s.waves.push({ id: s.nextId++, center: { ...e.position }, age: 0, hit: false });
      emit(s, 'slam');
    } else if (s.enemies.filter((x) => x.alive).length < 4) {
      const nodes = world.nodes.filter((n) => Math.abs(n.y - e.position.y) < 1 && distance(n, s.player.position) > 9 && distance(n, e.position) > 5);
      for (const kind of ['scout', 'charger'] as const) {
        const node = nodes[Math.floor(random(s) * nodes.length)];
        if (node) spawn(s, kind, v3(node.x, node.y, node.z));
      }
    }
    e.beat++;
  }
}

function updateEnemies(s: GameState, dt: number, boxes: DynamicBox[]) {
  const world = compileWorld(s.level),
    expert = s.run.difficulty === 'expert' ? 1.15 : 1,
    bridge = bridgeOut(s);
  const floor = (p: Vec3) => floorAt(s, p, boxes);
  for (const e of [...s.enemies]) {
    if (!e.alive) continue;
    e.previous = { ...e.position };
    e.hurtFor = Math.max(0, e.hurtFor - dt);
    e.attackIn -= dt;
    e.pathIn -= dt;
    const center = enemyCenter(e),
      delta = subtract(eye(s), center),
      d = distance(center, eye(s)),
      level = Math.abs(e.position.y - s.player.position.y) < 1.2;
    const canSee = visible(world, center, eye(s), boxes);
    const settle = () => {
      e.velocity.x = 0;
      e.velocity.z = 0;
      e.velocity.y -= TUNING.gravity * dt;
      e.position = resolveBody(world, add(e.position, scale(e.velocity, dt)), e.velocity, 1.6, 0.4, boxes).position;
    };
    if (e.stunFor > 0) {
      e.stunFor = Math.max(0, e.stunFor - dt);
      settle();
      continue;
    }
    if (e.chargeFor <= 0 && !(e.kind === 'charger' && e.attacking)) {
      const turn = normalizeAngle(Math.atan2(delta.x, -delta.z) - e.yaw),
        most = turnRate[e.kind] * expert * dt;
      e.yaw = normalizeAngle(e.yaw + Math.max(-most, Math.min(most, turn)));
    }
    if (e.chargeFor > 0 && e.charge) {
      e.chargeFor -= dt;
      const stride = 11 * dt,
        next = add(e.position, scale(e.charge, stride));
      if (!floor(next)) {
        e.chargeFor = 0;
        e.stunFor = 0.6;
        continue;
      }
      const at = resolveBody(world, add(next, v3(0, -0.02, 0)), v3(), 1.6, 0.4, boxes).position;
      const gained = (at.x - e.position.x) * e.charge.x + (at.z - e.position.z) * e.charge.z;
      e.position = at;
      if (gained < stride * 0.4) {
        e.chargeFor = 0;
        e.stunFor = 2;
        effect(s, 'impact', add(e.position, add(scale(e.charge, 0.5), v3(0, 0.8, 0))));
        emit(s, 'stun');
      } else if (Math.hypot(at.x - s.player.position.x, at.z - s.player.position.z) < 1.1 && level) {
        hurtPlayer(s, 24, e.position);
        s.player.velocity.x += e.charge.x * 7;
        s.player.velocity.z += e.charge.z * 7;
        e.chargeFor = 0;
        e.stunFor = 0.6;
      } else if (e.chargeFor <= 0) e.stunFor = 0.6;
      continue;
    }
    if (e.attacking) {
      e.windup -= dt;
      if (e.kind === 'flyer' && !e.aim && e.windup <= FLYER_LOCK) e.aim = add(s.player.position, v3(0, 0.9, 0));
      if (e.windup <= 0) {
        attack(s, e, canSee, world, boxes);
        e.attacking = false;
        e.attackIn = pauseOf[e.kind] / expert;
      }
      if (e.kind !== 'flyer' && e.kind !== 'guardian') settle();
      continue;
    }
    const ready = e.kind === 'charger' ? canSee && level && d < 11 && d > 1.5 : e.kind === 'guardian' ? d < 40 : canSee && d < 30;
    if (e.attackIn <= 0 && ready) {
      e.attacking = true;
      e.aim = null;
      e.windup = windupOf(e) / expert;
      if (e.kind === 'charger') {
        e.charge = unit(v3(delta.x, 0, delta.z));
        e.yaw = Math.atan2(e.charge.x, -e.charge.z);
      }
      emit(s, 'warn');
      continue;
    }
    if (e.kind === 'guardian') continue;
    if (e.kind === 'flyer') {
      let desired = add(
        s.player.position,
        v3(Math.sin(s.time * 0.5 + e.id) * 7, 3.2, Math.cos(s.time * 0.5 + e.id) * 7)
      );
      if (!canSee) {
        // Out of sight it follows the floors like everyone else, but over the ledges and up the pads.
        if (e.pathIn <= 0) {
          e.path = findWorldPath(world, e.position, s.player.position, boxes, { bridge, shortcut: () => true });
          e.pathIn = 1;
        }
        while (e.path.length && distance(e.path[0], subtract(e.position, v3(0, 1.4, 0))) < 1) e.path.shift();
        if (e.path[0]) desired = add(e.path[0], v3(0, 1.4, 0));
      }
      const next = add(e.position, scale(unit(subtract(desired, e.position)), 3 * expert * dt));
      e.position = resolveBody(world, next, e.velocity, 0.7, 0.35, boxes).position;
      continue;
    }
    // Close by and in sight: a scout steps from side to side, a sentry stands its ground.
    if (canSee && d < (e.kind === 'scout' ? 13 : e.kind === 'sentry' ? 14 : 1.6)) {
      if (e.kind === 'scout') {
        const away = d < 5 ? -1 : 0,
          to = unit(v3(delta.x, 0, delta.z));
        const go = unit(v3(-to.z * e.side + to.x * away, 0, to.x * e.side + to.z * away));
        const next = add(e.position, scale(go, 0.7));
        if (!floor(next) || !visible(world, center, add(next, v3(0, 0.8, 0)), boxes) || random(s) < dt * 0.45) e.side = -e.side as 1 | -1;
        else {
          e.velocity.x = go.x * 2.5 * expert;
          e.velocity.z = go.z * 2.5 * expert;
          e.velocity.y -= TUNING.gravity * dt;
          e.position = resolveBody(world, add(e.position, scale(e.velocity, dt)), e.velocity, 1.6, 0.4, boxes).position;
          continue;
        }
      }
      settle();
      continue;
    }
    if (e.pathIn <= 0) {
      e.path = findWorldPath(world, e.position, s.player.position, boxes, { bridge });
      e.pathIn = 0.8 + (e.id % 5) * 0.08;
    }
    while (
      e.path.length &&
      Math.hypot(e.path[0].x - e.position.x, e.path[0].z - e.position.z) < 0.5
    )
      e.path.shift();
    const target = e.path[0];
    if (!target) {
      settle();
      continue;
    }
    const heading = unit(v3(target.x - e.position.x, 0, target.z - e.position.z)),
      speed = (e.kind === 'charger' ? 3 : e.kind === 'sentry' ? 1.4 : 2.8) * expert;
    e.velocity.x = heading.x * speed;
    e.velocity.z = heading.z * speed;
    e.velocity.y -= TUNING.gravity * dt;
    e.position = resolveBody(
      world,
      add(e.position, scale(e.velocity, dt)),
      e.velocity,
      1.6,
      0.4,
      boxes
    ).position;
  }
  for (let i = 0; i < s.enemies.length; i++)
    for (let j = i + 1; j < s.enemies.length; j++) {
      const a = s.enemies[i],
        b = s.enemies[j];
      if (
        !a.alive ||
        !b.alive ||
        a.kind === 'guardian' ||
        b.kind === 'guardian' ||
        Math.abs(a.position.y - b.position.y) > 0.8
      )
        continue;
      const d = Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z);
      if (d >= 0.8 || d < 0.001) continue;
      const correction = scale(
        unit(v3(a.position.x - b.position.x, 0, a.position.z - b.position.z)),
        Math.min(0.02, (0.8 - d) * 0.2)
      );
      a.position = resolveBody(
        world,
        add(a.position, correction),
        a.velocity,
        1.6,
        0.4,
        boxes
      ).position;
      b.position = resolveBody(
        world,
        subtract(b.position, correction),
        b.velocity,
        1.6,
        0.4,
        boxes
      ).position;
    }
}
function updateProjectiles(s: GameState, dt: number, boxes: DynamicBox[]) {
  const world = compileWorld(s.level);
  for (const p of s.projectiles) {
    p.previous = { ...p.position };
    p.life -= dt;
    if (p.life <= 0) continue;
    const delta = scale(p.velocity, dt),
      length = Math.hypot(delta.x, delta.y, delta.z),
      dir = unit(delta);
    let travel = rayDistance(world, p.position, dir, length + p.radius, boxes) - p.radius;
    let target: Enemy | null = null;
    if (p.hostile) {
      const hit = sphereRay(
        p.position,
        dir,
        add(s.player.position, v3(0, 0.9, 0)),
        0.45 + p.radius
      );
      if (hit <= Math.min(length, travel)) {
        p.position = add(p.position, scale(dir, Math.max(0, hit)));
        hurtPlayer(s, p.damage, subtract(p.previous, scale(dir, 4)));
        p.life = 0;
        effect(s, 'impact', p.position, p.position, true);
        continue;
      }
    } else
      for (const e of s.enemies)
        if (e.alive) {
          const hit = sphereRay(p.position, dir, enemyCenter(e), radius(e) + p.radius);
          if (hit < Math.min(length, travel)) {
            travel = hit;
            target = e;
          }
        }
    // The ray was cut off at length + radius; taking the radius off again can round to a hair under length.
    if (travel < length - 1e-9) {
      p.position = add(p.position, scale(dir, Math.max(0, travel)));
      p.life = 0;
      effect(s, p.hostile ? 'impact' : 'blast', p.position, p.position, p.hostile);
      if (!p.hostile) {
        let connected = false;
        for (const e of s.enemies)
          if (e.alive) {
            const center = enemyCenter(e),
              d = distance(p.position, center);
            if (
              (e === target || d < 3) &&
              visible(world, add(p.position, scale(dir, -0.06)), center, boxes)
            )
              connected = hurtEnemy(s, e, p.damage * Math.max(0.3, 1 - d / 4), e === target ? p.previous : p.position) || connected;
          }
        if (connected) s.hits++;
        for (const box of boxes)
          if (
            box.id >= 0 &&
            distance(box.position, p.position) < 3 &&
            visible(
              world,
              p.position,
              box.position,
              boxes.filter((b) => b.id !== box.id)
            )
          )
            damageCrate(s, box.id, p.damage);
      }
    } else p.position = add(p.position, delta);
  }
  s.projectiles = s.projectiles.filter((p) => p.life > 0);
}
/** Shells landing, rings running along the floor, and the beam on its mast. */
function updateDangers(s: GameState, dt: number, boxes: DynamicBox[]) {
  const world = compileWorld(s.level),
    p = s.player.position;
  for (const b of s.blasts) {
    b.fuse -= dt;
    if (b.fuse > 0) continue;
    effect(s, 'blast', add(b.position, v3(0, 0.3, 0)), b.position, true);
    emit(s, 'boom');
    if (Math.hypot(p.x - b.position.x, p.z - b.position.z) < b.radius && Math.abs(p.y - b.position.y) < 1.8) hurtPlayer(s, 24, b.position);
  }
  s.blasts = s.blasts.filter((b) => b.fuse > 0);
  for (const w of s.waves) {
    const before = waveRadius(w);
    w.age += dt;
    const at = Math.hypot(p.x - w.center.x, p.z - w.center.z);
    if (w.hit || at < before - 0.3 || at > waveRadius(w) + 0.3 || Math.abs(p.y - w.center.y) > WAVE.height) continue;
    // A pillar breaks the ring for whoever stands behind it.
    if (!visible(world, add(w.center, v3(0, 0.6, 0)), add(p, v3(0, 0.6, 0)), boxes)) continue;
    w.hit = true;
    hurtPlayer(s, 18, w.center);
  }
  s.waves = s.waves.filter((w) => waveRadius(w) < WAVE.reach);
  const beam = sweepBeam(s);
  if (beam) {
    const from = s.level.sweep!.position,
      off = normalizeAngle(Math.atan2(p.x - from.x, p.z - from.z) - beam.angle);
    const away = Math.hypot(p.x - from.x, p.z - from.z);
    if (Math.abs(off) < beam.width / 2 && away > s.level.sweep!.near && away < s.level.sweep!.reach && visible(world, from, add(p, v3(0, 0.9, 0)), boxes))
      hurtPlayer(s, 30 * dt, from);
  }
}
/** The turning beam, until the mast is yours. */
export function sweepBeam(s: GameState): { angle: number; width: number } | null {
  const sweep = s.level.sweep;
  if (!sweep || (s.run.mode !== 'classic' && s.mission.objectives.length === s.level.objectives.length)) return null;
  // It has just passed the entrance when the mission starts, so there is time to look round.
  return { angle: normalizeAngle(0.6 + (s.time / sweep.period) * Math.PI * 2), width: sweep.width };
}
export function hazardPhase(s: GameState, index: number): 'safe' | 'warning' | 'active' {
  const h = s.level.hazards[index],
    t = (s.time + h.offset) % h.period;
  return t < h.period - 2 ? 'safe' : t < h.period - 0.9 ? 'warning' : 'active';
}
function interactable(
  s: GameState
): { kind: 'terminal' | 'objective'; id: number; label: string } | null {
  for (let i = 0; i < s.level.terminals.length; i++) {
    const p = s.level.terminals[i];
    if (distance(s.player.position, p) < 2.2 && hasLineOfSight(s, eye(s), add(p, v3(0, 1.1, 0))))
      return { kind: 'terminal', id: i, label: 'Refill all ammunition' };
  }
  for (const objective of s.level.objectives) {
    if (s.mission.objectives.includes(objective.id)) continue;
    if (
      distance(s.player.position, objective.position) > 2.3 ||
      !hasLineOfSight(s, eye(s), add(objective.position, v3(0, 1.1, 0)))
    )
      continue;
    return { kind: 'objective', id: objective.id, label: objective.label };
  }
  return null;
}
function finishObjective(s: GameState, objective: ObjectiveDefinition) {
  s.mission.objectives.push(objective.id);
  s.mission.objectiveTimes[objective.id] = s.time;
  s.mission.working = 0;
  s.mission.work = 0;
  s.mission.workWaves = 0;
  s.score += 100;
  emit(s, 'relay');
  effect(s, 'pickup', objective.position);
  s.notice =
    objective.kind === 'shield'
      ? 'The shield is down. Fire at the guardian now.'
      : objective.kind === 'packet'
        ? `${objective.label} is yours. The crates are moving.`
        : `${objective.label} is done.`;
}
export function interact(s: GameState): boolean {
  if (s.status !== 'playing') return false;
  const item = interactable(s);
  if (!item) return false;
  if (item.kind === 'terminal') {
    refill(s);
    s.notice = 'All three weapons are full.';
    emit(s, 'pickup');
    return true;
  }
  const objective = s.level.objectives.find((o) => o.id === item.id)!;
  if (s.mission.working === objective.id) return false;
  const first = s.level.objectives.find((o) => o.id === objective.requires);
  if (first && !s.mission.objectives.includes(first.id)) {
    s.notice = `Not yet. First: ${first.label}.`;
    return false;
  }
  if (objective.kind === 'shield') {
    const boss = s.enemies.find((e) => e.alive && e.kind === 'guardian');
    if (!boss || boss.phase + 1 !== objective.id) {
      s.notice = 'This shield is not up yet.';
      return false;
    }
  } else if (s.enemies.some((e) => e.alive && distance(e.position, s.player.position) < 6 && hasLineOfSight(s, eye(s), enemyCenter(e)))) {
    s.notice = 'Too close: clear the enemies next to you first.';
    return false;
  }
  if (objective.seconds) {
    s.mission.working = objective.id;
    s.mission.work = 0;
    s.mission.workWaves = 0;
    s.notice = `${objective.label} is working. Stay near it.`;
    emit(s, 'switch');
  } else finishObjective(s, objective);
  return true;
}
/** Close enough to a working console for it to keep going. */
export function holding(s: GameState): boolean {
  const o = s.level.objectives.find((x) => x.id === s.mission.working);
  if (!o) return false;
  const p = s.player.position;
  return Math.hypot(p.x - o.position.x, p.z - o.position.z) < (o.reach ?? 8) && Math.abs(p.y - o.position.y) < 2.5;
}
function saveCheckpoint(s: GameState, label: string) {
  const { level: _level, checkpoint: _checkpoint, runTime: _time, retries: _retries, ...data } = s;
  s.checkpoint = { label, data: structuredClone(data) };
  emit(s, 'checkpoint');
}
export function retryCheckpoint(s: GameState): boolean {
  if (s.status !== 'over' || !s.checkpoint || s.run.mode === 'classic') return false;
  const checkpoint = s.checkpoint,
    time = s.runTime,
    retries = s.retries + 1;
  Object.assign(s, structuredClone(checkpoint.data));
  s.checkpoint = checkpoint;
  s.runTime = time;
  s.retries = retries;
  s.status = 'paused';
  s.player.previous = { ...s.player.position };
  s.player.velocity = v3();
  s.player.thrown = false;
  s.player.jumpHeld = false;
  s.player.jumpBuffer = 0;
  s.interactHeld = false;
  s.effects = [];
  s.events = [];
  s.notice = 'Back at your checkpoint. You can still finish; this run sets no record.';
  return true;
}
function updateMission(s: GameState, dt: number) {
  if (s.run.mode === 'classic') {
    if (!s.enemies.some((e) => e.alive)) {
      s.intermission += dt;
      if (s.intermission >= 2.5) spawnWave(s);
    }
    return;
  }
  const bring = (enemies: EnemyStart[]) => {
    s.wave++;
    for (const e of enemies) spawn(s, e.kind, e.position);
    emit(s, 'wave');
  };
  for (const encounter of s.level.encounters) {
    if (s.mission.triggered.includes(encounter.id)) continue;
    const near = encounter.trigger && distance(s.player.position, encounter.trigger) <= (encounter.radius ?? 5);
    if (!near && !(encounter.after && s.mission.objectives.includes(encounter.after))) continue;
    s.mission.triggered.push(encounter.id);
    bring(encounter.enemies);
  }
  const working = s.level.objectives.find((o) => o.id === s.mission.working);
  if (working?.seconds) {
    if (holding(s)) s.mission.work += dt;
    else s.mission.work = Math.max(0, s.mission.work - dt * 0.5);
    const due = working.waves?.[s.mission.workWaves];
    if (due && s.mission.work >= due.at) {
      s.mission.workWaves++;
      bring(due.enemies);
    }
    if (s.mission.work >= working.seconds) finishObjective(s, working);
  }
  const alive = s.enemies.some(
    (e) =>
      e.alive &&
      distance(e.position, s.player.position) < 12 &&
      hasLineOfSight(s, eye(s), enemyCenter(e))
  );
  for (let i = 0; i < s.level.checkpoints.length; i++) {
    if (
      s.mission.checkpoints.includes(i) ||
      distance(s.player.position, s.level.checkpoints[i]) > 1.6 ||
      alive ||
      s.projectiles.some((p) => p.hostile && distance(p.position, s.player.position) < 10)
    )
      continue;
    s.mission.checkpoints.push(i);
    s.player.health = 100;
    refill(s);
    saveCheckpoint(s, `Checkpoint ${i + 1}`);
    s.notice = 'Checkpoint saved. Health and ammunition are full.';
  }
  // Whoever is left far behind does not matter; whoever is at the door does.
  s.mission.exitOpen =
    s.mission.objectives.length === s.level.objectives.length &&
    !s.enemies.some((e) => e.alive && (e.kind === 'guardian' || distance(e.position, s.level.exit) < 14));
  if (s.mission.exitOpen && distance(s.player.position, s.level.exit) < 1.5) {
    s.status = 'won';
    s.score += 300;
    emit(s, 'won');
  }
}
export function objectiveTarget(s: GameState): { position: Vec3; label: string } {
  const near = (from: Vec3) =>
    s.enemies.filter((e) => e.alive).sort((a, b) => distance(a.position, from) - distance(b.position, from))[0];
  if (s.run.mode === 'classic')
    return { position: near(s.player.position)?.position ?? s.level.terminals[0], label: `Wave ${s.wave}` };
  if (s.mission.exitOpen) return { position: s.level.exit, label: s.level.exitLabel };
  const working = s.level.objectives.find((o) => o.id === s.mission.working);
  if (working)
    return {
      position: working.position,
      label: `${holding(s) ? 'Hold on' : 'Go back'} · ${working.label} · ${Math.ceil(working.seconds! - s.mission.work)}\u00a0s`,
    };
  const boss = s.enemies.find((e) => e.alive && e.kind === 'guardian');
  if (boss && s.mission.objectives.includes(boss.phase + 1)) return { position: boss.position, label: 'Fire at the guardian' };
  const objective = s.level.objectives.find((o) => !s.mission.objectives.includes(o.id));
  if (objective?.kind === 'shield' && !boss) return { position: s.level.encounters[0].trigger!, label: 'Go down into the pit' };
  if (objective) return { position: objective.position, label: objective.label };
  return { position: near(s.level.exit)?.position ?? s.level.exit, label: 'Clear the way out' };
}
export function step(s: GameState, elapsed: number, input: StepInput = IDLE_INPUT) {
  if (s.status !== 'playing' || !Number.isFinite(elapsed) || elapsed <= 0) return;
  const dt = Math.min(elapsed, 1 / 30);
  s.events = [];
  s.time += dt;
  s.runTime += dt;
  s.effects = s.effects.filter((e) => (e.life -= dt) > 0);
  s.muzzleFor = Math.max(0, s.muzzleFor - dt);
  s.hitFor = Math.max(0, s.hitFor - dt);
  s.killFor = Math.max(0, s.killFor - dt);
  s.damageFor = Math.max(0, s.damageFor - dt);
  const p = s.player;
  p.previous = { ...p.position };
  p.cooldown = Math.max(0, p.cooldown - dt);
  if (p.reloading > 0) {
    p.reloading = Math.max(0, p.reloading - dt);
    if (!p.reloading) {
      const n = Math.min(WEAPONS[p.weapon].capacity - p.magazines[p.weapon], p.reserves[p.weapon]);
      p.magazines[p.weapon] += n;
      p.reserves[p.weapon] -= n;
    }
  }
  turnBy(
    s,
    (Number.isFinite(input.turn) ? input.turn : 0) * TUNING.turnSpeed * dt,
    (Number.isFinite(input.look) ? input.look! : 0) * TUNING.turnSpeed * dt
  );
  if (input.weapon) switchWeapon(s, input.weapon);
  if (input.reload) reload(s);
  const forward = Math.max(-1, Math.min(1, Number.isFinite(input.forward) ? input.forward : 0)),
    strafe = Math.max(-1, Math.min(1, Number.isFinite(input.strafe) ? input.strafe : 0));
  const n = Math.max(1, Math.hypot(forward, strafe)),
    speed = input.sprint ? TUNING.sprintSpeed : TUNING.moveSpeed;
  const f = direction(p.yaw),
    side = direction(p.yaw + Math.PI / 2),
    blend = 1 - Math.exp(-(p.grounded ? 18 : 5) * dt);
  if (p.thrown) {
    // A little steering, but the pad decides where the flight ends.
    p.velocity.x += ((f.x * forward + side.x * strafe) / n) * 3 * dt;
    p.velocity.z += ((f.z * forward + side.z * strafe) / n) * 3 * dt;
  } else {
    p.velocity.x += (((f.x * forward + side.x * strafe) / n) * speed - p.velocity.x) * blend;
    p.velocity.z += (((f.z * forward + side.z * strafe) / n) * speed - p.velocity.z) * blend;
  }
  p.coyote = p.grounded ? 0.1 : Math.max(0, p.coyote - dt);
  p.jumpBuffer = Math.max(0, p.jumpBuffer - dt);
  if (input.jump && !p.jumpHeld) p.jumpBuffer = 0.12;
  p.jumpHeld = Boolean(input.jump);
  if (p.jumpBuffer > 0 && p.coyote > 0) {
    p.velocity.y = TUNING.jumpSpeed;
    p.grounded = false;
    p.coyote = 0;
    p.jumpBuffer = 0;
    emit(s, 'jump');
  }
  if (p.grounded)
    s.level.shortcuts.forEach((pad, i) => {
      if (!pad.lift || !shortcutOpen(s, i) || Math.hypot(p.position.x - pad.from.x, p.position.z - pad.from.z) > 0.9 || Math.abs(p.position.y - pad.from.y) > 0.6) return;
      const rise = pad.to.y - pad.from.y,
        flight = (pad.lift + Math.sqrt(pad.lift ** 2 - 2 * TUNING.gravity * rise)) / TUNING.gravity;
      p.velocity = v3((pad.to.x - p.position.x) / flight, pad.lift, (pad.to.z - p.position.z) / flight);
      p.grounded = false;
      p.coyote = 0;
      p.thrown = true;
      emit(s, 'launch');
    });
  p.velocity.y -= TUNING.gravity * dt;
  const world = compileWorld(s.level),
    boxes = dynamicBoxes(s);
  const resolved = moveBody(world, p.position, p.velocity, dt, p.grounded, boxes);
  p.position = resolved.position;
  // Consoles and racks are things you walk up to, not into.
  for (const at of [...s.level.objectives.map((o) => o.position), ...s.level.terminals]) {
    const dx = p.position.x - at.x,
      dz = p.position.z - at.z,
      away = Math.hypot(dx, dz),
      up = p.position.y - at.y;
    if (away >= STAND_OFF || up < -0.4 || up > 0.9) continue;
    p.position.x = at.x + (away > 1e-4 ? dx / away : 1) * STAND_OFF;
    p.position.z = at.z + (away > 1e-4 ? dz / away : 0) * STAND_OFF;
  }
  if (resolved.grounded && !p.grounded) emit(s, 'land');
  p.grounded = resolved.grounded;
  if (p.grounded) {
    p.thrown = false;
    if (
      distance(p.safe, p.position) > 0.5 &&
      [v3(0.8), v3(-0.8), v3(0, 0, 0.8), v3(0, 0, -0.8)].every(
        (side) => rayDistance(world, add(p.position, add(side, v3(0, 0.6, 0))), v3(0, -1, 0), 1.2) < 1.2
      )
    )
      p.safe = { ...p.position };
  }
  if (p.position.y < -5) {
    hurtPlayer(s, 25, p.position);
    p.position = { ...p.safe };
    p.previous = { ...p.position };
    p.velocity = v3();
    p.thrown = false;
  }
  if (input.fire) fire(s);
  updateEnemies(s, dt, boxes);
  updateProjectiles(s, dt, boxes);
  updateDangers(s, dt, boxes);
  for (let i = 0; i < s.level.hazards.length; i++) {
    const h = s.level.hazards[i],
      pos = p.position;
    if (
      hazardPhase(s, i) === 'active' &&
      Math.abs(pos.x - h.position.x) < h.size.x / 2 + 0.25 &&
      Math.abs(pos.z - h.position.z) < h.size.z / 2 + 0.25 &&
      Math.abs(pos.y - h.position.y) < 1.5
    )
      hurtPlayer(s, 16 * dt, h.position);
  }
  for (const item of s.pickups)
    if (!item.taken && distance(item.position, p.position) < 1) {
      item.taken = true;
      if (item.kind === 'health') p.health = Math.min(100, p.health + 25);
      else
        for (const id of WEAPON_IDS)
          p.reserves[id] = Math.min(
            WEAPONS[id].reserve,
            p.reserves[id] + Math.ceil(WEAPONS[id].capacity * 0.75)
          );
      emit(s, 'pickup');
      effect(s, 'pickup', item.position);
    }
  s.pickups = s.pickups.filter((p) => !p.taken);
  s.enemies = s.enemies.filter((e) => e.alive);
  s.context = interactable(s)?.label ?? '';
  if (input.interact && !s.interactHeld) interact(s);
  s.interactHeld = Boolean(input.interact);
  if (s.status === 'playing') updateMission(s, dt);
}
export function proofResult(s: GameState): RunResult {
  const won = s.status === 'won',
    eligible = s.retries === 0;
  return {
    score: Math.floor(s.score),
    seconds: s.runTime,
    won,
    recordEligible: eligible,
    medals: [
      won && eligible,
      won && eligible && s.shots > 0 && s.hits / s.shots >= 0.7,
      won && eligible && s.damageTaken < 50,
    ],
    detail: `${won ? 'Mission complete' : 'Run ended'} · ${s.kills} enemies · ${s.shots ? Math.round((s.hits / s.shots) * 100) : 0}% accuracy · ${s.runTime.toFixed(1)} s${eligible ? '' : ` · ${s.retries} checkpoint retries · unranked`}`,
  };
}
