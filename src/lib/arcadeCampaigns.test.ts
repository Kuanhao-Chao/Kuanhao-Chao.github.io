import { describe, expect, it } from 'vitest';
import { CAMPAIGNS, type RunOptions } from './arcade';
import * as snake from './snake';

function options(game: keyof typeof CAMPAIGNS, stage: number, expert = false): RunOptions {
  return {
    mode: 'campaign',
    stage,
    seed: CAMPAIGNS[game][stage - 1].seed,
    difficulty: expert ? 'expert' : 'standard',
  };
}
function reachable(map: number[][], start: [number, number]) {
  const queue = [start],
    seen = new Set([start.join(',')]);
  for (let i = 0; i < queue.length; i++) {
    const [x, y] = queue[i];
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = x + dx,
        ny = y + dy,
        key = `${nx},${ny}`;
      if (map[ny]?.[nx] === 0 && !seen.has(key)) {
        seen.add(key);
        queue.push([nx, ny]);
      }
    }
  }
  return seen;
}

describe('Snake campaigns and input semantics', () => {
  it('applies two fast valid turns on separate ticks, never in one tick', () => {
    const rng = snake.mulberry32(5);
    const game = snake.createGame({ cols: 17, rows: 17 }, rng);
    snake.start(game);
    snake.turn(game, 'up');
    snake.turn(game, 'left');
    snake.turn(game, 'down');
    expect(game.turnQueue).toEqual(['up', 'left']);
    snake.step(game, rng);
    expect(game.dir).toBe('up');
    snake.step(game, rng);
    expect(game.dir).toBe('left');
  });
  it('does not queue key-repeat noise or reversal of the queued direction', () => {
    const game = snake.createGame({ cols: 17, rows: 17 }, snake.mulberry32(5));
    snake.turn(game, 'up');
    snake.turn(game, 'up');
    snake.turn(game, 'down');
    expect(game.turnQueue).toEqual(['up']);
  });
  for (let stage = 1; stage <= 6; stage++)
    it(`garden ${stage} is connected and has legal food, runway and bonus placement`, () => {
      const run = options('snake', stage);
      const game = snake.createGame({ cols: 17, rows: 17, run }, snake.mulberry32(run.seed));
      const map = Array.from({ length: 17 }, () => Array(17).fill(0));
      for (const p of game.obstacles) map[p.y][p.x] = 1;
      expect(reachable(map, [8, 8]).size).toBe(289 - game.obstacles.length);
      expect(map[game.food.y][game.food.x]).toBe(0);
      expect(game.snake.every((p) => map[p.y][p.x] === 0)).toBe(true);
      expect(map[game.bonus!.y][game.bonus!.x]).toBe(0);
      expect(snake.tickInterval(game)).toBe(160 - stage * 10);
      snake.start(game);
      game.score = CAMPAIGNS.snake[stage - 1].goal - 1;
      game.food = { x: 9, y: 8, base: 'A' };
      snake.step(game, snake.mulberry32(1));
      expect(game.status).toBe('won');
      expect(game.sequence.at(-1)).toBe('A');
    });
  it('Motif Hunt always offers the next target and treats wrong bases as a reset', () => {
    const rng = snake.mulberry32(8);
    const game = snake.createGame(
      { cols: 17, rows: 17, run: { ...options('snake', 1), mode: 'motif' } },
      rng
    );
    expect([game.food, ...game.alternatives].map((f) => f.base)).toContain('A');
    expect(new Set([game.food, ...game.alternatives].map((p) => `${p.x},${p.y}`)).size).toBe(3);
    snake.start(game);
    game.matched = 2;
    game.food = { x: 9, y: 8, base: 'T' };
    game.alternatives = [];
    snake.step(game, rng);
    expect(game.status).toBe('playing');
    expect(game.matched).toBe(0);
    expect(game.wrong).toBe(1);
    expect(game.score).toBe(1);
    expect([game.food, ...game.alternatives].some((f) => f.base === 'A')).toBe(true);
  });
  it('awards a bonus even when it shares the final food cell', () => {
    const rng = snake.mulberry32(8);
    const game = snake.createGame({ cols: 17, rows: 17, run: options('snake', 1) }, rng);
    snake.start(game);
    game.score = 7;
    game.bonus = { x: 9, y: 8 };
    game.food = { x: 9, y: 8, base: 'A' };
    snake.step(game, rng);
    expect(game.status).toBe('won');
    expect(snake.snakeResult(game).medals[2]).toBe(true);
  });
});
