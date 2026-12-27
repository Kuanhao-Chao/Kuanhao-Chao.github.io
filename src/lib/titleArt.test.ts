import { describe, expect, it } from 'vitest';
import { BP_PER_TURN, BP_RISE_NM, DNA_DIAMETER_NM, NUCLEOSOME_CORE_BP, OCTAMER_RADIUS_NM, SUPERHELICAL_TURNS, SUPERHELIX_PITCH_NM, SUPERHELIX_RADIUS_NM } from './chromatinModel';
import { MOTIF_COLUMNS } from './morphFinale';
import {
  buildArt, citations, DRAWINGS, drawingFor, duplex, grainAt, inView, NUCLEOSOME, PEAK, RAP1, SETTLED, signalAt,
  type Drawing,
} from './titleArt';

/** A computer's box, a laptop's, a phone's row beside a short title and one beside a long title. */
const BOXES: [number, number][] = [[320, 170], [220, 140], [300, 44], [100, 40]];
const EVERY = DRAWINGS.flatMap((name) => BOXES.map(([w, h]) => [name, w, h] as [Drawing, number, number]));

describe('which page gets which drawing', () => {
  it.each([
    ['/research/', 'research'], ['/research/gene-expression/', 'research'], ['/publications/', 'motif'], ['/software/', 'nucleosome'],
    ['/posts/', 'fork'], ['/posts/lifton/', 'fork'], ['/papers/borzoi/', 'citations'], ['/deep_dives/sc-pca/', 'manhattan'],
    ['/teaching/', 'network'], ['/algorithms/minimap2/', 'paths'], ['/talks/', 'signal'], ['/reports/', 'signal'],
    ['/news/', 'chromosome'], ['/cv/', 'helix'], ['/photos', 'helix'], ['/fun-lab/', 'helix'],
  ])('%s: %s', (path, drawing) => expect(drawingFor(path)).toBe(drawing));

  it('stays away from pages with art of their own', () => {
    for (const path of ['/', '/games/', '/games/tetris/', '/404', '/404.html', '/sonic-genome/']) expect(drawingFor(path)).toBeNull();
  });
});

describe('every drawing', () => {
  it.each(EVERY)('%s at %ix%i draws once, inside its box, and rests', (name, w, h) => {
    const made = buildArt(name, w, h);
    expect(made.count).toBeGreaterThan(150);
    expect(made.count).toBeLessThan(5200);
    const reach = { left: w, right: 0 };
    for (let i = 0; i < made.count; i++) {
      expect(grainAt(made, i, 0).alpha).toBe(0);
      const rest = grainAt(made, i, SETTLED);
      expect(rest).toEqual(grainAt(made, i, 60));
      expect(rest.x).toBeGreaterThanOrEqual(0);
      expect(rest.x).toBeLessThanOrEqual(w);
      expect(rest.y).toBeGreaterThanOrEqual(0);
      expect(rest.y).toBeLessThanOrEqual(h);
      reach.left = Math.min(reach.left, rest.x);
      reach.right = Math.max(reach.right, rest.x);
    }
    // It uses the room it is given.
    expect(reach.right - reach.left).toBeGreaterThan(Math.min(0.7 * w, 1.15 * h));
  });

  it.each(EVERY)('%s at %ix%i never jumps', (name, w, h) => {
    const made = buildArt(name, w, h);
    for (let i = 0; i < made.count; i += 5) {
      let was = grainAt(made, i, 0);
      for (let t = 1 / 30; t <= SETTLED + 0.1; t += 1 / 30) {
        const now = grainAt(made, i, t);
        if (now.alpha > 0.02 && was.alpha > 0.02) expect(Math.hypot(now.x - was.x, now.y - was.y)).toBeLessThan(14);
        expect(Math.abs(now.alpha - was.alpha)).toBeLessThan(0.2);
        was = now;
      }
    }
  });

  it('is the same each time', () => {
    const [a, b] = [buildArt('helix', 300, 150), buildArt('helix', 300, 150)];
    expect(grainAt(a, 99, 2)).toEqual(grainAt(b, 99, 2));
  });
});

describe('the science in them', () => {
  it('writes the Rap1 motif, each letter as tall as JASPAR has it', () => {
    expect(RAP1.map(([base]) => base).join('')).toBe(MOTIF_COLUMNS.map(({ consensus }) => consensus).join(''));
    RAP1.forEach(([, bits], i) => expect(bits).toBeCloseTo(MOTIF_COLUMNS[i].letters[3].bits, 2));
  });

  it('has a few clean peaks with quiet ground between them, and marks the tallest', () => {
    const track = Array.from({ length: 401 }, (_, i) => signalAt(i / 400));
    const tops = track.filter((v, i) => i && i < 400 && v > 0.15 && v >= track[i - 1] && v > track[i + 1]);
    expect(tops.length).toBeGreaterThanOrEqual(4);
    expect(tops.length).toBeLessThanOrEqual(8);
    expect(track.filter((v) => v < 0.03).length / track.length).toBeGreaterThan(0.3);
    expect(signalAt(PEAK)).toBe(Math.max(...track, signalAt(PEAK)));
  });

  describe('the nucleosome', () => {
    type Vec = readonly [number, number, number];
    const less = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const HALF = NUCLEOSOME_CORE_BP / 2;
    const range = (from: number, to: number, step: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

    it('has the sizes of the Chromatin page', () => {
      const page = {
        bp: NUCLEOSOME_CORE_BP, turns: SUPERHELICAL_TURNS, radius: SUPERHELIX_RADIUS_NM, pitch: SUPERHELIX_PITCH_NM,
        core: OCTAMER_RADIUS_NM, thick: DNA_DIAMETER_NM, twist: BP_PER_TURN, step: BP_RISE_NM,
      };
      expect(Object.keys(NUCLEOSOME).sort()).toEqual(Object.keys(page).sort());
      for (const [name, size] of Object.entries(page)) expect(NUCLEOSOME[name as keyof typeof page], name).toBeCloseTo(size, 6);
    });

    it('goes round the core 1.65 times, to the left, at the measured radius and rise', () => {
      let round = 0;
      for (const bp of range(-HALF, HALF - 0.5, 0.5)) {
        const [a, b] = [duplex(bp).at, duplex(bp + 0.5).at];
        const turn = Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]);
        // Looking down on it, DNA that comes nearer goes clockwise. That is a left-handed screw.
        expect(b[2]).toBeGreaterThan(a[2]);
        expect(turn).toBeLessThan(0);
        expect(Math.hypot(a[0], a[1])).toBeCloseTo(SUPERHELIX_RADIUS_NM, 6);
        round -= turn;
      }
      expect(round / (2 * Math.PI)).toBeCloseTo(SUPERHELICAL_TURNS, 6);
      expect(duplex(HALF).at[2] - duplex(-HALF).at[2]).toBeCloseTo(SUPERHELICAL_TURNS * SUPERHELIX_PITCH_NM, 6);
    });

    it('is one length of DNA that runs straight on from each end of the turn', () => {
      for (const side of [-1, 1]) {
        const way = less(duplex(side * (HALF + 30)).at, duplex(side * HALF).at);
        const last = less(duplex(side * HALF).at, duplex(side * (HALF - 0.01)).at);
        expect(Math.hypot(...way)).toBeCloseTo(30 * BP_RISE_NM, 6);
        expect(dot(way, last) / (Math.hypot(...way) * Math.hypot(...last))).toBeGreaterThan(0.99999);
      }
      for (const bp of range(-130, 130, 1)) expect(Math.hypot(...less(duplex(bp + 1).at, duplex(bp).at))).toBeLessThan(1.001 * BP_RISE_NM);
    });

    it('has two strands 2 nm apart at most, that turn to the right every 10.5 base pairs', () => {
      for (const bp of range(-130, 130, 1.7))
        for (const side of [0, 1] as const) {
          const [now, next] = [duplex(bp), duplex(bp + 0.02)];
          const [off, then] = [less(now.strands[side], now.at), less(next.strands[side], next.at)];
          expect(2 * Math.hypot(...off)).toBeCloseTo(DNA_DIAMETER_NM, 6);
          expect(dot(cross(off, then), less(next.at, now.at))).toBeGreaterThan(0);
        }
      // On the straight part, a whole turn later a strand is where it was.
      const [a, b] = [duplex(90), duplex(90 + BP_PER_TURN)];
      less(less(b.strands[0], b.at), less(a.strands[0], a.at)).forEach((v) => expect(v).toBeCloseTo(0, 6));
    });

    it('shows only the upper DNA where one part lies on another', () => {
      let under = 0;
      for (const bp of range(-130, 130, 1))
        for (const side of [0, 1] as const) {
          const [x, y] = duplex(bp).strands[side];
          const above = range(bp + 40, 170, 0.5).some((other) => {
            const { at } = duplex(other);
            return at[2] > duplex(bp).at[2] + 1 && Math.hypot(at[0] - x, at[1] - y) < 0.97 * (DNA_DIAMETER_NM / 2);
          });
          if (above) {
            under++;
            expect(inView(bp, side)).toBe(false);
          }
        }
      expect(under).toBeGreaterThan(80);
      expect(range(20, 130, 1).every((bp) => inView(bp, 0) && inView(bp, 1))).toBe(true);
    });

    it.each(BOXES)('is calm and to scale at %ix%i', (w, h) => {
      const made = buildArt('nucleosome', w, h);
      expect(made.count).toBeLessThanOrEqual(2500);
      const rest = Array.from({ length: made.count }, (_, i) => ({ ...grainAt(made, i, SETTLED), copper: made.shades[i] === 3 }));
      for (let i = 0; i < made.count; i++) {
        // It appears where it stays, within 3 seconds.
        for (const t of [0.2, 0.9, 1.7, 2.4]) expect(grainAt(made, i, t)).toMatchObject({ x: rest[i].x, y: rest[i].y });
        expect(grainAt(made, i, 3).alpha).toBe(rest[i].alpha);
      }
      const [core, dna] = [rest.filter((p) => p.copper), rest.filter((p) => !p.copper)];
      const [left, right] = [Math.min(...core.map((p) => p.x)), Math.max(...core.map((p) => p.x))];
      const [scale, middle] = [(right - left) / (2 * OCTAMER_RADIUS_NM), (left + right) / 2];
      const height = (Math.min(...core.map((p) => p.y)) + Math.max(...core.map((p) => p.y))) / 2;
      // The DNA lies round the core and not on it, and its outer edge is where it should be.
      const reach = SUPERHELIX_RADIUS_NM + DNA_DIAMETER_NM / 2;
      expect((Math.max(...dna.map((p) => p.x)) - middle) / scale).toBeGreaterThan(0.94 * reach);
      expect((Math.max(...dna.map((p) => p.x)) - middle) / scale).toBeLessThan(1.1 * reach);
      const over = dna.filter((p) => Math.hypot(p.x - middle, p.y - height) < 0.86 * OCTAMER_RADIUS_NM * scale);
      expect(over.length / dna.length).toBeLessThan(0.01);
    });

    it('is drawn along the DNA, from one end to the other', () => {
      const made = buildArt('nucleosome', 320, 170);
      const seen = (t: number) => Array.from({ length: made.count }, (_, i) => ({ ...grainAt(made, i, t), dna: made.shades[i] !== 3 })).filter((p) => p.dna && p.alpha > 0.2);
      // It comes in at the lower left and leaves at the upper left.
      const early = seen(0.8);
      expect(early.length).toBeGreaterThan(40);
      expect(early.filter((p) => p.x < 0.6 * 320).length / early.length).toBeGreaterThan(0.9);
      const late = (t: number) => seen(t).filter((p) => p.x < 90 && p.y < 70).length;
      expect(late(1.5)).toBeLessThan(0.1 * late(SETTLED));
      expect(late(SETTLED)).toBeGreaterThan(40);
    });

    it('has no bunches of dots', () => {
      const made = buildArt('nucleosome', 320, 170);
      const dots = Array.from({ length: made.count }, (_, i) => grainAt(made, i, SETTLED));
      for (const a of dots) expect(dots.filter((b) => Math.hypot(a.x - b.x, a.y - b.y) < 1.5).length).toBeLessThan(9);
    });
  });

  it('lets a paper cite only older ones', () => {
    const { papers, links } = citations();
    expect(papers.length).toBeGreaterThan(10);
    for (const [from, to] of links) expect(papers[to].x).toBeLessThan(papers[from].x);
    for (let i = 1; i < papers.length; i++) expect(links.some(([from]) => from === i)).toBe(true);
  });
});
