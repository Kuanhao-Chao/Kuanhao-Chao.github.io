import { Box3, Matrix4, Raycaster, Vector3, Mesh, MeshBasicMaterial, DoubleSide, type BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { createLevel } from '../lib/proofreaderLevels';
import { enemyCenter, type Enemy, type EnemyKind } from '../lib/proofreader';
import { lookOf } from './proofreaderLook';
import { enemyRig, gunModel, landmark, type Rig } from './proofreaderModels';

const look = lookOf(createLevel(1).color, { bg: [250, 250, 247], ink: [20, 20, 20], dark: false, surface: [255, 255, 255], muted: [120, 120, 120], accent: [26, 117, 63], font: 'sans-serif', mono: 'monospace' });
const KINDS: EnemyKind[] = ['scout', 'charger', 'sentry', 'flyer', 'guardian'];
/** How far from its middle a shot still counts, copied from the rules. */
const REACH: Record<EnemyKind, number> = { scout: 0.45, charger: 0.6, sentry: 0.45, flyer: 0.55, guardian: 1.3 };
const pieces = (rig: Rig): BufferGeometry[] => [
  rig.body, rig.eye, ...rig.limbs.map((l) => l.geometry.clone().applyMatrix4(new Matrix4().makeTranslation(...l.at))),
];
function silhouette(rig: Rig, across: 'x' | 'z', cells = 44, span = 4.4) {
  const meshes = pieces(rig).map((g) => new Mesh(g, new MeshBasicMaterial({ side: DoubleSide })));
  const ray = new Raycaster();
  const filled = new Set<number>();
  for (let i = 0; i < cells; i++)
    for (let j = 0; j < cells; j++) {
      const u = ((i + 0.5) / cells - 0.5) * span,
        y = ((j + 0.5) / cells) * span - 0.3;
      ray.set(across === 'x' ? new Vector3(u, y, -9) : new Vector3(-9, y, u), across === 'x' ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0));
      if (ray.intersectObjects(meshes, false).length) filled.add(i * cells + j);
    }
  return filled;
}
const overlap = (a: Set<number>, b: Set<number>) => [...a].filter((x) => b.has(x)).length / new Set([...a, ...b]).size;

describe('Proofreader models', () => {
  const rigs = Object.fromEntries(KINDS.map((k) => [k, enemyRig(k, look)])) as Record<EnemyKind, Rig>;
  it('what you aim at is where the shot counts', () => {
    for (const kind of KINDS) {
      const box = new Box3();
      for (const g of pieces(rigs[kind])) {
        g.computeBoundingBox();
        box.union(g.boundingBox!);
      }
      const center = enemyCenter({ kind, position: { x: 0, y: 0, z: 0 } } as Enemy).y,
        r = REACH[kind];
      expect(box.min.y, `${kind} stands on the floor`).toBeGreaterThan(-0.12);
      expect(box.max.y, `${kind} reaches up past the target`).toBeGreaterThan(center + r * 0.3);
      expect(box.max.x, `${kind} is as wide as its target`).toBeGreaterThan(r * 0.85);
      expect(box.max.x, `${kind} is not much wider than its target`).toBeLessThan(r * 2.4);
    }
  });
  it('no two enemies share an outline, from the front or from the side', () => {
    for (const side of ['x', 'z'] as const) {
      const shapes = KINDS.map((k) => silhouette(rigs[k], side));
      for (let i = 0; i < KINDS.length; i++)
        for (let j = i + 1; j < KINDS.length; j++) expect(overlap(shapes[i], shapes[j]), `${KINDS[i]} and ${KINDS[j]}, seen along ${side}`).toBeLessThan(0.6);
    }
  });
  it('models stay small enough for sixteen enemies at once', () => {
    for (const kind of KINDS) {
      const triangles = pieces(rigs[kind]).reduce((n, g) => n + g.getAttribute('position').count / 3, 0);
      expect(triangles, kind).toBeLessThan(kind === 'guardian' ? 2500 : 900);
      expect(rigs[kind].limbs.length, kind).toBeLessThan(7);
    }
  });
  it('the three weapons point forward and carry their colours', () => {
    for (const id of ['carbine', 'scatter', 'pulse'] as const) {
      const g = gunModel(id, look).body;
      g.computeBoundingBox();
      expect(g.boundingBox!.min.z, id).toBeLessThan(-0.3);
      expect(g.getAttribute('color').count).toBe(g.getAttribute('position').count);
    }
  });
  it('every building has its landmarks drawn', () => {
    for (let stage = 1; stage <= 6; stage++)
      for (const d of createLevel(stage).decor) {
        const { still, moving } = landmark(d, look);
        expect(still.length + moving.length, `${stage}: ${d.kind}`).toBeGreaterThan(0);
        for (const g of [...still, ...moving.map((m) => m.geometry)]) {
          expect(Array.from(g.getAttribute('position').array).every(Number.isFinite), `${stage}: ${d.kind}`).toBe(true);
          expect(g.getAttribute('color')).toBeDefined();
        }
      }
  });
});
