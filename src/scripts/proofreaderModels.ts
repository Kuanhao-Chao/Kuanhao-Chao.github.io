/** Every shape in the 3D game, folded from flat facets. Geometry only: no materials, no GL. */
import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, ExtrudeGeometry, Euler, Float32BufferAttribute, IcosahedronGeometry, Matrix4,
  OctahedronGeometry, Quaternion, Shape, SRGBColorSpace, TorusGeometry, Vector2, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { EnemyKind, WeaponId } from '../lib/proofreader';
import type { Decor } from '../lib/proofreaderLevels';
import type { Vec3 } from '../lib/proofreaderWorld';
import { mix, type RGB } from './paperArt';
import type { Look } from './proofreaderLook';

export type P3 = [number, number, number];
const UP = new Vector3(0, 1, 0);
const TAU = Math.PI * 2;
const shared = new Color();

/** Give a shape one colour, or a colour for each of its corners. */
export function tint(g: BufferGeometry, color: RGB | ((x: number, y: number, z: number) => RGB)): BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  if (flat !== g) g.dispose();
  flat.deleteAttribute('uv');
  flat.deleteAttribute('normal');
  flat.computeVertexNormals();
  const at = flat.getAttribute('position'),
    colors = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) {
    const c = typeof color === 'function' ? color(at.getX(i), at.getY(i), at.getZ(i)) : color;
    shared.setRGB(c[0] / 255, c[1] / 255, c[2] / 255, SRGBColorSpace);
    colors.set([shared.r, shared.g, shared.b], i * 3);
  }
  flat.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return flat;
}
export function merge(parts: BufferGeometry[]): BufferGeometry {
  const whole = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return whole;
}
const place = (g: BufferGeometry, at: P3 = [0, 0, 0], turn: P3 = [0, 0, 0], size: P3 = [1, 1, 1]) =>
  g.applyMatrix4(new Matrix4().compose(new Vector3(...at), new Quaternion().setFromEuler(new Euler(...turn)), new Vector3(...size)));

export const box = (c: RGB, at: P3, size: P3, turn?: P3) => tint(place(new BoxGeometry(...size), at, turn), c);
export const ball = (c: RGB, at: P3, r: number | P3, detail = 1) => tint(place(new IcosahedronGeometry(1, detail), at, undefined, typeof r === 'number' ? [r, r, r] : r), c);
const gem = (c: RGB, at: P3, r: P3) => tint(place(new OctahedronGeometry(1), at, undefined, r), c);
/** A tapered bar from one point to another. */
export function rod(c: RGB, from: P3, to: P3, r1: number, r2 = r1, sides = 6): BufferGeometry {
  const a = new Vector3(...from),
    b = new Vector3(...to),
    along = b.clone().sub(a),
    length = along.length();
  const g = new CylinderGeometry(r2, r1, length, sides);
  g.applyMatrix4(new Matrix4().compose(a.clone().addScaledVector(along, 0.5), new Quaternion().setFromUnitVectors(UP, along.normalize()), new Vector3(1, 1, 1)));
  return tint(g, c);
}
/** A ring lying flat, or standing up when `upright`. */
export const hoop = (c: RGB, at: P3, r: number, tube: number, sides = 24, upright = false) =>
  tint(place(new TorusGeometry(r, tube, 6, sides), at, [upright ? 0 : Math.PI / 2, 0, 0]), c);
/** An outline seen from the side, `forward` and `up`, given a width. */
function hull(c: RGB, outline: [number, number][], width: number, taper = 1): BufferGeometry {
  const g = new ExtrudeGeometry(new Shape(outline.map(([x, y]) => new Vector2(x, y))), { depth: width, bevelEnabled: false });
  g.translate(0, 0, -width / 2);
  g.rotateY(Math.PI / 2);
  if (taper !== 1) {
    const at = g.getAttribute('position'),
      front = Math.max(...outline.map((p) => p[0])),
      back = Math.min(...outline.map((p) => p[0]));
    for (let i = 0; i < at.count; i++) at.setX(i, at.getX(i) * (1 + (taper - 1) * ((-at.getZ(i) - back) / (front - back))));
  }
  return tint(g, c);
}
/** A thin sheet seen from above, `side` and `forward`. */
function sheet(c: RGB, outline: [number, number][], thick: number, at: P3 = [0, 0, 0]): BufferGeometry {
  const g = new ExtrudeGeometry(new Shape(outline.map(([x, y]) => new Vector2(x, y))), { depth: thick, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  g.translate(at[0], at[1] - thick / 2, at[2]);
  return tint(g, c);
}
/** Part of a ring wall in front of the middle, `half` radians to each side of `middle`. */
export function arc(c: RGB, r: number, thick: number, height: number, middle: number, half: number, base = 0, steps = 6): BufferGeometry {
  const points: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const a = middle - half + (2 * half * i) / steps;
    points.push([Math.sin(a) * r, Math.cos(a) * r]);
  }
  for (let i = steps; i >= 0; i--) {
    const a = middle - half + (2 * half * i) / steps;
    points.push([Math.sin(a) * (r - thick), Math.cos(a) * (r - thick)]);
  }
  return sheet(c, points, height, [0, base + height / 2, 0]);
}

export type LimbKind = 'leg' | 'wing' | 'plate' | 'crown';
export interface Limb {
  kind: LimbKind;
  geometry: BufferGeometry;
  at: P3;
  /** Which of its kind this is, and which way it faces round the body. */
  index: number;
  angle: number;
}
export interface Rig {
  body: BufferGeometry;
  /** Drawn on its own, because its colour is the enemy's mood. */
  eye: BufferGeometry;
  limbs: Limb[];
}

export function enemyRig(kind: EnemyKind, look: Look): Rig {
  const { foe, foeTrim: trim } = look,
    pale = mix(foe, look.low, 0.75);
  if (kind === 'scout') {
    // A lamp on three thin legs.
    const limbs = [0, 1, 2].map((i): Limb => {
      const a = Math.PI + (i * TAU) / 3,
        x = Math.sin(a),
        z = Math.cos(a);
      return {
        kind: 'leg', index: i, angle: a, at: [x * 0.16, 0.72, z * 0.16],
        geometry: merge([rod(trim, [0, 0, 0], [x * 0.3, 0.12, z * 0.3], 0.045, 0.035, 5), rod(foe, [x * 0.3, 0.12, z * 0.3], [x * 0.36, -0.72, z * 0.36], 0.045, 0.02, 5)]),
      };
    });
    return {
      body: merge([ball(foe, [0, 0.92, 0.03], [0.3, 0.27, 0.3]), rod(trim, [0, 1.12, 0.05], [0, 1.52, 0.18], 0.03, 0.012, 5), ball(look.danger, [0, 1.55, 0.19], 0.05, 0), rod(trim, [0, 0.93, -0.18], [0, 0.93, -0.31], 0.2, 0.16, 8)]),
      eye: rod(look.danger, [0, 0.93, -0.3], [0, 0.93, -0.345], 0.135, 0.135, 8),
      limbs,
    };
  }
  if (kind === 'charger') {
    // Low, wide, all shoulders and horns.
    const limbs = [0, 1, 2, 3].map((i): Limb => {
      const x = i % 2 ? 1 : -1,
        z = i < 2 ? -0.32 : 0.42;
      return { kind: 'leg', index: i, angle: 0, at: [x * 0.36, 0.52, z], geometry: merge([rod(foe, [0, 0.06, 0], [x * 0.05, -0.36, 0.02], 0.15, 0.09, 5), box(trim, [x * 0.05, -0.44, -0.04], [0.2, 0.16, 0.26])]) };
    });
    const horns = [-1, 1].flatMap((x) => [rod(pale, [x * 0.3, 0.86, -0.62], [x * 0.62, 0.92, -0.92], 0.1, 0.07, 5), rod(pale, [x * 0.62, 0.92, -0.92], [x * 0.52, 1.18, -1.24], 0.07, 0.005, 5)]);
    return {
      body: merge([
        hull(foe, [[0.86, 0.5], [0.8, 0.92], [0.3, 1.26], [-0.25, 1.2], [-0.74, 0.82], [-0.7, 0.5], [-0.2, 0.36], [0.5, 0.36]], 0.92, 0.62),
        hull(trim, [[0.32, 1.2], [0.1, 1.42], [-0.5, 1.12], [-0.3, 1.02]], 0.36), ...horns,
      ]),
      eye: box(look.danger, [0, 0.76, -0.85], [0.44, 0.12, 0.06], [0.12, 0, 0]),
      limbs,
    };
  }
  if (kind === 'sentry') {
    // Tall, slow, and hidden behind a plate that parts to fire.
    const half = 0.62;
    return {
      body: merge([
        rod(trim, [0, 0, 0.05], [0, 0.2, 0.05], 0.52, 0.42, 8), rod(foe, [0, 0.2, 0.05], [0, 1.3, 0.05], 0.27, 0.33, 7), rod(trim, [0, 1.3, 0.05], [0, 1.42, 0.05], 0.4, 0.34, 7),
        rod(foe, [0, 1.4, 0.16], [0, 1.95, -0.2], 0.15, 0.19, 8), rod(trim, [0, 1.93, -0.187], [0, 2, -0.232], 0.23, 0.23, 8),
      ]),
      // The soft spot, at the back where the plate does not reach.
      eye: merge([ball(look.danger, [0, 0.86, 0.3], [0.2, 0.27, 0.16], 1), box(look.danger, [0, 1.12, -0.26], [0.22, 0.08, 0.06])]),
      limbs: [-1, 1].map((side, i) => ({
        kind: 'plate' as const, index: i, angle: side, at: [0, 0, 0] as P3,
        geometry: merge([arc(pale, 0.76, 0.1, 1.42, side * half * 0.51, half * 0.5, 0.16, 4), arc(foe, 0.8, 0.05, 0.12, side * half * 0.51, half * 0.5, 0.34, 4), arc(foe, 0.8, 0.05, 0.12, side * half * 0.51, half * 0.5, 1.26, 4)]),
      })),
    };
  }
  if (kind === 'flyer') {
    // A paper dart with one eye under its nose.
    return {
      body: merge([gem(foe, [0, 0.35, 0.02], [0.24, 0.17, 0.6]), sheet(trim, [[-0.05, -0.35], [0.05, -0.35], [0.12, -0.72], [-0.12, -0.72]], 0.04, [0, 0.42, 0])]),
      eye: ball(look.danger, [0, 0.25, -0.34], [0.14, 0.12, 0.14], 1),
      limbs: [-1, 1].map((x, i) => ({
        kind: 'wing' as const, index: i, angle: x, at: [x * 0.12, 0.37, 0] as P3,
        geometry: merge([sheet(foe, [[0, 0.34], [x * 0.86, -0.28], [x * 0.62, -0.42], [0, -0.3]], 0.05), sheet(trim, [[x * 0.86, -0.28], [x * 1, -0.62], [x * 0.62, -0.42]], 0.05)]),
      })),
    };
  }
  // The guardian: a great eye behind three standing plates, crowned with what is left of its shields.
  const legs = [0, 1, 2].flatMap((i) => {
    const a = ((i + 0.5) * TAU) / 3,
      x = Math.sin(a),
      z = Math.cos(a);
    return [rod(foe, [x * 0.35, 1.05, z * 0.35], [x * 1.1, 0.75, z * 1.1], 0.2, 0.15, 6), rod(foe, [x * 1.1, 0.75, z * 1.1], [x * 1.35, 0, z * 1.35], 0.16, 0.09, 6), box(trim, [x * 1.38, 0.06, z * 1.38], [0.4, 0.12, 0.4], [0, a, 0])];
  });
  return {
    body: merge([ball(foe, [0, 1.75, 0], 0.8, 1), ball(foe, [0, 2.62, 0], [0.62, 0.36, 0.62], 1), rod(trim, [0, 0.85, 0], [0, 1.2, 0], 0.32, 0.5, 8), hoop(trim, [0, 2.45, 0], 0.55, 0.07, 9), ...legs]),
    eye: merge([rod(look.danger, [0, 1.75, -0.66], [0, 1.75, -0.86], 0.5, 0.34, 10), ball(look.danger, [0, 1.75, 0.5], 0.46, 1)]),
    limbs: [
      ...[0, 1, 2].map((i): Limb => ({
        kind: 'plate', index: i, angle: (i * TAU) / 3, at: [0, 0.75, 0],
        geometry: merge([arc(trim, 1.24, 0.13, 1.95, (i * TAU) / 3, 0.86, 0, 6), arc(pale, 1.28, 0.06, 0.16, (i * TAU) / 3, 0.86, 1.6, 6), arc(pale, 1.28, 0.06, 0.16, (i * TAU) / 3, 0.86, 0.2, 6)]),
      })),
      ...[0, 1, 2].map((i): Limb => {
        const a = (i * TAU) / 3;
        return { kind: 'crown', index: i, angle: a, at: [Math.sin(a) * 0.5, 2.5, Math.cos(a) * 0.5], geometry: gem(look.amber, [0, 0.3, 0], [0.14, 0.38, 0.14]) };
      }),
    ],
  };
}

export interface GunModel {
  body: BufferGeometry;
  /** Fills with the shots left in the magazine. */
  gauge: BufferGeometry;
  muzzle: P3;
}
/** Seen from behind, low on the right. Forward is -z. */
export function gunModel(id: WeaponId, look: Look): GunModel {
  const dark = mix(look.plateInk, look.plate, 0.12),
    pale = mix(look.plate, look.plateInk, 0.08),
    mid = mix(look.plate, look.plateInk, 0.42),
    glow = id === 'carbine' ? look.accent : id === 'scatter' ? look.amber : look.good;
  // A sleeve and a mitten, so somebody is holding it.
  const hand = [rod(look.accent, [0.1, -0.34, 0.44], [0.025, -0.17, 0.17], 0.085, 0.062, 7), rod(pale, [0.034, -0.19, 0.2], [0.02, -0.155, 0.145], 0.07, 0.066, 7), ball(mix(look.amber, look.plate, 0.62), [0, -0.12, 0.09], [0.05, 0.066, 0.07], 1)];
  const grip = rod(dark, [0, -0.02, 0.05], [0, -0.17, 0.1], 0.034, 0.03, 5);
  if (id === 'carbine')
    return {
      body: merge([
        ...hand, grip, hull(pale, [[0.2, -0.02], [0.17, 0.034], [0.02, 0.048], [-0.1, 0.04], [-0.14, 0.016], [-0.12, -0.03], [0.06, -0.044]], 0.062),
        hull(mid, [[-0.1, 0.03], [-0.26, 0.022], [-0.28, -0.07], [-0.23, -0.075], [-0.1, -0.02]], 0.04), box(dark, [0, 0.062, -0.07], [0.018, 0.03, 0.1]), rod(dark, [0, 0.004, -0.2], [0, 0.004, -0.5], 0.02, 0.017, 7), rod(mid, [0, 0.004, -0.2], [0, 0.004, -0.33], 0.033, 0.03, 7),
        rod(glow, [0, 0.004, -0.48], [0, 0.004, -0.53], 0.027, 0.027, 7), hull(dark, [[0.09, -0.035], [0.13, -0.16], [0.075, -0.17], [0.03, -0.035]], 0.036), box(glow, [-0.0325, 0.012, -0.06], [0.004, 0.02, 0.13]), box(glow, [0.0325, 0.012, -0.06], [0.004, 0.02, 0.13]),
      ]),
      gauge: box(glow, [0, 0.052, 0.02], [0.05, 0.012, 0.012]), muzzle: [0, 0.004, -0.56],
    };
  if (id === 'scatter')
    return {
      body: merge([
        ...hand, grip, hull(mid, [[0.17, -0.045], [0.18, 0.04], [0.02, 0.058], [-0.12, 0.05], [-0.15, -0.03]], 0.1), hull(pale, [[-0.12, 0.035], [-0.26, 0.03], [-0.28, -0.065], [-0.22, -0.07], [-0.12, -0.02]], 0.05),
        ...[-0.032, 0.032].flatMap((x) => [rod(dark, [x, 0.02, -0.17], [x, 0.02, -0.4], 0.033, 0.036, 7), rod(glow, [x, 0.02, -0.38], [x, 0.02, -0.42], 0.042, 0.048, 7)]),
        rod(pale, [0, -0.035, -0.17], [0, -0.035, -0.32], 0.04, 0.036, 6), box(dark, [0, 0.074, 0], [0.05, 0.016, 0.14]),
      ]),
      gauge: box(glow, [0, 0.066, 0.02], [0.08, 0.012, 0.012]), muzzle: [0, 0.02, -0.46],
    };
  return {
    body: merge([
      ...hand, grip, rod(pale, [0, 0.01, 0.17], [0, 0.01, -0.13], 0.055, 0.085, 8), rod(dark, [0, 0.01, -0.13], [0, 0.01, -0.17], 0.095, 0.095, 8),
      ball(glow, [0, 0.01, -0.25], [0.062, 0.062, 0.085], 1), ...[0, 1, 2].map((i) => { const a = (i * TAU) / 3 + Math.PI / 6; return rod(dark, [Math.sin(a) * 0.085, 0.01 + Math.cos(a) * 0.085, -0.15], [Math.sin(a) * 0.075, 0.01 + Math.cos(a) * 0.075, -0.4], 0.014, 0.01, 5); }),
      hoop(mid, [0, 0.01, -0.36], 0.08, 0.013, 12, true),
    ]),
    gauge: box(glow, [0, 0.052, 0.17], [0.07, 0.012, 0.01]), muzzle: [0, 0.01, -0.45],
  };
}

export interface MovingPart {
  geometry: BufferGeometry;
  at: P3;
  spin: 'slow' | 'beam' | 'slide' | 'shield';
  index: number;
}
const helix = (c: RGB, from: Vec3, to: Vec3, radius: number, turns: number, phase: number, thick: number, sag = 0): { rods: BufferGeometry[]; at: (t: number) => P3 } => {
  const a = new Vector3(from.x, from.y, from.z),
    along = new Vector3(to.x, to.y, to.z).sub(a),
    side = new Vector3(along.z, 0, -along.x).normalize(),
    over = along.clone().normalize().cross(side);
  const at = (t: number): P3 => {
    const w = phase + t * turns * TAU,
      p = a.clone().addScaledVector(along, t).addScaledVector(side, Math.cos(w) * radius).addScaledVector(over, Math.sin(w) * radius);
    return [p.x, p.y - Math.sin(t * Math.PI) * sag, p.z];
  };
  const steps = Math.max(8, Math.round(turns * 10));
  return { rods: Array.from({ length: steps }, (_, i) => rod(c, at(i / steps), at((i + 1.06) / steps), thick, thick, 5)), at };
};
/** The one thing in each building you can steer by. */
export function landmark(d: Decor, look: Look): { still: BufferGeometry[]; moving: MovingPart[] } {
  const { accent, line, cover, amber } = look,
    soft = mix(accent, look.low, 0.45),
    p: P3 = [d.position.x, d.position.y, d.position.z],
    s = d.scale;
  if (d.kind === 'helicase') {
    // Six lobes round a hole, standing across the way in.
    const r = s * 1.16;
    return {
      still: [
        hoop(line, p, r, 0.34, 30, true),
        ...Array.from({ length: 6 }, (_, i) => {
          const a = ((i + 0.5) * TAU) / 6;
          return ball(i % 2 ? accent : cover, [p[0] + Math.sin(a) * r, p[1] + Math.cos(a) * r, p[2]], [1.55, 1.55, 0.95], 1);
        }),
      ],
      moving: [],
    };
  }
  if (d.kind === 'duplex' || d.kind === 'strand') {
    const to = d.to!,
      length = Math.hypot(to.x - p[0], to.y - p[1], to.z - p[2]),
      turns = length / 9;
    const one = helix(accent, d.position, to, 0.85, turns, 0, 0.16, d.kind === 'strand' ? 1 : 0);
    const bases = Math.round(length / 1.1);
    if (d.kind === 'strand')
      return { still: [...one.rods, ...Array.from({ length: bases }, (_, i) => { const q = one.at((i + 0.5) / bases); return rod(i % 2 ? amber : cover, q, [q[0], q[1] - 0.75, q[2]], 0.08, 0.05, 5); })], moving: [] };
    const two = helix(cover, d.position, to, 0.85, turns, Math.PI * 0.8, 0.16);
    return {
      still: [...one.rods, ...two.rods, ...Array.from({ length: bases }, (_, i) => { const t = (i + 0.5) / bases; return rod(i % 2 ? amber : soft, one.at(t), two.at(t), 0.07, 0.07, 5); })],
      moving: [],
    };
  }
  if (d.kind === 'clamp') {
    const lobes = Array.from({ length: 6 }, (_, i) => arc(i % 2 ? accent : cover, s, 1.5, 1.05, (i * TAU) / 6, 0.47, -0.52, 5));
    return { still: [], moving: [{ geometry: merge([...lobes, hoop(line, [0, 0, 0], s - 0.75, 0.16, 36)]), at: p, spin: 'slow', index: 0 }] };
  }
  if (d.kind === 'reactor') {
    const discs = Array.from({ length: 9 }, (_, i) => rod(i % 2 ? soft : accent, [p[0], 0.5 + i * 1.2, p[2]], [p[0], 1.35 + i * 1.2, p[2]], 1.15 - (i % 3) * 0.18, 1.15 - (i % 3) * 0.18, 8));
    return { still: discs, moving: [{ geometry: merge([gem(amber, [0, 0, 0], [0.9, 1.5, 0.9]), hoop(accent, [0, 0, 0], 1.7, 0.1, 18)]), at: [p[0], 14.6, p[2]], spin: 'slow', index: 1 }] };
  }
  if (d.kind === 'crane') {
    const beam = [box(accent, [0, p[1] + 0.4, p[2] - 0.5], [43, 0.5, 0.22]), box(accent, [0, p[1] + 0.4, p[2] + 0.5], [43, 0.5, 0.22])];
    return {
      still: [...beam, ...Array.from({ length: 11 }, (_, i) => box(soft, [-20 + i * 4, p[1] + 0.4, p[2]], [0.16, 0.16, 1]))],
      moving: [{ geometry: merge([box(line, [0, 0.75, 0], [1.6, 0.35, 1.5]), rod(line, [0, 0.6, 0], [0, -0.7, 0], 0.05, 0.05, 5), box(cover, [0, -1.25, 0], [1.5, 1.1, 1.5]), box(amber, [0, -1.25, 0], [1.54, 0.18, 1.54])]), at: p, spin: 'slide', index: Math.round(p[0]) }],
    };
  }
  if (d.kind === 'dish') {
    const top = 8.4 - p[1];
    return {
      still: [0, 1, 2].map((i) => { const a = (i * TAU) / 3; return rod(line, [p[0] + Math.sin(a) * 0.95, p[1], p[2] + Math.cos(a) * 0.95], [p[0] + Math.sin(a) * 0.12, p[1] + top - 0.3, p[2] + Math.cos(a) * 0.12], 0.13, 0.08, 5); }),
      // The lamp looks along +z at angle 0, the way the rules measure the beam.
      moving: [{ geometry: merge([ball(line, [0, 0, 0], 0.42, 1), rod(line, [0, 0, 0.2], [0, 0, 0.75], 0.3, 0.55, 8), rod(look.danger, [0, 0, 0.7], [0, 0, 0.78], 0.5, 0.5, 8), rod(accent, [0, 0.3, 0], [0, 1.6, 0], 0.06, 0.03, 5), gem(amber, [0, 1.75, 0], [0.16, 0.24, 0.16])]), at: [p[0], p[1] + top, p[2]], spin: 'beam', index: 0 }],
    };
  }
  if (d.kind === 'mast')
    return {
      still: [
        rod(line, p, [p[0], p[1] + 5.2 * s, p[2]], 0.16 * s, 0.08 * s, 6), rod(soft, [p[0], p[1] + 5 * s, p[2]], [p[0] - Math.sign(p[0]) * 0.8 * s, p[1] + 5.5 * s, p[2] - Math.sign(p[2]) * 0.8 * s], 0.15 * s, 1.15 * s, 9),
        gem(amber, [p[0] - Math.sign(p[0]) * s, p[1] + 5.65 * s, p[2] - Math.sign(p[2]) * s], [0.16 * s, 0.16 * s, 0.16 * s]), box(cover, [p[0], p[1] + 0.35 * s, p[2]], [1.1 * s, 0.7 * s, 1.1 * s]),
      ],
      moving: [],
    };
  return {
    still: [],
    moving: [
      { geometry: ball(accent, [0, 0, 0], s * 0.42, 1), at: p, spin: 'slow', index: 0 },
      ...[0, 1, 2].map((i): MovingPart => ({ geometry: hoop(i === 1 ? cover : i ? amber : line, [0, 0, 0], s * (0.62 + i * 0.17), 0.16, 36), at: p, spin: 'shield', index: i })),
    ],
  };
}
