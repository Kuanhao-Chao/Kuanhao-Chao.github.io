/** Version 4: what each building does, and what each kind of enemy asks of the player. */
import { describe, expect, it } from 'vitest';
import {
  blastRing, createGame, createLevel, enemyCenter, eye, fire, IDLE_INPUT, interact, moverPlace, objectiveTarget,
  pathTo, start, step, sweepBeam, turnBy, v3, waveRadius, type Enemy, type EnemyKind, type GameState, type ProofLevel, type StepInput, type Vec3,
} from './proofreader';

const flat = (extra: Partial<ProofLevel> = {}): ProofLevel => ({
  ...createLevel(1),
  solids: [{ id: 'floor', kind: 'box', position: v3(0, -0.15, 0), size: v3(60, 0.3, 60), surface: 'floor', walkable: true }],
  movers: [], shortcuts: [], encounters: [], checkpoints: [], terminals: [], crates: [], hazards: [], sweep: undefined,
  objectives: [{ id: 1, position: v3(25, 0, -25), label: 'Test console', kind: 'relay' }], spawn: v3(0, 0.02, 10), ...extra,
});
const wall = (x: number, z: number, w: number, d: number, h = 4) =>
  ({ id: `w${x},${z}`, kind: 'box' as const, position: v3(x, h / 2, z), size: v3(w, h, d), surface: 'wall' as const });
function game(level = flat(), difficulty: 'standard' | 'expert' = 'standard') {
  const s = createGame(42, { difficulty }, level);
  start(s);
  return s;
}
function run(s: GameState, seconds: number, input: Partial<StepInput> = {}, each?: () => void) {
  for (let i = 0; i < Math.round(seconds * 120); i++) {
    step(s, 1 / 120, { ...IDLE_INPUT, ...input });
    each?.();
  }
}
function put(s: GameState, kind: EnemyKind, position: Vec3, over: Partial<Enemy> = {}): Enemy {
  const hp = { scout: 54, charger: 126, sentry: 180, flyer: 54, guardian: 540 }[kind];
  const e: Enemy = {
    id: 900 + s.enemies.length, kind, position: { ...position }, previous: { ...position }, velocity: v3(), hp, maxHp: hp, alive: true,
    yaw: Math.PI, attackIn: 0, windup: 0, attacking: false, aim: null, charge: null, chargeFor: 0, stunFor: 0, side: 1, beat: 0, hurtFor: 0, path: [], pathIn: 0, phase: 0, ...over,
  };
  s.enemies.push(e);
  return e;
}
const face = (s: GameState, p: Vec3) => {
  const o = eye(s);
  s.player.yaw = Math.atan2(p.x - o.x, -(p.z - o.z));
  s.player.pitch = Math.atan2(p.y - o.y, Math.hypot(p.x - o.x, p.z - o.z));
};
/** One carbine shot at the middle of an enemy, and what it cost it. */
function shot(s: GameState, e: Enemy) {
  s.player.cooldown = 0;
  face(s, enemyCenter(e));
  const before = e.hp;
  fire(s);
  return before - e.hp;
}

describe('scout: sidestep its bolt', () => {
  it('hits a player who stands still and misses one who sidesteps', () => {
    const still = game(), moving = game();
    for (const s of [still, moving]) put(s, 'scout', v3(0, 0, -2));
    run(still, 3);
    run(moving, 3, { strafe: 1 });
    expect(still.player.health).toBeLessThan(100);
    expect(moving.player.health).toBe(100);
  });
  it('does not stand still itself', () => {
    const s = game(), e = put(s, 'scout', v3(0, 0, -2), { attackIn: 99 });
    let left = 0, right = 0;
    run(s, 6, {}, () => { left = Math.min(left, e.position.x); right = Math.max(right, e.position.x); });
    expect(right - left).toBeGreaterThan(1);
  });
});

describe('charger: get out of its lane', () => {
  it('names its lane before it runs, and keeps to it', () => {
    const s = game(), e = put(s, 'charger', v3(0, 0, 4));
    run(s, 0.1);
    expect(e.attacking).toBe(true);
    const lane = { ...e.charge! };
    expect(lane.z).toBeCloseTo(1, 3);
    s.player.position = v3(3, 0, 10);
    run(s, 1.6);
    expect(e.position.z).toBeGreaterThan(7);
    expect(Math.abs(e.position.x)).toBeLessThan(0.3);
    expect(s.player.health).toBe(100);
  });
  it('is stunned by a wall, and takes double damage until it recovers', () => {
    const s = game(flat({ solids: [...flat().solids, wall(0, 9, 8, 0.6)] })), e = put(s, 'charger', v3(0, 0, 4), { attackIn: 99 });
    s.player.position = v3(6, 0, 4);
    const plain = shot(s, e);
    e.charge = v3(0, 0, 1);
    e.chargeFor = 1.2;
    run(s, 0.8);
    expect(e.stunFor).toBeGreaterThan(0.5);
    expect(shot(s, e)).toBeCloseTo(plain * 2, 5);
    run(s, 3);
    expect(e.stunFor).toBe(0);
  });
});

describe('sentry: go round its plate', () => {
  it('stops most of a shot from the front and none from behind', () => {
    const s = game(), e = put(s, 'sentry', v3(0, 0, 0), { attackIn: 99 });
    const front = shot(s, e);
    s.player.position = v3(0, 0, -10);
    const back = shot(s, e);
    expect(back).toBe(18);
    expect(front).toBeLessThan(back * 0.4);
  });
  it('turns slowly enough to be flanked at a sprint', () => {
    const s = game(), e = put(s, 'sentry', v3(0, 0, 0), { attackIn: 99 });
    s.player.position = v3(0, 0, 5);
    let best = 0;
    run(s, 3, { strafe: 1, sprint: true }, () => {
      turnBy(s, Math.atan2(-s.player.position.x, s.player.position.z) - s.player.yaw);
      const to = Math.atan2(s.player.position.x - e.position.x, -(s.player.position.z - e.position.z));
      best = Math.max(best, Math.abs(Math.atan2(Math.sin(to - e.yaw), Math.cos(to - e.yaw))));
    });
    expect(best).toBeGreaterThan(1.2);
  });
  it('marks where its shell will land, and only that ring is dangerous', () => {
    const still = game(), moving = game();
    for (const s of [still, moving]) put(s, 'sentry', v3(0, 0, -4));
    let marked: Vec3 | null = null;
    run(still, 4, {}, () => { marked ??= still.blasts[0] ? { ...still.blasts[0].position } : null; });
    expect(marked).not.toBeNull();
    expect(Math.hypot(marked!.x - still.player.position.x, marked!.z - 10)).toBeLessThan(0.5);
    expect(still.player.health).toBeLessThan(100);
    run(moving, 4, { strafe: 1 });
    expect(moving.player.health).toBe(100);
  });
  it('gives at least a second between the mark and the blast', () => {
    const s = game();
    put(s, 'sentry', v3(0, 0, -4));
    let seen = 0;
    run(s, 4, {}, () => { if (s.blasts.length && s.player.health === 100) seen += 1 / 120; });
    expect(seen).toBeGreaterThan(1);
    expect(blastRing({ ...s.blasts[0], fuse: 0.6, life: 1.2 } as never)).toBeCloseTo(0.5, 5);
  });
});

describe('flyer: break the line', () => {
  it('locks its line first, so cover or a sidestep both save you', () => {
    const still = game(), moving = game(), hiding = game(flat({ solids: [...flat().solids, wall(5, 8, 3, 0.6)] }));
    for (const s of [still, moving, hiding]) put(s, 'flyer', v3(0, 3, 0), { attackIn: 0.05 });
    run(still, 2);
    expect(still.player.health).toBeLessThan(100);
    run(moving, 1.6, { strafe: 1 });
    expect(moving.player.health).toBe(100);
    run(hiding, 0.4);
    hiding.player.position = v3(5, 0, 10);
    run(hiding, 1.2);
    expect(hiding.player.health).toBe(100);
  });
});

describe('a console next to danger', () => {
  it('waits for enemies in the room, not for ones behind a floor or a wall', () => {
    const level = flat({ objectives: [{ id: 1, position: v3(0, 0, 8), label: 'Test console', kind: 'relay' }], solids: [...flat().solids, wall(0, 5, 20, 0.6, 6)] });
    const near = game(level), hidden = game(level);
    put(near, 'scout', v3(3, 0, 9), { attackIn: 99 });
    put(hidden, 'scout', v3(0, 0, 4.3), { attackIn: 99 });
    expect(interact(near)).toBe(false);
    expect(interact(hidden)).toBe(true);
  });
});

describe('guardian: three shields, three fights', () => {
  const pit = () => flat({ objectives: [1, 2, 3].map((id) => ({ id, position: v3(25, 0, -25), label: `Shield ${id}`, kind: 'shield' as const })) });
  it('cannot be hurt while its shield stands', () => {
    const s = game(pit()), e = put(s, 'guardian', v3(0, 0, 0), { attackIn: 99 });
    expect(shot(s, e)).toBe(0);
    s.mission.objectives = [1];
    expect(shot(s, e)).toBeGreaterThan(0);
  });
  it('sends a wave along the floor in its second phase, which a jump clears', () => {
    const stand = game(pit()), jump = game(pit());
    for (const s of [stand, jump]) {
      put(s, 'guardian', v3(0, 0, 0), { attackIn: 99 });
      s.waves = [{ id: 1, center: v3(), age: 0, hit: false }];
    }
    run(stand, 3);
    expect(stand.player.health).toBeLessThan(100);
    for (let i = 0; i < 360; i++) {
      const gap = Math.hypot(jump.player.position.x, jump.player.position.z) - waveRadius(jump.waves[0] ?? { age: 9 });
      step(jump, 1 / 120, { ...IDLE_INPUT, jump: gap > 0 && gap < 1.6 });
    }
    expect(jump.player.health).toBe(100);
  });
  it('sends no wave in its first phase and helpers only in its last', () => {
    for (const phase of [0, 1, 2]) {
      const s = game(pit());
      put(s, 'guardian', v3(0, 0, 0), { phase });
      s.player.position = v3(0, 0, 20);
      let waves = 0, helpers = 0;
      run(s, 16, {}, () => { s.player.health = 100; waves = Math.max(waves, s.waves.length); helpers = Math.max(helpers, s.enemies.length - 1); });
      expect(waves > 0, `waves in phase ${phase}`).toBe(phase > 0);
      expect(helpers > 0, `helpers in phase ${phase}`).toBe(phase === 2);
    }
  });
});

describe('the buildings', () => {
  it('Replication Fork: the console joins the pieces of the right arm, and before that a jump does', () => {
    const s = game({ ...createLevel(1), encounters: [] });
    const far = v3(19, 3.6, -25);
    expect(pathTo(s, far, v3(8, 3.6, -8))).toEqual([]);
    s.mission.objectives = [1];
    s.mission.objectiveTimes[1] = s.time;
    run(s, 2);
    expect(pathTo(s, far, v3(8, 3.6, -8)).length).toBeGreaterThan(4);
    const j = game({ ...createLevel(1), encounters: [] });
    const out = Math.atan2(10.5, 16.5);
    j.player.position = v3(7 + Math.sin(out) * 1, 3.62, -7 - Math.cos(out) * 1);
    j.player.yaw = out;
    let lowest = 9;
    run(j, 1.35, { forward: 1, sprint: true }, () => {
      const along = Math.hypot(j.player.position.x - 7, j.player.position.z + 7);
      if (along > 3.9 && along < 4.6 && j.player.grounded) j.player.jumpBuffer = 0.1;
      lowest = Math.min(lowest, j.player.position.y);
    });
    expect(lowest).toBeGreaterThan(3.3);
    expect(Math.hypot(j.player.position.x - 7, j.player.position.z + 7)).toBeGreaterThan(7.5);
  });
  it('Cover Circuit: cover rises and sinks in turn, and never all at once', () => {
    const s = game({ ...createLevel(2), encounters: [] });
    const cover = s.level.movers.map((m, i) => (m.cycle ? i : -1)).filter((i) => i >= 0);
    const seen = cover.map(() => ({ up: false, down: false }));
    let fewest = 9;
    run(s, 12, {}, () => {
      const up = cover.map((i) => moverPlace(s, i) < 0.5);
      up.forEach((u, k) => { seen[k][u ? 'up' : 'down'] = true; });
      fewest = Math.min(fewest, up.filter(Boolean).length);
    });
    expect(seen.every((x) => x.up && x.down)).toBe(true);
    expect(fewest).toBeGreaterThanOrEqual(3);
  });
  it('Cover Circuit: rising cover lifts a player who stands on it', () => {
    const s = game({ ...createLevel(2), encounters: [] });
    const i = s.level.movers.findIndex((m) => m.cycle), m = s.level.movers[i];
    s.player.position = v3(m.at[0].x, 0, m.at[0].z);
    while (moverPlace(s, i) < 1) step(s, 1 / 120);
    s.player.position = v3(m.at[0].x, 0.02, m.at[0].z);
    s.player.velocity = v3();
    while (moverPlace(s, i) > 0) step(s, 1 / 120);
    run(s, 0.2);
    expect(s.player.position.y).toBeCloseTo(1.4, 1);
  });
  it('Gap Chamber: a pad throws the player to the next floor, and sleeps until its console is done', () => {
    const s = game({ ...createLevel(3), encounters: [] });
    s.player.position = v3(8, 0.02, -4);
    run(s, 2.4, { });
    expect(s.player.position.y).toBeGreaterThan(3.9);
    expect(s.player.grounded).toBe(true);
    s.player.position = v3(-12, 4.02, 6);
    s.player.velocity = v3();
    run(s, 1.5);
    expect(s.player.position.y).toBeCloseTo(4, 1);
    s.mission.objectives = [1];
    s.player.position = v3(-12, 4.02, 6);
    s.player.velocity = v3();
    run(s, 2.4);
    expect(s.player.position.y).toBeGreaterThan(7.9);
  });
  it('Supply Run: taking a packet slides the crates to other aisles', () => {
    const s = game({ ...createLevel(4), encounters: [] });
    const before = pathTo(s, v3(-12, 0, -2), v3(-12, 0, -8)).length;
    s.player.position = { ...s.level.objectives[0].position };
    s.player.position.x += 1;
    run(s, 0.1);
    expect(interact(s)).toBe(true);
    run(s, s.level.objectives[0].seconds! + 2);
    expect(pathTo(s, v3(-12, 0, -2), v3(-12, 0, -8)).length).toBeGreaterThan(before + 3);
  });
  it('Signal Lock: the beam starts looking the other way, and passes over whoever is under the lamp', () => {
    const s = game({ ...createLevel(5), encounters: [] });
    run(s, 4);
    expect(s.player.health).toBe(100);
    const mast = game({ ...createLevel(5), encounters: [] }), p = mast.level.objectives[2].position;
    mast.player.position = v3(p.x + 1.5, p.y + 0.02, p.z + 1.5);
    run(mast, 12);
    expect(mast.player.health).toBe(100);
  });
  it('Signal Lock: the beam burns in the open and not behind a stone', () => {
    const open = game({ ...createLevel(5), encounters: [] }), behind = game({ ...createLevel(5), encounters: [] });
    const stone = open.level.solids.find((o) => o.surface === 'cover' && Math.hypot(o.position.x, o.position.z) > 19)!.position;
    const a = Math.atan2(stone.x, stone.z);
    open.player.position = v3(Math.sin(a - 0.28) * 21.8, 0.02, Math.cos(a - 0.28) * 21.8);
    behind.player.position = v3(Math.sin(a) * 21.8, 0.02, Math.cos(a) * 21.8);
    run(open, open.level.sweep!.period);
    run(behind, behind.level.sweep!.period);
    expect(open.player.health).toBeLessThan(96);
    expect(open.player.health).toBeGreaterThan(60);
    expect(behind.player.health).toBe(100);
    expect(sweepBeam(open)).not.toBeNull();
  });
});

describe('a console that takes time', () => {
  const held = () => flat({
    objectives: [{ id: 1, position: v3(0, 0, 6), label: 'Slow console', kind: 'relay', seconds: 4, reach: 6,
      waves: [{ at: 1, enemies: [{ kind: 'scout', position: v3(0, 0, -12) }] }] }],
    exit: v3(0, 0, -20), encounters: [],
  });
  it('works only while the player stays near, and brings company', () => {
    const s = game(held());
    s.player.position = v3(0, 0.02, 7.5);
    run(s, 0.1);
    expect(interact(s)).toBe(true);
    expect(s.mission.objectives).toEqual([]);
    run(s, 1.5);
    expect(s.enemies.length).toBe(1);
    const at = s.mission.work;
    expect(at).toBeGreaterThan(1.3);
    s.enemies = [];
    s.player.position = v3(0, 0.02, 20);
    run(s, 1);
    expect(s.mission.work).toBeLessThanOrEqual(at);
    s.player.position = v3(0, 0.02, 7.5);
    run(s, 4);
    expect(s.mission.objectives).toEqual([1]);
    expect(s.score).toBeGreaterThanOrEqual(100);
  });
  it('tells the player what to do, in words that fit one line', () => {
    for (let stage = 1; stage <= 6; stage++) {
      const s = game({ ...createLevel(stage) });
      expect(objectiveTarget(s).label.length).toBeGreaterThan(5);
      expect(objectiveTarget(s).label.length).toBeLessThan(44);
    }
  });
});

describe('what the player feels', () => {
  it('knows which side a hit came from', () => {
    const s = game();
    put(s, 'scout', v3(8, 0, 10));
    run(s, 3);
    expect(s.player.health).toBeLessThan(100);
    expect(s.lastDamageYaw).toBeCloseTo(Math.PI / 2, 1);
  });
  it('tells a kill from a hit', () => {
    const s = game(), e = put(s, 'scout', v3(0, 0, 2), { hp: 30, attackIn: 99 });
    shot(s, e);
    expect(s.killFor).toBe(0);
    shot(s, e);
    expect(s.killFor).toBeGreaterThan(0);
  });
  it('puts a player who falls out of the building back on the last floor they stood on', () => {
    const s = game(flat({ solids: [{ ...flat().solids[0], size: v3(10, 0.3, 30) }] }));
    s.player.position = v3(3, 0.02, 0);
    run(s, 0.2);
    run(s, 3, { strafe: 1 }, () => { if (s.player.health < 100) s.player.velocity.x = 0; });
    expect(s.player.health).toBeLessThan(100);
    expect(s.player.position.x).toBeGreaterThan(1);
    expect(s.player.position.y).toBeGreaterThan(-1);
  });
});
