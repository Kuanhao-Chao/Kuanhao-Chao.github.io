import { describe, expect, it } from 'vitest';
import { WRAP } from './diffusionModel';
import { MOTIF_COLUMNS } from './morphFinale';
import {
  buildArt, citations, DRAWINGS, drawingFor, grainAt, openChromatin, PEAK, RAP1, SETTLED, signalAt, TURNS, wound,
  type Drawing,
} from './titleArt';

/** A computer's box, a laptop's, a phone's row beside a short title and one beside a long title. */
const BOXES: [number, number][] = [[320, 170], [220, 140], [300, 44], [100, 40]];
const EVERY = DRAWINGS.flatMap((name) => BOXES.map(([w, h]) => [name, w, h] as [Drawing, number, number]));

describe('which page gets which drawing', () => {
  it.each([
    ['/research/', 'research'], ['/research/gene-expression/', 'research'], ['/publications/', 'motif'], ['/software/', 'open'],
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

  it('winds the DNA round each nucleosome as often as the homepage does', () => {
    expect(TURNS).toBe(WRAP);
    for (const way of [-1, 1] as const) {
      const path = wound([40, 30], 12, way);
      let round = 0;
      let was = path(0);
      for (let i = 1; i <= 400; i++) {
        const now = path(i / 400);
        const [a, b] = [was, now].map(([x, y]) => Math.atan2(y - 30, x - 40));
        round += Math.atan2(Math.sin(b - a), Math.cos(b - a));
        was = now;
      }
      expect(Math.abs(round) / (2 * Math.PI)).toBeCloseTo(TURNS, 0);
      expect(Math.abs(Math.abs(round) / (2 * Math.PI) - TURNS)).toBeLessThan(0.08);
    }
  });

  const far = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  /** From each one to the nearest other. */
  const nearest = (all: [number, number][]) => all.map((p, i) => Math.min(...all.filter((_, j) => j !== i).map((q) => far(p, q))));

  it.each(BOXES)('closes one side of the chromatin and leaves open DNA on the other, at %ix%i', (w, h) => {
    const { size, before, after, closed, open } = openChromatin({ l: 5, r: w - 5, t: 5, b: h - 5 });
    // First evenly spaced, with nothing touching.
    const steps = before.slice(1).map((p, i) => far(p, before[i]));
    expect(Math.max(...steps) / Math.min(...steps)).toBeLessThan(1.01);
    expect(Math.min(...nearest(before))).toBeGreaterThan(2.1 * size);
    expect(after).toHaveLength(before.length);
    // Then one side is packed as tightly as it goes without overlap.
    expect(closed).toBeGreaterThanOrEqual(5);
    for (const gap of nearest(after.slice(0, closed))) {
      expect(gap).toBeGreaterThan(1.9 * size);
      expect(gap).toBeLessThan(2.4 * size);
    }
    // No nucleosome sits on the open stretch, which is much longer than a link was.
    for (const [x] of after) expect(x + size < open[0] || x - size > open[1]).toBe(true);
    expect(open[1] - open[0]).toBeGreaterThan(2.5 * (Math.max(...steps) - 2 * size));
    expect(open[1] - open[0]).toBeGreaterThan(0.2 * w);
    for (const [x, y] of [...before, ...after]) {
      expect(Math.min(x, w - x)).toBeGreaterThan(size);
      expect(Math.min(y, h - y)).toBeGreaterThan(size);
    }
  });

  it('lets a paper cite only older ones', () => {
    const { papers, links } = citations();
    expect(papers.length).toBeGreaterThan(10);
    for (const [from, to] of links) expect(papers[to].x).toBeLessThan(papers[from].x);
    for (let i = 1; i < papers.length; i++) expect(links.some(([from]) => from === i)).toBe(true);
  });
});
