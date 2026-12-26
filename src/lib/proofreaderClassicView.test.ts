import { describe, expect, it } from 'vitest';
import { CAMPAIGNS } from './arcade';
import { TUNING, createGame, start, step, type Enemy, type GameState } from './proofreaderClassic';
import { CRACKED, FLOOR, GAP } from './proofreaderClassicMaps';
import { CORAL, GRAPE, HOLE, HOLE_LINE, INNER_LINE, INNER_WALL, LANE, PLUM, WALL, WALL_LINE } from './proofreaderClassicSprites';
import { HEIGHT, WIDTH, createView, wayTo } from './proofreaderClassicView';

const HORIZON = HEIGHT / 2;
const still = { reduced: false, tool: false, radar: false };
const mission = (stage: number) => {
  const game = createGame(1, { mode: 'campaign', stage, difficulty: 'standard', seed: CAMPAIGNS['proofreader-classic'][stage - 1].seed });
  start(game);
  return game;
};
function hall(kinds: { kind: Enemy['kind']; x: number; y?: number; mode?: Enemy['mode'] }[] = []) {
  const game = mission(1), sample = mission(6).enemies[0];
  game.map = Array.from({ length: 9 }, (_, y) => Array.from({ length: 20 }, (_, x) => (x && y && x < 19 && y < 8 ? FLOOR : 1)));
  Object.assign(game, { cols: 20, rows: 9, supplies: [], consoles: [], gates: [], exit: null });
  Object.assign(game.player, { x: 2.5, y: 4.5, angle: 0 });
  game.enemies = kinds.map(({ kind, x, y = 4.5, mode = 'hunt' }, i) => ({ ...sample, id: i + 1, kind, x, y, home: { x, y }, hp: TUNING.hp[kind], mode, struck: 9, heading: Math.PI }));
  return game;
}
const draw = (game: GameState, more = {}) => { const view = createView(); view.draw(game, { ...still, ...more }); return view; };
const count = (view: ReturnType<typeof createView>, ...materials: number[]) => view.material.reduce((sum, m) => sum + Number(materials.includes(m)), 0);
const wallAt = (view: ReturnType<typeof createView>, x: number) => {
  let rows = 0;
  for (let y = 0; y < HEIGHT; y++) rows += Number([WALL, WALL_LINE, INNER_WALL, INNER_LINE].includes(view.material[y * WIDTH + x]));
  return rows;
};

describe('the building', () => {
  it('draws a wall as high as its distance says, level across the screen', () => {
    const game = hall(), project = WIDTH / 2 / Math.tan(TUNING.fov / 2);
    game.player.x = 14;
    const view = draw(game);
    // The far wall is 5 squares away, and flat: the same height everywhere it shows.
    for (const x of [60, 160, 260]) expect(Math.abs(wallAt(view, x) - project / 5)).toBeLessThan(4);
  });
  it('fills every pixel', () => {
    for (let stage = 1; stage <= 6; stage++) expect(count(draw(mission(stage)), 0)).toBe(0);
  });
  it('draws gaps in the floor, and never above the horizon', () => {
    const game = hall();
    for (let y = 1; y < 8; y++) game.map[y][6] = GAP;
    const view = draw(game);
    expect(count(view, HOLE, HOLE_LINE)).toBeGreaterThan(300);
    expect(view.material.slice(0, HORIZON * WIDTH).some((m) => m === HOLE)).toBe(false);
  });
  it('shows a cracked wall as different from a whole one', () => {
    const [whole, cracked] = [hall(), hall()];
    for (let y = 1; y < 8; y++) { whole.map[y][7] = 2; cracked.map[y][7] = CRACKED; }
    const a = draw(whole), b = draw(cracked);
    expect(a.material.reduce((sum, m, i) => sum + Number(m !== b.material[i]), 0)).toBeGreaterThan(400);
  });
  it('lifts a gate, so what is behind it shows from the floor up', () => {
    const behind = (open: number) => {
      const game = hall([{ kind: 'deletion', x: 7.5 }]);
      for (let y = 1; y < 8; y++) game.map[y][5] = 1;
      game.map[4][5] = 10;
      game.gates = [{ x: 5, y: 4, by: 0, bridge: false, open }];
      return count(draw(game), PLUM, GRAPE);
    };
    expect(behind(0)).toBe(0);
    expect(behind(0.5)).toBeGreaterThan(5);
    expect(behind(0.9)).toBeGreaterThan(behind(0.5));
  });
});

describe('who stands where', () => {
  it('shows an enemy, larger when it is nearer', () => {
    const near = count(draw(hall([{ kind: 'insertion', x: 5 }])), CORAL), far = count(draw(hall([{ kind: 'insertion', x: 10 }])), CORAL);
    expect(far).toBeGreaterThan(10);
    expect(near).toBeGreaterThan(far * 3);
  });
  it('hides it behind a wall, not behind a gap', () => {
    const walled = hall([{ kind: 'insertion', x: 8 }]), open = hall([{ kind: 'insertion', x: 8 }]);
    for (let y = 1; y < 8; y++) { walled.map[y][5] = 2; open.map[y][5] = GAP; }
    expect(count(draw(walled), CORAL)).toBe(0);
    expect(count(draw(open), CORAL)).toBeGreaterThan(20);
  });
  it('draws the nearer of two in front', () => {
    const near = { kind: 'deletion' as const, x: 4.5 }, far = { kind: 'insertion' as const, x: 9 };
    const two = draw(hall([near, far]));
    expect(count(two, PLUM)).toBe(count(draw(hall([near])), PLUM));
    expect(count(two, CORAL)).toBeLessThan(count(draw(hall([far])), CORAL) / 3);
  });
  it('keeps its feet on the floor at any distance', () => {
    const project = WIDTH / 2 / Math.tan(TUNING.fov / 2);
    for (const x of [4.5, 6.5, 10.5]) {
      const view = draw(hall([{ kind: 'insertion', x }])), plain = draw(hall());
      let last = 0;
      view.material.forEach((m, i) => { if (m !== plain.material[i]) last = Math.floor(i / WIDTH); });
      expect(Math.abs(last - (HORIZON + (project * 0.5) / (x - 2.5)))).toBeLessThan(4);
    }
  });
  it('paints the lane on the floor before an insertion runs down it', () => {
    expect(count(draw(hall([{ kind: 'insertion', x: 8 }])), LANE)).toBe(0);
    expect(count(draw(hall([{ kind: 'insertion', x: 8, mode: 'windup' }])), LANE)).toBeGreaterThan(200);
  });
});

describe('light and movement', () => {
  it('is dark until the consoles are on', () => {
    const haze = (light: number) => { const game = mission(5); game.light = light; const view = draw(game); return view.haze.reduce((a, b) => a + b, 0) / view.haze.length; };
    expect(haze(0.15)).toBeGreaterThan(haze(0.6));
    expect(haze(0.6)).toBeGreaterThan(haze(1));
  });
  it('gives the same picture for the same moment', () => {
    const game = mission(3);
    expect(draw(game, { tool: true, radar: true }).material).toEqual(draw(game, { tool: true, radar: true }).material);
  });
  it('does not sway or flash with reduced motion', () => {
    const game = hall([]);
    const at = (time: number, reduced: boolean) => { game.time = time; game.flash = 0.09; const view = createView(); view.draw(game, { ...still, tool: true, reduced }); return view.material; };
    expect(at(1, true)).toEqual(at(1.3, true));
  });
  it('covers less than an eighth of the picture with the tool', () => {
    const game = hall(), without = draw(game).material, withTool = draw(game, { tool: true }).material;
    const changed = without.reduce((sum, m, i) => sum + Number(m !== withTool[i]), 0);
    expect(changed).toBeGreaterThan(500);
    expect(changed).toBeLessThan((WIDTH * HEIGHT) / 8);
  });
});

describe('the way to go', () => {
  it('points round the corner, not through the wall', () => {
    const game = hall();
    for (let y = 1; y < 7; y++) game.map[y][6] = 1;
    game.player.y = 1.5;
    const angle = wayTo(game, { x: 10.5, y: 1.5 })!;
    expect(Math.sin(angle)).toBeGreaterThan(0.6);
  });
  it('points straight at something in the open, and is nothing without a target', () => {
    const game = hall();
    expect(wayTo(game, { x: 10.5, y: 4.5 })).toBeCloseTo(0, 5);
    expect(wayTo(game, null)).toBeNull();
  });
});

it('draws a frame quickly enough for an old phone', () => {
  const game = mission(6), view = createView();
  for (let i = 0; i < 20; i++) view.draw(game, { reduced: false, tool: true, radar: true });
  const began = performance.now();
  for (let i = 0; i < 60; i++) { step(game, 1 / 120, { forward: 1, strafe: 0, turn: 1, fire: false }); view.draw(game, { reduced: false, tool: true, radar: true }); }
  // A tenth of this is normal here. It only fails if a frame gets many times slower.
  expect((performance.now() - began) / 60).toBeLessThan(16);
});
