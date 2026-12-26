import { describe, expect, it } from 'vitest';
import { CAMPAIGNS, type RunOptions } from './arcade';
import {
  TUNING, bites, castRay, createGame, exposed, fire, firePulse, hasLineOfSight, objective, pause, proofResult, setAimAssist,
  solid, start, step, turnBy, walkable, type Enemy, type GameState, type StepInput,
} from './proofreaderClassic';
import { CRACKED, FLOOR, GAP, GATE } from './proofreaderClassicMaps';

const DT = 1 / 120;
const idle: StepInput = { forward: 0, strafe: 0, turn: 0, fire: false, pulse: false };
const options = (stage: number, more: Partial<RunOptions> = {}): RunOptions =>
  ({ mode: 'campaign', stage, difficulty: 'standard', seed: CAMPAIGNS['proofreader-classic'][stage - 1].seed, ...more });
const mission = (stage: number, more: Partial<RunOptions> = {}) => { const game = createGame(1, options(stage, more)); start(game); return game; };
const run = (game: GameState, seconds: number, input: Partial<StepInput> = {}, each?: () => void) => {
  for (let i = 0; i < Math.round(seconds / DT); i++) { step(game, DT, { ...idle, ...input }); each?.(); }
};
/** An open hall with walls round it, the player at the left looking right, and whoever is asked for. */
function hall(kinds: { kind: Enemy['kind']; x: number; y?: number }[] = [], more: Partial<RunOptions> = {}, width = 20, height = 9) {
  const game = mission(1, more);
  game.map = Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => (x && y && x < width - 1 && y < height - 1 ? FLOOR : 1)));
  Object.assign(game, { cols: width, rows: height, enemies: [], supplies: [], consoles: [], gates: [], shells: [], exit: null, navigation: undefined });
  Object.assign(game.player, { x: 2.5, y: 4.5, angle: 0 });
  for (const { kind, x, y = 4.5 } of kinds) game.enemies.push(newEnemy(game, kind, x, y));
  return game;
}
function newEnemy(game: GameState, kind: Enemy['kind'], x: number, y: number): Enemy {
  const other = createGame(1, options(6));
  const enemy = { ...other.enemies[0], id: game.nextId++, kind, x, y, home: { x, y }, hp: TUNING.hp[kind], mode: 'hunt' as const, t: 0, ready: 0, small: false, heading: Math.PI };
  return enemy;
}

describe('the view and the walls', () => {
  it('casts a ray to the exact face of a wall', () => {
    const game = hall();
    expect(castRay(game.map, 2.5, 4.5, 0).distance).toBeCloseTo(16.5, 9);
    expect(castRay(game.map, 2.5, 4.5, Math.PI).distance).toBeCloseTo(1.5, 9);
    const up = castRay(game.map, 2.5, 4.5, -Math.PI / 2);
    expect([up.distance, up.side]).toEqual([3.5, 1]);
  });
  it('sees and shoots across a gap that nobody can walk over', () => {
    expect([walkable(GAP), solid(GAP)]).toEqual([false, false]);
    expect([walkable(FLOOR), solid(FLOOR)]).toEqual([true, false]);
    for (const cell of [1, 2, 3, 4, CRACKED, GATE]) expect([walkable(cell), solid(cell)]).toEqual([false, true]);
    const game = hall([{ kind: 'substitution', x: 8.5 }]);
    game.map[4][5] = GAP;
    expect(hasLineOfSight(game.map, 2.5, 4.5, 8.5, 4.5)).toBe(true);
    run(game, 3, { forward: 1 });
    expect(game.player.x).toBeLessThan(5);
  });
  it('stops at a wall and slides along it', () => {
    const game = hall();
    game.player.angle = -Math.PI / 4;
    run(game, 3, { forward: 1 });
    expect(game.player.y).toBeCloseTo(1 + TUNING.playerRadius, 1);
    expect(game.player.x).toBeGreaterThan(6);
  });
  it('walks at the same speed diagonally as straight on', () => {
    const straight = hall(), slanted = hall();
    run(straight, 1, { forward: 1 });
    run(slanted, 1, { forward: 1, strafe: 1 });
    expect(Math.hypot(slanted.player.x - 2.5, slanted.player.y - 4.5)).toBeLessThanOrEqual(straight.player.x - 2.5 + 1e-9);
  });
});

describe('the tool', () => {
  it('hits what is in the cross, spends one charge, and rests a moment', () => {
    const game = hall([{ kind: 'substitution', x: 7.5 }]);
    expect(fire(game)).toMatchObject({ fired: true, killed: true });
    expect([game.player.ammo, game.shots, game.hits]).toEqual([TUNING.startAmmo - 1, 1, 1]);
    expect(fire(game).fired).toBe(false);
  });
  it('misses what is beside the cross, behind a wall, or behind something nearer', () => {
    const beside = hall([{ kind: 'substitution', x: 7.5, y: 6.5 }]);
    expect(fire(beside)).toMatchObject({ fired: true, hitId: null });
    const behind = hall([{ kind: 'substitution', x: 7.5 }]);
    behind.map[4][5] = 1;
    expect(fire(behind).hitId).toBeNull();
    const two = hall([{ kind: 'substitution', x: 9.5 }, { kind: 'substitution', x: 6.5 }]);
    expect(fire(two).hitId).toBe(two.enemies[1].id);
  });
  it('is kinder with aim help on', () => {
    const game = hall([{ kind: 'substitution', x: 9.5 }]);
    turnBy(game, 0.17);
    expect(fire(game).hitId).toBeNull();
    game.cooldown = 0;
    setAimAssist(game, true);
    expect(fire(game).hitId).not.toBeNull();
  });
  it('sends a pulse through a whole line for three charges, but not through a wall', () => {
    const game = hall([{ kind: 'substitution', x: 5.5 }, { kind: 'substitution', x: 7.5 }, { kind: 'substitution', x: 11.5 }]);
    game.map[4][9] = 1;
    expect(firePulse(game)).toBe(true);
    expect([game.player.ammo, game.kills, game.shots, game.hits]).toEqual([TUNING.startAmmo - 3, 2, 1, 1]);
    expect(firePulse(game)).toBe(false);
  });
  it('says so when it is empty', () => {
    const game = hall();
    game.player.ammo = 0;
    expect(fire(game).fired).toBe(false);
    expect(game.events).toContain('empty');
  });
  it('gives back every supply after a while, so nobody runs dry for good', () => {
    const game = hall();
    game.supplies = [{ id: 1, kind: 'charge', x: 2.5, y: 4.5, base: 'A', back: 0 }];
    game.player.ammo = 0;
    run(game, 0.1);
    expect(game.player.ammo).toBe(TUNING.chargesPerSupply);
    game.player.x = 9.5;
    run(game, TUNING.supplyBack + 0.2);
    game.player.x = 2.5;
    run(game, 0.1);
    expect(game.player.ammo).toBe(TUNING.chargesPerSupply * 2);
  });
  it('leaves a supply where it is when there is no use for it', () => {
    const game = hall();
    game.supplies = [{ id: 1, kind: 'health', x: 2.5, y: 4.5, base: 'C', back: 0 }];
    run(game, 0.1);
    expect(game.supplies[0].back).toBe(0);
  });
});

describe('a substitution comes straight at you: shoot it first', () => {
  it('sleeps until it sees you or hears a shot', () => {
    const asleep = (game: GameState) => game.enemies.every((enemy) => enemy.mode === 'asleep');
    const game = mission(1);
    expect(asleep(game)).toBe(true);
    run(game, 0.5);
    const far = game.enemies.filter((enemy) => enemy.y < 6);
    expect(far.every((enemy) => enemy.mode === 'asleep')).toBe(true);
    const loud = hall([{ kind: 'substitution', x: 8.5, y: 6.5 }]);
    loud.enemies[0].mode = 'asleep';
    for (let x = 4; x < 19; x++) loud.map[5][x] = 1;
    step(loud, DT, idle);
    expect(loud.enemies[0].mode).toBe('asleep');
    fire(loud);
    step(loud, DT, idle);
    expect(loud.enemies[0].mode).not.toBe('asleep');
  });
  it('arrives, opens its jaws for a moment, and only then bites', () => {
    const game = hall([{ kind: 'substitution', x: 6.5 }]);
    let warned = 0;
    run(game, 5, {}, () => { if (game.enemies[0].mode === 'windup' && game.player.health === 100) warned += DT; });
    expect(warned).toBeGreaterThan(0.3);
    expect(game.player.health).toBeLessThan(100);
  });
  it('misses when you step back in time', () => {
    const game = hall([{ kind: 'substitution', x: 4.2 }]);
    game.player.x = 9.5;
    game.enemies[0].x = 8.4;
    for (let i = 0; i < 60 && game.enemies[0].mode !== 'windup'; i++) step(game, DT, idle);
    expect(game.enemies[0].mode).toBe('windup');
    run(game, 0.45, { forward: 1 });
    expect(game.player.health).toBe(100);
  });
  it('does not catch on the corner of an opening', () => {
    for (const kind of ['substitution', 'insertion', 'repeat'] as const) for (const y of [4.24, 4.76]) {
      const game = hall([{ kind, x: 9.35, y }]);
      for (let row = 1; row < 8; row++) if (row !== 4) game.map[row][8] = 1;
      game.enemies[0].ready = 99;
      game.player.y = y;
      run(game, 3);
      expect(game.enemies[0].x, `${kind} from ${y}`).toBeLessThan(8);
    }
  });
  it('goes round a wall to reach you', () => {
    const game = hall([{ kind: 'substitution', x: 10.5 }]);
    for (let y = 1; y < 7; y++) game.map[y][6] = 1;
    run(game, 9);
    expect(game.player.health).toBeLessThan(100);
  });
});

describe('an insertion charges: step aside and let it hit the wall', () => {
  it('shows its lane first, keeps to it, and is stunned by the wall', () => {
    const game = hall([{ kind: 'insertion', x: 8.5 }]);
    const [enemy] = game.enemies;
    enemy.ready = 0;
    for (let i = 0; i < 240 && enemy.mode !== 'windup'; i++) step(game, DT, idle);
    expect(enemy.mode).toBe('windup');
    run(game, TUNING.windup.insertion - 0.1);
    expect(enemy.mode).toBe('windup');
    game.player.y = 6.9;
    let stunned = false;
    run(game, 2, {}, () => { if (enemy.mode === 'stunned') stunned = true; });
    expect(stunned).toBe(true);
    expect(game.player.health).toBe(100);
  });
  it('knocks you hard when you stay in the lane', () => {
    const game = hall([{ kind: 'insertion', x: 7.5 }]);
    run(game, 3);
    expect(game.player.health).toBeLessThanOrEqual(100 - TUNING.damage.insertion);
  });
  it('takes one shot when stunned and three when not', () => {
    const shots = (mode: Enemy['mode']) => {
      const game = hall([{ kind: 'insertion', x: 5.5 }]);
      let count = 0;
      while (game.enemies[0].hp > 0 && count < 9) { game.enemies[0].mode = mode; game.cooldown = 0; fire(game); count++; }
      return count;
    };
    expect([shots('stunned'), shots('hunt')]).toEqual([1, 3]);
  });
  it('breaks a cracked wall, all of it, and nothing else does', () => {
    const game = hall([{ kind: 'insertion', x: 9.5 }]);
    game.map[4][1] = game.map[5][1] = CRACKED;
    game.map[1][1] = 1;
    fire(game);
    firePulse(game);
    expect(game.map[4][1]).toBe(CRACKED);
    game.enemies = [newEnemy(game, 'insertion', 9.5, 4.5)];
    for (let i = 0; i < 400 && game.enemies[0].mode !== 'act'; i++) step(game, DT, idle);
    game.player.y = 6.9;
    run(game, 2);
    expect([game.map[4][1], game.map[5][1]]).toEqual([FLOOR, FLOOR]);
  });
  it('does not set off down a lane it does not fit through', () => {
    const game = hall([{ kind: 'insertion', x: 9.3, y: 4.1 }]);
    for (let y = 1; y < 8; y++) if (y !== 4 && y !== 5) game.map[y][8] = 1;
    game.player.y = 5.4;
    const [enemy] = game.enemies;
    for (let i = 0; i < 600 && enemy.mode !== 'act'; i++) step(game, DT, idle);
    run(game, 0.3);
    expect(enemy.x).toBeLessThan(8);
  });
  it('comes back even when you wait close to its place, and gives you a moment', () => {
    const game = mission(2);
    const first = game.enemies.find((enemy) => enemy.kind === 'insertion' && enemy.x < 10 && enemy.y < 8)!;
    Object.assign(game.player, { x: first.home.x, y: first.home.y - 2.5 });
    first.hp = 0;
    run(game, TUNING.comesBack + 0.1);
    const back = game.enemies.find((enemy) => enemy.home.x === first.home.x && enemy.home.y === first.home.y)!;
    expect(back.mode).toBe('rest');
  });
  it('sends another one while a cracked wall still stands in the way', () => {
    const game = mission(2);
    const first = game.enemies.find((enemy) => enemy.kind === 'insertion' && enemy.x < 10 && enemy.y < 8)!;
    first.hp = 0;
    run(game, TUNING.comesBack + 0.2);
    expect(game.enemies.some((enemy) => enemy.kind === 'insertion' && enemy.home.x === first.home.x && enemy.home.y === first.home.y)).toBe(true);
  });
});

describe('a deletion hides behind its shutter: wait for it to open, or go up to it', () => {
  it('cannot be hurt while it is shut, by a shot or a pulse', () => {
    const game = hall([{ kind: 'deletion', x: 9.5 }]);
    game.enemies[0].mode = 'hunt';
    expect(exposed(game.enemies[0])).toBe(false);
    expect(fire(game)).toMatchObject({ fired: true, hitId: null });
    expect(game.events).toContain('block');
    expect(game.hits).toBe(0);
    firePulse(game);
    expect(game.enemies[0].hp).toBe(TUNING.hp.deletion);
  });
  it('opens before it fires, and stays open a moment after', () => {
    const game = hall([{ kind: 'deletion', x: 9.5 }]);
    const [enemy] = game.enemies;
    let open = 0, shells = 0;
    run(game, 4, {}, () => { if (exposed(enemy)) open += DT; shells = Math.max(shells, game.shells.length); });
    expect(open).toBeGreaterThan(1);
    expect(shells).toBeGreaterThan(0);
  });
  it('fires a shell that a wall stops and a sidestep avoids', () => {
    const still = hall([{ kind: 'deletion', x: 9.5 }]);
    run(still, 5);
    expect(still.player.health).toBeLessThan(100);
    const behind = hall([{ kind: 'deletion', x: 9.5 }]);
    for (let y = 1; y < 8; y++) behind.map[y][5] = 1;
    run(behind, 5);
    expect(behind.player.health).toBe(100);
    const aside = hall([]);
    aside.shells = [{ id: 1, x: 9.5, y: 4.5, vx: -TUNING.shellSpeed, vy: 0, life: 6 }];
    run(aside, 2, { strafe: 1 });
    expect(aside.player.health).toBe(100);
  });
  it('opens in a panic when you stand next to it', () => {
    const game = hall([{ kind: 'deletion', x: 4 }]);
    run(game, 0.1);
    expect(exposed(game.enemies[0])).toBe(true);
  });
});

describe('a repeat falls into two when you shoot it: use a pulse', () => {
  it('becomes two small quick ones after a shot, and nothing after a pulse', () => {
    const shot = hall([{ kind: 'repeat', x: 7.5 }]);
    fire(shot);
    step(shot, DT, idle);
    expect(shot.enemies.map((enemy) => [enemy.kind, enemy.small])).toEqual([['repeat', true], ['repeat', true]]);
    const pulse = hall([{ kind: 'repeat', x: 7.5 }]);
    firePulse(pulse);
    step(pulse, DT, idle);
    expect(pulse.enemies).toHaveLength(0);
  });
  it('stops at two: a small one goes with one shot', () => {
    const game = hall([{ kind: 'repeat', x: 7.5 }]);
    Object.assign(game.enemies[0], { small: true, hp: 1 });
    expect(fire(game).killed).toBe(true);
    step(game, DT, idle);
    expect(game.enemies).toHaveLength(0);
  });
  it('never puts a half inside a wall', () => {
    const game = hall([{ kind: 'repeat', x: 7.5, y: 1.4 }]);
    game.map[2][7] = 1;
    game.player.y = 1.4;
    fire(game);
    step(game, DT, idle);
    for (const half of game.enemies) expect(walkable(game.map[Math.floor(half.y)][Math.floor(half.x)])).toBe(true);
  });
});

describe('the guardian asks for all three answers', () => {
  const core = () => { const game = mission(6); const guardian = game.enemies.find((enemy) => enemy.kind === 'guardian')!; return { game, guardian }; };
  it('is shut most of the time, and opens in every phase', () => {
    for (const hp of [TUNING.hp.guardian, TUNING.hp.guardian * 0.6, TUNING.hp.guardian * 0.3]) {
      const { game, guardian } = core();
      guardian.hp = Math.round(hp);
      let open = 0;
      run(game, 14, {}, () => { game.player.health = 100; if (exposed(guardian)) open += DT; });
      expect(open, `at ${guardian.hp}`).toBeGreaterThan(1.5);
      expect(open, `at ${guardian.hp}`).toBeLessThan(11);
    }
  });
  it('calls no more than four small helpers', () => {
    const { game, guardian } = core();
    guardian.hp = 3;
    let most = 0;
    run(game, 25, {}, () => { game.player.health = 100; most = Math.max(most, game.enemies.length); });
    expect(most).toBeGreaterThan(1);
    expect(most).toBeLessThanOrEqual(5);
  });
  it('has to fall before the way out opens', () => {
    const { game, guardian } = core();
    run(game, 0.1);
    expect(game.exitOpen).toBe(false);
    guardian.hp = 0;
    run(game, 0.1);
    expect(game.exitOpen).toBe(true);
  });
});

describe('consoles, gates and bridges', () => {
  const visit = (game: GameState, i: number) => { Object.assign(game.player, { x: game.consoles[i].x, y: game.consoles[i].y }); run(game, 1); };
  const at2 = (game: GameState, x: number, y: number) => { Object.assign(game.player, { x, y }); run(game, 1); };
  const count = (game: GameState, test: (cell: number) => boolean) => game.map.flat().filter(test).length;
  it('opens the way out only when every console is on', () => {
    const game = mission(1);
    game.enemies = [];
    visit(game, 0);
    expect([game.exitOpen, count(game, (cell) => cell >= GATE)]).toEqual([false, 1]);
    visit(game, 1);
    expect([game.exitOpen, count(game, (cell) => cell >= GATE)]).toEqual([true, 0]);
    Object.assign(game.player, { x: game.exit!.x, y: game.exit!.y });
    step(game, DT, idle);
    expect(game.status).toBe('won');
  });
  it('lays a bridge over a gap', () => {
    const game = mission(3);
    game.enemies = [];
    const gaps = count(game, (cell) => cell === GAP || cell >= 20);
    visit(game, 0);
    expect(gaps - count(game, (cell) => cell === GAP || cell >= 20)).toBe(7);
  });
  it('opens a packet door only when you come to it with the base that pairs', () => {
    const game = mission(4);
    game.enemies = [];
    const door = () => game.map[4][6];
    const at = (x: number, y: number) => { Object.assign(game.player, { x, y }); run(game, 1); };
    at(8.5, 4.5 - 1);
    expect(door()).toBeGreaterThanOrEqual(GATE);
    visit(game, 0);
    expect(door()).toBeGreaterThanOrEqual(GATE);
    at(7.5, 4.5);
    expect(door()).toBe(FLOOR);
  });
  it('does not call the way out open while its door is still shut', () => {
    const game = mission(4);
    game.enemies = [];
    for (const i of [0, 1, 2]) visit(game, i);
    expect(game.consoles.every((one) => one.on)).toBe(true);
    expect(game.exitOpen).toBe(false);
    expect(objective(game).text).toContain('door marked');
    for (const gate of game.gates) at2(game, gate.x + 0.5 + (gate.x < 10 ? 1 : -1), gate.y + 0.5);
    expect(game.exitOpen).toBe(true);
  });
  it('turns a light on for each console in the dark', () => {
    const game = mission(5);
    game.enemies = [];
    const before = game.light;
    visit(game, 0);
    const one = game.light;
    visit(game, 1);
    visit(game, 2);
    expect(before).toBeLessThan(0.3);
    expect(one).toBeGreaterThan(before);
    expect(game.light).toBe(1);
  });
  it('points at the cracked wall you can reach while you wait for an insertion', () => {
    const game = mission(2), { text, at } = objective(game);
    expect(text).toContain('cracked wall');
    expect(game.map[Math.floor(at!.y)][Math.floor(at!.x)]).toBe(CRACKED);
    const reach = new Set([`${Math.floor(game.player.x)},${Math.floor(game.player.y)}`]);
    for (const square of reach) {
      const [x, y] = square.split(',').map(Number);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (walkable(game.map[y + dy][x + dx])) reach.add(`${x + dx},${y + dy}`);
    }
    expect([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => reach.has(`${Math.floor(at!.x) + dx},${Math.floor(at!.y) + dy}`))).toBe(true);
  });

  it('says what to do next', () => {
    const game = mission(1);
    expect(objective(game)).toMatchObject({ text: expect.stringContaining('0 of 2'), at: expect.anything() });
    game.enemies = [];
    visit(game, 0);
    visit(game, 1);
    expect(objective(game)).toMatchObject({ text: expect.stringMatching(/way out/i), at: game.exit });
  });
});

describe('a run', () => {
  it('ends at zero health, and nothing moves afterwards', () => {
    const game = hall([{ kind: 'substitution', x: 4.5 }]);
    game.player.health = 1;
    run(game, 4);
    expect([game.status, game.player.health]).toEqual(['over', 0]);
    const kept = structuredClone(game);
    run(game, 0.5, { forward: 1 });
    expect(game).toEqual(kept);
  });
  it('stands still while paused', () => {
    const game = mission(1);
    pause(game);
    const kept = structuredClone(game);
    run(game, 0.5, { forward: 1 });
    expect(game).toEqual(kept);
  });
  it('hurts nobody in practice, and never runs out', () => {
    const game = hall([{ kind: 'substitution', x: 4.5 }], { mode: 'practice' });
    run(game, 4);
    for (let i = 0; i < 40; i++) { game.pulseCooldown = 0; firePulse(game); }
    expect([game.player.health, game.player.ammo]).toEqual([100, TUNING.maxAmmo]);
  });
  it('hits harder and warns for less time on Expert', () => {
    const standard = hall(), expert = hall([], { difficulty: 'expert' });
    for (const game of [standard, expert]) game.shells = [{ id: 1, x: 3.5, y: 4.5, vx: -4, vy: 0, life: 3 }];
    run(standard, 1); run(expert, 1);
    expect(100 - expert.player.health).toBeGreaterThan(100 - standard.player.health);
  });
  it('gives three medals: out, seven shots in ten, and less than 50 health lost', () => {
    const game = mission(1);
    Object.assign(game, { status: 'won', shots: 10, hits: 7, damageTaken: 49 });
    expect(proofResult(game).medals).toEqual([true, true, true]);
    Object.assign(game, { hits: 6, damageTaken: 50 });
    expect(proofResult(game).medals).toEqual([true, false, false]);
    Object.assign(game, { status: 'over', hits: 10, damageTaken: 0 });
    expect(proofResult(game).medals).toEqual([false, false, false]);
  });
  it('is the same run for the same number, and another for another', () => {
    const play = (seed: number) => {
      const game = createGame(seed, { mode: 'classic', stage: 1, difficulty: 'standard', seed });
      start(game);
      run(game, 6, { forward: 1, turn: 0.2, fire: true });
      return game;
    };
    expect(play(7)).toEqual(play(7));
    expect(play(7).enemies.map((enemy) => enemy.home)).not.toEqual(play(8).enemies.map((enemy) => enemy.home));
  });
});

describe('an endless run', () => {
  const endless = (seed = 5) => { const game = createGame(seed, { mode: 'classic', stage: 1, difficulty: 'standard', seed }); start(game); return game; };
  it('sends bigger waves with more kinds, far from the player', () => {
    const game = endless();
    const waves: { size: number; kinds: Set<string> }[] = [];
    for (let wave = 0; wave < 8; wave++) {
      run(game, TUNING.betweenWaves + 0.1);
      expect(game.wave).toBe(wave + 1);
      for (const enemy of game.enemies) {
        expect(Math.hypot(enemy.x - game.player.x, enemy.y - game.player.y)).toBeGreaterThan(5);
        expect(walkable(game.map[Math.floor(enemy.y)][Math.floor(enemy.x)])).toBe(true);
      }
      waves.push({ size: game.enemies.length, kinds: new Set(game.enemies.map((enemy) => enemy.kind)) });
      game.enemies = [];
      game.player.health = 100;
    }
    expect(waves[7].size).toBeGreaterThan(waves[0].size);
    expect(waves[7].size).toBeLessThanOrEqual(12);
    expect(waves.map((wave) => wave.kinds.size)[0]).toBe(1);
    expect(waves[4].kinds.size).toBe(4);
  });
  it('has no exit and nothing to switch on', () => {
    const game = endless();
    expect([game.exit, game.consoles.length]).toEqual([null, 0]);
  });
});

it('bites from close by only, and never through a corner', () => {
  const game = hall([{ kind: 'substitution', x: 3.4 }]);
  expect(bites(game, game.enemies[0])).toBe(true);
  game.enemies[0].x = 4.5;
  expect(bites(game, game.enemies[0])).toBe(false);
  Object.assign(game.enemies[0], { x: 3.2, y: 5.1 });
  game.player.x = 2.9; game.player.y = 4.9;
  game.map[4][3] = 1; game.map[5][2] = 1;
  expect(bites(game, game.enemies[0])).toBe(false);
});
