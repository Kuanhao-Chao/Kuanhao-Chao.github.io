/**
 * The rules of Jetpack Joyride: no page, no clock, no drawing.
 *
 * The world is a corridor `H` units high. The flyer is always at world x = `d`, the distance flown, and
 * only chooses a height. Everything that moves is a function of `d` (a missile also of the height it
 * aimed at), so a course is a fixed thing in space: it can be flown ahead of time, and is, by `passable`.
 */

export const DT = 1 / 60;
/** The corridor, and the flyer's radius. */
export const H = 560;
export const R = 17;
export const GRAVITY = 1700;
export const LIFT = 2000;
export const RISE = 480;
export const FALL = 560;
/** What a current adds to the fall. */
export const PUSH = 750;
export const BAR = 7;
export const BEAM = 13;
export const MISSILE = 13;
/** A missile starts this far ahead at 320 units a second, further when faster, and comes at this part of the flyer's speed. */
const AHEAD = 760;
const CLOSING = 0.9;
/** Endless changes place this often. */
export const PLACE = 3200;
const SAFE_SECONDS = 1.1;
const MAGNET_SECONDS = 6;
const CLOSE = 13;

export type FlightId = number | 'endless';
export type Look = 'bar' | 'gate' | 'rotor';
export type Danger = Look | 'beam' | 'missile' | 'flow';
export type Letter = 'A' | 'C' | 'G' | 'T';

interface Hazard0 { id: number; closest: number; passed: boolean }
/** A charged bar: `sway` moves it up and down and `spin` turns it, both with the distance flown. */
export interface Bar extends Hazard0 { kind: 'bar'; look: Look; x: number; y: number; half: number; angle: number; spin: number; sway: number; period: number; phase: number }
/** A beam across the whole corridor: a warning from `warnAt`, on from `onAt` to `offAt`. */
export interface Beam extends Hazard0 { kind: 'beam'; y: number; warnAt: number; onAt: number; offAt: number }
/** Follows the flyer's height until `lockAt`, leaves at `goAt`. */
export interface Missile extends Hazard0 { kind: 'missile'; y: number; warnAt: number; lockAt: number; goAt: number; ahead: number }
export type Hazard = Bar | Beam | Missile;
export interface Flow { x: number; end: number; push: number }
export interface Base { id: number; x: number; y: number; letter: Letter; gold: boolean; gone: boolean }
export interface Power { id: number; kind: 'shield' | 'magnet'; x: number; y: number }
export type Point = readonly [x: number, y: number];
export interface Goal { label: string; kind: 'bases' | 'gold' | 'shield' | 'near' | 'row' | 'places'; target: number; done: number; met: boolean }
export type JetEvent =
  | { type: 'base'; gold: boolean; x: number; y: number }
  | { type: 'shield' | 'magnet' | 'near' | 'hit' | 'lost' | 'won' | 'missed' | 'lock' | 'beam' }
  | { type: 'place'; place: number };

export interface GameState {
  status: 'ready' | 'playing' | 'paused' | 'won' | 'lost';
  flight: FlightId;
  seed: number;
  practice: boolean;
  rng: number;
  nextId: number;
  d: number;
  time: number;
  y: number;
  vy: number;
  hold: boolean;
  shield: boolean;
  /** Seconds left in which nothing hurts. */
  safe: number;
  magnet: number;
  hazards: Hazard[];
  flows: Flow[];
  bases: Base[];
  powers: Power[];
  /** One way through, for practice. */
  way: Point[];
  builtTo: number;
  finish: number;
  /** The patterns still to come up, and the ones built. */
  bag: string[];
  stretches: number;
  /** Stretches that had to fall back to the plainest pattern. */
  plain: number;
  marks: { from: number; end: number; name: string }[];
  place: number;
  taken: number;
  gold: number;
  chain: number;
  longest: number;
  near: number;
  hits: number;
  points: number;
  score: number;
  goals: Goal[];
}

export interface Flight { name: string; place: string; idea: string; brings: Danger; speed: number; ease: number; stretches: number; seed: number; goals: readonly [string, Goal['kind'], number][] }
export const FLIGHTS: readonly Flight[] = [
  { name: 'Launch', place: 'Membrane', idea: 'Hold to rise, let go to fall. Fly round the charged bars.', brings: 'bar', speed: 290, ease: 1.22, stretches: 16, seed: 11, goals: [['Take 40 bases', 'bases', 40], ['Take 3 gold ones', 'gold', 3], ['Arrive with your shield', 'shield', 1]] },
  { name: 'Sliding doors', place: 'Microtubules', idea: 'Doors move while you fly. Aim for where the gap will be.', brings: 'gate', speed: 305, ease: 1.14, stretches: 18, seed: 12, goals: [['Take 50 bases', 'bases', 50], ['Take 3 gold ones', 'gold', 3], ['Arrive with your shield', 'shield', 1]] },
  { name: 'Beams', place: 'Mitochondrion', idea: 'A dashed line is a warning. Leave it before it turns solid.', brings: 'beam', speed: 320, ease: 1.08, stretches: 16, seed: 13, goals: [['Take 55 bases', 'bases', 55], ['20 bases in a row', 'row', 20], ['Arrive with your shield', 'shield', 1]] },
  { name: 'Missiles', place: 'Golgi', idea: 'The marker follows you, then locks. Move once it has locked.', brings: 'missile', speed: 330, ease: 1.04, stretches: 17, seed: 14, goals: [['Take 60 bases', 'bases', 60], ['Pass close to 4 dangers', 'near', 4], ['Arrive with your shield', 'shield', 1]] },
  { name: 'Rotors', place: 'Nuclear pore', idea: 'A turning bar needs room at both ends. Go over it or under it.', brings: 'rotor', speed: 340, ease: 1, stretches: 18, seed: 15, goals: [['Take 65 bases', 'bases', 65], ['Take 6 gold ones', 'gold', 6], ['Arrive with your shield', 'shield', 1]] },
  { name: 'Currents', place: 'Nucleus', idea: 'Arrows push you up or down. Hold more, or less, to stay level.', brings: 'flow', speed: 350, ease: 1, stretches: 20, seed: 16, goals: [['Take 70 bases', 'bases', 70], ['30 bases in a row', 'row', 30], ['Arrive with your shield', 'shield', 1]] },
];
/** The same three for every endless run. */
const ENDLESS_GOALS: Flight['goals'] = [['See all six places', 'places', 6], ['Take 100 bases', 'bases', 100], ['25 bases in a row', 'row', 25]];

const TAU = Math.PI * 2;
const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));
const LETTERS: readonly Letter[] = ['A', 'C', 'G', 'T'];

/** Units a second. It depends on the distance alone, so time and distance are the same thing. */
export const speedAt = (flight: FlightId, d: number): number =>
  flight === 'endless' ? Math.min(520, 300 + d / 130) : FLIGHTS[flight - 1].speed + Math.min(40, d / 400);
export const placeAt = (flight: FlightId, d: number): number => (flight === 'endless' ? Math.floor(Math.max(0, d) / PLACE) % FLIGHTS.length : flight - 1);
export const timesOf = (state: Pick<GameState, 'chain'>): number => Math.min(4, 1 + Math.floor(state.chain / 5));

// ------------------------------------------------------------------ dangers

export function barAt(bar: Bar, d: number) {
  const moved = d - bar.x;
  const angle = bar.angle + bar.spin * moved;
  const y = bar.y + (bar.sway ? Math.sin((moved / bar.period) * TAU + bar.phase) * bar.sway : 0);
  const [dx, dy] = [Math.cos(angle) * bar.half, Math.sin(angle) * bar.half];
  return { x1: bar.x - dx, y1: y - dy, x2: bar.x + dx, y2: y + dy };
}
export const missileX = (missile: Missile, d: number): number => missile.goAt + missile.ahead - Math.max(0, d - missile.goAt) * CLOSING;
export const isOn = (beam: Beam, d: number): boolean => d >= beam.onAt && d < beam.offAt;

function toSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const [dx, dy] = [x2 - x1, y2 - y1];
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(px - x1 - t * dx, py - y1 - t * dy);
}
/** Room between the flyer at this distance and height and the danger. Zero or less is a hit. */
export function clearance(hazard: Hazard, d: number, y: number): number {
  if (hazard.kind === 'bar') {
    if (Math.abs(hazard.x - d) > hazard.half + 60) return Infinity;
    const { x1, y1, x2, y2 } = barAt(hazard, d);
    return toSegment(d, y, x1, y1, x2, y2) - R - BAR;
  }
  if (hazard.kind === 'beam') return isOn(hazard, d) ? Math.abs(y - hazard.y) - R - BEAM : Infinity;
  return d < hazard.goAt ? Infinity : Math.hypot(missileX(hazard, d) - d, hazard.y - y) - R - MISSILE;
}
const isPast = (hazard: Hazard, d: number): boolean =>
  hazard.kind === 'bar' ? hazard.x + hazard.half < d - R : hazard.kind === 'beam' ? d >= hazard.offAt : missileX(hazard, d) < d - R - MISSILE;

/** How far the flyer has to be for a hazard to be behind it, with room to spare. */
const goneAt = (h: Hazard): number =>
  h.kind === 'bar' ? h.x + h.half + R + BAR + MARGIN : h.kind === 'beam' ? h.offAt : h.goAt + (h.ahead + R + MISSILE + MARGIN) / (1 + CLOSING);

/** One step of flight. Everything that asks where the flyer would be asks this. */
function fly(body: { y: number; vy: number }, hold: boolean, push: number, dt: number) {
  body.vy = clamp(body.vy + (push + (hold ? -LIFT : GRAVITY)) * dt, -RISE, FALL);
  body.y += body.vy * dt;
  if (body.y <= R || body.y >= H - R) { body.y = clamp(body.y, R, H - R); body.vy = 0; }
}
const pushAt = (flows: readonly Flow[], d: number): number => { for (const flow of flows) if (d >= flow.x && d < flow.end) return flow.push; return 0; };
function aim(missile: Missile, d: number, y: number, dt: number) {
  if (d >= missile.warnAt && d < missile.lockAt) missile.y += (y - missile.y) * Math.min(1, 7 * dt);
}

// ------------------------------------------------------------ the way through

interface Draft { end: number; hazards: Hazard[]; flows: Flow[]; ways: Point[][] }

const heightOn = (way: readonly Point[], x: number): number => {
  if (x <= way[0][0]) return way[0][1];
  for (let i = 1; i < way.length; i++) if (x <= way[i][0]) {
    const [[x0, y0], [x1, y1]] = [way[i - 1], way[i]];
    return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0 || 1);
  }
  return way[way.length - 1][1];
};

/** Room the test pilot must leave, beyond what the player needs, and how often it may change its mind. */
const MARGIN = 7;
const HANDS = 5;
/** Flies one way through a stretch with the game's own physics. Returns the path, or null after a touch. */
function flown(draft: Draft, way: readonly Point[], from: number, begin: readonly [y: number, vy: number], flight: FlightId, at?: Point): 'clear' | 'touched' | null {
  const body = { y: begin[0], vy: begin[1] };
  const hazards = draft.hazards.map((h) => (h.kind === 'missile' ? { ...h } : h));
  let hold = false;
  let touched = false;
  let frame = 0;
  for (let d = from; d < draft.end; frame++) {
    if (frame % HANDS === 0) hold = body.vy > clamp((heightOn(way, d + 38) - body.y) * 6, -RISE, FALL);
    d += speedAt(flight, d) * DT;
    fly(body, hold, pushAt(draft.flows, d), DT);
    for (const h of hazards) {
      if (h.kind === 'missile') aim(h, d, body.y, DT);
      if (clearance(h, d, body.y) <= MARGIN) return null;
    }
    if (at && Math.hypot(at[0] - d, at[1] - body.y) < R + 6) touched = true;
  }
  return touched ? 'touched' : 'clear';
}
const BEGINS: readonly (readonly [number, number])[] = [R, H * 0.3, H / 2, H * 0.7, H - R].flatMap((y) => [[y, 0], [y, -RISE * 0.7], [y, FALL * 0.7]] as const);
/**
 * True when a stretch can be flown from its beginning at any height, rising, level or falling. The pilot is
 * wider than the player and slower to act. Each stretch begins where the last one was left, at whatever
 * height, so a course of passable stretches is passable.
 */
function passable(draft: Draft, from: number, flight: FlightId): boolean {
  return BEGINS.every((begin) => draft.ways.some((way) => flown(draft, way, from, begin, flight)));
}

// ----------------------------------------------------------------- patterns

interface Kit { x: number; k: number; pick(low: number, high: number): number; chance(p: number): boolean }
const HAZARD = { id: 0, closest: Infinity, passed: false } as const;
const bar = (x: number, y: number, half: number, angle: number, look: Look = 'bar', more: Partial<Bar> = {}): Bar => ({ ...HAZARD, kind: 'bar', look, x, y, half, angle, spin: 0, sway: 0, period: 1, phase: 0, ...more });
/** Stands on the floor (or hangs, when `down`), `size` long. It starts outside, so a sway shows no end. */
const post = (x: number, size: number, down = false, lean = 0): Bar => { const half = (size + 40) / 2; return bar(x, down ? size - half : H - size + half, half, Math.PI / 2 + lean); };
const door = (x: number, y: number, gap: number, more: Partial<Bar> = {}): Bar[] => {
  const half = (H + 200) / 2;
  return [bar(x, y - gap / 2 - half, half, Math.PI / 2, 'gate', more), bar(x, y + gap / 2 + half, half, Math.PI / 2, 'gate', more)];
};
const beam = (y: number, onAt: number, long: number, k: number): Beam => ({ ...HAZARD, kind: 'beam', y, warnAt: onAt - 420 * k, onAt, offAt: onAt + long });
const missile = (lockAt: number, k: number): Missile => ({ ...HAZARD, kind: 'missile', y: H / 2, warnAt: lockAt - 330 * k, lockAt, goAt: lockAt + 95 * k, ahead: AHEAD * k });
const ROWS = [70, 175, 280, 385, 490];
type Pattern = (kit: Kit) => Omit<Draft, 'flows'> & { flows?: Flow[] };

/** Written for one way up. `turned` flips half of them, so no height is ever the safe one. */
const PATTERNS: Record<string, Pattern> = {
  posts({ x, k, pick, chance }) {
    const count = chance(0.5) ? 3 : 2;
    const gap = pick(315, 355) * k;
    const hazards: Bar[] = [];
    const way: Point[] = [];
    for (let i = 0; i < count; i++) {
      const size = pick(225, 285);
      hazards.push(post(x + i * gap, size, i % 2 === 1, pick(-0.12, 0.12)));
      way.push([x + i * gap, i % 2 ? size + (H - size) / 2 : (H - size) / 2]);
    }
    return { end: x + (count - 1) * gap + 60, hazards, ways: [way] };
  },
  slants({ x, k, pick, chance }) {
    const gap = pick(340, 380) * k;
    const lean = pick(0.5, 1) * (chance(0.5) ? 1 : -1);
    const [a, b] = [pick(120, 150), pick(120, 150)];
    const [y1, y2] = [pick(135, 175), H - pick(135, 175)];
    return {
      end: x + gap + b * 0.8,
      hazards: [bar(x, y1, a, lean), bar(x + gap, y2, b, -lean), post(x + gap * 0.5, pick(45, 80), true)],
      ways: [[[x, (y1 + 90 + H) / 2 + 10], [x + a * 0.6, (y1 + 90 + H) / 2 + 10], [x + gap - 40 * k, (y2 - 90) / 2 - 10], [x + gap + b, (y2 - 90) / 2 - 10]]],
    };
  },
  lanes({ x, k, pick }) {
    const half = pick(130, 170) * k;
    const y = pick(215, 330);
    const [low, high] = [pick(70, 95), pick(70, 95)];
    const mid = x + half;
    return {
      end: x + half * 2 + 40,
      hazards: [bar(mid, y, half, pick(-0.12, 0.12)), post(mid - half * 0.35, y > 272 ? high : low, y > 272), post(mid + half * 0.75, 60, y <= 272)],
      ways: y > 272 ? [[[x - 20, (y + H) / 2 + 6]], [[x - 20, (y + high) / 2]]] : [[[x - 20, y / 2 - 6]], [[x - 20, (y + H - low) / 2]]],
    };
  },
  stairs({ x, k, pick }) {
    const gap = pick(205, 235) * k;
    const lean = pick(0.35, 0.8);
    const hazards = [0, 1, 2].map((i) => bar(x + i * gap, 130 + i * 145, pick(62, 78), lean));
    return {
      end: x + 2 * gap + 70,
      hazards,
      ways: [[[x, 250], [x + gap, 385], [x + 2 * gap, 508]], [[x, 45], [x + gap, 172], [x + 2 * gap, 310]]],
    };
  },
  funnel({ x, k, pick }) {
    const y = pick(190, 370);
    const gap = pick(150, 175);
    const lean = pick(0.55, 0.8);
    const half = 118;
    const [dx, dy] = [Math.cos(lean) * half, Math.sin(lean) * half];
    const mouth = x + dx * 2;
    return {
      end: mouth + 110 * k,
      hazards: [bar(x + dx, y - gap / 2 - dy, half, lean), bar(x + dx, y + gap / 2 + dy, half, -lean), post(mouth + 20, Math.max(40, y - gap / 2 - 10), true), post(mouth + 20, Math.max(40, H - y - gap / 2 - 10))],
      ways: [[[x, y], [mouth + 60, y]]],
    };
  },
  doors({ x, k, pick, chance }) {
    const gap = pick(335, 375) * k;
    const y1 = pick(120, 440);
    const y2 = chance(0.5) ? clamp(y1 + pick(90, 170), 110, 450) : clamp(y1 - pick(90, 170), 110, 450);
    return { end: x + gap + 40, hazards: [...door(x, y1, pick(165, 185)), ...door(x + gap, y2, pick(165, 185))], ways: [[[x - 30, y1], [x + 30, y1], [x + gap - 30, y2], [x + gap + 30, y2]]] };
  },
  lift({ x, k, pick, chance }) {
    const move = { sway: pick(70, 105), period: pick(620, 820) * k, phase: pick(0, TAU) };
    const y = pick(210, 350);
    const at = y + Math.sin(move.phase) * move.sway;
    const extra = chance(0.5) ? [bar(x + 210 * k, at > H / 2 ? 330 : 230, 70, pick(0.4, 1.2))] : [];
    return { end: x + (extra.length ? 300 : 40) * k, hazards: [...door(x, y, pick(170, 190), move), ...extra], ways: [[[x - 30, at], [x + 40, at], ...(extra.length ? [[x + 210 * k, at > H / 2 ? 480 : 80] as Point] : [])]] };
  },
  lifts({ x, k, pick }) {
    const gap = pick(320, 360) * k;
    const move = { sway: pick(75, 105), period: pick(620, 760) * k, phase: pick(0, TAU) };
    const other = { ...move, phase: move.phase + Math.PI * pick(0.6, 1.4) };
    const [y1, y2] = [280 + Math.sin(move.phase) * move.sway, 280 + Math.sin(other.phase) * other.sway];
    return { end: x + gap + 40, hazards: [...door(x, 280, 180, move), ...door(x + gap, 280, 180, other)], ways: [[[x - 30, y1], [x + 30, y1], [x + gap - 30, y2], [x + gap + 30, y2]]] };
  },
  sheet({ x, k, pick }) {
    const free = Math.floor(pick(0, 4.999));
    const on = x + 60 * k;
    const long = pick(230, 300) * k;
    const beams = ROWS.filter((_, i) => i !== free).map((y) => beam(y, on, long, k));
    // One row may stay dark: a second place to hide, nearer to some heights.
    const spare = beams.length > 3 ? beams.splice(Math.floor(pick(0, beams.length - 0.001)), 1) : [];
    return { end: on + long + 10, hazards: beams, ways: [[[x, ROWS[free]]], ...spare.map((one) => [[x, one.y] as Point])] };
  },
  switch({ x, k, pick }) {
    const [on, long] = [x + 60 * k, pick(190, 230) * k];
    const next = on + long + pick(290, 330) * k;
    return {
      end: next + long + 10,
      hazards: [...[280, 385, 490].map((y) => beam(y, on, long, k)), ...[70, 175, 280].map((y) => beam(y, next, long, k))],
      ways: [[[x, 120], [on + long, 120], [next - 10, 440], [next + long, 440]]],
    };
  },
  shutters({ x, k, pick }) {
    const long = pick(330, 400) * k;
    const lean = pick(0.5, 1.1);
    return {
      end: x + long + 80 * k,
      hazards: [beam(70, x, long, k), beam(490, x, long, k), bar(x + 90 * k, 175, 62, lean), bar(x + long * 0.85, 375, 62, -lean)],
      ways: [[[x + 40 * k, 340], [x + 130 * k, 340], [x + long * 0.8, 200], [x + long + 40 * k, 200]]],
    };
  },
  missile({ x, k, pick }) {
    const lock = x + 90 * k;
    const y = pick(250, 310);
    const at = lock + 95 * k + (AHEAD * k) / (1 + CLOSING);
    const turn = lock + 60 * k;
    const [high, low] = [90, H - 90];
    return {
      end: at + 60,
      hazards: [missile(lock, k), bar(at - 60, y, pick(85, 120), pick(-0.5, 0.5))],
      ways: [[[x, high], [turn, high], [at - 190 * k, low], [at, low]], [[x, low], [turn, low], [at - 190 * k, high], [at, high]], [[x, high]], [[x, low]]],
    };
  },
  missiles({ x, k, pick }) {
    const [one, two] = [x + 80 * k, x + 80 * k + pick(250, 300) * k];
    const at = two + 95 * k + (AHEAD * k) / (1 + CLOSING);
    const [a, b] = [pick(110, 170), H - pick(110, 170)];
    const zig = (p: number, q: number): Point[] => [[x, p], [one + 40 * k, p], [one + 200 * k, q], [two + 40 * k, q], [two + 200 * k, p], [at, p]];
    return { end: at + 60, hazards: [missile(one, k), missile(two, k), post(two + 20, pick(50, 70)), post(two + 20, pick(50, 70), true)], ways: [zig(a, b), zig(b, a)] };
  },
  sniper({ x, k, pick }) {
    const lock = x + 330 * k;
    const at = lock + 95 * k + (AHEAD * k) / (1 + CLOSING);
    const y = pick(180, 380);
    return {
      end: at + 60,
      hazards: [...door(lock - 40 * k, y, 185), missile(lock, k), post(at + 10, pick(150, 190), y > H / 2)],
      ways: [[[lock - 80 * k, y], [lock + 30 * k, y], [lock + 220 * k, y > H / 2 ? 330 : 80], [at, y > H / 2 ? 330 : 80]], [[lock - 80 * k, y], [lock + 30 * k, y], [lock + 220 * k, y > H / 2 ? 480 : 230], [at, y > H / 2 ? 480 : 230]]],
    };
  },
  rotor({ x, k, pick, chance }) {
    const half = pick(105, 130);
    const y = pick(235, 325);
    const spin = ((chance(0.5) ? 1 : -1) * TAU) / (pick(640, 860) * k);
    const mid = x + half;
    return { end: x + half * 2 + 20, hazards: [bar(mid, y, half, pick(0, Math.PI), 'rotor', { spin }), post(mid, 40, chance(0.5))], ways: [[[mid - 70, (y - half) / 2 + 10]], [[mid - 70, (y + half + H) / 2 - 10]]] };
  },
  rotors({ x, k, pick }) {
    const gap = pick(365, 405) * k;
    const spin = TAU / (pick(620, 800) * k);
    const [a, b] = [pick(115, 135), pick(115, 135)];
    return {
      end: x + 100 + gap + b,
      hazards: [bar(x + 100, 165, a, pick(0, Math.PI), 'rotor', { spin }), bar(x + 100 + gap, H - 165, b, pick(0, Math.PI), 'rotor', { spin: -spin })],
      ways: [[[x + 20, 450], [x + 180, 450], [x + 20 + gap, 110], [x + 180 + gap, 110]]],
    };
  },
  mill({ x, k, pick, chance }) {
    const y = pick(150, 410);
    const gap = pick(370, 410) * k;
    const spin = ((chance(0.5) ? 1 : -1) * TAU) / (pick(620, 800) * k);
    const half = pick(100, 120);
    return {
      end: x + gap + half + 20,
      hazards: [...door(x, y, 185), bar(x + gap, 280, half, pick(0, Math.PI), 'rotor', { spin })],
      ways: [[[x - 30, y], [x + 30, y], [x + gap - 70, 75], [x + gap + 90, 75]], [[x - 30, y], [x + 30, y], [x + gap - 70, 485], [x + gap + 90, 485]]],
    };
  },
  draft({ x, k, pick }) {
    const gap = pick(365, 405) * k;
    const [y1, y2] = [pick(280, 430), pick(150, 330)];
    return { end: x + gap + 60 * k, flows: [{ x: x - 130 * k, end: x + gap + 50 * k, push: -PUSH }], hazards: [...door(x, y1, 190), ...door(x + gap, y2, 190)], ways: [[[x - 30, y1], [x + 30, y1], [x + gap - 30, y2], [x + gap + 30, y2]]] };
  },
  drop({ x, k, pick }) {
    const gap = pick(285, 320) * k;
    const [a, b] = [pick(230, 280), pick(230, 280)];
    return { end: x + gap + 60, flows: [{ x: x - 120 * k, end: x + gap + 40, push: PUSH }], hazards: [post(x, a), post(x + gap, b, true)], ways: [[[x, (H - a) / 2], [x + gap, (H + b) / 2]]] };
  },
  whirl({ x, k, pick }) {
    const half = pick(100, 118);
    const spin = TAU / (pick(660, 820) * k);
    const mid = x + 130 * k;
    return { end: mid + half + 80 * k, flows: [{ x: x - 60 * k, end: mid + half + 70 * k, push: PUSH }], hazards: [bar(mid, 300, half, pick(0, Math.PI), 'rotor', { spin }), post(mid + half * 0.9, 55)], ways: [[[mid - 70, 85]], [[mid - 60, 478], [mid + half * 0.9, 460]]] };
  },
};

/** What each flight adds, easiest first. It opens with those, and then mixes in the flights before it. */
const NEW: readonly (readonly string[])[] = [
  ['slants', 'posts', 'lanes', 'stairs', 'funnel'],
  ['doors', 'lift', 'lifts'],
  ['sheet', 'switch', 'shutters'],
  ['missile', 'missiles', 'sniper'],
  ['rotor', 'rotors', 'mill'],
  ['draft', 'drop', 'whirl'],
];

function turned(draft: Draft): Draft {
  const up = (y: number) => H - y;
  return {
    end: draft.end,
    flows: draft.flows.map((flow) => ({ ...flow, push: -flow.push })),
    ways: draft.ways.map((way) => way.map(([x, y]) => [x, up(y)] as const)),
    hazards: draft.hazards.map((h) => (h.kind === 'bar' ? { ...h, y: up(h.y), angle: -h.angle, spin: -h.spin, phase: h.phase + Math.PI } : { ...h, y: up(h.y) })),
  };
}

// ------------------------------------------------------------------ course

function random(state: GameState): number {
  state.rng = (state.rng + 0x6d2b79f5) | 0;
  let t = Math.imul(state.rng ^ (state.rng >>> 15), 1 | state.rng);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function shuffle<T>(state: GameState, list: T[]): T[] {
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(random(state) * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  return list;
}

/** The next pattern: a shuffled bag, so that nothing is missing for long and nothing comes in a run. */
function nextPattern(state: GameState): string {
  const place = placeAt(state.flight, state.builtTo);
  if (!state.bag.length) {
    const later = state.flight === 'endless' && state.builtTo > PLACE * FLIGHTS.length;
    const older = NEW.slice(0, later ? NEW.length : place).flat();
    if (!state.stretches && state.flight !== 'endless') state.bag = [...NEW[place].slice(0, 3)].reverse();
    else state.bag = shuffle(state, [...NEW[place], ...NEW[place], ...shuffle(state, older).slice(0, 4)]);
    if (state.bag.at(-1) === state.marks.at(-1)?.name) state.bag.unshift(state.bag.pop()!);
  }
  // Two of one kind in a row wait for each other.
  const last = state.marks.at(-1)?.name;
  const at = state.bag.findLastIndex((name) => name !== last);
  return state.bag.splice(at < 0 ? state.bag.length - 1 : at, 1)[0];
}

/** Adds one stretch: a rest, a pattern that has been flown from every height, its bases and its gifts. */
function extend(state: GameState) {
  const { flight } = state;
  const begin = state.builtTo;
  const speed = speedAt(flight, begin);
  const k = (speed / 320) * (flight === 'endless' ? Math.max(1, 1.12 - begin / 60000) : FLIGHTS[flight - 1].ease);
  const x = begin + speed * (0.74 + random(state) * 0.12) + 40;
  const name = nextPattern(state);
  const flip = state.stretches % 2 === (state.seed & 1);
  const kit: Kit = { x, k, pick: (low, high) => low + random(state) * (high - low), chance: (p) => random(state) < p };
  const make = (pattern: string): Draft => {
    const one = PATTERNS[pattern](kit);
    // A stretch is over when everything in it is behind the flyer, or the next one would begin beside it.
    const draft = { ...one, flows: one.flows ?? [], end: Math.max(one.end, ...one.hazards.map(goneAt)) };
    return flip ? turned(draft) : draft;
  };
  let made = name;
  let draft = make(name);
  for (let tries = 0; !passable(draft, begin, flight); tries++) {
    if (tries > 40) { made = 'posts'; state.plain++; }
    if (tries > 80) { draft = { end: x + 100, flows: [], hazards: [], ways: [[[x, H / 2]]] }; break; }
    draft = make(made);
  }
  state.stretches++;
  for (const hazard of draft.hazards) hazard.id = state.nextId++;
  state.hazards.push(...draft.hazards);
  state.flows.push(...draft.flows);
  const way = draft.ways[0];
  const before = state.way.at(-1) ?? [begin, H / 2];
  state.way.push(...(before[0] < begin ? [[begin, before[1]] as Point] : []), ...way, ...(way[way.length - 1][0] < draft.end ? [[draft.end, way[way.length - 1][1]] as Point] : []));
  layBases(state, draft, begin, k);
  // The gifts lie on the way through, where a player who is in trouble will be.
  const gift = state.stretches % 7 === 4 ? 'shield' : state.stretches % 7 === 0 ? 'magnet' : null;
  if (gift) state.powers.push({ id: state.nextId++, kind: gift, x: begin + 60, y: clamp(heightOn(state.way, begin + 60), 60, H - 60) });
  state.marks.push({ from: x - 40, end: draft.end, name: made });
  state.builtTo = draft.end;
  if (flight !== 'endless' && state.stretches >= FLIGHTS[flight - 1].stretches) { state.finish = state.builtTo + speed * 1.1; state.builtTo = Infinity; }
}

/** Rows of bases along the way through, and now and then a gold one off it that has been reached in a test. */
function layBases(state: GameState, draft: Draft, begin: number, k: number) {
  const { flight } = state;
  const step = 44 * k;
  const count = 5 + Math.floor(random(state) * 3);
  const first = begin + 110 * k + random(state) * Math.max(0, draft.end - begin - 150 * k - count * step);
  for (let i = 0; i < count; i++) {
    const x = first + i * step;
    const y = heightOn(draft.ways[0], x);
    const room = Math.min(...draft.hazards.map((h) => (h.kind === 'bar' ? clearance(h, x, y) : Infinity)));
    if (room > 4) state.bases.push({ id: state.nextId++, x, y, letter: LETTERS[Math.floor(random(state) * 4)], gold: false, gone: false });
  }
  if (random(state) < 0.25) return;
  for (let tries = 0; tries < 24; tries++) {
    const x = begin + 160 * k + random(state) * Math.max(1, draft.end - begin - 230 * k);
    const y = R + 14 + random(state) * (H - 2 * R - 28);
    const usual = heightOn(draft.ways[0], x);
    if (Math.abs(y - usual) < 95) continue;
    const reach = 150 * k;
    const detours = draft.ways.map((way): Point[] => [...way.filter(([at]) => at < x - reach), [x - 24, y], [x + 24, y], ...way.filter(([at]) => at > x + reach)]);
    if (![H * 0.25, H * 0.75].every((from) => detours.some((way) => flown(draft, way, begin, [from, 0], flight, [x, y]) === 'touched'))) continue;
    state.bases.push({ id: state.nextId++, x, y, letter: 'G', gold: true, gone: false });
    return;
  }
}

/** Every danger of a course, for looking at it whole. */
export function wholeCourse(flight: FlightId, seed?: number, to = Infinity): GameState {
  const state = createGame({ flight, seed });
  while (state.builtTo < to) extend(state);
  return state;
}

// --------------------------------------------------------------------- run

export function createGame({ flight = 1, seed, practice = false }: { flight?: FlightId; seed?: number; practice?: boolean } = {}): GameState {
  const own = flight === 'endless' ? (seed ?? 1) >>> 0 : FLIGHTS[flight - 1].seed;
  return {
    status: 'ready', flight, seed: own, practice, rng: own | 0, nextId: 1,
    d: 0, time: 0, y: H * 0.55, vy: 0, hold: false, shield: true, safe: 0, magnet: 0,
    hazards: [], flows: [], bases: [], powers: [], way: [[0, H * 0.55]], builtTo: 420, finish: Infinity,
    bag: [], stretches: 0, plain: 0, marks: [], place: placeAt(flight, 0),
    taken: 0, gold: 0, chain: 0, longest: 0, near: 0, hits: 0, points: 0, score: 0,
    goals: (flight === 'endless' ? ENDLESS_GOALS : FLIGHTS[flight - 1].goals).map(([label, kind, target]) => ({ label, kind, target, done: 0, met: false })),
  };
}
export function startGame(state: GameState) { if (state.status === 'ready' || state.status === 'paused') state.status = 'playing'; }
export function pauseGame(state: GameState) { if (state.status === 'playing') { state.status = 'paused'; state.hold = false; } }
export function setHold(state: GameState, on: boolean) { state.hold = on && state.status === 'playing'; }

const doneOf = (state: GameState, kind: Goal['kind']): number =>
  kind === 'bases' ? state.taken : kind === 'gold' ? state.gold : kind === 'near' ? state.near : kind === 'row' ? state.longest : kind === 'places' ? 1 + Math.floor(state.d / PLACE) : Number(state.shield);

export function step(state: GameState, dt = DT): JetEvent[] {
  const events: JetEvent[] = [];
  if (state.status !== 'playing' || !(dt > 0)) return events;
  dt = Math.min(dt, 0.05);
  const from = state.d;
  while (state.builtTo < state.d + 1700) extend(state);
  state.time += dt;
  state.d += speedAt(state.flight, state.d) * dt;
  state.safe = Math.max(0, state.safe - dt);
  state.magnet = Math.max(0, state.magnet - dt);
  const { d } = state;
  fly(state, state.hold, pushAt(state.flows, d), dt);

  let hit = false;
  for (const hazard of state.hazards) {
    if (hazard.kind === 'missile') { aim(hazard, d, state.y, dt); if (from < hazard.lockAt && d >= hazard.lockAt) events.push({ type: 'lock' }); }
    if (hazard.kind === 'beam' && from < hazard.onAt && d >= hazard.onAt) events.push({ type: 'beam' });
    const room = clearance(hazard, d, state.y);
    hazard.closest = Math.min(hazard.closest, room);
    if (room <= 0) hit = true;
    if (!hazard.passed && isPast(hazard, d)) {
      hazard.passed = true;
      if (hazard.closest > 0 && hazard.closest <= CLOSE && !state.safe) { state.near++; events.push({ type: 'near' }); }
    }
  }
  if (hit && !state.safe) {
    state.hits++;
    state.chain = 0;
    if (state.shield || state.practice) { state.shield = false; state.safe = SAFE_SECONDS; events.push({ type: 'hit' }); }
    else { state.status = 'lost'; state.hold = false; events.push({ type: 'lost' }); }
  }
  if (state.status === 'playing') collect(state, dt, events);

  state.hazards = state.hazards.filter((h) => !h.passed || (h.kind === 'bar' ? h.x + h.half : h.kind === 'beam' ? h.offAt : missileX(h, d) + 400) > d - 500);
  state.flows = state.flows.filter((flow) => flow.end > d - 500);
  state.bases = state.bases.filter((b) => !b.gone || b.x > d - 100).filter((b) => b.x > d - 500);
  state.powers = state.powers.filter((p) => p.x > d - 500);
  while (state.way.length > 2 && state.way[1][0] < d - 500) state.way.shift();

  const place = placeAt(state.flight, d);
  if (place !== state.place) { state.place = place; events.push({ type: 'place', place }); }
  state.score = Math.floor(d / 10) + state.points + state.near * 25;
  for (const goal of state.goals) goal.done = Math.min(goal.target, doneOf(state, goal.kind));
  // An endless run always ends with a hit, so that is when its goals are judged.
  if (state.status === 'lost' && state.flight === 'endless') for (const goal of state.goals) goal.met = goal.done >= goal.target;
  if (state.status === 'playing' && d >= state.finish) {
    state.status = 'won';
    state.hold = false;
    for (const goal of state.goals) goal.met = !state.practice && goal.done >= goal.target;
    events.push({ type: 'won' });
  }
  return events;
}

function collect(state: GameState, dt: number, events: JetEvent[]) {
  const { d, y } = state;
  for (const base of state.bases) {
    if (base.gone) continue;
    const far = Math.hypot(base.x - d, base.y - y);
    if (state.magnet && far < 190 && far > 1) { base.x += ((d - base.x) / far) * 620 * dt; base.y += ((y - base.y) / far) * 620 * dt; }
    if (far < R + 15) {
      base.gone = true;
      state.taken++;
      if (base.gold) state.gold++;
      state.points += (base.gold ? 50 : 10) * timesOf(state);
      state.longest = Math.max(state.longest, ++state.chain);
      events.push({ type: 'base', gold: base.gold, x: base.x, y: base.y });
    } else if (base.x < d - R - 16) {
      base.gone = true;
      if (!base.gold && state.chain) { if (state.chain >= 5) events.push({ type: 'missed' }); state.chain = 0; }
    }
  }
  state.powers = state.powers.filter((power) => {
    if (Math.hypot(power.x - d, power.y - y) > R + 20) return true;
    if (power.kind === 'shield') state.shield = true; else state.magnet = MAGNET_SECONDS;
    events.push({ type: power.kind });
    return false;
  });
}

/** Flies on from here in a copy, at one height and then another: how far it lasts within `sees`, and the least room it had. */
export function tryHeights(state: GameState, first: number, then: number, turn: number, sees: number): { lasts: number; room: number } {
  const body = { y: state.y, vy: state.vy };
  // What has not appeared on the screen yet is not known. A beam counts from its warning.
  const known = state.hazards.filter((h) => !h.passed && (h.kind === 'bar' ? h.x - h.half < state.d + sees : h.warnAt < state.d)).map((h) => (h.kind === 'missile' ? { ...h } : h));
  let room = Infinity;
  for (let d = state.d; d < state.d + sees; ) {
    d += speedAt(state.flight, d) * DT * 2;
    const target = d < state.d + turn ? first : then;
    fly(body, body.vy > clamp((target - body.y) * 6, -RISE, FALL), pushAt(state.flows, d), DT * 2);
    for (const h of known) {
      if (h.kind === 'missile') aim(h, d, body.y, DT * 2);
      room = Math.min(room, clearance(h, d, body.y));
    }
    if (room <= 0) return { lasts: d - state.d, room };
  }
  return { lasts: Infinity, room };
}

export interface RunResult { score: number; seconds: number; won: boolean }
export const resultOf = (state: GameState): RunResult => ({ score: state.score, seconds: state.time, won: state.status === 'won' });
