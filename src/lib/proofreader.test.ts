import { describe, it, expect } from 'vitest';
import {
  createGame,
  createLevel,
  start,
  pause,
  step,
  fire,
  reload,
  switchWeapon,
  turnBy,
  interact,
  retryCheckpoint,
  proofResult,
  pathTo,
  hasLineOfSight,
  floorAt,
  sweepBeam,
  hazardPhase,
  objectiveTarget,
  WEAPONS,
  WEAPON_IDS,
  IDLE_INPUT,
  eye,
  enemyCenter,
  v3,
  type Enemy,
  type GameState,
  type ProofLevel,
  type StepInput,
  type Vec3,
} from './proofreader';
import {
  compileWorld,
  solidGeometry,
  rayDistance,
  resolveBody,
  visible,
  add,
  unit,
  subtract,
  type Solid,
} from './proofreaderWorld';
import { emptyProgress, recordResult, decodeProgress, rulesVersion, challengeUrl } from './arcade';
import { driveProofreader3D } from '../../scripts/lib/proofreaderAgent.mjs';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

describe('legal-input campaign witnesses', () => {
  for (const difficulty of ['standard', 'expert'] as const)
    for (let stage = 1; stage <= 6; stage++)
      it(`${difficulty} mission ${stage} can be finished with legal input and no granted health`, () => {
        const s = createGame(2100 + stage, { stage, difficulty });
        start(s);
        const input = { ...IDLE_INPUT };
        const api = {
          state: () => s,
          target: () => objectiveTarget(s),
          route: (p: Vec3) => pathTo(s, p),
          visible: (a: Vec3, b: Vec3) => hasLineOfSight(s, a, b),
          turn: (yaw: number, pitch: number) => turnBy(s, yaw, pitch),
          setInput: (next: Partial<StepInput>) => Object.assign(input, next),
          interact: () => interact(s),
          floor: (p: Vec3) => floorAt(s, p),
          beam: () => sweepBeam(s),
          tick: (n: number) => ticks(s, n, input),
        };
        const result = driveProofreader3D({ api, maxIterations: 7000 });
        expect(result, result.error ? JSON.stringify(result) : undefined).toMatchObject({
          status: 'won',
          retries: 0,
        });
      }, 30000);
});

function room(): ProofLevel {
  const level = createLevel(1);
  return {
    ...level,
    solids: [{ id: 'floor', kind: 'box', position: v3(0, -0.15, 0), size: v3(50, 0.3, 50), surface: 'floor', walkable: true }],
    encounters: [],
    objectives: [{ id: 1, position: v3(15, 0, -18), label: 'Test relay', kind: 'relay' }],
    checkpoints: [],
    terminals: [],
    crates: [],
    movers: [],
    shortcuts: [],
    sweep: undefined,
    hazards: [],
    decor: [],
    spawn: v3(0, 0.02, 10),
  };
}
function playing(level = room(), practice = false) {
  const s = createGame(42, { mode: practice ? 'practice' : 'campaign' }, level);
  start(s);
  return s;
}
function ticks(s: GameState, n: number, input = IDLE_INPUT) {
  for (let i = 0; i < n; i++) step(s, 1 / 120, input);
}
/** A floor above the room, eight metres square. */
const slab = (top: number): Solid => ({ id: 'slab', kind: 'box', position: v3(0, top - 0.15, 0), size: v3(8, 0.3, 8), surface: 'deck', walkable: true });
function enemy(position = v3(0, 0, 0), kind: Enemy['kind'] = 'scout'): Enemy {
  return {
    id: 100,
    kind,
    position,
    previous: { ...position },
    velocity: v3(),
    hp: 108,
    maxHp: 108,
    alive: true,
    yaw: Math.PI,
    attackIn: 100,
    windup: 0,
    attacking: false,
    aim: null,
    charge: null,
    chargeFor: 0,
    stunFor: 0,
    side: 1,
    beat: 0,
    hurtFor: 0,
    path: [],
    pathIn: 100,
    phase: 0,
  };
}
function aim(s: GameState, target: Enemy) {
  const d = unit(subtract(enemyCenter(target), eye(s)));
  s.player.yaw = Math.atan2(d.x, -d.z);
  s.player.pitch = Math.asin(d.y);
}

describe('the world under the rules', () => {
  it('merges every solid of a building into one visible mesh', () => {
    const pieces = createLevel(5)
      .solids
      .map(solidGeometry)
      .map((g) => (g.index ? g.toNonIndexed() : g));
    const merged = mergeGeometries(pieces);
    expect(merged).not.toBeNull();
    pieces.forEach((g) => g.dispose());
    merged?.dispose();
  });
  it('never places navigation nodes fully inside a thick solid', () => {
    const level = room();
    level.solids.push({
      id: 'thick-wall',
      kind: 'box',
      position: v3(0, 1.5, 0),
      size: v3(3, 3, 3),
      surface: 'wall',
    });
    const nodes = compileWorld(level).nodes;
    expect(nodes.some((n) => n.x === 0 && n.z === 0 && n.y < 1)).toBe(false);
  });
  it('supports walking under a bridge and standing on its upper surface', () => {
    const level = room();
    level.solids.push(slab(3.6));
    const world = compileWorld(level);
    const below = resolveBody(world, v3(0, -0.02, 0), v3(0, -1, 0));
    const above = resolveBody(world, v3(0, 3.59, 0), v3(0, -1, 0));
    expect(below.position.y).toBeCloseTo(0, 3);
    expect(below.grounded).toBe(true);
    expect(above.position.y).toBeCloseTo(3.6, 3);
    expect(above.grounded).toBe(true);
    expect(visible(world, v3(0, 1, 0), v3(0, 5, 0))).toBe(false);
    expect(rayDistance(world, v3(0, 1, 0), v3(0, 1, 0), 10)).toBeCloseTo(2.3, 2);
  });
});

describe('3D movement, timing and input', () => {
  it('stops at a console or an ammunition rack instead of walking into it', () => {
    for (let stage = 1; stage <= 6; stage++) {
      const level = createLevel(stage);
      for (const at of [...level.objectives.map((o) => o.position), ...level.terminals]) {
        const s = createGame(3, { stage, mode: 'practice' });
        start(s);
        for (const yaw of [0, 1.7, 3.6, 5]) {
          s.player.position = { x: at.x + Math.sin(yaw) * 1.6, y: at.y + 0.02, z: at.z + Math.cos(yaw) * 1.6 };
          if (!floorAt(s, s.player.position) || !hasLineOfSight(s, eye(s), add(at, v3(0, 1.1, 0)))) continue;
          s.player.previous = { ...s.player.position };
          s.player.velocity = v3();
          s.player.yaw = yaw;
          for (let i = 0; i < 90; i++) {
            step(s, 1 / 60, { ...IDLE_INPUT, forward: 1 });
            if (Math.abs(s.player.position.y - at.y) < 0.6) expect(Math.hypot(s.player.position.x - at.x, s.player.position.z - at.z)).toBeGreaterThan(0.8);
          }
        }
      }
    }
  });
  it('is deterministic and serializable, including snapshots', () => {
    const level = room(),
      a = playing(level),
      b = playing(level);
    ticks(a, 240, { ...IDLE_INPUT, forward: 1, strafe: 0.5, turn: 0.2, fire: true });
    ticks(b, 240, { ...IDLE_INPUT, forward: 1, strafe: 0.5, turn: 0.2, fire: true });
    expect(a).toEqual(b);
    expect(JSON.parse(JSON.stringify(a)).player.position).toEqual(a.player.position);
  });
  it('normalizes diagonal movement and accelerates/decelerates smoothly', () => {
    const a = playing(),
      b = playing();
    ticks(a, 120, { ...IDLE_INPUT, forward: 1 });
    ticks(b, 120, { ...IDLE_INPUT, forward: 1, strafe: 1 });
    expect(Math.hypot(b.player.position.x, b.player.position.z - 10)).toBeCloseTo(
      Math.hypot(a.player.position.x, a.player.position.z - 10),
      2
    );
    const old = Math.abs(a.player.velocity.z);
    step(a, 1 / 120, IDLE_INPUT);
    expect(Math.abs(a.player.velocity.z)).toBeLessThan(old);
    expect(Math.abs(a.player.velocity.z)).toBeGreaterThan(0);
  });
  it('jumps once per press, lands, and does not automatically bunny-hop', () => {
    const s = playing();
    ticks(s, 30);
    const heights = [];
    for (let i = 0; i < 180; i++) {
      step(s, 1 / 120, { ...IDLE_INPUT, jump: true });
      heights.push(s.player.position.y);
    }
    expect(Math.max(...heights)).toBeGreaterThan(0.9);
    expect(Math.max(...heights)).toBeLessThan(1.3);
    expect(s.player.grounded).toBe(true);
    expect(heights.slice(100).every((y) => y < 0.01)).toBe(true);
  });
  it('looks vertically, clamps pitch, and preserves grounded forward movement', () => {
    const s = playing();
    turnBy(s, 0, 100);
    expect(s.player.pitch).toBe(1.38);
    ticks(s, 120, { ...IDLE_INPUT, forward: 1 });
    expect(s.player.position.z).toBeLessThan(7);
    expect(s.player.position.y).toBeCloseTo(0, 3);
  });
  it('freezes every timer and state while paused or terminal', () => {
    const s = playing();
    ticks(s, 30);
    pause(s);
    const saved = structuredClone(s);
    ticks(s, 60, { ...IDLE_INPUT, fire: true });
    expect(s).toEqual(saved);
    s.status = 'won';
    const ended = structuredClone(s);
    ticks(s, 10);
    expect(s).toEqual(ended);
  });
  it('rejects nonfinite deltas and sanitizes analog inputs', () => {
    const s = playing(),
      old = structuredClone(s);
    step(s, NaN);
    step(s, Infinity);
    step(s, -1);
    expect(s).toEqual(old);
    step(s, 10, { ...IDLE_INPUT, forward: NaN, strafe: Infinity, turn: NaN, look: Infinity });
    expect(s.time).toBeCloseTo(1 / 30);
    expect(Number.isFinite(s.player.position.x)).toBe(true);
  });
  it('walks up every ramp in every building without a jump', () => {
    for (let stage = 1; stage <= 6; stage++) {
      const level = { ...createLevel(stage), encounters: [], hazards: [], sweep: undefined };
      for (const ramp of level.solids.filter((s) => s.kind === 'ramp')) {
        const s = playing(level, true),
          turn = ramp.rotation ?? 0,
          half = ramp.size.z / 2;
        s.player.position = v3(ramp.position.x + Math.sin(turn) * half, ramp.position.y + 0.02, ramp.position.z + Math.cos(turn) * half);
        s.player.previous = { ...s.player.position };
        s.player.yaw = -turn;
        let top = -Infinity;
        for (let i = 0; i < 480 && top < ramp.position.y + ramp.size.y - 0.1; i++) {
          step(s, 1 / 120, { ...IDLE_INPUT, forward: 1 });
          top = s.player.position.y;
        }
        expect(top, `mission ${stage}, ${ramp.id}`).toBeGreaterThan(ramp.position.y + ramp.size.y - 0.15);
      }
    }
  });
});

describe('weapons, cover, supply and enemy tells', () => {
  it('starts with all three weapons and independent ammunition', () => {
    const s = playing();
    expect(Object.keys(s.player.magazines)).toEqual(WEAPON_IDS);
    fire(s);
    expect(s.player.magazines.carbine).toBe(23);
    expect(s.player.magazines.scatter).toBe(6);
    switchWeapon(s, 'scatter');
    expect(s.player.weapon).toBe('scatter');
    expect(fire(s)).toBe(false);
  });
  it('aims in true 3D and cannot damage an enemy through an upper floor', () => {
    const level = room();
    level.solids.push(slab(3.6));
    const s = playing(level),
      e = enemy(v3(0, 3.6, 3));
    s.enemies = [e];
    s.player.position = v3(0, 0, 1);
    aim(s, e);
    fire(s);
    expect(e.hp).toBe(108);
    s.player.position = v3(0, 0, 12);
    s.player.cooldown = 0;
    aim(s, e);
    fire(s);
    expect(e.hp).toBeLessThan(108);
  });
  it('counts an entire scatter volley once for accuracy', () => {
    const s = playing();
    const e = enemy(v3(0, 0, 7));
    s.enemies = [e];
    aim(s, e);
    switchWeapon(s, 'scatter');
    s.player.cooldown = 0;
    fire(s);
    expect(s.shots).toBe(1);
    expect(s.hits).toBe(1);
    expect(e.hp).toBeLessThan(70);
  });
  it('reloads only the selected magazine and conserves reserve ammunition', () => {
    const s = playing();
    s.player.magazines.carbine = 4;
    s.player.reserves.carbine = 5;
    expect(reload(s)).toBe(true);
    ticks(s, 160);
    expect(s.player.magazines.carbine).toBe(9);
    expect(s.player.reserves.carbine).toBe(0);
    expect(s.player.magazines.scatter).toBe(6);
  });
  it('makes practice invulnerable with unlimited shots', () => {
    const s = playing(room(), true);
    for (const id of WEAPON_IDS) {
      switchWeapon(s, id);
      s.player.cooldown = 0;
      for (let i = 0; i < 40; i++) {
        fire(s);
        s.player.cooldown = 0;
      }
      expect(s.player.magazines[id]).toBe(WEAPONS[id].capacity);
    }
    s.projectiles = [
      {
        id: 1,
        position: add(s.player.position, v3(0, 0.9, -0.5)),
        previous: v3(),
        velocity: v3(0, 0, 60),
        life: 1,
        hostile: true,
        damage: 100,
        radius: 0.16,
        shot: 0,
      },
    ];
    ticks(s, 2);
    expect(s.player.health).toBe(100);
  });
  it('prevents fast hostile projectiles from tunneling through a wall', () => {
    const level = room();
    level.solids.push({
      id: 'wall',
      kind: 'box',
      position: v3(0, 2, 5),
      size: v3(20, 4, 0.4),
      surface: 'wall',
    });
    const s = playing(level);
    s.projectiles = [
      {
        id: 1,
        position: v3(0, 0.9, 0),
        previous: v3(),
        velocity: v3(0, 0, 1000),
        life: 1,
        hostile: true,
        damage: 100,
        radius: 0.16,
        shot: 0,
      },
    ];
    step(s, 1 / 30);
    expect(s.player.health).toBe(100);
    expect(s.projectiles).toHaveLength(0);
  });
  it('does not let an explosion damage targets on the other side of cover', () => {
    const level = room();
    level.solids.push({
      id: 'wall',
      kind: 'box',
      position: v3(0, 2, 5),
      size: v3(20, 4, 0.4),
      surface: 'wall',
    });
    const s = playing(level),
      e = enemy(v3(0, 0, 4));
    s.enemies = [e];
    switchWeapon(s, 'pulse');
    s.player.cooldown = 0;
    aim(s, e);
    fire(s);
    ticks(s, 60);
    expect(e.hp).toBe(108);
  });
  it('requires a shield relay for each guardian phase', () => {
    const s = playing(),
      boss = enemy(v3(0, 0, 5), 'guardian');
    s.enemies = [boss];
    aim(s, boss);
    fire(s);
    expect(boss.hp).toBe(108);
    s.mission.objectives = [1];
    s.player.cooldown = 0;
    boss.hp = 1;
    fire(s);
    expect(boss.phase).toBe(1);
    expect(boss.hp).toBe(108);
    s.player.cooldown = 0;
    fire(s);
    expect(boss.hp).toBe(108);
  });
  it('makes repeated terminal refills score-free', () => {
    const level = room();
    level.terminals = [v3(0, 0, 10)];
    const s = playing(level);
    s.player.reserves.carbine = 0;
    expect(interact(s)).toBe(true);
    expect(s.player.reserves.carbine).toBe(120);
    expect(s.score).toBe(0);
    interact(s);
    expect(s.score).toBe(0);
  });
});

describe('checkpoint and progress rules', () => {
  it('restores an independent world snapshot, preserves time, and marks retries unranked', () => {
    const s = playing();
    ticks(s, 60);
    s.player.health = 0;
    s.status = 'over';
    s.score = 999;
    expect(retryCheckpoint(s)).toBe(true);
    expect(s.score).toBe(0);
    expect(s.player.health).toBe(100);
    expect(s.runTime).toBeCloseTo(0.5);
    expect(s.retries).toBe(1);
    expect(s.status).toBe('paused');
    s.player.health = 5;
    expect(s.checkpoint?.data.player.health).toBe(100);
    s.status = 'won';
    const result = proofResult(s);
    expect(result.recordEligible).toBe(false);
    expect(result.medals).toEqual([false, false, false]);
    const progress = recordResult(emptyProgress(4), s.run, result);
    expect(progress.unlocked).toBe(2);
    expect(progress.records).toEqual({});
  });
  it('does not retry a checkpoint from endless, or from a live run', () => {
    const s = playing();
    expect(retryCheckpoint(s)).toBe(false);
    s.status = 'over';
    s.run.mode = 'classic';
    expect(retryCheckpoint(s)).toBe(false);
  });
  it('gives the third medal for losing less than half a health bar', () => {
    const s = playing();
    s.status = 'won';
    s.damageTaken = 49;
    expect(proofResult(s).medals).toEqual([true, false, true]);
    s.damageTaken = 50;
    expect(proofResult(s).medals).toEqual([true, false, false]);
  });
  it('keeps the other arcade games on their own versions', () => {
    expect(rulesVersion('snake')).toBe(2);
    expect(rulesVersion('jetpack')).toBe(2);
    expect(rulesVersion('proofreader')).toBe(4);
    const old = JSON.stringify(emptyProgress(3));
    expect(decodeProgress(old, 4)).toEqual(emptyProgress(4));
    expect(challengeUrl('/games/proofreader/', playing().run, 4)).toContain('rules=4');
  });
  it('warns before hazards become harmful and provides a navigation target', () => {
    const s = playing(createLevel(3));
    const h = s.level.hazards[0];
    s.time = h.period - h.offset - 1.5;
    expect(hazardPhase(s, 0)).toBe('warning');
    s.time = h.period - h.offset - 0.4;
    expect(hazardPhase(s, 0)).toBe('active');
    expect(objectiveTarget(s).label.length).toBeGreaterThan(5);
  });
});
