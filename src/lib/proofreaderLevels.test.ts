import { describe, expect, it } from 'vitest';
import { createLevel, type ProofLevel } from './proofreaderLevels';
import { add, compileWorld, distance, findWorldPath, rayDistance, v3, visible, type DynamicBox, type Vec3 } from './proofreaderWorld';

const levels = [1, 2, 3, 4, 5, 6].map((stage) => createLevel(stage));

/** The building once some of its consoles have been worked: what stands where, and what is open. */
function after(level: ProofLevel, done: number[]) {
  const moved = (relay?: number) => relay !== undefined && done.includes(relay);
  const boxes: DynamicBox[] = level.movers.flatMap((m, id) => {
    if (m.cycle || (moved(m.relay) && m.gone)) return [];
    return [{ id, position: m.at[moved(m.relay) ? 1 : 0], size: m.size, rotation: m.rotation }];
  });
  const open = {
    bridge: (i: number) => moved(level.movers[i].relay),
    shortcut: (i: number) => level.shortcuts[i].relay === undefined || moved(level.shortcuts[i].relay),
  };
  return (from: Vec3, to: Vec3) => findWorldPath(compileWorld(level), from, to, boxes, open);
}
const arrives = (path: Vec3[], to: Vec3) => path.length > 0 && distance(path.at(-2) ?? to, to) < 2.6;

/** The floor plan as a picture of letters, so two buildings can be compared. */
function plan(level: ProofLevel) {
  const cells = new Set<string>();
  for (const n of compileWorld(level).nodes) cells.add(`${n.x},${n.z},${Math.round(n.y / 2)}`);
  return cells;
}

describe('six buildings', () => {
  it('no two share a floor plan', () => {
    const plans = levels.map(plan);
    for (let a = 0; a < 6; a++)
      for (let b = a + 1; b < 6; b++) {
        const shared = [...plans[a]].filter((c) => plans[b].has(c)).length;
        expect(shared / Math.min(plans[a].size, plans[b].size), `${levels[a].name} and ${levels[b].name}`).toBeLessThan(0.72);
      }
  });
  it('each has one thing the others do not', () => {
    const has = (test: (l: ProofLevel) => boolean) => levels.filter(test).map((l) => l.id);
    expect(has((l) => l.movers.some((m) => m.walkable))).toEqual(expect.arrayContaining([1]));
    expect(has((l) => l.movers.some((m) => m.cycle))).toEqual([2]);
    expect(has((l) => l.shortcuts.some((s) => s.lift))).toEqual([3]);
    expect(has((l) => l.objectives.some((o) => o.kind === 'packet'))).toEqual([4]);
    expect(has((l) => Boolean(l.sweep))).toEqual([5]);
    expect(has((l) => l.encounters.some((e) => e.enemies.some((x) => x.kind === 'guardian')))).toEqual([6]);
    for (const l of levels) expect(l.trick.length, l.name).toBeGreaterThan(20);
  });
  it('are ready quickly', () => {
    for (const stage of [1, 2, 3, 4, 5, 6]) {
      const level = createLevel(stage);
      const from = performance.now();
      compileWorld(level);
      expect(performance.now() - from, level.name).toBeLessThan(900);
    }
  });
  it('introduces the enemies one at a time', () => {
    const met = levels.map((l) => new Set([...l.encounters.flatMap((e) => e.enemies), ...l.objectives.flatMap((o) => (o.waves ?? []).flatMap((w) => w.enemies))].map((e) => e.kind)));
    expect([...met[0]].sort()).toEqual(['charger', 'scout']);
    expect(met[1].has('sentry') && !met[1].has('flyer')).toBe(true);
    expect(met[2].has('flyer')).toBe(true);
  });
});

for (const level of levels)
  describe(`mission ${level.id}, ${level.name}`, () => {
    const world = compileWorld(level);
    it('has room to walk on every floor it names', () => {
      expect(world.nodes.length).toBeGreaterThan(120);
      expect(level.heights.length).toBe(level.floors);
      for (const h of level.heights)
        expect(world.nodes.filter((n) => Math.abs(n.y - h) < 0.3).length, `height ${h}`).toBeGreaterThan(8);
    });
    it('can be finished in order, one console after another', () => {
      const done: number[] = [];
      let from = level.spawn;
      for (const objective of level.objectives) {
        expect(objective.requires === undefined || done.includes(objective.requires)).toBe(true);
        const path = after(level, done)(from, objective.position);
        expect(arrives(path, objective.position), `${objective.label} after ${done}`).toBe(true);
        done.push(objective.id);
        from = objective.position;
      }
      expect(arrives(after(level, done)(from, level.exit), level.exit), 'the way out').toBe(true);
    });
    it('never locks the player in, wherever they stand', () => {
      const done: number[] = [];
      for (const objective of [...level.objectives.map((o) => o.id), 0]) {
        const way = after(level, done);
        const next = level.objectives.find((o) => o.id === objective)?.position ?? level.exit;
        // Everywhere the player could already have walked to must still lead on.
        for (const n of world.nodes) {
          if (n.bridge !== undefined || (n.x + n.z) % 6 || !way(level.spawn, n).length) continue;
          expect(way(n, next).length, `${n.x},${n.y.toFixed(1)},${n.z} after ${done}`).toBeGreaterThan(0);
        }
        done.push(objective);
      }
    });
    it('puts everything on a floor and nothing inside a wall', () => {
      const things: [string, Vec3][] = [
        ['spawn', level.spawn], ['exit', level.exit],
        ...level.terminals.map((p) => ['terminal', p] as [string, Vec3]),
        ...level.checkpoints.map((p) => ['checkpoint', p] as [string, Vec3]),
        ...level.objectives.map((o) => [o.label, o.position] as [string, Vec3]),
        ...level.encounters.flatMap((e) => (e.trigger ? [['trigger', e.trigger] as [string, Vec3]] : [])),
        ...[...level.encounters.flatMap((e) => e.enemies), ...level.objectives.flatMap((o) => (o.waves ?? []).flatMap((w) => w.enemies))]
          .filter((e) => e.kind !== 'flyer').map((e) => [e.kind, e.position] as [string, Vec3]),
      ];
      for (const [what, p] of things)
        expect(world.nodes.some((n) => Math.hypot(n.x - p.x, n.z - p.z) < 2.3 && Math.abs(n.y - p.y) < 0.6), `${what} at ${p.x},${p.y},${p.z}`).toBe(true);
    });
    it('has open air above every landing', () => {
      for (const { from, to, lift } of level.shortcuts) {
        if (lift) continue;
        expect(Math.hypot(to.x - from.x, to.z - from.z), `${from.x},${from.z}`).toBeGreaterThan(1.5);
        const height = from.y - to.y + 1.5;
        expect(rayDistance(world, add(to, v3(0, 0.2, 0)), v3(0, 1, 0), height), `above ${to.x},${to.z}`).toBeGreaterThan(height - 0.3);
        // Walking pace carries a player this far while they fall.
        const edge = [...Array(40)].map((_, i) => i / 39).find((t) => rayDistance(world, v3(from.x + (to.x - from.x) * t, from.y + 0.3, from.z + (to.z - from.z) * t), v3(0, -1, 0), 1) >= 1)!;
        expect((1 - edge) * Math.hypot(to.x - from.x, to.z - from.z), `gap at ${from.x},${from.z}`).toBeLessThan(4.6);
      }
    });
    it('lets the player look round before the first fight', () => {
      for (const e of level.encounters) if (e.trigger) expect(distance(level.spawn, e.trigger), `encounter ${e.id}`).toBeGreaterThan(e.radius! + 1.5);
    });
    it('starts every flyer in open air, where it can reach the player', () => {
      const way = after(level, level.objectives.map((o) => o.id));
      const starts = [...level.encounters.flatMap((e) => e.enemies), ...level.objectives.flatMap((o) => (o.waves ?? []).flatMap((w) => w.enemies))].filter((e) => e.kind === 'flyer');
      for (const { position: p } of starts) {
        const seen = world.nodes.some((n) => distance(n, p) < 14 && visible(world, p, add(n, v3(0, 1.5, 0))) && way(level.spawn, n).length > 0);
        expect(seen, `flyer at ${p.x},${p.y},${p.z}`).toBe(true);
      }
    });
    it('opens on a clear view: nothing to pick up or press right in front of your eyes', () => {
      const things = [...level.objectives.map((o) => o.position), ...level.terminals, ...level.crates, ...level.checkpoints];
      for (const p of things) {
        const ahead = level.spawn.z - p.z,
          aside = Math.abs(p.x - level.spawn.x);
        expect(ahead > -0.2 && ahead < 5 && aside < 0.9 + ahead * 0.5, `${p.x}, ${p.z} is ${ahead.toFixed(1)} m ahead`).toBe(false);
      }
    });
    it('offers ammunition and a checkpoint on the way', () => {
      expect(level.terminals.length).toBeGreaterThanOrEqual(3);
      expect(level.checkpoints.length).toBeGreaterThanOrEqual(2);
      expect(distance(level.spawn, v3())).toBeLessThan(60);
    });
  });
