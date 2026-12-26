/**
 * The small drawing beside a page's title: one per section, in the homepage's dust. It draws itself
 * once in SETTLED seconds and then rests. Everything here is a function of the box and the time.
 */
import { coverage, polyline, random, SHADES, STROKES } from './dust';

export const DRAWINGS = [
  'helix', 'research', 'motif', 'open', 'fork', 'citations', 'manhattan', 'network', 'paths', 'signal', 'chromosome',
] as const;
export type Drawing = (typeof DRAWINGS)[number];

const SECTIONS: Record<string, Drawing | null> = {
  '': null,
  '404': null,
  '404.html': null,
  games: null,
  'sonic-genome': null,
  research: 'research',
  publications: 'motif',
  software: 'open',
  posts: 'fork',
  papers: 'citations',
  deep_dives: 'manhattan',
  teaching: 'network',
  algorithms: 'paths',
  talks: 'signal',
  reports: 'signal',
  news: 'chromosome',
};
/** The section's drawing, or null on a page that has art of its own. */
export function drawingFor(path: string): Drawing | null {
  const section = path.split('/')[1] ?? '';
  return section in SECTIONS ? SECTIONS[section] : 'helix';
}

/** Seconds until everything rests. Under five, so the page needs no pause button for it. */
export const SETTLED = 4;
/** A grain takes this long to appear. */
const APPEAR = 0.8;
const TURN = 2 * Math.PI;
const clamp = (v: number, low = 0, high = 1) => Math.max(low, Math.min(high, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => {
  const v = clamp(t);
  return v * v * (3 - 2 * v);
};

type Path = (u: number) => [number, number];
interface Stroke {
  path: Path;
  /** Where its grains go from `move[0]` on, for `move[1]` seconds. */
  to?: Path;
  move?: [number, number];
  /** Seconds between the first grain to leave and the last: small where a thing moves as one piece. */
  loose?: number;
  /** Grains, and when the first and the last of them appear. */
  n: number;
  from: number;
  till: number;
  spread?: number;
  alpha?: number;
  copper?: boolean;
  /** One colour of the four for the whole stroke. */
  shade?: number;
  grain?: number;
}
type Pen = (stroke: Stroke) => void;
interface Box {
  /** The box inside its margins, and how large things are drawn: 1 beside a title on a computer. */
  l: number;
  r: number;
  t: number;
  b: number;
  k: number;
  chance: () => number;
}

/** Numbers per grain: start x, y, end x, y, appears, moves, for how long, alpha, size, drift x, y. */
const WIDE = 11;
export interface Art {
  count: number;
  grains: Float32Array;
  shades: Uint8Array;
}

/* ------------------------------------------------------------------ the data ---- */

/** JASPAR MA0359.3, the same matrix as the homepage's finale: each position's strongest letter in bits. */
export const RAP1: readonly [string, number][] = [
  ['A', 0.37], ['T', 1.14], ['G', 1.51], ['T', 1.11], ['A', 0.31], ['T', 0.97],
  ['G', 1.75], ['G', 1.61], ['G', 1.04], ['T', 1.76], ['G', 0.81], ['T', 0.48],
];
/** Invented, as the homepage's signal is: a few clean peaks with quiet ground between them. */
const PEAKS = [[0.15, 0.862], [0.37, 0.2], [0.5, 0.3], [0.7, 1], [0.92, 0.42]].map(([x, tall]) => ({ x, tall, wide: 0.021 }));
export const signalAt = (q: number) => coverage(PEAKS, 0, q);
/** Where its tallest peak is, from 0 to 1. */
export const PEAK = PEAKS[0].x;

/** Turns of DNA round a nucleosome: 147 base pairs of it, as on the homepage. */
export const TURNS = 1.65;
type Spot = [number, number];
type Ends = Pick<Box, 'l' | 'r' | 't' | 'b'>;
/** DNA round one nucleosome: in on the left, TURNS times round, and out on the other side. */
export const wound = ([x, y]: Spot, size: number, way: 1 | -1): Path => (u) => {
  const a = -Math.PI * 0.98 + way * TURN * TURNS * u;
  return [x + size * Math.cos(a) + (u - 0.5) * 0.3 * size, y + 0.94 * size * Math.sin(a)];
};
/** Even places in a disc. */
const disc = ([x, y]: Spot, size: number): Path => (u) => [x + size * Math.sqrt(u) * Math.cos(220 * u), y + size * Math.sqrt(u) * Math.sin(220 * u)];

/** Nucleosomes packed as tightly as they go, in units of the space between two of them, and not quite in line. */
const PACK: Spot[] = [[0, 0.64], [0.1, -0.41], [0.55, -1.27], [1.05, -0.42], [0.95, 0.55], [1.05, 1.52], [1.93, 1.06], [1.95, 0.02], [1.52, -1.3]];
/**
 * Invented. Nucleosomes in a row at first. Then `closed` of them pack together, two move away, and
 * the DNA between them is open: places for the proteins that switch genes on. Not to scale.
 */
export function openChromatin({ l, r, t, b }: Ends): { size: number; before: Spot[]; after: Spot[]; closed: number; open: Spot } {
  const [wide, tall, mid] = [r - l, b - t, (t + b) / 2];
  const flat = tall < 0.36 * wide || tall < 60;
  const closed = !flat ? PACK.length : wide < 160 ? 5 : 7;
  const count = closed + 2;
  const size = Math.min(flat ? tall / 4.2 : tall / 8.4, (0.4 * wide) / (flat ? 2.4 + 1.15 * (closed - 1) : 6.4), (wide / count) * 0.62);
  const step = wide / count;
  const up = Math.min(0.95 * size, 0.5 * tall - 1.12 * size);
  const before = Array.from({ length: count }, (_, i): Spot => [l + step * (i + 0.5), mid + (i % 2 ? 1 : -1) * up]);
  const gap = 2.08 * size;
  const packed = Array.from({ length: closed }, (_, i): Spot =>
    flat ? [l + size * (1.4 + 1.15 * i), mid + (i % 2 ? 0.93 : -0.93) * size] : [l + 1.4 * size + gap * PACK[i][0], mid + gap * (PACK[i][1] - 0.11)]
  );
  const end = Math.max(...packed.map(([x]) => x)) + size;
  const right = r - 1.4 * size;
  const away: Spot[] = [[right - Math.max(3 * size, 0.2 * wide), mid - 0.4 * up], [right, mid + 0.4 * up]];
  return { size, before, after: [...packed, ...away], closed, open: [end + 0.15 * size, away[0][0] - 1.15 * size] };
}
/** Invented: papers from left to right in time, each citing a few older ones that are close to it. */
export function citations(): { papers: { x: number; y: number; cited: number }[]; links: [number, number][] } {
  const at = [
    [0.02, 0.52], [0.13, 0.2], [0.17, 0.82], [0.27, 0.5], [0.35, 0.1], [0.4, 0.86], [0.46, 0.36], [0.55, 0.64], [0.6, 0.06],
    [0.67, 0.92], [0.71, 0.36], [0.8, 0.66], [0.85, 0.14], [0.92, 0.88], [0.98, 0.42],
  ];
  const links: [number, number][] = [];
  const cited = at.map(() => 0);
  for (let i = 1; i < at.length; i++) {
    // A paper that is cited a lot is more likely to be cited again.
    const far = (j: number) => Math.hypot(at[i][0] - at[j][0], 0.5 * (at[i][1] - at[j][1])) - 0.035 * cited[j];
    const near = at.slice(0, i).map((_, j) => j).sort((a, b) => far(a) - far(b));
    for (const j of near.slice(0, i % 3 ? 2 : 3)) {
      links.push([i, j]);
      cited[j]++;
    }
  }
  return { papers: at.map(([x, y], i) => ({ x, y, cited: cited[i] })), links };
}

/* -------------------------------------------------------------- the drawings ---- */

const flat = (x0: number, x1: number, y: number): Path => (u) => [mix(x0, x1, u), y];
const ring = (x: number, y: number, size: number): Path => (u) => {
  const q = size * Math.sqrt((u * 7.3) % 1);
  return [x + q * Math.cos(u * TURN * 5), y + q * Math.sin(u * TURN * 5)];
};
/** A thick line: dust spread evenly over its height. */
function bar(pen: Pen, box: Box, x0: number, x1: number, y: number, thick: number, stroke: Omit<Stroke, 'path' | 'n'>, to?: [number, number]) {
  const lines = Math.max(3, Math.round(thick / 1.8));
  for (let i = 0; i < lines; i++) {
    const off = thick * ((i + 0.5) / lines - 0.5);
    pen({
      ...stroke,
      path: flat(x0, x1, y + off),
      to: to && flat(to[0], to[0] + x1 - x0, to[1] + off),
      n: Math.ceil(((x1 - x0) * 0.62) / Math.min(1, box.k + 0.25)),
      spread: 0.5,
    });
  }
}
/** Both strands of a helix and the pairs between them. */
function strands({ l, r, k }: Box, y: number, high: number, pitch: number) {
  const at = (side: 0 | 1) => (x: number) => y + high * Math.sin((TURN * (x - l)) / pitch + side * 2.5);
  const rungs: number[] = [];
  for (let x = l + pitch / 20; x < r; x += Math.max(4.5, pitch / 11)) if (Math.abs(at(0)(x) - at(1)(x)) > 0.55 * high) rungs.push(x);
  return { at, rungs, k };
}

const draw: Record<Drawing, (pen: Pen, box: Box) => void> = {
  helix(pen, box) {
    const { l, r, t, b, k } = box;
    const high = 0.36 * (b - t);
    const { at, rungs } = strands(box, (t + b) / 2, high, Math.max(52, 1.25 * (b - t)));
    for (const side of [0, 1] as const)
      pen({ path: (u) => [mix(l, r, u), at(side)(mix(l, r, u))], n: 4.4 * (r - l), from: 0.1, till: 2.9, spread: 1.1 * k + 0.3, alpha: side ? 0.72 : 1 });
    for (const x of rungs) {
      const when = mix(0.4, 3, (x - l) / (r - l));
      pen({ path: (u) => [x, mix(at(0)(x), at(1)(x), 0.1 + 0.8 * u)], n: Math.abs(at(0)(x) - at(1)(x)) * 0.62, from: when, till: when + 0.2, spread: 0.4, alpha: 0.5 });
    }
  },

  research(pen, box) {
    const { l, r, t, b, k } = box;
    const tall = b - t;
    const { at, rungs } = strands(box, mix(t, b, 0.46), 0.24 * tall, Math.max(46, 0.8 * tall));
    const top = (x: number) => b - 0.96 * tall * signalAt((x - l) / (r - l));
    const move: [number, number] = [1.9, 1.3];
    for (const side of [0, 1] as const)
      pen({
        path: (u) => [mix(l, r, u), at(side)(mix(l, r, u))],
        to: (u) => {
          const x = mix(l, r, u);
          // One strand becomes the outline, and the other the ground and what falls to it.
          return [x, side ? mix(b, top(x), ((u * 977) % 1) ** 2.6) : top(x)];
        },
        move, n: 4.4 * (r - l), from: 0, till: 1.1, spread: 0.8 * k + 0.3, alpha: side ? 0.6 : 1,
      });
    // The tip of the tallest peak.
    const tip = (u: number) => mix(l, r, PEAK + 0.045 * (u - 0.5));
    pen({ path: (u) => [tip(u), at(0)(tip(u))], to: (u) => [tip(u), top(tip(u))], move, n: 56 * k + 22, from: 1.1 * PEAK, till: 1.1 * PEAK + 0.2, spread: 1.1 * k + 0.2, copper: true });
    for (const x of rungs)
      pen({
        path: (u) => [x, mix(at(0)(x), at(1)(x), 0.1 + 0.8 * u)], to: (u) => [x, mix(b, top(x), u ** 1.6)],
        move, n: Math.abs(at(0)(x) - at(1)(x)) * 0.55, from: 1.1 * ((x - l) / (r - l)), till: 1.1 * ((x - l) / (r - l)) + 0.1, spread: 0.5, alpha: 0.42,
      });
  },

  signal(pen, { l, r, t, b, k }) {
    const top = (x: number) => b - 0.96 * (b - t) * signalAt((x - l) / (r - l));
    pen({ path: (u) => [mix(l, r, u), top(mix(l, r, u))], n: 5 * (r - l), from: 0.1, till: 3.1, spread: 0.8 * k + 0.3 });
    pen({ path: (u) => [mix(l, r, u), mix(b, top(mix(l, r, u)), ((u * 977) % 1) ** 2.2)], n: 3.4 * (r - l), from: 0.2, till: 3.2, spread: 0.6, alpha: 0.42 });
    pen({ path: flat(l, r, b), n: 1.6 * (r - l), from: 0.1, till: 3.1, spread: 0.4, alpha: 0.7 });
    // The tallest peak.
    const x = (q: number) => mix(l, r, q);
    pen({ path: (u) => [x(PEAK + 0.05 * (u - 0.5)), top(x(PEAK + 0.05 * (u - 0.5)))], n: 60 * k + 24, from: 2, till: 2.4, spread: 1.2 * k + 0.2, copper: true });
  },

  motif(pen, { l, r, t, b, k }) {
    const slot = (r - l) / RAP1.length;
    const best = Math.max(...RAP1.map(([, bits]) => bits));
    for (const [i, [base, bits]] of RAP1.entries()) {
      const tall = ((b - t - 3) * bits) / best;
      const wide = Math.min(slot * 1.02, 34);
      const when = mix(0.1, 2.4, i / (RAP1.length - 1));
      for (const points of STROKES[base]) {
        const at = polyline(points.map(([x, y]) => [l + slot * (i + 0.5) + wide * x, b - 3 - tall * (0.5 - y)]));
        const long = points.slice(1).reduce((sum, [x, y], j) => sum + Math.hypot(wide * (x - points[j][0]), tall * (y - points[j][1])), 0);
        pen({ path: at, n: 2.7 * long, from: when, till: when + 0.6, spread: 0.9 * k + 0.35, copper: bits === best });
      }
    }
    pen({ path: flat(l, r, b), n: 1.2 * (r - l), from: 0.1, till: 3, spread: 0.4, alpha: 0.6 });
  },

  fork(pen, box) {
    const { l, r, t, b, k } = box;
    const tall = b - t;
    const high = 0.15 * tall;
    const pitch = Math.max(30, 0.44 * tall);
    const open = 0.4;
    const mid = (t + b) / 2;
    const lane = (0.5 - 0.17) * tall;
    const turn = (x: number, side: 0 | 1) => Math.sin((TURN * (x - l)) / pitch + side * 2.5);
    /** The middle of the DNA at x: one helix before the fork, and one of the two copies after it. */
    const centre = (q: number, way: -1 | 0 | 1) => mid + way * lane * smooth((q - open) / 0.3);
    const rungs = (from: number, to: number, way: -1 | 0 | 1) => {
      for (let x = mix(l, r, from) + 2; x < mix(l, r, to); x += Math.max(4.5, pitch / 9)) {
        const [y, a, c] = [centre((x - l) / (r - l), way), high * turn(x, 0), high * turn(x, 1)];
        const when = mix(0.3, 3, (x - l) / (r - l));
        if (Math.abs(a - c) > 0.6 * high) pen({ path: (u) => [x, y + mix(a, c, 0.12 + 0.76 * u)], n: 0.5 * Math.abs(a - c), from: when, till: when + 0.1, spread: 0.35, alpha: 0.5 });
      }
    };
    const strand = (from: number, to: number, way: -1 | 0 | 1, side: 0 | 1, copper = false) =>
      pen({
        path: (u) => { const q = mix(from, to, u); const x = mix(l, r, q); return [x, centre(q, way) + high * turn(x, side)]; },
        n: 4.2 * (to - from) * (r - l), from: mix(0.1, 2.9, from), till: mix(0.1, 2.9, to), spread: 0.8 * k + 0.3, copper, alpha: copper ? 0.85 : 1,
      });
    for (const side of [0, 1] as const) strand(0, open, 0, side);
    rungs(0, open, 0);
    // Each copy keeps one old strand and gains a new one.
    for (const [way, side] of [[-1, 0], [1, 1]] as const) {
      strand(open, 1, way, side);
      strand(open + 0.09, 1, way, side ? 0 : 1, true);
      rungs(open + 0.12, 1, way);
    }
  },

  open(pen, { l, r, t, b, k }) {
    const { size, before, after, closed, open } = openChromatin({ l, r, t, b });
    const last = before.length - 1;
    const when = (i: number) => (0.95 * (i + 0.5)) / (last + 1);
    // Those nearest to the opening go first.
    const go = (i: number) => ({ move: [1.9 + 0.06 * Math.abs(i + 0.5 - closed), 1.35] as [number, number], loose: 0.1 });
    const at = (all: Spot[], i: number) => wound(all[i], size, i % 2 ? -1 : 1);
    const ends = (all: Spot[]): [Spot, Spot][] => [
      [[l, (t + b) / 2], at(all, 0)(0)],
      ...all.slice(1).map((_, i): [Spot, Spot] => [at(all, i)(1), at(all, i + 1)(0)]),
      [at(all, last)(1), [r, (t + b) / 2]],
    ];
    const [was, now] = [ends(before), ends(after)];
    for (let i = 0; i <= last; i++) {
      const late = when(i);
      pen({ path: at(before, i), to: at(after, i), ...go(i), n: 17 * size, from: late, till: late + 0.3, spread: 0.55 * k + 0.25 });
      pen({ path: disc(before[i], 0.6 * size), to: disc(after[i], 0.6 * size), ...go(i), n: 1.6 * size * k + 10, from: late, till: late + 0.35, spread: 0.3, alpha: 0.5 });
    }
    for (const [i, link] of was.entries()) {
      const late = when(i - 0.5);
      const straight: Path = (u) => [mix(link[0][0], link[1][0], u), mix(link[0][1], link[1][1], u)];
      const [from, to] = now[i];
      const long = Math.hypot(to[0] - from[0], to[1] - from[1]);
      const next: Path = (u) => [mix(from[0], to[0], u), mix(from[1], to[1], u)];
      if (i !== closed) {
        pen({ path: straight, to: next, ...go(i - 0.5), n: 1.5 * long + 4, from: late, till: late + 0.3, spread: 0.5 * k + 0.2, alpha: i < closed ? 0.6 : 0.95 });
        continue;
      }
      // The link that opens. With no nucleosome on it, both strands of the DNA are in view.
      const pitch = 1.5 * size;
      const strand = (side: 0 | 1): Path => (u) => {
        const [x, y] = next(u);
        return [x, y + 0.4 * size * smooth(u / 0.1) * smooth((1 - u) / 0.1) * Math.sin((TURN * (x - open[0])) / pitch + side * 2.5)];
      };
      for (const side of [0, 1] as const)
        pen({ path: straight, to: strand(side), ...go(i - 0.5), n: 2.1 * long, from: late, till: late + 0.3, spread: 0.45 * k + 0.2, copper: true, alpha: 0.95 });
    }
  },

  citations(pen, { l, r, t, b, k }) {
    const { papers, links } = citations();
    const size = (cited: number) => (1.7 + 0.85 * cited) * (0.45 + 0.6 * k);
    const place = (i: number): [number, number] => [mix(l + 5 * k, r - 5 * k, papers[i].x), mix(t + 5 * k, b - 5 * k, papers[i].y)];
    const most = Math.max(...papers.map(({ cited }) => cited));
    for (const [i, { x, cited }] of papers.entries()) {
      const when = 0.1 + 2.6 * x;
      pen({ path: ring(...place(i), size(cited)), n: 9 * size(cited) + 8, from: when, till: when + 0.25, spread: 0.3, copper: cited === most });
    }
    for (const [from, to] of links) {
      const [[ax, ay], [bx, by]] = [place(from), place(to)];
      const long = Math.hypot(bx - ax, by - ay);
      const when = 0.35 + 2.5 * papers[from].x;
      pen({
        path: (u) => [mix(ax, bx, u) + 0.1 * (by - ay) * Math.sin(Math.PI * u), mix(ay, by, u) - 0.1 * (bx - ax) * Math.sin(Math.PI * u)],
        n: 0.62 * long, from: when, till: when + 0.5, spread: 0.3 * k + 0.1, alpha: 0.55,
      });
    }
  },

  manhattan(pen, { l, r, t, b, k, chance }) {
    // Invented: 22 chromosomes, each narrower than the last, and three places that reach the line.
    const sizes = Array.from({ length: 22 }, (_, i) => 1 - 0.034 * i);
    const all = sizes.reduce((sum, v) => sum + v, 0);
    const line = 0.46;
    const dot = (q: number, high: number, copper: boolean, alpha: number) => {
      const when = 0.1 + 2.7 * q;
      pen({ path: () => [mix(l, r, q), b - high * (b - t)], n: 1, from: when, till: when, spread: 0, alpha, copper, grain: 1.35 });
    };
    let edge = 0;
    for (const [i, size] of sizes.entries()) {
      const wide = size / all;
      for (let n = 0; n < (wide * (r - l) * 1.1 * (b - t + 40)) / 40; n++)
        dot(edge + wide * (0.04 + 0.92 * chance()), Math.min(line - 0.06, -0.062 * Math.log(chance())), false, i % 2 ? 0.5 : 1);
      edge += wide;
    }
    for (const [at, high] of [[0.17, 0.96], [0.46, 0.72], [0.79, 0.84]])
      for (let n = 0; n < 46 * k + 16; n++) {
        const q = chance() ** 0.7;
        dot(at + ((chance() - 0.5) * (1.2 - q) * 9 * (k + 0.2)) / (r - l), Math.max(0.05, q * high), q * high > line, 1);
      }
    const dashes = Math.round((r - l) / 11);
    for (let i = 0; i < dashes; i++) {
      const [from, till] = [mix(l, r, (i + 0.2) / dashes), mix(l, r, (i + 0.75) / dashes)];
      pen({ path: flat(from, till, b - line * (b - t)), n: 7, from: 0.2 + (1.8 * i) / dashes, till: 0.3 + (1.8 * i) / dashes, spread: 0.2, alpha: 0.6 });
    }
  },

  network(pen, { l, r, t, b, k }) {
    const layers = [3, 5, 5, 4, 2];
    const size = Math.min(6.5, 0.055 * (b - t) + 1.4);
    const node = (layer: number, i: number): [number, number] => [
      mix(l + size, r - size, layer / (layers.length - 1)),
      mix(t, b, (i + 0.5) / layers[layer]),
    ];
    for (const [layer, count] of layers.entries())
      for (let i = 0; i < count; i++) {
        const [x, y] = node(layer, i);
        const when = 0.1 + 0.68 * layer;
        pen({ path: ring(x, y, size), n: 9 * size + 14, from: when, till: when + 0.4, spread: 0.3, copper: layer === 4 && i === 0 });
        for (let j = 0; j < (layers[layer + 1] ?? 0); j++) {
          const to = node(layer + 1, j);
          const long = Math.hypot(to[0] - x, to[1] - y);
          const gap = (size + 1.5) / long;
          pen({ path: (u) => [mix(x, to[0], gap + (1 - 2 * gap) * u), mix(y, to[1], gap + (1 - 2 * gap) * u)], n: 0.55 * long, from: when + 0.2, till: when + 0.8, spread: 0.25 * k + 0.1, alpha: 0.42 });
        }
      }
  },

  paths(pen, { l, r, t, b, k }) {
    const y = (t + b) / 2;
    /** Where the genomes differ: from, to, and how far each way goes up or down. */
    const forks: [number, number, number[]][] = [[0.1, 0.36, [-1, 0.72]], [0.44, 0.6, [0, 0.62]], [0.68, 0.93, [-0.8, 0.1, 1]]];
    const way = (pick: number): Path => (u) => {
      const fork = forks.findIndex(([a, c]) => u > a && u < c);
      if (fork < 0) return [mix(l, r, u), y];
      const [a, c, ways] = forks[fork];
      const q = (u - a) / (c - a);
      const high = smooth(q / 0.34) * smooth((1 - q) / 0.34);
      return [mix(l, r, u), y + 0.45 * (b - t) * high * ways[(pick >> fork) % ways.length]];
    };
    for (const pick of [0, 7, 11]) pen({ path: way(pick), n: 3 * (r - l), from: 0.1 + pick * 0.05, till: 2.8, spread: 0.9 * k + 0.3, alpha: 0.75 });
    // One genome's own way through.
    pen({ path: way(10), n: 2.6 * (r - l), from: 1.3, till: 3.1, spread: 0.7 * k + 0.2, copper: true });
    for (const [a, c] of forks) for (const q of [a, c]) pen({ path: ring(mix(l, r, q), y, 4.6 * k + 1.2), n: 60 * k + 22, from: 0.1 + 2.7 * q, till: 0.4 + 2.7 * q, spread: 0.3 });
  },

  chromosome(pen, { l, r, t, b, k }) {
    const high = b - t;
    const half = Math.min((r - l) / 2, high > 70 ? 0.86 * high : 1.9 * high);
    const [cx, cy] = [(l + r) / 2, (t + b) / 2];
    const lean = high > 70 ? -0.42 : 0;
    const squeeze = high > 70 ? 0.74 : 1;
    const turn = ([x, y]: [number, number]): [number, number] => [
      cx + squeeze * (x * Math.cos(lean) - y * Math.sin(lean)), cy + squeeze * (x * Math.sin(lean) + y * Math.cos(lean)),
    ];
    // Two sister chromatids, joined at the centromere, each a long thread folded into loops.
    const waist = -0.14;
    for (const side of [-1, 1])
      for (const thread of [0, 1, 2])
        pen({
          path: (u) => {
            const s = mix(-1, 1, u);
            const off = Math.abs(s - waist);
            const middle = side * high * (0.045 + 0.2 * smooth(off / 0.75));
            const thick = high * 0.165 * (0.42 + 0.58 * smooth(off / 0.22)) * Math.sqrt(clamp(1 - Math.abs(s) ** 9));
            const a = TURN * u * 21 + thread * 2.1;
            return turn([half * s + 2.2 * k * Math.cos(a), middle + thick * Math.sin(a)]);
          },
          n: 5.2 * half * (0.6 + 0.4 * k), from: 0.1, till: 3, spread: 0.5 * k + 0.25, alpha: thread ? 0.62 : 1,
        });
    pen({ path: (u) => { const [x, y] = ring(0, 0, 0.1 * high)(u); return turn([half * waist + x, y]); }, n: 70 * k + 20, from: 1.4, till: 1.8, spread: 0.4, copper: true });
  },
};

/* ---------------------------------------------------------------- the grains ---- */

export function buildArt(name: Drawing, width: number, height: number): Art {
  const k = clamp(height / 150, 0.22, 1.1);
  const pad = Math.min(8, 0.08 * height) + 1;
  const chance = random(29 + DRAWINGS.indexOf(name));
  const grains: number[] = [];
  const shades: number[] = [];
  const bell = () => Math.sqrt(-2 * Math.log(1 - chance() * 0.98)) * Math.cos(TURN * chance());
  const inside = ([x, y]: [number, number], dx: number, dy: number): [number, number] => [clamp(x + dx, 0.5, width - 0.5), clamp(y + dy, 0.5, height - 0.5)];
  const pen: Pen = ({ path, to, move = [0, 0], loose = 0.5, n, from, till, spread = 0.6, alpha = 1, copper, shade: own, grain = 1 }) => {
    const count = Math.round(n);
    for (let i = 0; i < count; i++) {
      const u = count > 1 ? (i + chance()) / count : 0.5;
      const [dx, dy] = [spread * bell(), spread * bell()];
      const start = inside(path(u), dx, dy);
      const end = to ? inside(to(u), dx, dy) : start;
      const drift = (4 + 7 * k) * (0.5 + chance());
      const way = TURN * chance();
      grains.push(
        ...start, ...end,
        clamp(mix(from, till, u) + 0.35 * chance(), 0, SETTLED - APPEAR - 0.02),
        // Grains leave in their own time, so a move is a flow and not a jump.
        to ? move[0] + loose * chance() : 0, to ? move[1] : 0,
        alpha * (0.55 + 0.45 * chance()), grain * (0.75 + 0.5 * chance()),
        drift * Math.cos(way), drift * Math.sin(way) - 0.3 * drift
      );
      let shade = 0;
      for (let pick = chance() * (1 - SHADES[3]); shade < 2 && pick > SHADES[shade]; ) pick -= SHADES[shade++];
      shades.push(copper ? 3 : (own ?? shade));
    }
  };
  draw[name](pen, { l: pad, r: width - pad, t: pad, b: height - pad, k, chance });
  return { count: shades.length, grains: new Float32Array(grains), shades: new Uint8Array(shades) };
}

export function grainAt({ grains }: Art, i: number, seconds: number): { x: number; y: number; alpha: number; size: number } {
  const g = i * WIDE;
  const seen = smooth((seconds - grains[g + 4]) / APPEAR);
  const gone = grains[g + 6] ? smooth((seconds - grains[g + 5]) / grains[g + 6]) : 1;
  return {
    x: mix(grains[g], grains[g + 2], gone) + (1 - seen) * grains[g + 9],
    y: mix(grains[g + 1], grains[g + 3], gone) + (1 - seen) * grains[g + 10],
    alpha: seen * grains[g + 7],
    size: grains[g + 8],
  };
}
