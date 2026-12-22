/**
 * The Diffusion scene: one cloud of dust that settles into five shapes round the portrait.
 *
 * Everything here is a pure function. Positions are CSS pixels measured from the centre of the
 * photo: x to the right, y down, z toward the reader. The grains belong to rows. In every shape a
 * row follows one curve, given in two poses that the shape eases between while it is held, and
 * carries a few traits (`Row`). `pointAt` says where a grain is at a given moment. The vertex
 * shader in `diffusionRenderer.ts` repeats `pointAt`, so change the two together.
 */
export const SHAPES = ['Double helix', 'Chromosome', 'Cell', 'Neural network', 'Signal track'] as const;
export const [HELIX, CHROMOSOME, CELL, NETWORK] = [0, 1, 2, 3];
export const ROWS = 512;
export const COLUMNS = 48;
/** A row's traits sit in two more texels after its curve. */
export const WIDTH = COLUMNS + 2;
export const POSES = 2;
/** Shares of the dust: three greens, then the helix's few copper specks. */
export const SHADES = [0.44, 0.32, 0.21, 0.03] as const;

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
export const GRAIN = [1.22, 1.1, 1.14, 1.18, 1.16] as const;
export const DEPTH = [80, 24, 84, 270, 170] as const;
export const BREATHS = [0, 36, 30, 24, 34] as const;
/** What a row does. */
export const KIND = { plain: 0, cargo: 1, peak: 2, tip: 3 } as const;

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
}

export interface Now {
  from: number;
  to: number;
  /** 0 while a shape is held, then up to 1 as it turns into the next. */
  t: number;
  /** Seconds since `from` came to rest. */
  age: number;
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
  return { from, to: (from + 1) % SHAPES.length, t: clamp((age - HOLD) / CHANGE), age };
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

/**
 * Where the wave through the network is along the helix's path, in pixels. It leaves from the upper right,
 * where the cell was, and crosses once while the shape is held. It starts and ends far enough outside
 * that no node is lit at either moment.
 */
export function waveFront(age: number, space: Space): number {
  const [x, y] = helixAxis(space);
  const extra = 2.2 * waveWidth(space);
  const from = space.right * x + space.top * y + extra;
  const to = space.left * x + space.bottom * y - extra;
  return mix(from, to, clamp(age / HOLD));
}
export const waveWidth = (space: Space) => 70 * unit(space);

function random(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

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
  /** Peak: the baseline in `a` and full height in `b`. */
  a?: number;
  b?: number;
  phase?: number;
  /** Part of the chromosome's body, which becomes the nucleus. */
  core?: boolean;
  /** In the cell: 1 for the nucleus and 0.5 for the other parts, which become the network's nodes. */
  mark?: number;
  /** In the network: one of the upper right nodes. */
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

/**
 * How far the cell's edge is from its centre in each direction, against its radius. It has a flatter
 * side and a fuller one, and the two poses (1 and -1) swell in different places.
 */
export const pebble = (a: number, pose: number) =>
  0.858 +
  0.068 * Math.cos(2 * a - 0.5) +
  0.042 * Math.cos(3 * a + 1.1) +
  pose * (0.017 * Math.cos(2 * a + 1.7) + 0.013 * Math.cos(3 * a - 0.8));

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
  cell: Disc;
  nucleus: Disc;
  /** The chromosome's middle, and the length of 1 in its own frame. */
  chromosome: Disc;
}
const NUCLEUS = 0.29;
/** How far the chromosome leans, in radians. */
export const TILT = 0.3;

/** Where the cell, its nucleus and the chromosome go: as large as fits, with only a part of the cell behind the photo. */
const known = new WeakMap<Space, Places>();
export function placesOf(space: Space): Places {
  let places = known.get(space);
  if (!places) known.set(space, (places = findPlaces(space)));
  return places;
}
function findPlaces(space: Space): Places {
  const round = isRound(space);
  const GRID = 16;
  const ring = Array.from({ length: 36 }, (_, i) => {
    const a = (i / 36) * TURN;
    return [pebble(a, 0) * Math.cos(a), pebble(a, 0) * Math.sin(a)];
  });
  /** The largest size, from the cap down, that has a place. `score` is null where it does not fit. */
  const largest = <T extends Disc>(cap: number, floor: number, score: (x: number, y: number, size: number) => [number, T] | null): T | null => {
    for (let size = cap; size > 8; size *= 0.96) {
      let best: [number, T] | null = null;
      for (let i = 0; i <= GRID; i++)
        for (let j = 0; j <= GRID; j++) {
          const now = score(mix(0, space.right, i / GRID), mix(space.top, floor, j / GRID), size);
          if (now && (!best || now[0] > best[0])) best = now;
        }
      if (best) return best[1];
    }
    return null;
  };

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
  const chromosome = largest(cap, 0, (x, y, size) => {
    for (const [px, py] of outline) {
      const [ax, ay] = [x + px * size, y + py * size];
      if (fromPhoto(space, ax, ay) < 2 || fromEdge(space, ax, ay) < 12) return null;
    }
    return [-Math.hypot(x - beside, y + (round ? 0.5 : 1) * space.photoH), { x, y, radius: size }];
  }) ?? { x: space.right / 2, y: space.top / 2, radius: 8 };

  let nucleus: Disc = { x: 0, y: 0, radius: 2 };
  const cell = largest(250, round ? space.bottom : 0, (x, y, size) => {
    let seen = 0;
    for (const [px, py] of ring) {
      const [ax, ay] = [x + px * size, y + py * size];
      if (fromPhoto(space, ax, ay) < -0.03 * size) continue;
      if (fromEdge(space, ax, ay) < 7 + 0.03 * size) return null;
      seen++;
    }
    if (seen < 0.65 * ring.length) return null;
    // The nucleus has to be in full view, with room for the edge round it.
    const radius = NUCLEUS * size;
    let best: [number, Disc] | null = null;
    for (const q of [0, 0.12, 0.24, 0.36, 0.45])
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * TURN;
        const [nx, ny] = [x + q * size * Math.cos(a), y + q * size * Math.sin(a)];
        const free = Math.min(fromPhoto(space, nx, ny), fromEdge(space, nx, ny)) - radius;
        if (free < 0.07 * size || q * size + radius > 0.87 * pebble(a, 0) * size) continue;
        const now = -q - 0.004 * Math.hypot(nx - chromosome.x, ny - chromosome.y) + 0.004 * Math.min(free, 0.2 * size);
        if (!best || now > best[0]) best = [now, { x: nx, y: ny, radius }];
      }
    return best && [best[0] + 0.5 * (seen / ring.length), { x, y, radius: size, nucleus: best[1] }];
  }) as (Disc & { nucleus: Disc }) | null;
  if (cell) nucleus = cell.nucleus;
  return { cell: cell ?? { x: space.right / 2, y: space.top / 2, radius: 8 }, nucleus, chromosome };
}

function cell(space: Space, r: () => number): Row[] {
  const { cell: c, nucleus: n } = placesOf(space);
  const k = unit(space);
  const size = c.radius;
  const rows: Row[] = [];
  const add = (at: (u: number, pose: number) => Vec, more: Partial<Row>) =>
    rows.push({ at: (u) => at(u, 1), alt: (u) => at(u, -1), spread: 0.7 * k, ...more });
  const edge = (a: number, pose: number, q = 1): Vec => [
    c.x + q * size * pebble(a, pose) * Math.cos(a),
    c.y + q * size * pebble(a, pose) * Math.sin(a),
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
  arcs(104, 0.9, (a, pose) => edge(a, pose), { spread: 0.95 * k, alpha: 1.3 });
  arcs(42, 0.9, (a, pose) => edge(a, pose, 1 - (4.6 * k) / size), { spread: 0.7 * k, alpha: 0.85 });

  // A faint fill streams slowly round the nucleus.
  const between = (a: number, t: number, pose: number, from = 1.14): Vec => {
    const [x, y] = edge(a, pose);
    const far = Math.hypot(x - n.x, y - n.y) || 1;
    const out = mix((from * n.radius) / far, 1, t);
    return [n.x + (x - n.x) * out, n.y + (y - n.y) * out, 0];
  };
  const layers = 12;
  for (let i = 0; i < layers; i++) {
    const t = 0.92 * Math.sqrt((i + 0.5) / layers);
    arcs(6, 0.8, (a, pose) => between(a, t, pose), { spread: 0.05 * size, alpha: 0.5, pace: 5, phase: i });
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
  const span = 0.125 * size;
  const free = (x: number, y: number, room: number) => {
    const [a, q] = [Math.atan2(y - c.y, x - c.x), Math.hypot(x - c.x, y - c.y)];
    return Math.min(fromPhoto(space, x, y), fromEdge(space, x, y), 0.95 * pebble(a, 0) * size - q) - room;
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
      const [x, y] = [c.x + q * Math.cos(a), c.y + q * Math.sin(a)];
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

/** A network on the helix's path: its first and last layers in two corners, and its hidden layers behind the photo. */
function network(space: Space, r: () => number): Row[] {
  const k = unit(space);
  const d = helixAxis(space);
  const round = isRound(space);
  const hidden = (side: number, count: number): Vec[] =>
    Array.from({ length: count }, (_, i) => {
      const t = ((2 * i) / (count - 1) - 1) * (round ? 0.5 * space.photoH : 74 * k);
      const s = side * (round ? 0.62 * space.photoW : 0.62 * space.photoH);
      return [d[0] * s - d[1] * t, d[1] * s + d[0] * t, 0];
    });
  const layers: Vec[][] = [nodes(space, -1), hidden(-1, 3), hidden(1, 3), nodes(space, 1)];
  const rows: Row[] = [];
  /** Where a node is in the other pose. Its links go along with it. */
  const moved = ([x, y]: Vec): Vec => [x + 3.4 * k * Math.sin(0.05 * y), y + 3.4 * k * Math.sin(0.05 * x + 1), 0];
  for (const [layer, list] of [layers[0], layers[3]].entries())
    for (const at of list)
      for (let i = 0; i < 6; i++) {
        const size = 6.4 * k * Math.sqrt((i + 0.4) / 6);
        const round = ([x, y]: Vec): At => (u) => [x + size * Math.cos(u * TURN), y + size * Math.sin(u * TURN), 0];
        rows.push({ at: round(at), alt: round(moved(at)), closed: true, spread: 0.6 * k, alpha: 0.95, node: layer === 1 });
      }
  // Links have weights: each outer node leans on one hidden node and is only faintly tied to the others.
  for (const [layer, next] of layers.slice(1).entries())
    for (const [i, p] of layers[layer].entries())
      for (const [j, q] of next.entries()) {
        const near = Math.abs(i / (layers[layer].length - 1) - j / (next.length - 1));
        const weight = clamp(1 - 1.25 * near + 0.25 * (r() - 0.5), 0.16, 1);
        const far = Math.hypot(q[0] - p[0], q[1] - p[1]);
        const [ex, ey] = [q[0] - p[0], q[1] - p[1]];
        const pull = (at: Vec, sign: number) => along(at, [0.26 * ex + 0.1 * far * d[0], 0.26 * ey + 0.1 * far * d[1]], sign);
        // Longer links need more strands to look as dense. The cap keeps any shape of page within ROWS.
        const strands = layer === 1 ? 2 : clamp(Math.round((3 + 6 * weight) * (far / (190 * k)) ** 0.8), 2, 14);
        const link = (p: Vec, q: Vec) => bezier(p, pull(p, 1), pull(q, -1), q);
        for (let n = 0; n < strands; n++)
          rows.push({ at: link(p, q), alt: link(moved(p), moved(q)), spread: (0.45 + 0.35 * weight) * k, alpha: 0.24 + 0.44 * weight });
      }
  return rows;
}

interface Peak {
  x: number;
  tall: number;
  wide: number;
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
/** Height of the track at x, from 0 to about 1. Each peak has a small shoulder, as real ones do. */
export function coverage(peaks: readonly Peak[], pose: 0 | 1, x: number): number {
  return peaks.reduce((h, { x: at, tall, wide }, i) => {
    const swing = 1 + (pose ? -1 : 1) * (i % 2 ? -0.16 : 0.16);
    const side = i % 2 ? 1 : -1;
    const bell = (c: number, s: number) => Math.exp(-((x - at - c * wide) ** 2) / (2 * (s * wide) ** 2));
    return Math.max(h, tall * swing * Math.max(bell(0, 1), 0.34 * bell(side * 2.5, 0.9)));
  }, 0);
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

  const place = (shape: number, front: number) => {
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
      const [x, y] = helixAxis(space);
      active = Math.exp(-(((p[0] * x + p[1] * y - front) / waveWidth(space)) ** 2));
    }
    const about = pivot(shape, space);
    const turned = turn(p.map((v, n) => v - about[n]), spin(shape, view.seconds, space));
    return { p: turned.map((v, n) => v + about[n]), seen, ends, active, grain, mark: a };
  };
  const from = place(now.from, waveFront(now.age, space));
  const to = place(now.to, waveFront(0, space));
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
  const restart = Math.max(from.ends, 1e-4) ** Math.min(1, 12 * (1 - e)) * Math.max(to.ends, 1e-4) ** Math.min(1, 12 * e);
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
      (outside ? mix(from.seen * (1 - leave), to.seen * enter, part) : Math.max(mix(from.seen, to.seen, e), 0.62 * loose) * (1 - 0.3 * loose)) *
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
