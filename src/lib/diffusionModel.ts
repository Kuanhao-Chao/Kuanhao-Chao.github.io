/**
 * The Diffusion scene: one cloud of dust that settles into five shapes round the portrait.
 *
 * Everything here is a pure function. Positions are CSS pixels measured from the centre of the
 * photo: x to the right, y down, z toward the reader. The grains belong to rows. In every shape a
 * row follows one curve, given in two poses that the shape eases between while it is held, and
 * carries a few traits (`Row`). `pointAt` says where a grain is at a given moment. The vertex
 * shader in `diffusionRenderer.ts` repeats `pointAt`, so change the two together.
 */
import { coverage, random, SHADES, type Peak } from './dust';

export const SHAPES = ['Double helix', 'Chromosome', 'Cell', 'Neural network', 'Signal track'] as const;
export const [HELIX, CHROMOSOME, CELL, NETWORK] = [0, 1, 2, 3];
export const ROWS = 512;
export const COLUMNS = 48;
/** A row's traits sit in two more texels after its curve. */
export const WIDTH = COLUMNS + 2;
export const POSES = 2;

/** Seconds a shape rests, and seconds it takes to become the next one. */
export const HOLD = 5;
export const CHANGE = 4;
export const LOOP_SECONDS = SHAPES.length * (HOLD + CHANGE);
/** A steady time for reduced motion, Paused and browsers without WebGL2: the helix, at rest. */
export const STILL_SECONDS = 3;
/** Drift, flow and breathing repeat after this long, so their numbers stay small. */
export const CYCLE = 240;
/** How much of a change is taken up by some patches starting later than others. */
export const STAGGER = 0.42;
/** Distance of the eye, in pixels. */
export const EYE = 1500;
/** Per shape: grain size, the depth over which grains fade, breaths per CYCLE. */
export const GRAIN = [1.22, 1.1, 1.08, 1.18, 1.16] as const;
export const DEPTH = [80, 24, 84, 270, 170] as const;
export const BREATHS = [0, 36, 30, 24, 34] as const;
/** What a row does. */
export const KIND = { plain: 0, cargo: 1, peak: 2, tip: 3, route: 4 } as const;
/** Ways a signal takes through the network, one in each loop. `KIND.route` plus a bit for each says which a row is on. */
export const ROUTES = 4;

const TURN = Math.PI * 2;

/** The room the dust has, measured from the centre of the photo. */
export interface Space {
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** Half the width and height of the photo. Equal for the round one on phones. */
  photoW: number;
  photoH: number;
  /** The right edge of the screen, which only the network goes to. */
  edge?: number;
}

export interface Now {
  from: number;
  to: number;
  /** 0 while a shape is held, then up to 1 as it turns into the next. */
  t: number;
  /** Seconds since `from` came to rest. */
  age: number;
  /** Which way the signal goes through the network in this loop. */
  route: number;
}

export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const smooth = (v: number) => {
  const c = clamp(v);
  return c * c * (3 - 2 * c);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const wrap = (v: number, by: number) => v - Math.floor(v / by) * by;

/** Which shapes are on screen `seconds` into the loop. */
export function nowAt(seconds: number): Now {
  const at = wrap(seconds, LOOP_SECONDS);
  const from = Math.min(SHAPES.length - 1, Math.floor(at / (HOLD + CHANGE)));
  const age = at - from * (HOLD + CHANGE);
  const route = Math.floor(wrap(seconds, ROUTES * LOOP_SECONDS) / LOOP_SECONDS);
  return { from, to: (from + 1) % SHAPES.length, t: clamp((age - HOLD) / CHANGE), age, route };
}

/** Size of the shapes against the desktop ones. */
export function unit(space: Space): number {
  return clamp(Math.min(space.right - space.left, 1.3 * (space.bottom - space.top)) / 560, 0.5, 1.15);
}

const isRound = (s: Space) => s.photoW === s.photoH;
const isWide = (s: Space) => s.right - s.left > 1.25 * (s.bottom - s.top);

/** The helix runs corner to corner behind a tall photo and side to side behind a round one. */
export function helixAxis(space: Space): [number, number, number] {
  const angle = isWide(space) ? 0.1 : 0.96;
  return [Math.cos(angle), -Math.sin(angle), 0];
}

/** How each shape is turned: an axis through the photo's centre and an angle. */
export function spin(shape: number, seconds: number, space: Space): [number, number, number, number] {
  const at = wrap(seconds, CYCLE);
  if (shape === HELIX) return [...helixAxis(space), (TURN * at) / 40];
  // The two round shapes turn a few degrees back and forth. The network and the signal are flat.
  if (shape === CHROMOSOME) return [0, 0.985, 0.17, 0.2 * Math.sin((TURN * at) / 20)];
  if (shape === CELL) return [0.35, 0.937, 0, 0.13 * Math.sin((TURN * at) / 24)];
  return [0, 1, 0, 0];
}
/** The point each shape turns about. */
export function pivot(shape: number, space: Space): Vec {
  if (shape !== CHROMOSOME && shape !== CELL) return [0, 0, 0];
  const { x, y } = placesOf(space)[shape === CELL ? 'cell' : 'chromosome'];
  return [x, y, 0];
}

/** How long the signal in the network is, where the first layer is at 0 and the last at 1. */
export const WAVE = 0.12;
/** Where it is. It crosses once while the shape is held, and starts and ends where no node is lit. */
export const waveFront = (age: number) => mix(-2.3 * WAVE, 1 + 2.3 * WAVE, clamp(age / HOLD));

type Vec = [number, number, number];
interface Row {
  /** Position along the row for u from 0 to 1, and in the other pose if it has one. */
  at(u: number): Vec;
  alt?(u: number): Vec;
  /** How far the dust strays from the curve. */
  spread: number;
  kind?: number;
  /** Strength and grain size against the rest. */
  alpha?: number;
  grain?: number;
  /** Trips per CYCLE shared by the whole row. Without it each grain drifts at its own speed. */
  pace?: number;
  /** A loop, so nothing fades at its ends. */
  closed?: boolean;
  /** Peak: the baseline in `a` and full height in `b`. Network: when the wave reaches each end. */
  a?: number;
  b?: number;
  phase?: number;
  /** Part of the chromosome's body, which becomes the nucleus. */
  core?: boolean;
  /** In the cell: 1 for the nucleus and 0.5 for the other parts, which become the network's nodes. */
  mark?: number;
  /** In the network: one of the nodes nearest to the cell. */
  node?: boolean;
}

/** Half the helix's length. */
const helixReach = (space: Space) =>
  isWide(space)
    ? Math.max(space.right, -space.left)
    : Math.min(Math.hypot(space.right, space.top) + 20, Math.hypot(space.left, space.bottom) + 90);

function helix(space: Space, r: () => number): Row[] {
  const k = unit(space);
  const wide = isWide(space);
  const d = helixAxis(space);
  // `side` is the direction across the axis, chosen so that the turn is right-handed.
  const side = [-d[1], d[0]];
  const radius = (wide ? 54 : 62) * k;
  const pitch = radius * 3.3;
  const reach = helixReach(space);
  const at = (s: number, phase: number, out = 1): Vec => {
    const a = (TURN * s) / pitch + phase;
    const across = Math.sin(a) * radius * out;
    return [d[0] * s + side[0] * across, d[1] * s + side[1] * across, Math.cos(a) * radius * out];
  };
  const groove = 2.45;
  const rows: Row[] = [];
  const strands = 302;
  for (let i = 0; i < strands; i++) {
    const long = 0.24 * 2 * reach;
    const start = -reach - long * 0.3 + ((i >> 1) / (strands / 2 - 1)) * (2 * reach - long * 0.4);
    const phase = i % 2 ? groove : 0;
    rows.push({ at: (u) => at(start + long * u, phase), spread: (1.3 + 3 * r() * r()) * k });
  }
  const rungs = 52;
  for (let i = 0; i < rungs * 3; i++) {
    const s = -reach + ((Math.floor(i / 3) + 0.5) / rungs) * 2 * reach;
    const [a, b] = [at(s, 0), at(s, groove)];
    rows.push({
      at: (u) => [mix(a[0], b[0], u), mix(a[1], b[1], u), mix(a[2], b[2], u)],
      spread: 0.95 * k,
    });
  }
  while (rows.length < ROWS) {
    const long = reach;
    const start = -reach + r() * (2 * reach - long);
    const phase = r() * TURN;
    const out = 1.2 + 0.7 * r();
    rows.push({ at: (u) => at(start + long * u, phase, out), spread: 16 * k });
  }
  return rows;
}

/** Distance from the photo's edge, negative behind the photo. */
export function fromPhoto(space: Space, x: number, y: number): number {
  if (isRound(space)) return Math.hypot(x, y) - space.photoW;
  const [dx, dy] = [Math.abs(x) - space.photoW, Math.abs(y) - space.photoH];
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(0, Math.max(dx, dy));
}
/** Distance from the nearest end of the space at the upper right, negative outside it. */
export function fromEdge(space: Space, x: number, y: number): number {
  const round = isRound(space);
  // The name is close under a round photo, and the headline ends a little left of a tall one.
  return Math.min(space.right - x, y - space.top, space.bottom - (round ? 22 : 0) - y, x + space.photoW + (round ? 0 : 62));
}

export interface Disc {
  x: number;
  y: number;
  radius: number;
}
export interface Places {
  /** `tall` is its height against its width. */
  cell: Disc & { tall: number };
  nucleus: Disc;
  /** The chromosome's middle, and the length of 1 in its own frame. */
  chromosome: Disc;
}
const NUCLEUS = 0.29;
/** How far the chromosome leans, in radians. */
export const TILT = 0.3;

/** Where the cell, its nucleus and the chromosome go. The photo is inside the cell, and the other two are in full view. */
const known = new WeakMap<Space, Places>();
export function placesOf(space: Space): Places {
  let places = known.get(space);
  if (!places) known.set(space, (places = findPlaces(space)));
  return places;
}
function findPlaces(space: Space): Places {
  const round = isRound(space);
  // The chromosome: all of it in view, close to the photo.
  const outline: [number, number][] = [];
  for (const half of [-1, 1])
    for (const side of [-1, 1])
      for (const q of [0.3, 0.6, 0.85, 1])
        for (const w of [-1.1, 1.1]) {
          const [x, y] = arm(half, side, q, w);
          outline.push([x * Math.cos(TILT) - y * Math.sin(TILT), x * Math.sin(TILT) + y * Math.cos(TILT)]);
        }
  const tall = Math.max(...outline.map(([, y]) => y)) - Math.min(...outline.map(([, y]) => y));
  const beside = (space.photoW + space.right) / 2;
  const cap = Math.min(222, (round ? 0.74 : 0.6) * (space.bottom - space.top)) / tall;
  const GRID = 16;
  const fits = (x: number, y: number, size: number) =>
    outline.every(([px, py]) => {
      const [ax, ay] = [x + px * size, y + py * size];
      return fromPhoto(space, ax, ay) >= 2 && fromEdge(space, ax, ay) >= 12;
    });
  let chromosome: Disc | null = null;
  for (let size = cap; size > 8 && !chromosome; size *= 0.96) {
    let least = Infinity;
    for (let i = 0; i <= GRID; i++)
      for (let j = 0; j <= GRID; j++) {
        const [x, y] = [mix(0, space.right, i / GRID), mix(space.top, 0, j / GRID)];
        const far = Math.hypot(x - beside, y + (round ? 0.5 : 1) * space.photoH);
        if (far < least && fits(x, y, size)) [least, chromosome] = [far, { x, y, radius: size }];
      }
  }
  chromosome ??= { x: space.right / 2, y: space.top / 2, radius: 8 };
  return { ...cellPlace(space, chromosome), chromosome };
}
/**
 * How far the cell's edge is from its centre in each direction, against its radius and before it is
 * stretched. It is a rounded box, uneven like a real cell, with room for the photo. The two poses (1
 * and -1) swell in different places.
 */
export function rim(a: number, pose: number): number {
  const box = 0.9 * (Math.abs(Math.cos(a)) ** 2.7 + Math.abs(Math.sin(a)) ** 2.7) ** (-1 / 2.7);
  return box * (1 + 0.035 * Math.cos(2 * a - 0.8 + 0.1 * pose) + 0.03 * Math.cos(3 * a + 1.1 + 0.12 * pose) + 0.012 * Math.cos(5 * a + 0.4 * pose));
}
/** The cell fills the room round the photo. Its nucleus is in full view, above the photo or beside it. */
function cellPlace(space: Space, chromosome: Disc): Omit<Places, 'chromosome'> {
  const round = isRound(space);
  const { l, t, b } = roomOf(space);
  const [from, r] = [l - 4, Math.min(space.right, 1.1 * space.photoW + 176) - 10];
  const edge = Array.from({ length: 72 }, (_, i) => {
    const [a, far] = [(i / 72) * TURN, rim((i / 72) * TURN, 0)];
    return [far * Math.cos(a), far * Math.sin(a)];
  });
  const [xs, ys] = [0, 1].map((d) => edge.map((p) => p[d]));
  const radius = (r - from) / (Math.max(...xs) - Math.min(...xs));
  const high = (b - t) / (Math.max(...ys) - Math.min(...ys));
  const cell = { x: from - Math.min(...xs) * radius, y: t - Math.min(...ys) * high, radius, tall: high / radius };
  // Above the photo where that leaves it a good size, and beside it otherwise.
  const cap = NUCLEUS * Math.min(radius, high);
  for (let size = cap; size > 2; size *= 0.95) {
    const floor = round ? space.photoH : size > 0.6 * cap ? -space.photoH : 0;
    let best: [number, Disc] | null = null;
    for (let i = 0; i <= 40; i++)
      for (let j = 0; j <= 40; j++) {
        const [x, y] = [mix(from, r, i / 40), mix(t, b, j / 40)];
        const far = Math.hypot(x - chromosome.x, y - chromosome.y);
        if (y > floor || (best && far >= best[0])) continue;
        if (fromPhoto(space, x, y) < 1.16 * size + 3) continue;
        const clear = edge.every(([px, py]) => Math.hypot(cell.x + 0.93 * radius * px - x, cell.y + 0.93 * high * py - y) > 1.12 * size);
        if (clear && inCell(cell, x, y) < 0.9) best = [far, { x, y, radius: size }];
      }
    if (best) return { cell, nucleus: best[1] };
  }
  return { cell, nucleus: { x: r / 2, y: t / 2, radius: 2 } };
}
/** How far out a place in the cell is: 0 in the middle and 1 at the edge. */
function inCell(cell: Places['cell'], x: number, y: number): number {
  const [dx, dy] = [x - cell.x, (y - cell.y) / cell.tall];
  return Math.hypot(dx, dy) / (rim(Math.atan2(dy, dx), 0) * cell.radius);
}
/** What flat art may use of the space, a little inside its ends: clear of the words on the left, and out to the screen's edge. */
function roomOf(s: Space): { l: number; r: number; t: number; b: number } {
  if (isRound(s) && s.bottom < 1.6 * s.photoH) return { l: s.left + 10, r: (s.edge ?? s.right) - 10, t: s.top + 8, b: s.bottom - 22 };
  return { l: Math.min(s.left + 80, -s.photoW - 16), r: (s.edge ?? s.right) - 18, t: s.top + 24, b: Math.max(0.87 * s.bottom, s.photoH + 4) };
}

function cell(space: Space, r: () => number): Row[] {
  const { cell: c, nucleus: n } = placesOf(space);
  const k = unit(space);
  const size = c.radius;
  const rows: Row[] = [];
  const add = (at: (u: number, pose: number) => Vec, more: Partial<Row>) =>
    rows.push({ at: (u) => at(u, 1), alt: (u) => at(u, -1), spread: 0.7 * k, ...more });
  const edge = (a: number, pose: number, q = 1): Vec => [
    c.x + q * size * rim(a, pose) * Math.cos(a),
    c.y + q * size * c.tall * rim(a, pose) * Math.sin(a),
    18 * k,
  ];
  const isSeen = ([x, y]: Vec) => fromPhoto(space, x, y) > -4;
  /** Rows laid evenly along a loop. Those behind the photo are left out, and the others share their dust. */
  const arcs = (count: number, long: number, at: (a: number, pose: number, i: number) => Vec, more: Partial<Row>) => {
    const starts = Array.from({ length: 240 }, (_, i) => (i / 240) * TURN).filter((a) =>
      [0.1, 0.5, 0.9].some((u) => isSeen(at(a + u * long, 0, 0)))
    );
    for (let i = 0; i < count; i++) {
      const start = starts[Math.floor(((i + r()) / count) * starts.length)] ?? 0;
      add((u, pose) => at(start + u * long, pose, i), more);
    }
  };

  // The membrane is a double line.
  arcs(92, 0.9, (a, pose) => edge(a, pose), { spread: 0.95 * k, alpha: 1.3 });
  arcs(42, 0.9, (a, pose) => edge(a, pose, 1 - (4.6 * k) / size), { spread: 0.7 * k, alpha: 0.85 });

  // A faint fill streams slowly round the nucleus.
  const between = (a: number, t: number, pose: number, from = 1.14): Vec => {
    const [x, y] = edge(a, pose);
    const far = Math.hypot(x - n.x, y - n.y) || 1;
    const out = mix((from * n.radius) / far, 1, t);
    return [n.x + (x - n.x) * out, n.y + (y - n.y) * out, 0];
  };
  const layers = 5;
  for (let i = 0; i < layers; i++) {
    const t = 0.92 * Math.sqrt((i + 0.5) / layers);
    arcs(6, 0.8, (a, pose) => between(a, t, pose), { spread: 0.05 * size, alpha: 0.4, pace: 5, phase: i });
  }

  // The nucleus: its edge, the DNA inside in small loops like the chromosome's, and a denser spot.
  const inside = (x: number, y: number, pose: number, lift = 0): Vec => {
    const dome = Math.sqrt(Math.max(0, 1 - x * x - y * y));
    return [n.x + n.radius * x + 0.022 * n.radius * pose, n.y + n.radius * y - 0.016 * n.radius * pose, (34 + 48 * dome + lift) * k];
  };
  const uneven = (a: number) => 1 + 0.03 * Math.cos(2 * a + 1) + 0.02 * Math.cos(3 * a);
  const core = { mark: 1, closed: true };
  for (let i = 0; i < 30; i++) {
    const start = r() * TURN;
    add((u, pose) => {
      const a = start + u * TURN;
      return inside(uneven(a) * Math.cos(a), uneven(a) * Math.sin(a), pose);
    }, { ...core, spread: 0.9 * k, pace: -2, alpha: 1.1 });
  }
  for (let i = 0; i < 76; i++) {
    const [a, q, turn, long] = [2.4 * i + 0.5 * r(), 0.88 * Math.sqrt((i + 0.5) / 76), r() * TURN, 0.13 + 0.07 * r()];
    const [cx, cy] = [Math.cos(a) * q, Math.sin(a) * q];
    add((u, pose) => {
      const [x, y] = [long * (Math.sin(Math.PI * u) - 0.5), 0.55 * long * Math.sin(u * TURN)];
      const b = turn + 0.5 * pose;
      return inside(cx + x * Math.cos(b) - y * Math.sin(b), cy + x * Math.sin(b) + y * Math.cos(b), pose);
    }, { ...core, alpha: 0.72, spread: 0.6 * k, phase: r() * TURN });
  }
  for (let i = 0; i < 20; i++) {
    const q = 0.23 * Math.sqrt((i + r()) / 20);
    add((u, pose) => inside(0.3 + q * Math.cos(u * TURN), -0.22 + q * Math.sin(u * TURN), pose, 8), { ...core, spread: 0.035 * n.radius });
  }

  // Free places for the parts: in view, inside the edge and clear of the nucleus.
  const span = 0.125 * Math.min(size, size * c.tall);
  const free = (x: number, y: number, room: number) => {
    const q = inCell(c, x, y);
    const inner = ((0.95 - q) / (q || 1)) * Math.hypot(x - c.x, y - c.y);
    return Math.min(fromPhoto(space, x, y), inner) - room;
  };
  // Folds of membrane wrap the side of the nucleus that has the most room.
  const fold = (b: number, f: number, u: number): [number, number] => {
    const a = b + (2 * u - 1) * (0.95 - 0.13 * f);
    const out = (1.2 + 0.16 * f + 0.03 * Math.sin(8 * a + f)) * n.radius;
    return [n.x + out * Math.cos(a), n.y + out * Math.sin(a)];
  };
  let side = 0;
  let most = -Infinity;
  for (let i = 0; i < 24; i++) {
    const b = (i / 24) * TURN;
    const room = Math.min(...[0, 0.25, 0.5, 0.75, 1].map((u) => free(...fold(b, 2, u), 0)));
    if (room > most) [side, most] = [b, room];
  }
  for (let f = 0; f < 3; f++)
    for (let i = 0; i < 11 - f; i++) {
      const [long, start] = [0.5, (i + 0.5) / (11 - f)];
      add((u, pose) => {
        const [x, y] = fold(side, f, clamp(start * (1 + long) - long + u * long));
        return [x + 0.022 * n.radius * pose, y - 0.016 * n.radius * pose, 40 * k];
      }, { alpha: 0.95, spread: 0.6 * k });
    }

  const spots: Vec[] = [];
  for (let i = 1; i < 14; i++)
    for (let j = 0; j < 30; j++) {
      const [q, a] = [(i / 14) * size, (j / 30) * TURN];
      const [x, y] = [c.x + q * Math.cos(a), c.y + q * c.tall * Math.sin(a)];
      const turned = Math.abs(wrap(Math.atan2(y - n.y, x - n.x) - side + Math.PI, TURN) - Math.PI);
      const keep = n.radius * (turned < 1.25 ? 1.62 : 1.16) + 0.95 * span;
      if (free(x, y, 0.8 * span) > 0 && Math.hypot(x - n.x, y - n.y) > keep) spots.push([x, y, 0]);
    }
  const taken: Vec[] = [];
  const take = (worth: (p: Vec, room: number) => number): Vec | null => {
    let best: Vec | null = null;
    let top = -Infinity;
    for (const p of spots) {
      const room = Math.min(...taken.map((o) => Math.hypot(o[0] - p[0], o[1] - p[1])), 9 * span);
      if (taken.length && room < 2.05 * span) continue;
      const now = worth(p, room);
      if (now > top) [best, top] = [p, now];
    }
    if (best) taken.push(best);
    return best;
  };
  // The stack (Golgi) is near the nucleus: a few curved sacs, with small bubbles beside them.
  const stack = take((p) => -Math.hypot(p[0] - n.x, p[1] - n.y));
  if (stack) {
    const away = Math.atan2(stack[1] - n.y, stack[0] - n.x);
    const at = (x: number, y: number, pose: number, phase: number): Vec => [
      stack[0] + x * Math.cos(away) - y * Math.sin(away) + 0.012 * size * pose * Math.cos(phase),
      stack[1] + x * Math.sin(away) + y * Math.cos(away) + 0.012 * size * pose * Math.sin(phase),
      30 * k,
    ];
    for (let s = 0; s < 4; s++) {
      const [x, half] = [(s - 1.5) * 0.4 * span, span * (0.95 - 0.13 * Math.abs(s - 1.2))];
      for (let i = 0; i < 5; i++)
        add((u, pose) => {
          const y = Math.sin(u * TURN);
          return at(x - 0.34 * span * y * y + 0.05 * span * Math.cos(u * TURN), half * y, pose, 1);
        }, { mark: 0.5, closed: true, spread: 0.5 * k, alpha: 0.9 });
    }
    for (const [x, y] of [[1.05, -0.7], [1.2, 0.1], [0.95, 0.85]])
      add((u, pose) => at(span * (x + 0.1 * Math.cos(u * TURN)), span * (y + 0.1 * Math.sin(u * TURN)), pose, 1), {
        mark: 0.5, closed: true, spread: 0.4 * k, alpha: 0.9,
      });
  }
  // Mitochondria: beans with one wavy line inside, spread through the rest of the room.
  for (let m = 0; m < 6; m++) {
    const place = take((_, room) => room);
    if (!place) break;
    const [x, y] = place;
    const tilt = Math.atan2(y - c.y, x - c.x) + Math.PI / 2 + 0.9 * (r() - 0.5);
    const [cos, sin] = [Math.cos(tilt), Math.sin(tilt)];
    const [scale, phase, z] = [span * (0.92 + 0.16 * r()), r() * TURN, mix(8, 52, (m * 0.37 + 0.2) % 1) * k];
    const bean = (px: number, py: number, pose: number): Vec => {
      const bent = py + 0.24 * Math.cos(1.35 * px) - 0.12;
      const [dx, dy] = [0.02 * size * pose * cos, 0.02 * size * pose * sin];
      return [x + scale * (px * cos - bent * sin) + dx, y + scale * (px * sin + bent * cos) + dy, z];
    };
    const more = { mark: 0.5, phase };
    for (let i = 0; i < 11; i++) {
      const start = r() * TURN;
      add((u, pose) => bean(Math.cos(start + u * TURN), 0.47 * Math.sin(start + u * TURN), pose), { ...more, closed: true, spread: 0.6 * k });
    }
    for (let i = 0; i < 3; i++)
      add((u, pose) => bean(0.72 * Math.sin(u * TURN), 0.19 * Math.sin(3.2 * Math.PI * Math.sin(u * TURN)), pose), {
        ...more, closed: true, spread: 0.5 * k, alpha: 0.75,
      });
  }

  // Cargo on its way from the nucleus to the edge, where the way is in view.
  const ways = Array.from({ length: 36 }, (_, i) => (i / 36) * TURN)
    .map((a) => [a, [0.1, 0.4, 0.7, 0.95].reduce((sum, t) => sum + Math.min(12, fromPhoto(space, ...(between(a, t, 0).slice(0, 2) as [number, number]))), 0)])
    .sort((a, b) => b[1] - a[1]);
  const used: number[] = [];
  for (const [a] of ways) {
    if (used.length === 3) break;
    if (used.some((b) => Math.cos(a - b) > 0.62)) continue;
    const i = used.push(a) - 1;
    add((u, pose) => {
      const [x, y] = between(a + 0.2 * u * (i % 2 ? 1 : -1), 0.93 * u, pose, 1.1);
      return [x, y, 40 * k];
    }, { kind: KIND.cargo, mark: 0.5, pace: 15 + 2 * i, phase: (0.3 + i * 0.37) % 1, spread: 0.6 * k });
  }
  return rows;
}

/** A curve through the points, measured along its length. */
function route(points: readonly Vec[], steps: number): { long: number; at(s: number): Vec } {
  const line: Vec[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b, c, d] = [points[Math.max(0, i - 1)], points[i], points[i + 1], points[Math.min(points.length - 1, i + 2)]];
    for (let j = 0; j < steps; j++) {
      const t = j / steps;
      line.push([0, 1, 2].map((n) =>
        0.5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t ** 3)
      ) as Vec);
    }
  }
  line.push(points[points.length - 1]);
  const sum = [0];
  for (let i = 1; i < line.length; i++)
    sum.push(sum[i - 1] + Math.hypot(...line[i].map((v, n) => v - line[i - 1][n])));
  const long = sum[sum.length - 1];
  return {
    long,
    at(s) {
      const want = clamp(s, 0, long);
      let [lo, hi] = [0, sum.length - 1];
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (sum[mid] <= want) lo = mid;
        else hi = mid;
      }
      const t = (want - sum[lo]) / (sum[hi] - sum[lo] || 1);
      return line[lo].map((v, n) => mix(v, line[hi][n], t)) as Vec;
    },
  };
}

/** Turns of DNA round one bead (nucleosome). */
export const WRAP = 1.65;

/**
 * The chromosome, in its own upright frame: x across, y down. The two halves are copies. `half` is -1 or 1, `arm` -1 for the short arms above and 1 for the long ones
 * below, `q` runs from the pinch to the tip and `w` across the arm from -1 to 1.
 */
const ARM = { pinch: -0.2, short: 0.6, long: 0.98, wide: 0.15 };
export function arm(half: number, side: number, q: number, w: number, splay = 0): [number, number] {
  const long = side < 0 ? ARM.short : ARM.long;
  const lean = (side < 0 ? 0.4 : 0.36) + splay;
  const x = 0.115 + lean * long * q ** 1.15;
  // The arm is narrow at the pinch and rounded at the tip.
  const body = ARM.wide * mix(0.62, 1, smooth(q / 0.22));
  const cap = ARM.wide / long;
  const end = q > 1 - cap ? Math.sqrt(Math.max(0, 1 - ((q - 1 + cap) / cap) ** 2)) : 1;
  const [dx, dy] = [lean * 1.15 * q ** 0.15, 1];
  const n = Math.hypot(dx, dy);
  return [half * (x + (w * body * end * dy) / n), ARM.pinch + side * (long * q - (w * body * end * dx) / n)];
}

function chromosome(space: Space, r: () => number): Row[] {
  const { x: cx, y: cy, radius: size } = placesOf(space).chromosome;
  const k = unit(space);
  const rows: Row[] = [];
  /** From the chromosome's frame to the page. */
  const on = (half: number, side: number, q: number, w: number, z = 0): Vec => {
    const [x, y] = arm(half, side, q, w);
    return [cx + size * (x * Math.cos(TILT) - y * Math.sin(TILT)), cy + size * (x * Math.sin(TILT) + y * Math.cos(TILT)), z];
  };
  const deep = 1.1 * ARM.wide * size;
  for (const half of [-1, 1])
    for (const side of [-1, 1]) {
      const share = side < 0 ? 0.39 : 0.61;
      // Small loops of thread stand out all round the arm. The two halves are copies.
      const count = Math.round(140 * share);
      const same = random(side < 0 ? 31 : 32);
      for (let i = 0; i < count; i++) {
        const q = (i + same()) / count;
        const [round, wide] = [TURN * same(), (0.024 + 0.02 * same()) / (side < 0 ? 0.62 : 1)];
        const out = 0.78 + 0.42 * same();
        const loop = (sway: number) => (u: number) => {
          const rise = out * Math.sin(Math.PI * u);
          const a = round + 0.3 * sway;
          return on(half, side, clamp(q + wide * Math.sin(u * TURN) + 0.014 * sway * rise), rise * Math.cos(a), deep * (0.3 + 0.8 * rise * Math.sin(a)));
        };
        rows.push({ at: loop(1), alt: loop(-1), spread: 0.8 * k, alpha: 1.1, closed: true, core: true, phase: r() * TURN });
      }
      // The tips (telomeres) are copper.
      for (let i = 0; i < 9; i++) {
        const q = 0.9 + 0.085 * (i / 8);
        rows.push({
          at: (u) => on(half, side, q + 0.02 * Math.abs(Math.cos(u * TURN)), 0.94 * Math.sin(u * TURN), 0.7 * deep),
          kind: KIND.tip, spread: 0.85 * k, closed: true, core: true,
        });
      }
    }
  // The pinch where the halves are joined.
  for (let i = 0; i < 10; i++) {
    const y = ARM.pinch + 0.1 * (i / 9 - 0.5);
    rows.push({
      at: (u) => {
        const x = 0.15 * Math.sin(u * TURN);
        return [cx + size * (x * Math.cos(TILT) - y * Math.sin(TILT)), cy + size * (x * Math.sin(TILT) + y * Math.cos(TILT)), 0.4 * deep];
      },
      spread: 1.6 * k, closed: true, core: true,
    });
  }
  rows.push(...thread(space, r, on(-1, 1, 0.42, 0.1)));
  return rows;
}

/** The beads at the lower left, near the network's first nodes, with the thread's direction at each. */
export function beads(space: Space): { at: Vec; along: [number, number]; size: number }[] {
  const k = unit(space);
  const round = isRound(space);
  const { photoW: w, photoH: h } = space;
  // Close to the network's first nodes, but clear of the text on the left, the photo and the end of the screen.
  const clear = (y: number) => Math.min(space.left + 86, y > h + 12 ? -w + 6 : -w - 14);
  const [first, ...rest] = nodes(space, -1).map(([x, y]): Vec =>
    round ? [x, y, 0] : [Math.max(x, clear(y)), Math.min(y, h + 0.6 * (space.bottom - h)), 0]
  );
  const last = rest[rest.length - 1];
  const path = route(
    round
      ? [[-0.7 * w, -0.4 * h, 0], [0.5 * first[0] - 0.55 * w, first[1] - 0.1 * h, 0], first, ...rest, [0.6 * last[0] - 0.42 * w, last[1] + 0.12 * h, 0]]
      : [[-0.8 * w, -0.02 * h, 0], first, ...rest, [last[0] + 70 * k, last[1] - 4 * k, 0]],
    24
  );
  const count = round ? 5 : 7;
  // The thread is still loosely packed where it leaves the photo and opens up further on.
  const from = round ? 0.16 : 0.13;
  return Array.from({ length: count }, (_, i) => {
    const t = i / (count - 1);
    const s = path.long * mix(from, 0.99, 0.62 * t + 0.38 * t * t);
    const [a, b] = [path.at(s - 6), path.at(s + 6)];
    const n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const along: [number, number] = [(b[0] - a[0]) / n, (b[1] - a[1]) / n];
    const [x, y] = path.at(s);
    const weave = (i % 2 ? 1 : -1) * 6.5 * k;
    return { at: [x - along[1] * weave, y + along[0] * weave, 0], along, size: Math.max(8.5, 13.5 * k) };
  });
}

/** One bead's DNA, from where it meets the bead to where it leaves: left-handed, twice across the front. */
export function wound({ at: [x, y], along: [tx, ty], size }: ReturnType<typeof beads>[number], q: number): Vec {
  const t = (q - 0.5) * WRAP * TURN;
  // The bead's axis lies across the thread and leans toward the reader.
  const lean = 0.36;
  const [ahead, front, climb] = [size * Math.sin(t), -size * Math.cos(t), -0.62 * size * (t / TURN)];
  const across = front * Math.sin(lean) + climb;
  return [x + tx * ahead - ty * across, y + ty * ahead + tx * across, 2 * front * Math.cos(lean)];
}

/** The thread from the side of a long arm, behind the photo, through every bead. */
function thread(space: Space, r: () => number, from: Vec): Row[] {
  const k = unit(space);
  const list = beads(space);
  const wind = (pose: number) => {
    const points: Vec[] = [];
    const link = (p: Vec, a: readonly number[], q: Vec, b: readonly number[], steps: number) => {
      const reach = 0.42 * Math.hypot(q[0] - p[0], q[1] - p[1]);
      const at = bezier(p, along(p, a, reach), along(q, b, -reach), q);
      for (let j = 1; j < steps; j++) points.push([at(j / steps)[0], at(j / steps)[1], mix(p[2], q[2], j / steps)]);
    };
    const moved = list.map((bead, i) => {
      const sway = pose * 2.4 * k * (i % 2 ? 1 : -1);
      return { ...bead, at: [bead.at[0] - bead.along[1] * sway, bead.at[1] + bead.along[0] * sway, 0] as Vec };
    });
    points.push(from);
    let [p, a]: [Vec, readonly number[]] = [from, [-0.9, -0.45]];
    for (const bead of moved) {
      link(p, a, wound(bead, 0), bead.along, p === from ? 40 : 14);
      for (let j = 0; j <= 40; j++) points.push(wound(bead, j / 40));
      [p, a] = [wound(bead, 1), bead.along];
    }
    link(p, a, along(p, a, 40 * k), a, 6);
    return route(points, 1);
  };
  const [one, two] = [wind(1), wind(-1)];
  const share = two.long / one.long;
  const rows: Row[] = [];
  const long = 95 * k;
  // Rows that would lie behind the photo are left out, and the others share its dust.
  const hidden = ([x, y]: Vec) =>
    isRound(space) ? Math.hypot(x, y) < space.photoW - 3 : Math.abs(x) < space.photoW - 3 && Math.abs(y) < space.photoH - 3;
  const starts = Array.from({ length: 900 }, (_, i) => ((one.long - long) * i) / 899).filter(
    (s) => !hidden(one.at(s)) || !hidden(one.at(s + long))
  );
  const count = 132;
  for (let i = 0; i < count; i++) {
    const s = starts[Math.floor(((i + r()) / count) * starts.length)] ?? 0;
    rows.push({ at: (u) => one.at(s + u * long), alt: (u) => two.at((s + u * long) * share), spread: 0.6 * k, pace: 20, alpha: 1.15 });
  }
  // The protein core that each bead's DNA is wound on.
  for (const { at: [x, y], along: [tx, ty], size } of list)
    for (let i = 0; i < 5; i++) {
      const q = 0.88 * size * Math.sqrt((i + 0.6) / 5);
      rows.push({
        at: (u) => {
          const [c, d] = [q * Math.cos(u * TURN), 0.92 * q * Math.sin(u * TURN)];
          return [x + tx * c - ty * d, y + ty * c + tx * d, -4 * k];
        },
        closed: true,
        alpha: 0.6,
        spread: 0.1 * size,
      });
    }
  return rows;
}

/** Free space kept between the text and the two flat shapes, in pixels. */
const QUIET = 40;

type At = (u: number) => Vec;
const bezier = (p: Vec, a: Vec, b: Vec, q: Vec): At => (u) => {
  const v = 1 - u;
  const at = (i: number) => v * v * v * p[i] + 3 * v * v * u * a[i] + 3 * v * u * u * b[i] + u * u * u * q[i];
  return [at(0), at(1), 0];
};
const along = (p: Vec, by: readonly number[], far: number): Vec => [p[0] + by[0] * far, p[1] + by[1] * far, 0];

/** Free space beside the photo, and above or below it. `side` is -1 for left and below, 1 for right and above. */
const gaps = (s: Space, side: number) =>
  side < 0
    ? [-s.left - (isRound(s) ? 0 : QUIET) - s.photoW, s.bottom - s.photoH]
    : [s.right - s.photoW, -s.top - s.photoH];

/** Nodes of the network's first layer (-1, lower left) and last one (1, upper right), from upper left to lower right. */
const NODES = {
  round: { '-1': [[0.7, -0.62], [0.84, -0.05], [0.7, 0.52]], '1': [[0.7, -0.52], [0.84, 0.05], [0.7, 0.62]] },
  tall: {
    '-1': [[0.78, -0.42], [0.9, 0.02], [0.72, 0.42], [0.2, 0.66], [-0.52, 0.7]],
    '1': [[-0.52, 0.74], [0.2, 0.7], [0.72, 0.42], [0.9, 0.02], [0.78, -0.42]],
  },
} as const;
function nodes(space: Space, side: -1 | 1): Vec[] {
  const round = isRound(space);
  const middle = (space.top + space.bottom) / 2;
  const half = (space.bottom - space.top) / 2;
  const [gx, gy] = gaps(space, side);
  return NODES[round ? 'round' : 'tall'][side].map(([a, b]) => [
    side * (space.photoW + a * gx),
    round ? middle + (b - 0.12 * side) * half : -side * (space.photoH + b * gy),
    0,
  ]);
}

interface Link {
  /** Layer and node at each end. A signal runs from the first to the second. */
  from: [number, number];
  to: [number, number];
  weight: number;
}
export interface Plan {
  layers: Vec[][];
  links: Link[];
  /** Radius of a node, and rows of dust in a link of full weight. */
  size: number;
  strands: number;
}

/** Evenly spaced places from -half to half. */
const even = (count: number, half: number) =>
  Array.from({ length: count }, (_, i) => (count > 1 ? half * ((2 * i) / (count - 1) - 1) : 0));
/** An uneven weight for a link, the same on every visit. */
const weigh = (i: number, j: number, layer: number) => 0.2 + 0.8 * Math.abs(Math.sin(12.9 * i + 7.7 * j + 3.1 * layer)) ** 1.5;
/** Each node to every node of the next layer that `may` lets it reach. */
const dense = (layers: Vec[][], may: (p: Vec, q: Vec, layer: number) => boolean = () => true): Link[] =>
  layers.slice(1).flatMap((next, layer) =>
    layers[layer].flatMap((p, i) =>
      next.flatMap((q, j) => (may(p, q, layer) ? [{ from: [layer, i], to: [layer + 1, j], weight: weigh(i, j, layer) } as Link] : []))
    )
  );
/** Places from `a` to `b`, both included. */
const spaced = (a: number, b: number, count: number) => Array.from({ length: count }, (_, i) => (count > 1 ? mix(a, b, i / (count - 1)) : (a + b) / 2));
/** Columns right of the photo: more of them where there is more room. */
const columns = ({ photoW }: Space, r: number) => {
  const gap = r - photoW;
  return gap < 55 ? [r] : gap < 270 ? [photoW + 0.36 * gap, r] : [photoW + 0.22 * gap, photoW + 0.61 * gap, r];
};

/** The free band round a round photo, and the ones above and below a tall one: its middle and half its height. */
const band = (from: number, to: number): [number, number] => [(from + to) / 2, Math.max(1, (to - from) / 2)];
/** Columns beside the photo, from the far left (-1) past its edges to the far right (1). */
const column = (s: Space, q: number) => (q < 0 ? -s.photoW + q * (-s.left - s.photoW) : s.photoW + q * (s.right - s.photoW));

/**
 * The network at rest: a plain one from left to right, on all four sides of the photo. Its middle layers part
 * above and below the photo, which sits in the opening. It is an illustration, not one of my models.
 */
export function netOf(s: Space): Plan {
  const k = unit(s);
  const { l, r, t, b } = roomOf(s);
  const at = (x: number, ys: number[]) => ys.map((y): Vec => [x, y, 0]);
  const low = isRound(s) && s.bottom < 1.6 * s.photoH;
  if (low) {
    // Under a round photo is the name, so the layers there have their nodes above it alone.
    const [mid, half] = band(t, b);
    const side = (sign: number) => [0.95, 0.6, 0.25].map((q) => column(s, sign * q));
    const over = (x: number) => -Math.sqrt(Math.max(0, (s.photoW + 7) ** 2 - x * x));
    const middle = [-0.5, 0.5].map((q) => at(q * s.photoW, [Math.max(s.top + 3, over(q * s.photoW) - 3)]));
    const layers = [
      at(side(-1)[0], even(4, 0.8 * half).map((y) => mid + y)), at(side(-1)[1], even(5, half).map((y) => mid + y)), at(side(-1)[2], even(4, 0.8 * half).map((y) => mid + y)),
      ...middle,
      at(side(1)[2], even(4, 0.8 * half).map((y) => mid + y)), at(side(1)[1], even(5, half).map((y) => mid + y)), at(side(1)[0], even(3, 0.6 * half).map((y) => mid + y)),
    ];
    return { layers, links: dense(layers), size: 5.4 * k, strands: 2.4 };
  }
  const [over, under] = [[t, -s.photoH - 26 * k], [s.photoH + 26 * k, b]];
  const part = (x: number, count: number) => at(x, [...spaced(over[0], over[1], count), ...spaced(under[0], under[1], count)]);
  const full = (x: number, share: number, count = 5) => at(x, spaced(t, b, count).map((y) => share * y));
  const right = columns(s, r);
  const layers = [
    full(l, 0.8),
    part(-0.7 * s.photoW, 3), part(0, 4), part(0.7 * s.photoW, 3),
    ...right.map((x, i) => (i < right.length - 1 ? full(x, 0.86 - 0.1 * i) : full(x, 0.42, 3))),
  ];
  // A layer beside the photo reaches the half above it, the half below, or both from its middle.
  const links = dense(layers, ([, y], [, to], layer) => (layer > 3 ? true : y * to > 0 || Math.abs(y) < 0.2 * b));
  return { layers, links, size: 5.6 * k, strands: 1.8 };
}

/** The ways a signal takes: from two nodes of the first layer, through a few in each, to the last. */
export function routesOf({ layers, links }: Plan): { nodes: string[]; links: number[] }[] {
  const outward = new Map<string, number[]>();
  links.forEach(({ from }, i) => outward.set(from.join(), [...(outward.get(from.join()) ?? []), i]));
  const first = layers[0].length;
  const widest = Math.max(...layers.map((layer) => layer.length));
  return Array.from({ length: ROUTES }, (_, route) => {
    const chance = random(61 + route);
    const nodes = new Set([`0,${Math.floor((route * first) / ROUTES)}`, `0,${(Math.floor((route * first) / ROUTES) + Math.ceil(first / 2)) % first}`]);
    const lit: number[] = [];
    for (let layer = 0; layer < layers.length - 1; layer++) {
      const here = [...nodes].filter((name) => Number(name.split(',')[0]) === layer);
      const reached = new Set<string>();
      for (const name of here) {
        const all = [...(outward.get(name) ?? [])].sort(() => chance() - 0.5);
        // One link each, and a second one while the signal is still narrow.
        for (const [n, i] of all.entries()) {
          const to = links[i].to.join();
          if (n === 0 || (n === 1 && here.length + reached.size < Math.min(4, widest - 1))) {
            lit.push(i);
            reached.add(to);
          }
        }
      }
      for (const name of reached) nodes.add(name);
    }
    return { nodes: [...nodes], links: lit.sort((a, b) => a - b) };
  });
}

/** The network at rest. What the photo covers is left out. */
function network(space: Space): Row[] {
  const k = unit(space);
  const plan = netOf(space);
  const { layers, links, size, strands } = plan;
  const last = layers.length - 1;
  const routes = routesOf(plan);
  /** The routes that something is on, as `kind` holds them. */
  const kindOf = (on: (route: (typeof routes)[number]) => boolean) => KIND.route + routes.reduce((sum, route, i) => sum + (on(route) ? 2 ** i : 0), 0);
  const covered = ([x, y]: readonly number[]) =>
    isRound(space) ? Math.hypot(x, y) < space.photoW - 8 : Math.abs(x) < space.photoW - 8 && Math.abs(y) < space.photoH - 8;
  /** Where a node is in the other pose. Its links go along with it. */
  const moved = ([x, y]: readonly number[]): Vec => [x + 3 * k * Math.sin(0.05 * y), y + 3 * k * Math.sin(0.05 * x + 1), 0];
  const rows: Row[] = [];
  for (const [layer, list] of layers.entries())
    for (const [node, at] of list.entries()) {
      if (covered(at)) continue;
      const kind = kindOf(({ nodes }) => nodes.includes(`${layer},${node}`));
      for (let i = 0; i < 5; i++) {
        const far = size * Math.sqrt((i + 0.4) / 5);
        const round = ([x, y]: Vec): At => (u) => [x + far * Math.cos(u * TURN), y + far * Math.sin(u * TURN), 0];
        rows.push({ at: round(at), alt: round(moved(at)), closed: true, spread: 0.6 * k, alpha: 0.95, a: layer / last, b: layer / last, kind });
      }
    }
  // The cell's parts become the nodes nearest to it.
  const { x, y } = placesOf(space).cell;
  const far = (row: Row) => Math.hypot(row.at(0)[0] - x, row.at(0)[1] - y);
  for (const row of [...rows].sort((a, b) => far(a) - far(b)).slice(0, 30)) row.node = true;

  const reach = Math.max(1, (space.edge ?? space.right) - space.photoW, -space.top - space.photoH);
  const seen = links
    .map((link, i) => {
      const [p, q] = [layers[link.from[0]][link.from[1]], layers[link.to[0]][link.to[1]]];
      const way = (u: number): [number, number] => [mix(p[0], q[0], u), mix(p[1], q[1], u)];
      const kind = kindOf((route) => route.links.includes(i));
      // Links are fainter further out. A signal needs a few strands of its own to be seen.
      const middle = way(0.5);
      const near = 1 - 0.5 * smooth(fromPhoto(space, ...middle) / reach);
      const long = Math.hypot(q[0] - p[0], q[1] - p[1]);
      return { ...link, way, kind, near, long, weight: kind > KIND.route ? Math.max(link.weight, 0.55) : link.weight };
    })
    .filter(({ way }) => ![0, 0.1, 0.25, 0.5, 0.75, 0.9, 1].every((u) => covered(way(u))));
  // Longer links need more strands to look as dense, and all of them must fit within ROWS on any page.
  const room = ROWS - rows.length;
  const wants = (all: number) => seen.map(({ weight, long }) => Math.max(1, Math.round(all * weight * (long / (110 * k)) ** 0.7)));
  let counts = wants(strands);
  for (let all = strands; counts.reduce((a, b) => a + b, 0) > room && all > 0.01; ) counts = wants((all *= 0.9));
  for (const [i, { way, weight, near, kind, from, to }] of seen.entries())
    for (let n = 0; n < Math.min(counts[i], 14); n++)
      rows.push({
        at: (u) => [...way(u), 0], alt: (u) => moved(way(u)),
        spread: (0.4 + 0.35 * weight) * k, alpha: (0.22 + 0.46 * weight) * near, a: from[0] / last, b: to[0] / last, kind,
      });
  return rows.slice(0, ROWS);
}

/** Peaks of the flat track: two tall ones beside the photo, low ones under it, and quiet gaps between. */
export function peaksOf(space: Space): Peak[] {
  const k = unit(space);
  const [left, right] = [gaps(space, -1)[0], gaps(space, 1)[0]];
  const w = space.photoW;
  const wide = clamp(0.1 * Math.min(left, right), 6, 15 * k);
  return [
    { x: -w - 0.5 * left, tall: 0.84, wide },
    { x: -0.5 * w, tall: 0.2, wide: 0.8 * wide },
    { x: 0.16 * w, tall: 0.3, wide: 0.9 * wide },
    { x: w + 0.42 * right, tall: 1, wide },
    { x: w + 1.02 * right, tall: 0.42, wide: 0.9 * wide },
  ];
}
/** Two tracks with matching peaks: one under the photo, and a smaller, paler one above it. */
function track(space: Space, r: () => number): Row[] {
  const k = unit(space);
  const round = isRound(space);
  const peaks = peaksOf(space);
  const [left, right] = [space.left + (round ? -20 : QUIET - 6), Math.max(space.right, -space.left) + 60 * k];
  const under = space.bottom - space.photoH;
  const over = -space.top - space.photoH;
  const low = round ? space.bottom - 36 : space.photoH + 0.56 * under;
  const high = round ? -0.22 * space.photoH : -space.photoH - 0.16 * over;
  const lines = [
    { base: low, tall: Math.max(1, round ? 0.72 * (low - high) : low + 0.05 * space.photoH), alpha: 1, share: 0.62 },
    { base: high, tall: 0.66 * (high - space.top), alpha: 0.62, share: 0.38 },
  ];
  const rows: Row[] = [];
  for (const [t, { base, tall, alpha, share }] of lines.entries()) {
    const more = { kind: KIND.peak, a: base, b: tall, phase: 1.3 + 0.5 * t };
    const height = (x: number, pose: 0 | 1) => tall * coverage(peaks, pose, x);
    // Rows of equal area, so the dust under a peak is even whatever its height.
    const pickX = (weight: (x: number) => number) => {
      const steps = 700;
      const sum = [0];
      for (let i = 0; i < steps; i++) sum.push(sum[i] + weight(mix(left, right, (i + 0.5) / steps)));
      return (q: number) => {
        const want = q * sum[steps];
        const i = Math.max(1, sum.findIndex((v) => v >= want));
        return mix(left, right, (i - 1 + (want - sum[i - 1]) / (sum[i] - sum[i - 1] || 1)) / steps);
      };
    };
    // The body: grains sink slowly from the top of each peak and thin out toward the line.
    const body = pickX((x) => height(x, 0) + height(x, 1));
    const bodies = Math.round(215 * share);
    for (let i = 0; i < bodies; i++) {
      const x = body((i + r()) / bodies);
      const pose = (p: 0 | 1): At => (u) => [x, base - height(x, p) * (1 - u ** 2), 0];
      rows.push({ at: pose(0), alt: pose(1), ...more, spread: 1.1 * k, alpha: 0.4 * alpha });
    }
    // The line itself, cut into pieces of equal length so steep sides are as clear as flat ground.
    const line = pickX((x) => Math.hypot(1, (height(x + 0.5, 0) - height(x - 0.5, 0)) * 0.9));
    const pieces = Math.round(122 * share);
    const long = 0.12;
    for (let i = 0; i < pieces; i++) {
      const start = mix(-long, 1, (i + r()) / pieces);
      const x = (u: number) => {
        const q = start + u * long;
        return q < 0 ? left + q * 300 : q > 1 ? right + (q - 1) * 300 : line(q);
      };
      const pose = (p: 0 | 1): At => (u) => [x(u), base - height(x(u), p), 0];
      rows.push({ at: pose(0), alt: pose(1), ...more, spread: 0.7 * k, alpha: 0.85 * alpha });
    }
  }
  return rows;
}

/** Fill up to ROWS with grains that wait, unseen, behind the photo. */
function resting(rows: Row[], r: () => number): Row[] {
  if (rows.length > ROWS) throw new Error(`${rows.length} rows, room for ${ROWS}`);
  while (rows.length < ROWS) {
    const [a, out] = [r() * TURN, 20 + 60 * r()];
    rows.push({ at: () => [Math.cos(a) * out, Math.sin(a) * out, 0], alpha: 0, spread: 12, closed: true });
  }
  return rows;
}

/**
 * Gives every row of a shape one of the ROWS places, so that the dust in a place has a short way to go
 * from each shape to the next. It starts with the rows in order of their angle round the photo and
 * swaps pairs for as long as that shortens the trips to the shapes before and after.
 */
function pair(all: Row[][]): Row[][] {
  const r = random(5);
  const mid = all.map((rows) =>
    rows.map((row) => {
      const [x, y] = row.at(0.5);
      return { row, x, y, core: !!row.core, mark: row.mark ?? 0, node: !!row.node, seen: (row.alpha ?? 1) > 0 };
    })
  );
  type Mid = (typeof mid)[number][number];
  for (const rows of mid) rows.sort((a, b) => Math.atan2(a.y, a.x) - Math.atan2(b.y, b.x));
  const trip = (a: Mid, b: Mid, from: number) => {
    const far = (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
    // The chromosome's body becomes the nucleus. The rest of the cell comes from outside, so any dust will do.
    if (from === CHROMOSOME) return b.mark === 1 ? (a.core ? far : 4e6) : 0;
    // The cell's parts become the nodes nearest to them.
    if (from === CELL && b.node) return a.mark ? 0.5 * far : 3 * far + 4e4;
    return a.seen || b.seen ? far : 0;
  };
  const n = mid.length;
  for (let round = 0; round < 3; round++)
    for (let s = 0; s < n; s++) {
      const last = (s + n - 1) % n;
      const [before, here, after] = [mid[last], mid[s], mid[(s + 1) % n]];
      const cost = (row: Mid, i: number) => trip(before[i], row, last) + trip(row, after[i], s);
      const now = here.map(cost);
      for (let t = 0; t < 20 * ROWS; t++) {
        const i = Math.floor(r() * ROWS);
        const j = Math.floor(r() * ROWS);
        const a = cost(here[j], i);
        // Most tries fail here, before the second half is worked out.
        if (a >= now[i] + now[j]) continue;
        const b = cost(here[i], j);
        if (a + b >= now[i] + now[j]) continue;
        const row = here[i];
        here[i] = here[j];
        here[j] = row;
        now[i] = a;
        now[j] = b;
      }
    }
  return mid.map((rows) => rows.map(({ row }) => row));
}

/**
 * All the shapes as texture layers, two poses each: ROWS by WIDTH texels. The first COLUMNS hold
 * x, y, z and spread along the curve. The last two hold kind, alpha, pace, closed, then a (or the
 * mark), b, phase, grain.
 */
export function buildShapes(space: Space): Float32Array[] {
  const made = [helix, chromosome, cell, network, track].map((make, shape) => {
    const r = random(11 + shape);
    return resting(make(space, r), r);
  });
  return pair(made).flatMap((rows) => {
    const poses = [0, 1].map(() => new Float32Array(ROWS * WIDTH * 4));
    rows.forEach((row, i) => {
      for (let c = 0; c < COLUMNS; c++) {
        const u = c / (COLUMNS - 1);
        const at = row.at(u);
        const alt = row.alt ? row.alt(u) : at;
        const to = (i * WIDTH + c) * 4;
        for (let d = 0; d < 3; d++) {
          poses[0][to + d] = at[d];
          poses[1][to + d] = alt[d];
        }
        poses[0][to + 3] = poses[1][to + 3] = row.spread;
      }
      const { kind = 0, alpha = 1, pace = 0, closed = false, mark = 0, a = mark, b = 1, phase = 0, grain = 1 } = row;
      for (const pose of poses) pose.set([kind, alpha, pace, Number(closed), a, b, phase, grain], (i * WIDTH + COLUMNS) * 4);
    });
    return poses;
  });
}

/** What the first changes need to know: the nucleus's middle, half the helix's length, and which change it is. */
export function pathOf(now: Now, space: Space): [number, number, number, number] {
  const { x, y } = placesOf(space).nucleus;
  return [x, y, helixReach(space), now.from];
}

export interface Dust {
  count: number;
  layers: number;
  /** Per grain: place on its curve, trips per CYCLE, size, shade. */
  seed: Float32Array;
  /** Per grain: a fixed random direction, normally distributed. */
  scatter: Float32Array;
}

/** The grains themselves. They are the same in every shape and on every screen. */
export function buildDust(layers: number): Dust {
  const r = random(7);
  const count = layers * ROWS;
  const seed = new Float32Array(count * 4);
  const scatter = new Float32Array(count * 3);
  const normal = () => Math.sqrt(-2 * Math.log(1 - r() * 0.9999)) * Math.cos(TURN * r());
  for (let i = 0; i < count; i++) {
    let pick = r();
    let shade = 0;
    while (shade < SHADES.length - 1 && pick > SHADES[shade]) pick -= SHADES[shade++];
    seed.set([r(), 3 + Math.floor(r() * 5), 0.72 + r() ** 2.4, shade], i * 4);
    for (let a = 0; a < 3; a++) scatter[i * 3 + a] = clamp(normal(), -2.4, 2.4);
  }
  return { count, layers, seed, scatter };
}

export interface View {
  now: Now;
  /** Time for flow, drift, breathing and turning. Any size; it is wrapped here. */
  seconds: number;
  space: Space;
  lean?: { x: number; y: number };
}

/** A slow, uneven clock across the shape: some patches loosen before others. */
const patchy = (x: number, y: number, k: number) =>
  0.5 + 0.5 * Math.sin((0.013 * x) / k + 1.6 * Math.sin((0.011 * y) / k + 0.6)) * Math.cos((0.012 * y) / k + 0.9);

/** Where a grain is, how big, how visible and how active, before the text is cleared. */
export function pointAt(dust: Dust, shapes: readonly Float32Array[], i: number, view: View) {
  const { now, space } = view;
  const time = wrap(view.seconds, CYCLE);
  const k = unit(space);
  const [phase, trips, size, shade] = dust.seed.subarray(i * 4, i * 4 + 4);
  const jitter = dust.scatter.subarray(i * 3, i * 3 + 3);
  const row = i % ROWS;
  const wave = (n: number) => (TURN * n * time) / CYCLE;

  const place = (shape: number, front: number, route: number) => {
    const first = shapes[shape * POSES];
    const other = shapes[shape * POSES + 1];
    const traits = (row * WIDTH + COLUMNS) * 4;
    const [kind, alpha, pace, closed, a, b, own, grain] = first.subarray(traits, traits + 8);
    const start =
      kind === KIND.cargo
        ? own - Math.sign(pace) * 0.075 * phase ** 3
        : phase;
    const u = wrap(start + ((pace || trips) * time) / CYCLE, 1);
    const at = u * (COLUMNS - 1);
    const c = Math.min(COLUMNS - 2, Math.floor(at));
    const read = (pose: Float32Array, n: number) => {
      const base = (row * WIDTH + c) * 4 + n;
      return mix(pose[base], pose[base + 4], at - c);
    };
    const breath = 0.5 + 0.5 * Math.sin(wave(BREATHS[shape]) + own + (0.011 * read(first, 0)) / k);
    const p = [0, 1, 2].map((n) => mix(read(first, n), read(other, n), breath) + jitter[n] * read(first, 3));
    // A grain that reaches the end of its row starts again at the beginning, unseen.
    const ends = closed ? 1 : smooth(u / 0.1) * smooth((1 - u) / 0.1);
    let seen = alpha;
    let active = 0;
    if (kind === KIND.cargo) {
      active = 1;
      seen *= 1 - 0.75 * phase;
    }
    if (kind === KIND.peak) active = smooth(((a - p[1]) / b - 0.72) / 0.3);
    if (kind === KIND.tip) active = 0.85 + 0.15 * breath;
    if (shape === NETWORK) {
      active = Math.floor((kind - KIND.route) / 2 ** route) % 2 === 1 ? Math.exp(-(((mix(a, b, u) - front) / WAVE) ** 2)) : 0;
    }
    const about = pivot(shape, space);
    const turned = turn(p.map((v, n) => v - about[n]), spin(shape, view.seconds, space));
    return { p: turned.map((v, n) => v + about[n]), seen, ends, active, grain, mark: a };
  };
  const from = place(now.from, waveFront(now.age), now.route);
  const to = place(now.to, waveFront(0), now.route);
  const [zx, zy, reach] = pathOf(now, space);
  const clock = (late: number, long: number) => smooth((now.t - late) / long);
  // From the chromosome to the cell the view zooms out. The body shrinks into the nucleus. The thread and
  // beads run back into it, and then the rest of the cell closes in from outside.
  const outside = now.from === CHROMOSOME && to.mark < 1;
  let late = patchy(from.p[0], from.p[1], k);
  let calm = 1;
  if (now.from === HELIX) {
    // The helix packs up from its lower left end.
    const [x, y] = helixAxis(space);
    late = clamp(0.5 + (0.5 * (from.p[0] * x + from.p[1] * y)) / reach);
    calm = 0.4;
  }
  if (now.from === CHROMOSOME) [late, calm] = [0.42, 0.3];
  // The cell's edge loosens first, and then its parts tighten into nodes.
  if (now.from === CELL) [late, calm] = from.mark > 0 ? [1, 0.45] : [0.75 * late, 1];
  // A grain that starts its row again must not change its delay with its place, or it would jump.
  let e = clock(mix(0.5, late, from.ends) * STAGGER, 1 - STAGGER);
  let [leave, enter] = [0, 0];
  if (outside) {
    const far = clamp(Math.hypot(from.p[0] - zx, from.p[1] - zy) / (1.6 * reach));
    leave = clock(0.1 * (1 - far) * from.ends, 0.46);
    enter = clock(0.46, 0.54);
    e = 0.5 * (leave + enter);
    from.p = from.p.map((v, n) => mix(v, [zx, zy, 0][n], 0.7 * leave));
    const push = 0.6 * (1 - enter) ** 2;
    to.p = to.p.map((v, n) => (n < 2 ? v + (v - [zx, zy][n]) * push : v));
  }
  const part = outside ? Number(e > 0.5) : e;
  // Restarting either of its two rows would move a grain, however little that row still counts.
  const restart = Math.max(from.ends, 1e-4) ** Math.min(1, 20 * (1 - e)) * Math.max(to.ends, 1e-4) ** Math.min(1, 20 * e);
  const loose = Math.sin(Math.PI * e);
  const stir = loose * calm;
  const [mx, my, mz] = [0, 1, 2].map((n) => mix(from.p[n], to.p[n], part));
  const swirl = [
    Math.sin((0.017 * my) / k + (0.012 * mz) / k + wave(11)),
    Math.sin((0.015 * mx) / k + (0.014 * mz) / k + wave(9)),
    Math.sin((0.016 * mx) / k + (0.013 * my) / k - wave(13)),
  ];
  const drift = [mx, my, mz].map((v, n) => v + swirl[n] * (1.6 + 30 * stir) * k + jitter[n] * 24 * k * stir);
  const lean = view.lean ?? { x: 0, y: 0 };
  let p = turn(drift, [0, 1, 0, 0.14 * lean.x]);
  p = turn(p, [1, 0, 0, -0.1 * lean.y]);
  const near = EYE / (EYE - p[2]);
  const depth = clamp(0.5 + p[2] / (2 * mix(DEPTH[now.from], DEPTH[now.to], e) * k));
  const active = mix(from.active, to.active, e) * (1 - loose);
  return {
    x: p[0] * near,
    y: p[1] * near,
    z: p[2],
    size:
      size * near * mix(0.78, 1.25, depth) * mix(GRAIN[now.from] * from.grain, GRAIN[now.to] * to.grain, e) * (1 + 0.3 * active),
    // In between, every grain takes part, including those that were waiting behind the photo.
    alpha:
      (outside ? mix(from.seen * (1 - leave), to.seen * enter, part) : Math.max(mix(from.seen, to.seen, e), (now.from === CELL ? 0.32 : 0.62) * loose) * (1 - (now.from === CELL ? 0.5 : 0.3) * loose)) *
      restart * mix(0.34, 1, depth) * (1 + 0.7 * active),
    active,
    /** Copper specks belong to the helix. Elsewhere those grains are green like the rest. */
    shade: shade === 3 && mix(Number(now.from === 0), Number(now.to === 0), e) < 0.5 ? 1 : shade,
  };
}

/** Rotate about an axis through the origin. */
function turn(p: readonly number[], [x, y, z, a]: readonly number[]): Vec {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const d = (p[0] * x + p[1] * y + p[2] * z) * (1 - c);
  return [
    p[0] * c + (y * p[2] - z * p[1]) * s + x * d,
    p[1] * c + (z * p[0] - x * p[2]) * s + y * d,
    p[2] * c + (x * p[1] - y * p[0]) * s + z * d,
  ];
}
