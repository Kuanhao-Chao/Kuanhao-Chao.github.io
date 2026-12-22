import { describe, expect, it } from 'vitest';
import {
  EYE,
  CHROMOSOMES,
  DAUGHTER_RADIUS,
  DIVISION_STAGES,
  LOOP_SECONDS,
  MEMBERS,
  ROLES,
  STILL_SECONDS,
  buildDivision,
  daughterCentre,
  divisionAt,
  divisionView,
  outline,
  pointState,
  type DivisionPoint,
} from './divisionModel';

// A thin sample keeps the suite quick: every row is present, with a few points on each.
const LAYERS = 6;
const model = buildDivision(LAYERS);
const { rows, count } = model;
const all = Array.from({ length: count }, (_, i) => i);
const sample = all.filter((i) => i % 3 === 0);
const hold = (stage: number) => stage * (LOOP_SECONDS / DIVISION_STAGES.length) + 1;
const at = (seconds: number, indices = all) => indices.map((i) => pointState(model, i, seconds));
const role = (i: number) => ROLES[rows[i % rows.length].role];
const isChromatin = (i: number) => role(i).startsWith('chromatin');
const distance = (a: DivisionPoint, b: DivisionPoint) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

describe('the timeline', () => {
  it('has six labelled stages over 42 seconds', () => {
    expect(DIVISION_STAGES).toHaveLength(6);
    expect(LOOP_SECONDS).toBe(42);
    for (const stage of DIVISION_STAGES) expect(stage.label.length).toBeLessThan(48);
  });

  it('holds each stage, then changes to the next', () => {
    DIVISION_STAGES.forEach((_, stage) => {
      expect(divisionAt(hold(stage))).toMatchObject({ from: stage, to: stage + 1, t: 0, stage });
      const late = divisionAt(stage * 7 + 6.999);
      expect(late.t).toBeGreaterThan(0.99);
      expect(late.stage).toBe((stage + 1) % 6);
    });
  });

  it('wraps, and stays inside its range for any time', () => {
    for (const s of [-1, 0, 42, 43.5, 1e6 + 0.25]) {
      const now = divisionAt(s);
      expect(now.t).toBeGreaterThanOrEqual(0);
      expect(now.t).toBeLessThanOrEqual(1);
      expect(now.stage).toBeGreaterThanOrEqual(0);
      expect(now.stage).toBeLessThan(6);
    }
    expect(divisionAt(-1).from).toBe(5);
  });

  it('uses metaphase for the still frame', () => {
    expect(divisionAt(STILL_SECONDS)).toMatchObject({ from: 2, t: 0 });
  });
});

describe('the loop closes', () => {
  // Points trade places inside a group of four at the seam, so compare the drawn set.
  const key = (p: DivisionPoint) =>
    [p.x, p.y, p.z, p.alpha, p.size, p.role].map((v) => v.toFixed(3)).join();

  it('draws the same points at the end as at the start', () => {
    const end = at(LOOP_SECONDS - 1e-7)
      .map(key)
      .sort();
    const start = at(0).map(key).sort();
    const missing = start.filter((value, i) => value !== end[i]).length;
    // A coordinate can land either side of a rounding boundary; nothing else may differ.
    expect(missing / count).toBeLessThan(0.02);
    const nearest = (p: DivisionPoint, others: DivisionPoint[]) =>
      Math.min(...others.filter((o) => o.role === p.role).map((o) => distance(o, p)));
    const last = at(LOOP_SECONDS - 1e-7);
    for (const p of at(
      0,
      all.filter((i) => i % 41 === 0)
    ))
      expect(nearest(p, last)).toBeLessThan(1e-4);
  });

  it('has the same number of points at both ends of the wrap', () => {
    const visible = (points: DivisionPoint[]) => points.filter((p) => p.alpha > 0.99).length;
    expect(visible(at(0))).toBe(count);
    expect(visible(at(LOOP_SECONDS - 1e-7))).toBe(count);
  });
});

describe('motion', () => {
  it('never jumps: no visible point moves more than a few hundredths between frames', () => {
    let worst = 0;
    const step = 1 / 30;
    let before = at(0, sample);
    for (let s = step; s < LOOP_SECONDS - step; s += step) {
      const now = at(s, sample);
      now.forEach((p, i) => {
        if (Math.min(p.alpha, before[i].alpha) > 0.02)
          worst = Math.max(worst, distance(p, before[i]));
      });
      before = now;
    }
    expect(worst).toBeGreaterThan(0.005);
    expect(worst).toBeLessThan(0.075);
  });

  it('lets the other daughter drift away as the view closes in on one', () => {
    const right = all.filter((i) => rows[i % rows.length].member >= 2);
    const centre = (s: number) => at(s, right).reduce((sum, p) => sum + p.x, 0) / right.length;
    expect(centre(39.2)).toBeGreaterThan(centre(37.9) + 0.1);
  });

  it('fills the growing daughter from the inside, never outside its outline', () => {
    for (const s of [40.1, 40.5, 41, 41.6]) {
      const t = (s - 38) / 4;
      const e = t * t * (3 - 2 * t);
      const centre = -daughterCentre * (1 - e);
      const radius = DAUGHTER_RADIUS + (1 - DAUGHTER_RADIUS) * e;
      for (const p of at(s)) expect(Math.hypot(p.x - centre, p.y, p.z)).toBeLessThan(radius + 0.03);
    }
  });

  it('only ever hides the copy that leaves the view, and only in the last change', () => {
    for (let s = 0; s < 38; s += 0.5) for (const p of at(s, sample)) expect(p.alpha).toBe(1);
    const halfway = at(40, all);
    const hidden = all.filter((i) => halfway[i].alpha < 0.01);
    expect(hidden).toHaveLength(count / 2);
    expect(hidden.every((i) => rows[i % rows.length].member >= 2)).toBe(true);
  });
});

describe('the biology', () => {
  it('gives each daughter half the volume of the parent', () => {
    expect(DAUGHTER_RADIUS ** 3).toBeCloseTo(0.5, 12);
  });

  it('keeps the volume constant while the cell stretches and pinches', () => {
    for (const { spread, neck } of DIVISION_STAGES) {
      const profile = outline(spread, neck);
      let volume = 0;
      const n = 4000;
      const reach = profile.at(1).x;
      for (let i = 0; i < n; i++) {
        const x = -reach + ((i + 0.5) * 2 * reach) / n;
        volume += Math.PI * profile.radius(x) ** 2 * ((2 * reach) / n);
      }
      expect(volume / ((4 * Math.PI) / 3)).toBeCloseTo(1, 2);
    }
  });

  it('pinches in telophase to two lobes that already have the size of the daughters', () => {
    const { spread, neck } = DIVISION_STAGES[4];
    const profile = outline(spread, neck);
    expect(profile.radius(0)).toBeLessThan(0.25);
    const widest = Math.max(...Array.from({ length: 200 }, (_, i) => profile.radius(i / 100)));
    expect(Math.abs(widest - DAUGHTER_RADIUS)).toBeLessThan(0.02);
    const points = at(hold(4));
    // Each nucleus sits in its own lobe, clear of the neck.
    for (const i of all.filter(isChromatin)) expect(Math.abs(points[i].x)).toBeGreaterThan(0.45);
  });

  it('spreads the outline evenly over its surface', () => {
    const { at: point } = outline(0, 1);
    for (const v of [0.1, 0.25, 0.5, 0.9]) {
      expect(point(v).x).toBeCloseTo(2 * v - 1, 2);
      expect(Math.hypot(point(v).x, point(v).r)).toBeCloseTo(1, 2);
    }
  });

  it('has eight chromosomes, each made of two copies of the same size', () => {
    const byCopy = new Map<string, number>();
    for (const row of rows.filter((r) => r.chromosome >= 0)) {
      const id = `${row.chromosome}${row.member < 2 ? 'A' : 'B'}`;
      byCopy.set(id, (byCopy.get(id) ?? 0) + 1);
    }
    expect(CHROMOSOMES).toBe(8);
    expect(byCopy.size).toBe(16);
    expect(new Set(byCopy.values()).size).toBe(1);
  });

  it('sends one copy of every chromosome to each daughter', () => {
    for (const stage of [3, 4, 5]) {
      const points = at(hold(stage));
      const sides = [new Set<number>(), new Set<number>()];
      all.filter(isChromatin).forEach((i) => {
        const row = rows[i % rows.length];
        const left = points[i].x < 0;
        expect(left).toBe(row.member < 2);
        sides[left ? 0 : 1].add(row.chromosome);
      });
      expect(sides.map((s) => s.size)).toEqual([8, 8]);
    }
  });

  it('lines the chromosomes up on the midline in metaphase, a copy facing each pole', () => {
    const points = at(hold(2));
    for (let c = 0; c < CHROMOSOMES; c++) {
      const mean = (side: number) => {
        const xs = all
          .filter((i) => {
            const row = rows[i % rows.length];
            return row.chromosome === c && (row.member < 2 ? 0 : 1) === side;
          })
          .map((i) => points[i].x);
        return xs.reduce((a, b) => a + b, 0) / xs.length;
      };
      expect(mean(0)).toBeLessThan(0);
      expect(mean(1)).toBeGreaterThan(0);
      expect(Math.abs(mean(0) + mean(1))).toBeLessThan(0.03);
    }
    expect(Math.max(...all.filter(isChromatin).map((i) => Math.abs(points[i].x)))).toBeLessThan(
      0.25
    );
  });

  it('ties every chromosome to both poles in metaphase', () => {
    const points = at(hold(2));
    for (let c = 0; c < CHROMOSOMES; c++)
      for (const side of [-1, 1]) {
        const joint = all
          .filter((i) => rows[i % rows.length].chromosome === c)
          .map((i) => points[i]);
        const y = joint.reduce((s, p) => s + p.y, 0) / joint.length;
        const z = joint.reduce((s, p) => s + p.z, 0) / joint.length;
        const reaches = all.some((i) => {
          const p = points[i];
          const near = Math.hypot(p.y - y, p.z - z) < 0.12 && Math.abs(p.x) < 0.2;
          return role(i) === 'spindle' && Math.sign(p.x) === side && near;
        });
        expect(reaches, `chromosome ${c}, side ${side}`).toBe(true);
      }
  });

  it('keeps chromatin inside the nucleus in interphase', () => {
    const points = at(hold(0));
    for (const i of all.filter(isChromatin))
      expect(Math.hypot(points[i].x, points[i].y, points[i].z)).toBeLessThan(0.46);
  });

  it('keeps everything inside the cell at every stage', () => {
    for (let stage = 0; stage < 5; stage++) {
      const { spread, neck } = DIVISION_STAGES[stage];
      const profile = outline(spread, neck);
      const points = at(hold(stage));
      for (const i of all) {
        const { x, y, z } = points[i];
        const reach = profile.at(1).x;
        expect(Math.abs(x)).toBeLessThan(reach + 0.08);
        const edge = profile.radius(Math.min(reach, Math.abs(x)));
        // The outline has a little thickness, and near the tips the radius falls off steeply.
        if (Math.abs(x) < reach * 0.9) expect(Math.hypot(y, z)).toBeLessThan(edge + 0.12);
      }
    }
  });

  it('separates the two daughters completely', () => {
    expect(daughterCentre).toBeGreaterThan(DAUGHTER_RADIUS);
    const points = at(hold(5));
    for (const i of all) {
      const side = rows[i % rows.length].member < 2 ? -1 : 1;
      const { x, y, z } = points[i];
      expect(Math.hypot(x - side * daughterCentre, y, z)).toBeLessThan(DAUGHTER_RADIUS + 0.06);
    }
  });
});

describe('the daughters', () => {
  it('are both whole cells: each outline covers its own left and right, front and back', () => {
    const points = at(hold(5));
    for (const side of [-1, 1]) {
      const outline = all.filter(
        (i) => role(i) === 'membrane' && (rows[i % rows.length].member < 2 ? -1 : 1) === side
      );
      const share = (test: (p: DivisionPoint) => boolean) =>
        outline.filter((i) => test(points[i])).length / outline.length;
      for (const half of [
        share((p) => p.x < side * daughterCentre),
        share((p) => p.y < 0),
        share((p) => p.z < 0),
      ])
        expect(half).toBeCloseTo(0.5, 1);
    }
  });
});

describe('layout', () => {
  it('groups rows in fours that share a role, a speed and a size', () => {
    expect(rows.length % MEMBERS).toBe(0);
    for (let r = 0; r < rows.length; r += MEMBERS)
      for (let m = 0; m < MEMBERS; m++) {
        expect(rows[r + m]).toMatchObject({
          member: m,
          role: rows[r].role,
          cycles: rows[r].cycles,
          chromosome: rows[r].chromosome,
        });
        expect(Number.isInteger(rows[r + m].cycles)).toBe(true);
      }
  });

  it('is deterministic', () => {
    expect(buildDivision(1).forms).toEqual(buildDivision(1).forms);
  });

  /** What the vertex shader does to a point after placing it, in units of the space's half size. */
  const project = (p: DivisionPoint, w: number, h: number, s: number) => {
    const { yaw, pitch, roll, scale } = divisionView(w, h, s);
    const spin = (a: number, b: number, angle: number) => [
      Math.cos(angle) * a - Math.sin(angle) * b,
      Math.sin(angle) * a + Math.cos(angle) * b,
    ];
    const [z1, x1] = spin(p.z, p.x, yaw);
    const [y2, z2] = spin(p.y, z1, pitch);
    const [x3, y3] = spin(x1, y2, roll);
    const near = (EYE / (EYE - z2)) * scale;
    return [Math.abs(x3 * near) / (w / 2), Math.abs(y3 * near) / (h / 2)];
  };
  const spaces = [
    [700, 730],
    [350, 430],
    [320, 212],
    [900, 420],
  ];

  it('stays inside the space it is given, and fills most of it, at every moment', () => {
    for (const [w, h] of spaces)
      // The last seconds are left out: one daughter is leaving the picture then.
      for (let s = 0; s < 38; s += 1) {
        let edge = 0;
        for (const p of at(s, sample)) edge = Math.max(edge, ...project(p, w, h, s));
        expect(edge, `${w}x${h} at ${s}s`).toBeLessThanOrEqual(1);
        expect(edge, `${w}x${h} at ${s}s`).toBeGreaterThan(0.82);
      }
  });

  it('keeps the daughter it follows in the picture until the loop closes', () => {
    for (const [w, h] of spaces)
      for (let s = 38; s < LOOP_SECONDS; s += 0.5)
        for (const i of sample.filter((i) => rows[i % rows.length].member < 2))
          expect(Math.max(...project(pointState(model, i, s), w, h, s))).toBeLessThanOrEqual(1);
  });

  it('never makes the view jump, even where the loop closes', () => {
    const near = (a: number, b: number) => Math.abs(a - b);
    for (let s = 0; s < LOOP_SECONDS; s += 0.05) {
      const a = divisionView(700, 730, s);
      const b = divisionView(700, 730, (s + 0.05) % LOOP_SECONDS);
      expect(near(a.yaw, b.yaw)).toBeLessThan(0.01);
      expect(near(a.scale, b.scale) / a.scale).toBeLessThan(0.02);
    }
  });
});
