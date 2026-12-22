/**
 * The Diffusion scene: one cloud of dust that settles into four shapes behind the portrait.
 *
 * Everything here is a pure function. Positions are CSS pixels measured from the centre of the
 * photo: x to the right, y down, z toward the reader. The grains belong to rows. In every shape a
 * row follows one curve, given in two poses that the shape eases between while it is held, and
 * carries a few traits (`Row`). `pointAt` says where a grain is at a given moment. The vertex
 * shader in `diffusionRenderer.ts` repeats `pointAt`, so change the two together.
 */
export const SHAPES = ['Double helix', 'Cell', 'Neural network', 'Signal track'] as const;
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
export const GRAIN = [1.22, 1.2, 1.18, 1.16] as const;
export const DEPTH = [95, 330, 270, 170] as const;
export const BREATHS = [0, 26, 20, 30] as const;
/** What a row does. */
export const KIND = { plain: 0, cargo: 1, peak: 2, patch: 3 } as const;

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
  if (shape === 0) return [...helixAxis(space), (TURN * at) / 40];
  return [0, 1, 0, shape === 1 ? Math.sin((TURN * at) / 24) * 0.04 : 0];
}

/**
 * Where the wave through the network is along the helix's path, in pixels. It crosses once while the
 * shape is held, and starts and ends far enough outside that no node is lit at either moment.
 */
export function waveFront(age: number, space: Space): number {
  const [x, y] = helixAxis(space);
  const extra = 2.2 * waveWidth(space);
  const from = space.left * x + space.bottom * y - extra;
  const to = space.right * x + space.top * y + extra;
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
}

function helix(space: Space, r: () => number): Row[] {
  const k = unit(space);
  const wide = isWide(space);
  const d = helixAxis(space);
  // `side` is the direction across the axis, chosen so that the turn is right-handed.
  const side = [-d[1], d[0]];
  const radius = (wide ? 54 : 62) * k;
  const pitch = radius * 3.3;
  const reach = wide
    ? Math.max(space.right, -space.left)
    : Math.min(Math.hypot(space.right, space.top) + 20, Math.hypot(space.left, space.bottom) + 90);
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

/** The cell's globe and its nucleus: centre x, centre y, radius. */
export function globe(space: Space): { cell: Vec; nucleus: Vec } {
  const tall = space.bottom - space.top;
  const middle = (space.top + space.bottom) / 2;
  if (isRound(space)) {
    // Both sides of the edge show beside the photo; the header and the name crop its top and bottom.
    const across = space.right - space.left;
    const radius = Math.min(0.45 * across, 1.05 * tall);
    const cx = (space.left + space.right) / 2 + 0.03 * across;
    return { cell: [cx, middle + 0.06 * radius, radius], nucleus: [cx - 0.55 * radius, middle + 0.12 * radius, 0.29 * radius] };
  }
  const radius = 0.488 * tall;
  const cx = space.left + radius + 6;
  return { cell: [cx, middle, radius], nucleus: [cx - 0.42 * radius, middle + 0.42 * radius, 0.285 * radius] };
}

function cell(space: Space, r: () => number): Row[] {
  const k = unit(space);
  const { cell: c, nucleus: n } = globe(space);
  const rows: Row[] = [];
  /**
   * The edge of a thin round shell, as the eye sees it: brightest at the rim and fading inward.
   * Its grains go round together, so the ball seems to turn.
   */
  const shell = (count: number, [x, y, radius]: Vec, deep: number, ripple: number, more: Partial<Row>) => {
    for (let i = 0; i < count; i++) {
      const z = deep * r() ** 1.5;
      const out = radius * Math.sqrt(1 - z * z);
      const start = r() * TURN;
      const pose = (sign: number) => (u: number): Vec => {
        const a = start + u * TURN;
        const swell = 1 + sign * ripple * (Math.sin(4 * a + 1.2) + 0.6 * Math.sin(7 * Math.cos(a)));
        return [x + Math.cos(a) * out * swell, y + Math.sin(a) * out * swell, 0.2 * radius];
      };
      rows.push({ at: pose(1), alt: pose(-1), closed: true, pace: 2, spread: 0.9 * k, ...more });
    }
  };
  shell(70, c, 0.42, 0.012, { alpha: 0.8 });
  shell(26, [c[0], c[1], c[2] - 13 * k], 0.12, 0.012, { alpha: 0.6 });
  // Thicker places in the membrane travel with it, which is what shows that it turns.
  for (let i = 0; i < 18; i++)
    shell(1, [c[0], c[1], c[2] - 6 * k], 0.05, 0.012, { kind: KIND.patch, phase: (i * 0.618) % 1, spread: (3 + 3 * r()) * k, alpha: 0.55 });
  shell(32, n, 0.62, 0.01, { alpha: 0.8, pace: -2 });
  // The denser spot inside the nucleus.
  for (let i = 0; i < 12; i++) {
    const [a, size] = [r() * TURN, n[2] * 0.17 * Math.sqrt(r())];
    rows.push({
      at: (u) => {
        const t = u * TURN;
        return [
          n[0] - 0.22 * n[2] + size * Math.cos(t + a),
          n[1] + 0.2 * n[2] + size * Math.sin(t + a),
          0.2 * n[2],
        ];
      },
      closed: true,
      alpha: 0.8,
      spread: n[2] * 0.045,
    });
  }
  // One fold of inner membrane beside the nucleus.
  const facing = Math.atan2(c[1] - n[1], c[0] - n[0]);
  for (let i = 0; i < 16; i++) {
    const out = n[2] * (1.2 + 0.035 * r());
    rows.push({
      at: (u) => {
        const a = facing + 0.75 + (2 * u - 1) * 0.95;
        const radius = out + n[2] * 0.03 * Math.sin(7 * a);
        return [n[0] + Math.cos(a) * radius, n[1] + Math.sin(a) * radius, 0.2 * n[2]];
      },
      alpha: 0.6,
      spread: 0.8 * k,
    });
  }
  // Cargo on its way from the nucleus to the membrane.
  for (const [i, turned] of [-1.5, -0.85, 0.1, 0.75, 1.45].entries()) {
    const [a, b] = [facing + turned, facing + turned * 1.12];
    const start: Vec = [n[0] + Math.cos(a) * n[2], n[1] + Math.sin(a) * n[2], 0];
    const [dx, dy] = [c[0] + Math.cos(b) * c[2] * 0.95 - start[0], c[1] + Math.sin(b) * c[2] * 0.95 - start[1]];
    rows.push({
      at: (u) => {
        const arc = 4 * u * (1 - u) * (i % 2 ? 0.12 : -0.12);
        return [start[0] + dx * u - dy * arc, start[1] + dy * u + dx * arc, 0];
      },
      kind: KIND.cargo,
      pace: 14 + ((i * 5) % 7),
      phase: (0.35 + i * 0.29) % 1,
      spread: k,
      grain: 0.72,
      alpha: 0.9,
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

/** A network on the helix's path: its first and last layers in two corners, and its hidden layers behind the photo. */
function network(space: Space, r: () => number): Row[] {
  const k = unit(space);
  const d = helixAxis(space);
  const round = isRound(space);
  const middle = (space.top + space.bottom) / 2;
  const half = (space.bottom - space.top) / 2;
  const corner = (side: number, spots: readonly (readonly [number, number])[]): Vec[] => {
    const [gx, gy] = gaps(space, side);
    return spots.map(([a, b]) =>
      round
        ? [side * (space.photoW + a * gx), middle + (b - 0.12 * side) * half, 0]
        : [side * (space.photoW + a * gx), -side * (space.photoH + b * gy), 0]
    );
  };
  const hidden = (side: number, count: number): Vec[] =>
    Array.from({ length: count }, (_, i) => {
      const t = ((2 * i) / (count - 1) - 1) * (round ? 0.5 * space.photoH : 74 * k);
      const s = side * (round ? 0.62 * space.photoW : 0.62 * space.photoH);
      return [d[0] * s - d[1] * t, d[1] * s + d[0] * t, 0];
    });
  // Every layer is listed from its upper left end to its lower right end.
  const layers: Vec[][] = round
    ? [
        corner(-1, [[0.7, -0.62], [0.84, -0.05], [0.7, 0.52]]),
        hidden(-1, 3),
        hidden(1, 3),
        corner(1, [[0.7, -0.52], [0.84, 0.05], [0.7, 0.62]]),
      ]
    : [
        corner(-1, [[0.78, -0.42], [0.9, 0.02], [0.72, 0.42], [0.2, 0.66], [-0.52, 0.7]]),
        hidden(-1, 3),
        hidden(1, 3),
        corner(1, [[-0.52, 0.74], [0.2, 0.7], [0.72, 0.42], [0.9, 0.02], [0.78, -0.42]]),
      ];
  const rows: Row[] = [];
  for (const at of [...layers[0], ...layers[3]])
    for (let i = 0; i < 6; i++) {
      const size = 6.4 * k * Math.sqrt((i + 0.4) / 6);
      rows.push({
        at: (u) => [at[0] + size * Math.cos(u * TURN), at[1] + size * Math.sin(u * TURN), 0],
        closed: true,
        spread: 0.6 * k,
        alpha: 0.95,
      });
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
        for (let n = 0; n < strands; n++)
          rows.push({ at: bezier(p, pull(p, 1), pull(q, -1), q), spread: (0.45 + 0.35 * weight) * k, alpha: 0.24 + 0.44 * weight });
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
    const swing = 1 + (pose ? -1 : 1) * (i % 2 ? -0.13 : 0.13);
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
    const pieces = Math.round(150 * share);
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
 * All four shapes as texture layers, two poses each: ROWS by WIDTH texels. The first COLUMNS hold
 * x, y, z and spread along the curve. The last two hold kind, alpha, pace, closed, then a, b,
 * phase, grain. Rows are matched between shapes by their angle round the photo, so a change is a
 * short drift past the photo and not a rush across it.
 */
export function buildShapes(space: Space): Float32Array[] {
  return [helix, cell, network, track].flatMap((make, shape) => {
    const r = random(11 + shape);
    const rows = resting(make(space, r), r).map((row) => {
      const [x, y] = row.at(0.5);
      return { row, angle: Math.atan2(y / (space.bottom - space.top), x / (space.right - space.left)) };
    });
    rows.sort((a, b) => a.angle - b.angle);
    const poses = [0, 1].map(() => new Float32Array(ROWS * WIDTH * 4));
    rows.forEach(({ row }, i) => {
      for (let c = 0; c < COLUMNS; c++) {
        const [u, to] = [c / (COLUMNS - 1), (i * WIDTH + c) * 4];
        const at = row.at(u);
        poses[0].set([...at, row.spread], to);
        poses[1].set([...(row.alt?.(u) ?? at), row.spread], to);
      }
      const { kind = 0, alpha = 1, pace = 0, closed = false, a = 0, b = 1, phase = 0, grain = 1 } = row;
      for (const pose of poses) pose.set([kind, alpha, pace, Number(closed), a, b, phase, grain], (i * WIDTH + COLUMNS) * 4);
    });
    return poses;
  });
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
        : kind === KIND.patch
          ? own + (phase - 0.5) * 0.045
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
    if (shape === 2) {
      const [x, y] = helixAxis(space);
      active = Math.exp(-(((p[0] * x + p[1] * y - front) / waveWidth(space)) ** 2));
    }
    return { p: turn(p, spin(shape, view.seconds, space)), seen, ends, active, grain };
  };
  const from = place(now.from, waveFront(now.age, space));
  const to = place(now.to, waveFront(0, space));
  const late = patchy(from.p[0], from.p[1], k);
  const e = smooth((now.t - late * STAGGER) / (1 - STAGGER));
  // Restarting either of its two rows would move a grain, however little that row still counts.
  const restart = Math.max(from.ends, 1e-4) ** Math.min(1, 12 * (1 - e)) * Math.max(to.ends, 1e-4) ** Math.min(1, 12 * e);
  // In between, every grain takes part, including those that were waiting behind the photo.
  const loose = Math.sin(Math.PI * e);
  const [mx, my, mz] = [0, 1, 2].map((n) => mix(from.p[n], to.p[n], e));
  const swirl = [
    Math.sin((0.017 * my) / k + (0.012 * mz) / k + wave(11)),
    Math.sin((0.015 * mx) / k + (0.014 * mz) / k + wave(9)),
    Math.sin((0.016 * mx) / k + (0.013 * my) / k - wave(13)),
  ];
  const drift = [mx, my, mz].map((v, n) => v + swirl[n] * (1.6 + 30 * loose) * k + jitter[n] * 24 * k * loose);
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
    alpha: Math.max(mix(from.seen, to.seen, e), 0.62 * loose) * restart * mix(0.34, 1, depth) * (1 - 0.3 * loose) * (1 + 0.7 * active),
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
