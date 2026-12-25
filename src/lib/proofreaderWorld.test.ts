import { describe, expect, it } from 'vitest';
import {
  compileWorld,
  findWorldPath,
  moveBody,
  rayBox,
  rayDistance,
  resolveBody,
  v3,
  type Solid,
  type WorldShape,
} from './proofreaderWorld';

const slab = (id: string, x: number, top: number, z: number, w: number, d: number, rotation = 0): Solid => ({
  id, kind: 'box', position: v3(x, top - 0.15, z), size: v3(w, 0.3, d), surface: 'deck', walkable: true, rotation,
});
const block = (id: string, x: number, z: number, w: number, d: number, rotation = 0): Solid => ({
  id, kind: 'box', position: v3(x, 1.5, z), size: v3(w, 3, d), surface: 'wall', rotation,
});
const reaches = (path: { x: number; y: number; z: number }[], x: number, z: number) => {
  const last = path.at(-2) ?? path.at(-1);
  return Boolean(last) && Math.hypot(last!.x - x, last!.z - z) < 1.5;
};

describe('boxes that stand at an angle', () => {
  const box = { id: 1, position: v3(0, 1, 0), size: v3(6, 2, 1), rotation: Math.PI / 4 };
  it('stops a ray at the turned face, and lets it past the empty corner', () => {
    // Turned 45 degrees, the long side runs through (2, -2) and (-2, 2).
    expect(rayBox(v3(2, 1, 5), v3(0, 0, -1), box, 20)).toBeCloseTo(5 + 2 - Math.SQRT1_2, 3);
    expect(rayBox(v3(2, 1, 5), v3(0, 0, -1), { ...box, rotation: 0 }, 20)).toBeCloseTo(4.5, 5);
    expect(rayBox(v3(2, 1, 1), v3(1, 0, 0), box, 20)).toBe(20);
  });
  it('pushes a player out along the turned face', () => {
    const world = compileWorld({ solids: [slab('floor', 0, 0, 0, 20, 20)] });
    const at = resolveBody(world, v3(0.2, 0, 0.2), v3(), 1.75, 0.3, [box]).position;
    expect((at.x + at.z) * Math.SQRT1_2).toBeCloseTo(0.5 + 0.3, 2);
  });
  it('carries a player on top of a turned bridge and drops one beside it', () => {
    const world = compileWorld({ solids: [slab('floor', 0, -4, 0, 20, 20)] });
    const bridge = { id: 1, position: v3(0, -0.15, 0), size: v3(2, 0.3, 8), rotation: -Math.PI / 4 };
    const fall = v3(0, -1, 0);
    expect(moveBody(world, v3(2, 0, -2), fall, 1 / 120, true, [bridge]).grounded).toBe(true);
    expect(moveBody(world, v3(2, 0, 2), v3(0, -1, 0), 1 / 120, true, [bridge]).grounded).toBe(false);
  });
});

describe('finding a way', () => {
  it('covers a floor plan of any size and place', () => {
    const shape: WorldShape = { solids: [slab('far', 40, 0, -50, 24, 12)] };
    const path = findWorldPath(compileWorld(shape), v3(30, 0, -50), v3(50, 0, -50));
    expect(reaches(path, 50, -50)).toBe(true);
  });
  it('walks round a wall that stands at an angle', () => {
    const wall = block('turned', 0, 0, 12, 0.6, Math.PI / 4);
    const world = compileWorld({ solids: [slab('floor', 0, 0, 0, 24, 24), wall] });
    expect(world.nodes.some((n) => Math.abs(n.x + n.z) < 0.1 && Math.abs(n.x) < 3)).toBe(false);
    expect(world.nodes.some((n) => n.x === 4 && n.z === 4)).toBe(true);
    expect(reaches(findWorldPath(world, v3(-4, 0, -4), v3(4, 0, 4)), 4, 4)).toBe(true);
  });
  it('crosses a gap only once its bridge is out', () => {
    const shape: WorldShape = {
      solids: [slab('west', -8, 0, 0, 12, 6), slab('east', 8, 0, 0, 12, 6)],
      movers: [{ size: v3(4.4, 0.3, 4), at: [v3(-6, -0.5, 0), v3(0, -0.15, 0)], walkable: true }],
    };
    const world = compileWorld(shape);
    expect(findWorldPath(world, v3(-8, 0, 0), v3(8, 0, 0))).toEqual([]);
    const path = findWorldPath(world, v3(-8, 0, 0), v3(8, 0, 0), [], { bridge: (i) => i === 0 });
    expect(reaches(path, 8, 0)).toBe(true);
  });
  it('takes a launch pad up but never back down it', () => {
    const shape: WorldShape = {
      solids: [slab('floor', 0, 0, 0, 16, 16), slab('ledge', 0, 4, -14, 12, 6)],
      shortcuts: [{ from: v3(0, 0, -6), to: v3(0, 4, -13), lift: 14.5 }],
    };
    const world = compileWorld(shape);
    const all = { shortcut: () => true };
    expect(findWorldPath(world, v3(0, 0, 6), v3(4, 4, -14))).toEqual([]);
    expect(reaches(findWorldPath(world, v3(0, 0, 6), v3(4, 4, -14), [], all), 4, -14)).toBe(true);
    expect(findWorldPath(world, v3(4, 4, -14), v3(0, 0, 6), [], all)).toEqual([]);
  });
  it('starts from the floor the player stands on, not the nearer one above', () => {
    const shape: WorldShape = {
      solids: [slab('floor', 0, 0, 0, 24, 24), slab('shelf', 1, 2.3, 0, 6, 6)],
    };
    const path = findWorldPath(compileWorld(shape), v3(1, 0.3, 11), v3(1, 0, -11));
    expect(path.length).toBeGreaterThan(3);
    expect(path.every((p) => p.y < 1)).toBe(true);
  });
});

describe('eight-sided floors', () => {
  const drum: Solid = { id: 'drum', kind: 'octagon', position: v3(0, 1, 0), size: v3(20, 2, 20), surface: 'floor', walkable: true };
  const world = compileWorld({ solids: [drum] });
  it('are walkable to the cut corner and no further', () => {
    expect(world.nodes.some((n) => n.x === 8 && n.z === 4 && Math.abs(n.y - 2.08) < 0.01)).toBe(true);
    expect(world.nodes.some((n) => n.x === 8 && n.z === 8)).toBe(false);
  });
  it('stop a ray at their straight sides', () => {
    expect(rayDistance(world, v3(20, 1.2, 0.3), v3(-1, 0, 0), 40)).toBeCloseTo(10, 3);
    expect(rayDistance(world, v3(20, 1, 20), v3(-Math.SQRT1_2, 0, -Math.SQRT1_2), 60)).toBeCloseTo(Math.hypot(20, 20) - 10, 3);
  });
  it('keep a small terrace out of the bigger one beneath it', () => {
    const steps = compileWorld({ solids: [drum, { ...drum, id: 'top', position: v3(0, 3, 0), size: v3(10, 2, 10) }] });
    expect(steps.nodes.some((n) => n.x === 0 && n.z === 0 && n.y < 3)).toBe(false);
    expect(steps.nodes.some((n) => n.x === 0 && n.z === 0 && n.y > 3.9)).toBe(true);
  });
});

describe('open sky', () => {
  it('lets a ray leave the building', () => {
    const world = compileWorld({ solids: [slab('floor', 0, 0, 0, 10, 10)] });
    expect(rayDistance(world, v3(0, 1, 0), v3(0, 1, 0), 60)).toBe(60);
  });
});
