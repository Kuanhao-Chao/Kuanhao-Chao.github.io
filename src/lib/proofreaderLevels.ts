/** The six Proofreader buildings. Data only: every wall here is the wall you see and the wall you hit. */
import { v3, type MoverShape, type Shortcut, type Solid, type Surface, type Vec3 } from './proofreaderWorld';

export type EnemyKind = 'scout' | 'charger' | 'sentry' | 'flyer' | 'guardian';
export interface EnemyStart {
  kind: EnemyKind;
  position: Vec3;
}
export interface EncounterDefinition {
  id: number;
  /** Starts when the player comes near this place, or once a console is done. */
  trigger?: Vec3;
  radius?: number;
  after?: number;
  enemies: EnemyStart[];
}
export interface ObjectiveDefinition {
  id: number;
  position: Vec3;
  label: string;
  kind: 'relay' | 'packet' | 'shield';
  requires?: number;
  /** A console that takes time: stay within `reach` metres while it works. */
  seconds?: number;
  reach?: number;
  waves?: { at: number; enemies: EnemyStart[] }[];
}
/** A box with two places. A console moves it once; a clock moves it back and forth. */
export interface Mover extends MoverShape {
  surface: Surface;
  relay?: number;
  /** Seconds spent up and down, and where in that round it starts. */
  cycle?: { up: number; down: number; offset: number };
  travel: number;
  /** Out of the way for good once it has moved: a door lifted into its frame. */
  gone?: boolean;
}
export interface LevelShortcut extends Shortcut {
  relay?: number;
}
export interface Hazard {
  position: Vec3;
  size: Vec3;
  period: number;
  offset: number;
  kind: 'vent' | 'beam';
}
/** A lamp on a mast. Its beam goes round once every `period` seconds, and solid things stop it. */
export interface Sweep {
  position: Vec3;
  period: number;
  /** The light falls between these two distances: it passes over whoever stands under the lamp. */
  near: number;
  reach: number;
  width: number;
}
export type DecorKind = 'helicase' | 'duplex' | 'strand' | 'clamp' | 'reactor' | 'crane' | 'dish' | 'core' | 'mast';
export interface Decor {
  kind: DecorKind;
  position: Vec3;
  scale: number;
  to?: Vec3;
}
export interface ProofLevel {
  id: number;
  name: string;
  subtitle: string;
  /** The one thing this building does that the others do not, in the player's words. */
  trick: string;
  color: number;
  floors: number;
  /** Where each floor is, lowest first. */
  heights: number[];
  spawn: Vec3;
  exit: Vec3;
  exitLabel: string;
  solids: Solid[];
  movers: Mover[];
  shortcuts: LevelShortcut[];
  objectives: ObjectiveDefinition[];
  encounters: EncounterDefinition[];
  checkpoints: Vec3[];
  terminals: Vec3[];
  crates: Vec3[];
  hazards: Hazard[];
  sweep?: Sweep;
  decor: Decor[];
}

const TAU = Math.PI * 2;
const OCTANT = Math.tan(Math.PI / 8);

/** Small drawing tools, so a building reads as a plan rather than as a list of boxes. */
function draft() {
  const solids: Solid[] = [];
  let count = 0;
  const box = (surface: Surface, x: number, y: number, z: number, w: number, h: number, d: number, rotation = 0, walkable = false) => {
    solids.push({ id: `${surface}-${count++}`, kind: 'box', position: v3(x, y, z), size: v3(w, h, d), surface, walkable, rotation });
  };
  /** A slab whose upper face is at `top`. */
  const floor = (x: number, top: number, z: number, w: number, d: number, rotation = 0) =>
    box(top > 0.5 ? 'deck' : 'floor', x, top - 0.15, z, w, 0.3, d, rotation, true);
  const wall = (x1: number, z1: number, x2: number, z2: number, h: number, base = 0, surface: Surface = 'wall', thick = 0.6) =>
    box(surface, (x1 + x2) / 2, base + h / 2, (z1 + z2) / 2, Math.hypot(x2 - x1, z2 - z1) + (surface === 'wall' ? thick * 0.4 : 0), h, thick, Math.atan2(z1 - z2, x2 - x1));
  /** Something to stand behind. */
  const cover = (x: number, z: number, w: number, h: number, d: number, base = 0, rotation = 0) =>
    box('cover', x, base + h / 2, z, w, h, d, rotation);
  /** Climbs from `low` to `high` toward `up`: n, s, e or w. */
  const ramp = (x: number, z: number, wide: number, long: number, low: number, high: number, up: 'n' | 's' | 'e' | 'w') =>
    solids.push({
      id: `ramp-${count++}`, kind: 'ramp', position: v3(x, low, z), size: v3(wide, high - low, long), surface: 'ramp', walkable: true,
      rotation: { n: 0, s: Math.PI, e: -Math.PI / 2, w: Math.PI / 2 }[up],
    });
  /** Eight-sided, `reach` metres from the middle to each side. */
  const octagon = (reach: number, top: number, thick = 0.3) =>
    solids.push({
      id: `octagon-${count++}`, kind: 'octagon', position: v3(0, top - thick / 2, 0), size: v3(reach * 2, thick, reach * 2),
      surface: top > 0.5 ? 'deck' : 'floor', walkable: true,
    });
  /** Some of the eight parts of a ring. Part 0 is south, and they run toward the east. */
  const ring = (inner: number, outer: number, top: number, parts: number[]) => {
    for (const k of parts) {
      const a = (k * TAU) / 8,
        r = (inner + outer) / 2;
      floor(Math.sin(a) * r, top, Math.cos(a) * r, outer * 2 * OCTANT, outer - inner, a);
    }
  };
  const ringWall = (reach: number, h: number, base = 0, parts = [0, 1, 2, 3, 4, 5, 6, 7], surface: Surface = 'wall', thick = 0.6) => {
    for (const k of parts) {
      const a = (k * TAU) / 8,
        x = Math.sin(a) * reach,
        z = Math.cos(a) * reach,
        half = reach * OCTANT;
      wall(x - Math.cos(a) * half, z + Math.sin(a) * half, x + Math.cos(a) * half, z - Math.sin(a) * half, h, base, surface, thick);
    }
  };
  return { solids, box, floor, wall, cover, ramp, octagon, ring, ringWall };
}
const door = (relay: number, x: number, z: number, w: number, h: number, base = 0, rotation = 0): Mover => ({
  size: v3(w, h, 0.4), at: [v3(x, base + h / 2, z), v3(x, base + h * 1.5 + 0.2, z)], rotation, surface: 'cover', relay, travel: 0.7, gone: true,
});
const on = (angle: number, r: number, y = 0) => v3(Math.sin(angle) * r, y, Math.cos(angle) * r);
const group = (...list: [EnemyKind, number, number, number][]): EnemyStart[] =>
  list.map(([kind, x, y, z]) => ({ kind, position: v3(x, y, z) }));

/**
 * 1. A Y. The stem opens at a great ring into two raised arms. The left one is whole; the right one is
 * in pieces, and the first console joins them.
 */
function fork(): Omit<ProofLevel, 'id' | 'color'> {
  const { solids, floor, wall, cover, ramp } = draft();
  const D = 3.6;
  floor(0, 0, 14, 14, 26);
  floor(0, 0, -14.5, 49, 31);
  for (const side of [-1, 1]) {
    wall(side * 7, 27, side * 7, 1, 7);
    wall(side * 7, 1, side * 24, -13, 7);
    wall(side * 24, -13, side * 24, -30, 7);
    ramp(side * 4, 0, 3.4, 8, 0, D, 'n');
    // The far end of each arm.
    floor(side * 18, D, -25, 10, 8);
    // The way in to the exit, between the arms.
    wall(side * 5, -30, side * 5, -24, 3.4);
    wall(side * 5, -24, side * 1.6, -24, 3.4);
    cover(side * 5, -12, 3, 1.2, 1.1);
    cover(side * 13, -8, 1.1, 1.2, 3);
    cover(side * 11, -21, 2.4, 1.2, 1.1);
  }
  wall(-7, 27, 7, 27, 7);
  wall(-24, -30, 24, -30, 7);
  floor(0, D, -6, 16, 4);
  cover(0, 9, 3, 1.2, 1.1);
  // Along an arm: `t` metres out from the landing.
  const out = Math.atan2(10.5, 16.5);
  const along = (side: number, t: number, y: number) => v3(side * (7 + Math.sin(out) * t), y, -7 - Math.cos(out) * t);
  const piece = (side: number, from: number, to: number) => {
    const c = along(side, (from + to) / 2, D);
    floor(c.x, D, c.z, 5, to - from, -side * out);
  };
  piece(-1, -1, 20);
  piece(1, -1, 4.6);
  piece(1, 7.2, 12);
  piece(1, 14.6, 20);
  const left = along(-1, 9, D),
    right = along(1, 10, D);
  cover(left.x, left.z, 1.8, 1.1, 0.9, D, out);
  cover(right.x + 1, right.z, 1.6, 1.1, 0.9, D, -out);
  const bridge = (from: number, to: number): Mover => ({
    size: v3(4, 0.28, to - from + 0.1), at: [along(1, from - (to - from) / 2 - 0.2, D - 0.5), along(1, (from + to) / 2, D - 0.14)],
    rotation: -out, surface: 'cover', walkable: true, relay: 1, travel: 1.4,
  });
  return {
    name: 'Replication Fork', subtitle: 'One arm is whole. The other is in pieces.',
    trick: 'The first console joins the pieces of the right arm. A running jump can cross the gaps before that.',
    floors: 2, heights: [0, D], spawn: v3(0, 0.02, 24), exit: v3(0, 0, -27.5), exitLabel: 'The gate between the arms is open',
    solids, movers: [bridge(4.6, 7.2), bridge(12, 14.6), door(3, 0, -24, 3.2, 3.2)],
    shortcuts: [{ from: v3(0, D, -7), to: v3(0, 0, -10) }, { from: v3(-14, D, -26), to: v3(-10, 0, -26) }, { from: v3(14, D, -26), to: v3(10, 0, -26) }],
    objectives: [
      { id: 1, kind: 'relay', label: 'Left arm console', position: v3(-19, D, -25), seconds: 12, reach: 10, waves: [
        { at: 0.5, enemies: group(['scout', -14, D, -18], ['scout', -12, D, -16]) },
        { at: 6, enemies: group(['charger', -10, D, -12]) },
      ] },
      { id: 2, kind: 'relay', label: 'Right arm console', position: v3(19, D, -25), requires: 1, seconds: 14, reach: 10, waves: [
        { at: 0.5, enemies: group(['scout', 14, D, -18], ['scout', 12, D, -16]) },
        { at: 6, enemies: group(['charger', 14, D, -18], ['scout', 12, D, -14]) },
      ] },
      { id: 3, kind: 'relay', label: 'Helicase', position: v3(0, D, -5), requires: 2, seconds: 20, reach: 9, waves: [
        { at: 0.5, enemies: group(['scout', -12, D, -15], ['scout', 12, D, -15]) },
        { at: 8, enemies: group(['charger', -4, 0, 6], ['charger', 4, 0, 6]) },
        { at: 14, enemies: group(['scout', -10, D, -12], ['scout', 10, D, -12]) },
      ] },
    ],
    encounters: [
      { id: 1, trigger: v3(0, 0, 11), radius: 6, enemies: group(['scout', 0, 0, -4], ['scout', -8, 0, -6], ['scout', 8, 0, -6]) },
      { id: 2, trigger: v3(-10, D, -12), radius: 5, enemies: group(['scout', -16, D, -24], ['charger', -20, D, -24]) },
      { id: 3, trigger: v3(12, D, -14), radius: 4, enemies: group(['scout', 16, D, -24], ['scout', 20, D, -26]) },
      { id: 4, after: 3, enemies: group(['charger', -4, 0, -18], ['charger', 4, 0, -18], ['scout', 0, 0, -20]) },
    ],
    checkpoints: [v3(0, D, -6), v3(20, D, -28)],
    terminals: [v3(-5, 0, 23), v3(-21, D, -22.5), v3(21, D, -22.5), v3(8, 0, -28)],
    crates: [v3(5, 0, 19), v3(-20, 0, -14), v3(20, 0, -14), v3(-16, D, -28)],
    hazards: [],
    decor: [
      { kind: 'helicase', position: v3(0, 3.4, 4.6), scale: 6 },
      { kind: 'duplex', position: v3(0, 8.6, 27), to: v3(0, 8.6, 5), scale: 1 },
      { kind: 'strand', position: v3(-2, 8.6, 4), to: v3(-20, 7.6, -29), scale: 1 },
      { kind: 'strand', position: v3(2, 8.6, 4), to: v3(20, 7.6, -29), scale: 1 },
    ],
  };
}

/** 2. A ring round a closed core. Blocks of cover rise and sink in turn, so shelter travels round it. */
function circuit(): Omit<ProofLevel, 'id' | 'color'> {
  const { solids, floor, cover, ramp, ring, ringWall, octagon, wall } = draft();
  const D = 3.6;
  octagon(20, 0);
  ringWall(20, 7);
  // The core: a solid wall below, glass above it.
  ringWall(8, D - 0.3, 0, [1, 2, 3, 5, 6, 7]);
  for (const z of [8, -8]) for (const side of [-1, 1]) wall(side * 3.3, z, side * 1.6, z, D - 0.3);
  ringWall(8, 3, D, undefined, 'glass', 0.3);
  // The far half of the ring has an upper floor.
  ring(8, 14.5, D, [3, 4, 5]);
  for (const side of [-1, 1]) {
    ramp(side * 16.4, 1, 4, 8, 0, D, 'n');
    floor(side * 15, D, -5, 6.8, 4);
  }
  cover(-3.4, -11.5, 2, 1.1, 0.9, D);
  cover(3.4, -11.5, 2, 1.1, 0.9, D);
  for (const a of [1, 7]) cover(on((a * TAU) / 8, 10.6).x, on((a * TAU) / 8, 10.6).z, 1.2, 1.3, 1.2);
  const parts = [1, 1.9, 6.1, 7, 3, 5, 4];
  const rising = parts.map((k, i): Mover => {
    const a = (k * TAU) / 8,
      p = on(a, i === 6 ? 16.6 : 14.6);
    return {
      size: v3(3.4, 1.4, 0.9), at: [v3(p.x, 0.7, p.z), v3(p.x, -0.78, p.z)], rotation: a + Math.PI / 2, surface: 'cover',
      cycle: { up: 6, down: 3, offset: i * 1.3 }, travel: 0.7,
    };
  });
  return {
    name: 'Cover Circuit', subtitle: 'A ring where the shelter keeps moving.',
    trick: 'Blocks of cover rise and sink in turn. The mark on the floor shows where the next one comes up.',
    floors: 2, heights: [0, D], spawn: v3(0, 0.02, 17), exit: v3(0, 0, 0), exitLabel: 'The core is open',
    solids, movers: [...rising, door(2, 0, 8, 3.2, 3.2), door(2, 0, -8, 3.2, 3.2)], shortcuts: [
      { from: v3(-6, D, -13), to: v3(-6, 0, -17) }, { from: v3(6, D, -13), to: v3(6, 0, -17) },
    ],
    objectives: [
      { id: 1, kind: 'relay', label: 'Lower ring console', position: v3(0, 0, -16.5), seconds: 18, reach: 10, waves: [
        { at: 0.5, enemies: group(['charger', -14, 0, -8], ['scout', 14, 0, -8]) },
        { at: 7, enemies: group(['charger', 14, 0, -8], ['scout', -14, 0, -8]) },
        { at: 13, enemies: group(['scout', 14, 0, -8], ['scout', -14, 0, -8]) },
      ] },
      { id: 2, kind: 'relay', label: 'Upper ring console', position: v3(0, D, -10), requires: 1, seconds: 18, reach: 9, waves: [
        { at: 0.5, enemies: group(['scout', -14, D, -6], ['scout', 14, D, -6]) },
        { at: 7, enemies: group(['charger', -14, D, -6], ['charger', 14, D, -6]) },
        { at: 13, enemies: group(['scout', -14, D, -6], ['scout', 14, D, -6]) },
      ] },
    ],
    encounters: [
      { id: 1, trigger: v3(-14, 0, 4), radius: 8, enemies: group(['scout', -14, 0, -6], ['scout', -10, 0, -10]) },
      { id: 5, trigger: v3(14, 0, 4), radius: 8, enemies: group(['scout', 14, 0, -6], ['scout', 10, 0, -10]) },
      { id: 2, trigger: v3(0, 0, -14), radius: 10, enemies: group(['sentry', 0, 0, -12], ['scout', -8, 0, -12]) },
      { id: 3, after: 1, enemies: group(['sentry', 0, D, -12], ['scout', 6, D, -10]) },
      { id: 4, after: 2, enemies: group(['sentry', 0, 0, -4], ['charger', -4, 0, 0], ['charger', 4, 0, 0]) },
    ],
    checkpoints: [v3(-12, 0, -12), v3(-8, D, -10)],
    terminals: [v3(-4, 0, 18), v3(4, 0, -18), v3(8, D, -9), v3(-4, 0, 10)],
    crates: [v3(8, 0, 16), v3(-17, 0, 6), v3(12, 0, -14), v3(-5, D, -9.2)],
    hazards: [],
    decor: [{ kind: 'clamp', position: v3(0, 8.4, 0), scale: 6.2 }],
  };
}

/** 3. A shaft with four floors round a reactor. Launch pads are the only way up. */
function chamber(): Omit<ProofLevel, 'id' | 'color'> {
  const { solids, floor, wall, cover, ringWall } = draft();
  const [A, B, C] = [4, 8, 12];
  floor(0, 0, 0, 33, 33);
  wall(-16, -16, 16, -16, 18);
  wall(-16, 16, 16, 16, 18);
  wall(-16, -16, -16, 16, 18);
  wall(16, -16, 16, 16, 18);
  // The reactor itself.
  ringWall(2.4, 11.6, 0, undefined, 'glass', 0.4);
  floor(2, A, -12, 26, 6);
  floor(-12, A, 2.6, 7, 17);
  floor(-2, B, 12, 26, 6);
  floor(12, B, -2.6, 7, 17);
  floor(0, C, -12, 30, 6);
  floor(0, C, 0, 9, 9);
  floor(0, C, -6.5, 4, 6);
  cover(-8, 9, 2.6, 1.2, 1);
  cover(8, 9, 2.6, 1.2, 1);
  cover(-9, -8, 1, 1.2, 2.6);
  cover(1, -11.4, 2, 1.1, 0.9, A);
  cover(-12, 1, 2, 1.1, 0.9, A);
  cover(-1, 11.4, 2, 1.1, 0.9, B);
  cover(12, -1, 2, 1.1, 0.9, B);
  cover(-6, -11, 1.8, 1.1, 0.9, C);
  for (const side of [-1, 1]) cover(side * 3, 2.6, 1, 1.1, 1, C);
  const bridge = (relay: number, x: number, z: number, y: number, slideX: number): Mover => ({
    size: v3(4, 0.28, 4.2), at: [v3(x + slideX, y - 0.6, z), v3(x, y - 0.14, z)], surface: 'cover', walkable: true, relay, travel: 1.4,
  });
  return {
    name: 'Gap Chamber', subtitle: 'Four floors around a reactor, and no stairs.',
    trick: 'Step on a pad and it throws you to the next floor. Each console wakes the pad above it.',
    floors: 4, heights: [0, A, B, C], spawn: v3(0, 0.02, 13.5), exit: v3(-12, C, -12), exitLabel: 'The way out is on the top floor',
    solids, movers: [bridge(1, -12, -7.4, A, 0), bridge(2, 12, 7.4, B, 0)],
    shortcuts: [
      { from: v3(8, 0, -4), to: v3(8, A, -11), lift: 14.6 },
      { from: v3(-12, A, 6), to: v3(-10, B, 12), lift: 14.6, relay: 1 },
      { from: v3(12, B, -6), to: v3(10, C, -12), lift: 14.6, relay: 2 },
      { from: v3(-10, A, 10), to: v3(-6, 0, 10) }, { from: v3(8, B, -8), to: v3(6, A, -11) },
      { from: v3(0, C, 4), to: v3(0, 0, 6) }, { from: v3(4, C, 0), to: v3(6, 0, 0) }, { from: v3(-4, C, 0), to: v3(-6, 0, 0) },
      { from: v3(0, A, -10), to: v3(0, 0, -7) }, { from: v3(4, B, 10), to: v3(4, 0, 7) },
    ],
    objectives: [
      { id: 1, kind: 'relay', label: 'First floor console', position: v3(-8, A, -12), seconds: 12, reach: 10, waves: [
        { at: 0.5, enemies: group(['scout', 10, A, -12], ['flyer', 0, 6, -7]) },
        { at: 6, enemies: group(['charger', 12, A, -12], ['flyer', -6, 6.5, -4]) },
      ] },
      { id: 2, kind: 'relay', label: 'Second floor console', position: v3(8, B, 12), requires: 1, seconds: 12, reach: 10, waves: [
        { at: 0.5, enemies: group(['scout', -10, B, 12], ['flyer', 0, 10, 6]) },
        { at: 6, enemies: group(['charger', -12, B, 12], ['flyer', 6, 11, 0]) },
      ] },
      { id: 3, kind: 'relay', label: 'Reactor cap', position: v3(0, C, 0), requires: 2, seconds: 22, reach: 7, waves: [
        { at: 0.5, enemies: group(['flyer', -8, 14, 4], ['flyer', 8, 14, 4]) },
        { at: 9, enemies: group(['scout', -8, C, -12], ['charger', 8, C, -12]) },
        { at: 15, enemies: group(['flyer', 0, 15, 8], ['scout', 10, C, -12]) },
      ] },
    ],
    encounters: [
      { id: 1, trigger: v3(0, 0, 4), radius: 6.5, enemies: group(['scout', -8, 0, -8], ['scout', 6, 0, -10], ['charger', -10, 0, -4]) },
      { id: 2, trigger: v3(8, A, -11), radius: 4, enemies: group(['scout', -8, A, -12], ['flyer', -5, 6.5, -4]) },
      { id: 3, trigger: v3(-10, B, 12), radius: 4, enemies: group(['sentry', 8, B, 12], ['flyer', 0, 10, 6]) },
      { id: 4, trigger: v3(10, C, -12), radius: 4, enemies: group(['sentry', -10, C, -12], ['scout', -4, C, -12]) },
    ],
    checkpoints: [v3(4, A, -12), v3(-6, B, 12), v3(6, C, -12)],
    terminals: [v3(-4, 0, 14.5), v3(12, A, -13.5), v3(-12, B, 13.5), v3(12, C, -13.5)],
    crates: [v3(-13, 0, 13), v3(13, 0, 13), v3(-13, A, 8), v3(13, B, -9)],
    hazards: [{ position: v3(0, 0.04, 0), size: v3(12, 0.08, 12), period: 12, offset: 0, kind: 'vent' }],
    decor: [{ kind: 'reactor', position: v3(0, 0, 0), scale: 2 }],
  };
}

/** 4. A store of tall shelves. Four packets are out there, and each one taken moves the shelves. */
function archive(): Omit<ProofLevel, 'id' | 'color'> {
  const { solids, floor, wall, cover, ramp, box } = draft();
  const D = 3.6;
  floor(0, 0, 0, 45, 41);
  wall(-22, -20, 22, -20, 6);
  wall(-22, 20, 22, 20, 6);
  wall(-22, -20, -22, 20, 6);
  wall(22, -20, 22, 20, 6);
  const shelf = (x: number, z: number, d: number) => box('wall', x, 1.5, z, 2, 3, d);
  for (const x of [-15, -9, -3, 3, 9, 15]) {
    shelf(x, -9.4, 10.8);
    shelf(x, 7.4, 8.8);
  }
  // A walkway above the middle aisle, reached from the east.
  floor(-1, D, -1, 41, 3);
  floor(19.4, D, -1, 4.4, 3);
  ramp(19.4, 4.5, 3.4, 8, 0, D, 'n');
  cover(-6, -1, 0.9, 1.1, 1.1, D);
  cover(6, -1, 0.9, 1.1, 1.1, D);
  cover(-6, 15, 3, 1.2, 1.1);
  cover(6, 15, 3, 1.2, 1.1);
  cover(-12, -17.5, 1.1, 1.2, 2.2);
  cover(6, -17.5, 1.1, 1.2, 2.2);
  // A crate as wide as an aisle stands across its mouth, then slides along to the next one.
  const across = (x: number, z: number, to = x, relay?: number): Mover => ({
    size: v3(4.6, 2.8, 0.9), at: [v3(x, 1.4, z), v3(to, 1.4, z)], surface: 'cover', relay, travel: 1.6,
  });
  const north = -3.2,
    south = 2.2;
  return {
    name: 'Supply Run', subtitle: 'Four packets, and shelves that will not stay put.',
    trick: 'Every packet you take slides the crates along. The way you came in may be shut.',
    floors: 2, heights: [0, D], spawn: v3(0, 0.02, 18), exit: v3(0, 0, 16), exitLabel: 'Bring the packets back to the dock',
    solids,
    movers: [
      across(-18, north, -12, 1), across(-6, north, 0, 1), across(6, north), across(18, north, 12, 2), across(12, north, 18, 2),
      across(-12, south, -6, 1), across(6, south, 0, 2), across(-12, 12.7, -18, 3),
    ],
    shortcuts: [{ from: v3(-18, D, 0), to: v3(-18, 0, 2) }, { from: v3(12, D, 0), to: v3(12, 0, 2) }],
    objectives: [
      { id: 1, kind: 'packet', label: 'Packet 1', position: v3(-19, 0, -17.5), seconds: 6, reach: 5 },
      { id: 2, kind: 'packet', label: 'Packet 2', position: v3(-20, D, -1), requires: 1, seconds: 6, reach: 5 },
      { id: 3, kind: 'packet', label: 'Packet 3', position: v3(19, 0, -17.5), requires: 2, seconds: 6, reach: 5 },
      { id: 4, kind: 'packet', label: 'Packet 4', position: v3(-19, 0, 9), requires: 3, seconds: 6, reach: 5 },
    ],
    encounters: [
      { id: 1, trigger: v3(0, 0, 8), radius: 7, enemies: group(['scout', -4, 0, 0], ['scout', 4, 0, 0], ['charger', 0, 0, 0]) },
      { id: 2, trigger: v3(-12, 0, -8), radius: 5, enemies: group(['charger', -12, 0, -16], ['sentry', -2, 0, -17.5]) },
      { id: 3, after: 1, enemies: group(['charger', -6, 0, -8], ['scout', -6, 0, 0], ['flyer', -10, 4.6, -10]) },
      { id: 4, trigger: v3(18, D, -1), radius: 4, enemies: group(['sentry', -10, D, -1], ['flyer', 0, 5.6, 4], ['scout', 0, D, -1]) },
      { id: 5, after: 2, enemies: group(['flyer', -8, 5, 4], ['flyer', 8, 5, 4], ['charger', 6, 0, 0]) },
      { id: 6, trigger: v3(18, 0, -8), radius: 6, enemies: group(['sentry', 10, 0, -17.5], ['scout', 18, 0, -17.5], ['charger', 14, 0, -17.5]) },
      { id: 7, after: 3, enemies: group(['charger', 12, 0, 0], ['scout', 0, 0, 0], ['flyer', -10, 5, 2]) },
      { id: 8, after: 4, enemies: group(['sentry', 0, 0, 13], ['scout', -8, 0, 17], ['charger', 6, 0, 13]) },
    ],
    checkpoints: [v3(-12, 0, 0), v3(16, D, -1), v3(18, 0, -13)],
    terminals: [v3(-4, 0, 18.5), v3(-14, 0, -18.5), v3(20.5, D, -1), v3(14, 0, -18.5), v3(20, 0, 12)],
    crates: [v3(10, 0, 17), v3(-20, 0, 14), v3(0, 0, -18), v3(-14, D, -1.6)],
    hazards: [],
    decor: [{ kind: 'crane', position: v3(0, 6.2, -9), scale: 1 }, { kind: 'crane', position: v3(8, 6.2, 8), scale: 1 }],
  };
}

/** 5. Open sky, three terraces and a mast in the middle whose beam goes round and round. */
function signal(): Omit<ProofLevel, 'id' | 'color'> {
  const { solids, cover, ramp, octagon, ringWall } = draft();
  const [A, B] = [2.4, 4.8];
  octagon(25, 0);
  octagon(15, A, A);
  octagon(8, B, B - A);
  ringWall(25, 2.6);
  ramp(-17.6, 0, 4, 6, 0, A, 'e');
  ramp(17.6, 0, 4, 6, 0, A, 'w');
  ramp(0, -10.6, 4, 6, A, B, 's');
  // Standing stones: their shade is the only shelter from the beam.
  for (let k = 0; k < 8; k++) {
    const a = ((k + 0.5) * TAU) / 8,
      p = on(a, 20.5);
    cover(p.x, p.z, 1.8, 3.4, 0.9, 0, a);
  }
  for (const k of [1, 3, 5, 7]) {
    const a = (k * TAU) / 8,
      p = on(a, 12.6);
    cover(p.x, p.z, 1.7, 2.8, 0.8, A, a);
  }
  for (const k of [0, 2, 4, 6]) {
    const a = ((k + 1) * TAU) / 8,
      p = on(a, 5.4);
    cover(p.x, p.z, 1.6, 2.4, 0.7, B, a);
  }
  cover(0, 0, 1.4, 1.2, 1.4, B);
  return {
    name: 'Signal Lock', subtitle: 'A hill under open sky, and a light that hunts.',
    trick: 'The beam goes round the mast. It burns, but it cannot pass a standing stone.',
    floors: 3, heights: [0, A, B], spawn: v3(0, 0.02, 22), exit: v3(0, 0, -21), exitLabel: 'The far gate is open',
    solids, movers: [],
    shortcuts: [
      { from: v3(0, B, 6), to: v3(0, A, 10) }, { from: v3(6, B, 0), to: v3(10, A, 0) }, { from: v3(-6, B, 0), to: v3(-10, A, 0) },
      { from: v3(0, A, 14), to: v3(0, 0, 18) }, { from: v3(-10, A, -10), to: v3(-13, 0, -13) }, { from: v3(10, A, -10), to: v3(13, 0, -13) },
      { from: v3(4, A, -14), to: v3(4, 0, -18) },
    ],
    objectives: [
      { id: 1, kind: 'relay', label: 'West emitter', position: v3(-15, 0, -15), seconds: 12, reach: 10, waves: [
        { at: 0.5, enemies: group(['scout', -20, 0, -4], ['charger', -4, 0, -20]) },
        { at: 6, enemies: group(['flyer', -10, 5, -20], ['scout', -4, 0, -20]) },
      ] },
      { id: 2, kind: 'relay', label: 'East emitter', position: v3(9.5, A, 7), requires: 1, seconds: 12, reach: 9, waves: [
        { at: 0.5, enemies: group(['scout', 12, A, -4], ['scout', 2, A, 12]) },
        { at: 6, enemies: group(['charger', 2, A, 12], ['flyer', 14, 7, 10]) },
      ] },
      { id: 3, kind: 'relay', label: 'The mast', position: v3(0, B, 2.4), requires: 2, seconds: 40, reach: 8, waves: [
        { at: 0.5, enemies: group(['scout', 0, A, -14], ['scout', 6, B, -2]) },
        { at: 10, enemies: group(['flyer', -10, 8, 8], ['flyer', 10, 8, 8], ['charger', 0, B, -6]) },
        { at: 21, enemies: group(['sentry', -4, B, -4], ['scout', 0, A, -14]) },
        { at: 30, enemies: group(['charger', 0, B, -6], ['flyer', 0, 9, 12], ['scout', 4, B, -4]) },
      ] },
    ],
    encounters: [
      { id: 1, trigger: v3(-17, 0, 14), radius: 8, enemies: group(['scout', -20, 0, 6], ['scout', -20, 0, -2], ['flyer', -16, 5, 8]) },
      { id: 2, trigger: v3(-14, A, 0), radius: 5, enemies: group(['sentry', 0, A, 12], ['charger', -6, A, 10], ['flyer', -4, 6, 14]) },
      { id: 3, after: 2, enemies: group(['sentry', 0, B, -4], ['scout', -4, B, 4]) },
      { id: 4, after: 3, enemies: group(['charger', -6, 0, -20], ['charger', 6, 0, -20], ['sentry', 0, 0, -20], ['flyer', 0, 5, -18]) },
    ],
    checkpoints: [v3(-20, 0, -8), v3(12, A, -2), v3(2, A, -13)],
    terminals: [v3(4, 0, 22), v3(-10, 0, -20), v3(-12, A, 4), v3(12, A, -5.4), v3(-4, B, 2)],
    crates: [v3(14, 0, 16), v3(-21, 0, 4), v3(-7, A, 9), v3(18, 0, -10)],
    hazards: [],
    sweep: { position: v3(0, 8.4, 0), period: 11, near: 5, reach: 24, width: 0.26 },
    decor: [{ kind: 'dish', position: v3(0, B, 0), scale: 1 }, { kind: 'mast', position: v3(-15, 0, -17), scale: 1 }, { kind: 'mast', position: v3(11.4, A, 8.4), scale: 0.8 }],
  };
}

/** 6. A pit. You come in on its rim, and the guardian stands at the bottom. */
function nexus(): Omit<ProofLevel, 'id' | 'color'> {
  const { solids, floor, cover, ramp, ring, ringWall, octagon, wall } = draft();
  const D = 3.6;
  octagon(15, 0);
  // The rim is in two halves. The bays between them lie as low as the pit, each with one ramp up.
  ring(15, 21, D, [3, 4, 5]);
  ring(15, 21, D, [7, 0, 1]);
  ring(15, 21, 0, [2, 6]);
  ringWall(15.3, D - 0.3, 0, [0, 1, 3, 4, 5, 7]);
  ringWall(21, 9);
  for (const x of [-1, 1]) for (const z of [-1, 1]) wall(x * 15, z * 6.5, x * 21, z * 8.9, D - 0.3);
  ramp(18, 0, 4, 8, 0, D, 'n');
  floor(18, D, -5.6, 5, 3.6);
  ramp(-18, 0, 4, 8, 0, D, 's');
  floor(-18, D, 5.6, 5, 3.6);
  for (let k = 0; k < 6; k++) {
    const p = on(((k + 0.5) * TAU) / 6, 9.4);
    cover(p.x, p.z, 1.7, 4.6, 1.7, 0, ((k + 0.5) * TAU) / 6);
  }
  octagon(2.6, 0.24);
  cover(-5, -16.6, 2, 1.1, 0.9, D);
  cover(-6, 16.6, 2, 1.1, 0.9, D);
  cover(6, 16.6, 2, 1.1, 0.9, D);
  return {
    name: 'Fidelity Core', subtitle: 'The guardian, and three shields to break.',
    trick: 'Each shield falls to one console. Jump over the floor wave, or be up on the rim when it comes.',
    floors: 2, heights: [0, D], spawn: v3(0, D + 0.02, 17), exit: v3(0, D, -18), exitLabel: 'The far side of the rim is open',
    solids, movers: [], shortcuts: [
      { from: v3(0, D, -16), to: v3(0, 0, -12) }, { from: v3(0, D, 16), to: v3(0, 0, 12) },
      { from: v3(-10, D, -12), to: v3(-8, 0, -9) }, { from: v3(10, D, 12), to: v3(8, 0, 9) },
      { from: v3(10, D, -12), to: v3(8, 0, -9) }, { from: v3(-10, D, 12), to: v3(-8, 0, 9) },
    ],
    objectives: [
      { id: 1, kind: 'shield', label: 'North shield', position: v3(0, D, -18.4), seconds: 9, reach: 7 },
      { id: 2, kind: 'shield', label: 'South shield', position: v3(0, D, 18.4), requires: 1, seconds: 9, reach: 7 },
      { id: 3, kind: 'shield', label: 'Pit shield', position: v3(13, 0, 4), requires: 2, seconds: 9, reach: 7 },
    ],
    encounters: [
      { id: 1, trigger: v3(0, 0, 11), radius: 5.5, enemies: group(['guardian', 0, 0.24, 0], ['scout', -8, 0, 4], ['charger', 8, 0, 4]) },
    ],
    checkpoints: [v3(18, 0, 6), v3(-12, D, 13)],
    terminals: [v3(-4, D, 19.4), v3(4, D, -19.4), v3(-19.6, 0, -5.4), v3(19.6, 0, 5.4)],
    crates: [v3(-12, 0, -4), v3(12, 0, -4), v3(-13, D, -13), v3(13, D, 13)],
    hazards: [],
    decor: [{ kind: 'core', position: v3(0, 9.4, 0), scale: 5 }],
  };
}

const COLORS = [0x2f9e8f, 0x3b7fc4, 0x8a5fc0, 0xd08a2e, 0x4f8f4a, 0xc7553f];
const PLANS = [fork, circuit, chamber, archive, signal, nexus];

export function createLevel(stage = 1): ProofLevel {
  const id = Math.max(1, Math.min(6, Math.trunc(stage) || 1));
  return { id, color: COLORS[id - 1], ...PLANS[id - 1]() };
}
