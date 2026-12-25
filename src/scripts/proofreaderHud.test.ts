import { describe, expect, it } from 'vitest';
import { waypoint } from './proofreaderHud';

const box = { left: 0.1, right: 0.9, top: 0.2, bottom: 0.7 };
describe('the marker over your goal', () => {
  it('sits on the goal while the goal is in the picture', () => {
    expect(waypoint({ x: 0.4, y: 0.5, ahead: true }, box)).toEqual({ x: 0.4, y: 0.5, edge: false, angle: 0 });
  });
  it('waits at the side of the picture the goal is on, and points there', () => {
    const right = waypoint({ x: 1.8, y: 0.5, ahead: true }, box);
    expect(right).toMatchObject({ x: 0.9, edge: true });
    expect(right.angle).toBeCloseTo(Math.PI / 2);
    const above = waypoint({ x: 0.5, y: -0.6, ahead: true }, box);
    expect(above).toMatchObject({ y: 0.2, edge: true });
    expect(above.angle).toBeCloseTo(0);
  });
  it('never claims a goal behind you is in front', () => {
    // Behind the eye the picture is mirrored: a point that lands left of the middle is on your right.
    expect(waypoint({ x: 0.45, y: 0.5, ahead: false }, box)).toMatchObject({ x: 0.9, edge: true });
    expect(waypoint({ x: 0.55, y: 0.5, ahead: false }, box)).toMatchObject({ x: 0.1, edge: true });
    expect(waypoint({ x: 0.5, y: 0.5, ahead: false }, box).edge).toBe(true);
  });
  it('stays inside its box wherever the goal is', () => {
    for (let i = 0; i < 400; i++) {
      const at = waypoint({ x: Math.sin(i * 1.7) * 4, y: Math.cos(i * 2.3) * 4, ahead: i % 3 > 0 }, box);
      expect(at.x).toBeGreaterThanOrEqual(box.left - 1e-9);
      expect(at.x).toBeLessThanOrEqual(box.right + 1e-9);
      expect(at.y).toBeGreaterThanOrEqual(box.top - 1e-9);
      expect(at.y).toBeLessThanOrEqual(box.bottom + 1e-9);
      expect(Number.isFinite(at.angle)).toBe(true);
    }
  });
});
