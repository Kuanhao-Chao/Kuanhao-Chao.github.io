import { describe, expect, it } from 'vitest';
import {
  CHANGE,
  COLUMNS,
  CYCLE,
  HOLD,
  LOOP_SECONDS,
  POSES,
  ROWS,
  SHAPES,
  WIDTH,
  buildDust,
  buildShapes,
  coverage,
  globe,
  helixAxis,
  nowAt,
  peaksOf,
  pointAt,
  spin,
  waveFront,
  type Space,
} from './diffusionModel';

// The room round the photo, as HeroArt.astro measures it at 1440x790, 390x844 and 844x390.
const DESKTOP: Space = { left: -330, right: 302, top: -380, bottom: 347, photoW: 144, photoH: 180 };
const PHONE: Space = { left: -195, right: 195, top: -108, bottom: 90, photoW: 72, photoH: 72 };
const SIDEWAYS: Space = { left: -170, right: 128, top: -140, bottom: 68, photoW: 80, photoH: 80 };
const SPACES = { DESKTOP, PHONE, SIDEWAYS };
const dust = buildDust(4);

const at = (space: Space, shapes: Float32Array[], i: number, seconds: number) =>
  pointAt(dust, shapes, i, { now: nowAt(seconds), seconds, space });

describe('the loop', () => {
  it('rests on each shape in turn, then becomes the next', () => {
    expect(SHAPES).toHaveLength(4);
    expect(LOOP_SECONDS).toBe(36);
    for (let shape = 0; shape < 4; shape++) {
      const start = shape * (HOLD + CHANGE);
      expect(nowAt(start + 1)).toMatchObject({ from: shape, to: (shape + 1) % 4, t: 0 });
      expect(nowAt(start + HOLD + CHANGE / 2).t).toBeCloseTo(0.5);
    }
    expect(nowAt(LOOP_SECONDS)).toEqual(nowAt(0));
    expect(nowAt(-1)).toEqual(nowAt(LOOP_SECONDS - 1));
  });

  it.each(Object.entries(SPACES))('never makes a grain jump: %s', (_, space) => {
    const shapes = buildShapes(space);
    const step = 1 / 60;
    let jump = 0;
    let flash = 0;
    // Starts away from zero, so that the loop's own seam falls inside the range.
    for (let i = 0; i < dust.count; i += 41) {
      let before = at(space, shapes, i, 2);
      let pace = 0;
      for (let s = 2 + step; s < 2 + LOOP_SECONDS + 1; s += step) {
        const now = at(space, shapes, i, s);
        const moved = Math.hypot(now.x - before.x, now.y - before.y);
        // Grains may travel fast in a change, but only by speeding up. A grain that starts its row
        // again does so unseen.
        if (Math.min(now.alpha, before.alpha) > 0.05) jump = Math.max(jump, moved - 1.4 * pace);
        flash = Math.max(flash, Math.abs(now.alpha - before.alpha));
        pace = moved;
        before = now;
      }
    }
    expect(jump).toBeLessThan(1);
    expect(flash).toBeLessThan(0.06);
  });

  it('drifts, flows and breathes in whole trips, so its long cycle has no seam', () => {
    const shapes = buildShapes(DESKTOP);
    for (let shape = 0; shape < 4; shape++) {
      const now = { ...nowAt(shape * (HOLD + CHANGE) + 1) };
      for (let i = 0; i < dust.count; i += 29) {
        const [a, b] = [CYCLE - 1e-4, CYCLE + 1e-4].map((seconds) =>
          pointAt(dust, shapes, i, { now, seconds, space: DESKTOP })
        );
        if (a.alpha > 0.03 && b.alpha > 0.03) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.1);
      }
    }
  });
});

describe('the shapes', () => {
  it.each(Object.entries(SPACES))('fit the texture, with finite numbers: %s', (_, space) => {
    const shapes = buildShapes(space);
    expect(shapes).toHaveLength(SHAPES.length * POSES);
    for (const shape of shapes) {
      expect(shape).toHaveLength(ROWS * WIDTH * 4);
      expect(shape.every(Number.isFinite)).toBe(true);
    }
  });

  it('fit whatever size a page is, even one measured before its styles arrive', () => {
    for (const across of [40, 200, 600, 3000])
      for (const down of [40, 200, 600, 3000])
        for (const photoW of [1, 72, 144, 400])
          for (const photoH of [photoW, 1.25 * photoW]) {
            const space = { left: -across, right: 0.9 * across, top: -down, bottom: 0.8 * down, photoW, photoH };
            if (photoW > space.right || photoH > space.bottom) continue; // The photo is always inside.
            expect(buildShapes(space).every((shape) => shape.every(Number.isFinite))).toBe(true);
          }
  });

  it('are the same on every visit', () => {
    expect(buildShapes(DESKTOP)).toEqual(buildShapes(DESKTOP));
    expect(buildDust(2)).toEqual(buildDust(2));
  });

  it('draws a right-handed double helix', () => {
    // Follow one strand. Toward the reader is +z and y is down, so on a right-handed helix the
    // turn from one point to the next, seen along the axis, is clockwise on screen.
    for (const space of [DESKTOP, PHONE]) {
      const [helix] = buildShapes(space);
      const [x, y] = helixAxis(space);
      let turns = 0;
      let right = 0;
      for (let row = 0; row < ROWS; row++) {
        const p = (c: number) => [...helix.subarray((row * WIDTH + c) * 4, (row * WIDTH + c) * 4 + 3)];
        const [a, b] = [p(20), p(21)];
        const s = (q: number[]) => q[0] * x + q[1] * y;
        // Across the axis in the page, with y up, and toward the reader.
        const across = (q: number[]) => q[0] * -y + q[1] * x;
        const advance = s(b) - s(a);
        const turn = across(a) * b[2] - across(b) * a[2];
        const radius = Math.hypot(across(a), a[2]);
        // Skip the base pairs, which cross the axis, and the loose dust outside the strands.
        if (Math.abs(advance) < 0.5 || Math.abs(turn) < 1 || radius < 20) continue;
        turns++;
        // y points down on screen, so the usual sign of the cross product is reversed.
        if (Math.sign(turn) === -Math.sign(advance)) right++;
      }
      expect(turns).toBeGreaterThan(200);
      expect(right).toBe(turns);
    }
  });

  it('turns the helix about its own axis and keeps the network and the tracks flat', () => {
    const [x, y, z] = helixAxis(DESKTOP);
    expect(Math.hypot(x, y, z)).toBeCloseTo(1);
    expect(spin(0, 10, DESKTOP).slice(0, 3)).toEqual([x, y, z]);
    for (const shape of [2, 3]) for (const s of [0, 7, 100]) expect(spin(shape, s, DESKTOP)[3]).toBe(0);
    for (const space of [DESKTOP, PHONE]) {
      const shapes = buildShapes(space);
      for (const shape of [2, 3])
        for (let row = 0; row < ROWS; row++)
          expect(shapes[shape * POSES][(row * WIDTH + 5) * 4 + 2]).toBe(0);
    }
  });

  it('keeps the nucleus inside the cell', () => {
    for (const space of [DESKTOP, PHONE, SIDEWAYS]) {
      const { cell, nucleus } = globe(space);
      expect(Math.hypot(nucleus[0] - cell[0], nucleus[1] - cell[1]) + nucleus[2]).toBeLessThan(cell[2]);
    }
  });

  it('sends one pulse across the network while it rests', () => {
    const [x, y] = helixAxis(DESKTOP);
    const first = DESKTOP.left * x + DESKTOP.bottom * y;
    const last = DESKTOP.right * x + DESKTOP.top * y;
    expect(waveFront(0, DESKTOP)).toBeLessThan(first);
    expect(waveFront(HOLD, DESKTOP)).toBeGreaterThan(last);
    let before = -Infinity;
    for (let age = 0; age <= HOLD; age += 0.1) {
      const front = waveFront(age, DESKTOP);
      expect(front).toBeGreaterThan(before);
      before = front;
    }
    // No node is lit when the shape settles or leaves, so nothing brightens in one step.
    for (const space of Object.values(SPACES)) {
      const shapes = buildShapes(space);
      for (const age of [0, HOLD])
        for (let i = 0; i < dust.count; i += 7)
          expect(at(space, shapes, i, 2 * (HOLD + CHANGE) + age).active).toBeLessThan(0.05);
    }
  });

  it('gives both tracks the same peaks at the same places', () => {
    // Peak rows carry their baseline in `a` and their full height in `b`.
    for (const space of [DESKTOP, PHONE]) {
      const track = buildShapes(space)[3 * POSES];
      const lines = new Map<number, number>();
      for (let row = 0; row < ROWS; row++) {
        const traits = track.subarray((row * WIDTH + COLUMNS) * 4, (row * WIDTH + WIDTH) * 4);
        if (traits[0] === 2) lines.set(traits[4], traits[5]);
      }
      expect(lines.size).toBe(2);
      const peaks = peaksOf(space);
      for (const [base, tall] of lines) {
        const { x, tall: share } = peaks.reduce((a, b) => (b.tall > a.tall ? b : a));
        let top = Infinity;
        for (let row = 0; row < ROWS; row++) {
          if (track[(row * WIDTH + COLUMNS) * 4 + 4] !== base) continue;
          for (let c = 0; c < COLUMNS; c++) {
            const [px, py] = track.subarray((row * WIDTH + c) * 4, (row * WIDTH + c) * 4 + 2);
            if (Math.abs(px - x) < 4) top = Math.min(top, py);
          }
        }
        const height = tall * share * coverage([{ x: 0, tall: 1, wide: 10 }], 1, 0);
        expect((base - top) / height).toBeGreaterThan(0.8);
        expect((base - top) / height).toBeLessThan(1.45);
      }
    }
  });
});
