import { describe, expect, it } from 'vitest';
import {
  CELL,
  CHANGE,
  CHROMOSOME,
  COLUMNS,
  CYCLE,
  HELIX,
  HOLD,
  KIND,
  LOOP_SECONDS,
  NETWORK,
  POSES,
  ROWS,
  SHAPES,
  TILT,
  WIDTH,
  beads,
  buildDust,
  buildShapes,
  coverage,
  fromEdge,
  fromPhoto,
  helixAxis,
  nowAt,
  peaksOf,
  pebble,
  placesOf,
  pointAt,
  spin,
  waveFront,
  wound,
  type Space,
} from './diffusionModel';

// The room round the photo, as HeroArt.astro measures it at 1440x790, 390x844 and 844x390, and close to
// it at 1920, 1024, 768 and 320.
const DESKTOP: Space = { left: -330, right: 302, top: -380, bottom: 347, photoW: 144, photoH: 180 };
const PHONE: Space = { left: -195, right: 195, top: -108, bottom: 90, photoW: 72, photoH: 72 };
const SIDEWAYS: Space = { left: -170, right: 128, top: -140, bottom: 68, photoW: 80, photoH: 80 };
const SPACES = { DESKTOP, PHONE, SIDEWAYS };
const EVERY = {
  ...SPACES,
  LARGE: { left: -330, right: 420, top: -385, bottom: 347, photoW: 144, photoH: 180 },
  SMALL_LAPTOP: { left: -172, right: 141, top: -368, bottom: 332, photoW: 102, photoH: 128 },
  TABLET: { left: -320, right: 320, top: -120, bottom: 110, photoW: 96, photoH: 96 },
  SMALL_PHONE: { left: -160, right: 160, top: -100, bottom: 84, photoW: 52, photoH: 52 },
} satisfies Record<string, Space>;
const SIGNAL = SHAPES.length - 1;
/** A row's points in its first pose, and its traits. */
const rowsOf = (shape: Float32Array) =>
  Array.from({ length: ROWS }, (_, row) => {
    const points = Array.from({ length: COLUMNS }, (_, c) => [...shape.subarray((row * WIDTH + c) * 4, (row * WIDTH + c) * 4 + 3)]);
    const [kind, alpha, pace, closed, a] = shape.subarray((row * WIDTH + COLUMNS) * 4, (row * WIDTH + WIDTH) * 4);
    return { points, kind, alpha, pace, closed: closed === 1, mark: a };
  });
const dust = buildDust(4);

const at = (space: Space, shapes: Float32Array[], i: number, seconds: number) =>
  pointAt(dust, shapes, i, { now: nowAt(seconds), seconds, space });

describe('the loop', () => {
  it('rests on each shape in turn, then becomes the next', () => {
    expect(SHAPES).toEqual(['Double helix', 'Chromosome', 'Cell', 'Neural network', 'Signal track']);
    expect(LOOP_SECONDS).toBe(45);
    for (let shape = 0; shape < SHAPES.length; shape++) {
      const start = shape * (HOLD + CHANGE);
      expect(nowAt(start + 1)).toMatchObject({ from: shape, to: (shape + 1) % SHAPES.length, t: 0 });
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
    for (let i = 0; i < dust.count; i += 11) {
      let before = at(space, shapes, i, 2);
      let pace = 0;
      for (let s = 2 + step; s < 2 + LOOP_SECONDS + 1; s += step) {
        const now = at(space, shapes, i, s);
        const moved = Math.hypot(now.x - before.x, now.y - before.y);
        // Grains may travel fast in a change, but only by speeding up. A grain that starts its row
        // again does so unseen.
        if (Math.min(now.alpha, before.alpha) > 0.05) jump = Math.max(jump, moved - 1.4 * pace);
        flash = Math.max(flash, Math.abs(Math.min(1, now.alpha) - Math.min(1, before.alpha)));
        pace = moved;
        before = now;
      }
    }
    // About the width of a grain, and a fade of at least five frames.
    expect(jump).toBeLessThan(2.5);
    expect(flash).toBeLessThan(0.2);
  });

  it('gives the dust a short way to go', () => {
    const shapes = buildShapes(DESKTOP);
    for (let from = 0; from < SHAPES.length; from++) {
      const now = { from, to: (from + 1) % SHAPES.length, age: 0 };
      let [sum, count] = [0, 0];
      for (let i = 0; i < dust.count; i += 3) {
        const [a, b] = [0, 1].map((t) => pointAt(dust, shapes, i, { now: { ...now, t }, seconds: 9 * from, space: DESKTOP }));
        if (Math.max(a.alpha, b.alpha) < 0.12) continue;
        sum += Math.hypot(a.x - b.x, a.y - b.y);
        count++;
      }
      // Without pairing, a trip is about 330 pixels.
      expect(sum / count).toBeLessThan(260);
    }
  });

  it('drifts, flows and breathes in whole trips, so its long cycle has no seam', () => {
    const shapes = buildShapes(DESKTOP);
    for (let shape = 0; shape < SHAPES.length; shape++) {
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
    expect(spin(HELIX, 10, DESKTOP).slice(0, 3)).toEqual([x, y, z]);
    for (const shape of [NETWORK, SIGNAL]) for (const s of [0, 7, 100]) expect(spin(shape, s, DESKTOP)[3]).toBe(0);
    for (const space of [DESKTOP, PHONE]) {
      const shapes = buildShapes(space);
      for (const shape of [NETWORK, SIGNAL])
        for (let row = 0; row < ROWS; row++)
          expect(shapes[shape * POSES][(row * WIDTH + 5) * 4 + 2]).toBe(0);
    }
  });

  it.each(Object.entries(EVERY))('shows most of the cell and all of its nucleus: %s', (_, space) => {
    const { cell, nucleus } = placesOf(space);
    let seen = 0;
    for (let i = 0; i < 360; i++) {
      const a = (i / 180) * Math.PI;
      const [x, y] = [Math.cos(a), Math.sin(a)];
      const [ex, ey] = [cell.x + cell.radius * pebble(a, 0) * x, cell.y + cell.radius * pebble(a, 0) * y];
      // The edge may go behind the photo, but never off the page or into the text.
      if (fromPhoto(space, ex, ey) > 0) {
        seen++;
        expect(fromEdge(space, ex, ey)).toBeGreaterThan(0);
      }
      const [nx, ny] = [nucleus.x + nucleus.radius * x, nucleus.y + nucleus.radius * y];
      expect(fromPhoto(space, nx, ny)).toBeGreaterThan(0);
      expect(fromEdge(space, nx, ny)).toBeGreaterThan(0);
      const out = Math.hypot(nx - cell.x, ny - cell.y);
      expect(out).toBeLessThan(cell.radius * pebble(Math.atan2(ny - cell.y, nx - cell.x), 0));
    }
    expect(seen / 360).toBeGreaterThan(0.64);
    const rows = rowsOf(buildShapes(space)[CELL * POSES]);
    expect(rows.filter(({ kind }) => kind === KIND.cargo)).toHaveLength(3);
    expect(rows.filter(({ mark }) => mark === 1).length).toBeGreaterThan(100);
  });

  it('gives the cell an uneven outline', () => {
    for (const pose of [-1, 0, 1]) {
      const out = Array.from({ length: 360 }, (_, i) => pebble((i / 180) * Math.PI, pose));
      expect(Math.max(...out) / Math.min(...out)).toBeGreaterThan(1.2);
      expect(Math.max(...out)).toBeLessThan(1);
    }
  });

  it.each(Object.entries(EVERY))('shows the whole chromosome, with four copper tips: %s', (_, space) => {
    const tips = rowsOf(buildShapes(space)[CHROMOSOME * POSES]).filter(({ kind }) => kind === KIND.tip);
    expect(tips).toHaveLength(4 * 9);
    for (const { points } of tips)
      for (const [x, y] of points) {
        expect(fromPhoto(space, x, y)).toBeGreaterThan(0);
        expect(fromEdge(space, x, y)).toBeGreaterThan(0);
      }
  });

  it("makes the chromosome's halves copies of each other", () => {
    const { x: cx, y: cy } = placesOf(DESKTOP).chromosome;
    // The loops of its arms, seen upright.
    const loops = rowsOf(buildShapes(DESKTOP)[CHROMOSOME * POSES])
      .filter(({ kind, alpha }) => kind === KIND.plain && Math.abs(alpha - 1.1) < 1e-4)
      .map(({ points }) =>
        points.map(([x, y]) => [
          (x - cx) * Math.cos(TILT) + (y - cy) * Math.sin(TILT),
          (y - cy) * Math.cos(TILT) - (x - cx) * Math.sin(TILT),
        ])
      );
    expect(loops.length).toBeGreaterThan(250);
    const off = (a: number[][], b: number[][]) =>
      Math.max(...a.map(([x, y], i) => Math.hypot(x + b[i][0], y - b[i][1])));
    for (const loop of loops) expect(Math.min(...loops.map((other) => off(loop, other)))).toBeLessThan(0.01);
  });

  it('runs its thread through every bead', () => {
    for (const space of Object.values(EVERY)) {
      const thread = rowsOf(buildShapes(space)[CHROMOSOME * POSES]).filter(({ closed, alpha }) => !closed && alpha > 0);
      for (const { at: [x, y], along: [tx, ty], size } of beads(space)) {
        const near = thread.flatMap(({ points }) => points).filter((p) => Math.hypot(p[0] - x, p[1] - y) < 1.3 * size);
        const ahead = near.map((p) => (p[0] - x) * tx + (p[1] - y) * ty);
        expect(Math.min(...ahead)).toBeLessThan(-0.6 * size);
        expect(Math.max(...ahead)).toBeGreaterThan(0.6 * size);
      }
    }
  });

  it('winds the DNA round each bead left-handed', () => {
    /** Above 0 for a right-handed coil, in axes where y points up. */
    const coil = (at: (q: number) => number[]) => {
      const p = [0, 1, 2, 3].map((i) => at(0.4 + 0.02 * i));
      const step = (a: number[][]) => a.slice(1).map((v, i) => v.map((n, d) => n - a[i][d]));
      const [d1, d2, d3] = [step(p), step(step(p)), step(step(step(p)))].map((v) => v[0]);
      const cross = [d1[1] * d2[2] - d1[2] * d2[1], d1[2] * d2[0] - d1[0] * d2[2], d1[0] * d2[1] - d1[1] * d2[0]];
      return cross[0] * d3[0] + cross[1] * d3[1] + cross[2] * d3[2];
    };
    // An ordinary corkscrew is right-handed.
    expect(coil((q) => [Math.cos(9 * q), Math.sin(9 * q), q])).toBeGreaterThan(0);
    for (const space of Object.values(EVERY))
      for (const bead of beads(space))
        expect(
          coil((q) => {
            const [x, y, z] = wound(bead, q);
            return [x, -y, z];
          })
        ).toBeLessThan(0);
  });

  it('sends one pulse across the network while it rests, from where the cell was', () => {
    const [x, y] = helixAxis(DESKTOP);
    const first = DESKTOP.left * x + DESKTOP.bottom * y;
    const last = DESKTOP.right * x + DESKTOP.top * y;
    expect(waveFront(0, DESKTOP)).toBeGreaterThan(last);
    expect(waveFront(HOLD, DESKTOP)).toBeLessThan(first);
    let before = Infinity;
    for (let age = 0; age <= HOLD; age += 0.1) {
      const front = waveFront(age, DESKTOP);
      expect(front).toBeLessThan(before);
      before = front;
    }
    // No node is lit when the shape settles or leaves, so nothing brightens in one step.
    for (const space of Object.values(SPACES)) {
      const shapes = buildShapes(space);
      for (const age of [0, HOLD])
        for (let i = 0; i < dust.count; i += 7)
          expect(at(space, shapes, i, NETWORK * (HOLD + CHANGE) + age).active).toBeLessThan(0.05);
    }
  });

  it('gives both tracks the same peaks at the same places', () => {
    // Peak rows carry their baseline in `a` and their full height in `b`.
    for (const space of [DESKTOP, PHONE]) {
      const track = buildShapes(space)[SIGNAL * POSES];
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
