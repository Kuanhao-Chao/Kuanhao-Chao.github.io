import { describe, expect, it } from 'vitest';
import {
  COLS,
  DELTA,
  GARDENS,
  GATE_EVERY,
  MOTIFS,
  OPPOSITE,
  ROWS,
  blockedBy,
  createGame,
  distancesFrom,
  isOpen,
  matchedBy,
  pauseGame,
  startGame,
  step,
  stepMs,
  timesOf,
  turn,
  type Dir,
  type GameState,
  type GardenId,
  type Point,
  type SnakeEvent,
} from './snake';
import { nextTurn } from '../../scripts/lib/snakePilot.mjs';

const key = (p: Point) => `${p.x},${p.y}`;
const game = (garden: GardenId = 1, seed = 7, practice = false): GameState => {
  const state = createGame({ garden, seed, practice });
  startGame(state);
  return state;
};
/** An empty stretch of board with the snake where the test wants it. */
const placed = (state: GameState, snake: [number, number][], dir: Dir) => {
  state.snake = snake.map(([x, y]) => ({ x, y }));
  state.dir = dir;
  state.turns = [];
  state.grow = 0;
  state.foods = [{ x: 0, y: ROWS - 1, base: 'A', reach: 0 }];
  state.chip = null;
  return state;
};
const steps = (state: GameState, count: number): SnakeEvent[] => Array.from({ length: count }, () => step(state)).flat();
/** Plays a whole run with the pilot, checking `watch` on every step. */
function fly(garden: GardenId, seed: number, limit = 6000, watch?: (state: GameState, events: SnakeEvent[]) => void): GameState {
  const state = game(garden, seed);
  for (let i = 0; i < limit && state.status === 'playing'; i++) {
    const next = nextTurn(state);
    if (next) turn(state, next as Dir);
    const events = step(state);
    watch?.(state, events);
  }
  return state;
}

describe('steering', () => {
  it('moves one square a step, head first', () => {
    const state = placed(game(), [[5, 5], [4, 5], [3, 5]], 'right');
    step(state);
    expect(state.snake).toEqual([{ x: 6, y: 5 }, { x: 5, y: 5 }, { x: 4, y: 5 }]);
    expect(state.left).toEqual({ x: 3, y: 5 });
  });

  it('keeps two quick turns and drops a third, a repeat and a reversal', () => {
    const state = placed(game(), [[5, 5], [4, 5], [3, 5]], 'right');
    turn(state, 'left');
    turn(state, 'right');
    expect(state.turns).toEqual([]);
    turn(state, 'up');
    turn(state, 'down');
    turn(state, 'left');
    turn(state, 'down');
    expect(state.turns).toEqual(['up', 'left']);
    steps(state, 2);
    expect(state.snake[0]).toEqual({ x: 4, y: 4 });
  });

  it('may follow into the square its tail is just leaving', () => {
    const state = placed(game(), [[5, 5], [5, 6], [4, 6], [4, 5]], 'up');
    turn(state, 'left');
    step(state);
    expect(state.status).toBe('playing');
    expect(state.snake[0]).toEqual({ x: 4, y: 5 });
  });

  it('does nothing until it starts, while it is paused, and after it ends', () => {
    const state = createGame({ garden: 1, seed: 3 });
    const before = structuredClone(state);
    step(state);
    expect(state).toEqual(before);
    startGame(state);
    pauseGame(state);
    step(state);
    expect(state.steps).toBe(0);
  });
});

describe('a crash', () => {
  it('gives one step to turn away', () => {
    const state = placed(game(), [[COLS - 1, 5], [COLS - 2, 5], [COLS - 3, 5]], 'right');
    expect(step(state).map((e) => e.type)).toEqual(['grace']);
    expect(state.status).toBe('playing');
    turn(state, 'up');
    step(state);
    expect(state.snake[0]).toEqual({ x: COLS - 1, y: 4 });
    expect(state.grace).toBe(false);
  });

  it('ends the run on the second step, and says what was hit', () => {
    const edge = placed(game(), [[COLS - 1, 5], [COLS - 2, 5], [COLS - 3, 5]], 'right');
    expect(steps(edge, 2).at(-1)?.type).toBe('lost');
    expect([edge.status, edge.hit]).toEqual(['lost', 'edge']);
    const self = placed(game(), [[5, 5], [5, 6], [6, 6], [6, 5], [6, 4], [5, 4]], 'up');
    turn(self, 'right');
    steps(self, 2);
    expect([self.status, self.hit]).toEqual(['lost', 'self']);
  });

  it('only stops you in practice', () => {
    const state = placed(game(1, 7, true), [[COLS - 1, 5], [COLS - 2, 5], [COLS - 3, 5]], 'right');
    steps(state, 30);
    expect(state.status).toBe('playing');
    turn(state, 'down');
    step(state);
    expect(state.snake[0]).toEqual({ x: COLS - 1, y: 6 });
  });
});

describe('bases', () => {
  it('pays, grows the snake, and adds a letter to its sequence', () => {
    const state = placed(game(), [[5, 5], [4, 5], [3, 5]], 'right');
    state.foods = [{ x: 6, y: 5, base: 'G', reach: 1 }];
    const [event] = step(state);
    expect(event).toMatchObject({ type: 'base', base: 'G', worth: 10 });
    expect([state.score, state.eaten, state.sequence]).toEqual([10, 1, ['G']]);
    steps(state, 3);
    expect(state.snake.length).toBe(3 + GARDENS[0].grow);
  });

  it('raises the pay for quick ones in a row, and starts again after a slow one', () => {
    const state = placed(game(), [[2, 5], [1, 5], [0, 5]], 'right');
    for (let i = 0; i < 3; i++) {
      state.foods = [{ x: state.snake[0].x + 1, y: 5, base: 'A', reach: 1 }];
      step(state);
    }
    expect([state.quick, timesOf(state)]).toEqual([3, 2]);
    state.since = 400;
    state.foods = [{ x: state.snake[0].x + 1, y: 5, base: 'A', reach: 1 }];
    step(state);
    expect([state.quick, timesOf(state)]).toEqual([0, 1]);
  });

  it('only ever lie where the snake can get in and out again', () => {
    for (const garden of [1, 2, 3, 4, 5, 6] as const)
      for (let seed = 1; seed <= 40; seed++) {
        const state = game(garden, seed);
        const [food] = state.foods;
        expect(isOpen(state, food), `${garden}/${seed}`).toBe(true);
        expect(distancesFrom(state, state.snake[0]).has(key(food))).toBe(true);
        expect(distancesFrom(state, food).has(key(state.snake.at(-1)!))).toBe(true);
        expect(state.snake.map(key)).not.toContain(key(food));
      }
  });
});

describe('the bonus chip', () => {
  it('comes after every fourth base, moves, never touches anything, and leaves again', () => {
    let seen = 0;
    let moved = 0;
    for (let seed = 1; seed <= 8; seed++) {
      let last: Point | null = null;
      fly(1 + (seed % 6), seed, 900, (state) => {
        const { chip } = state;
        if (chip) {
          seen++;
          if (last && key(last) !== key(chip)) {
            const far = [Math.abs(last.x - chip.x), Math.abs(last.y - chip.y)].map((d) => Math.min(d, COLS - d));
            if (chip.age > 0) { moved++; expect(far[0] + far[1]).toBe(1); }
          }
          expect(isOpen(state, chip)).toBe(true);
          expect([...state.snake, ...state.foods].map(key)).not.toContain(key(chip));
        }
        last = chip && { x: chip.x, y: chip.y };
      });
    }
    expect(seen).toBeGreaterThan(150);
    expect(moved).toBeGreaterThan(40);
  });

  it('pays 50 without making you longer', () => {
    const state = placed(game(), [[5, 5], [4, 5], [3, 5]], 'right');
    state.chip = { x: 6, y: 5, age: 3 };
    expect(step(state).map((e) => e.type)).toEqual(['chip']);
    expect([state.score, state.chips, state.chip, state.snake.length]).toEqual([50, 1, null, 3]);
  });

  it('is only spoken of as missed when there was one', () => {
    const state = placed(game(), [[5, 5], [4, 5], [3, 5]], 'right');
    expect(steps(state, 8).map((e) => e.type)).not.toContain('chip-gone');
  });
});

describe('six gardens, six ideas', () => {
  it('are all different, and each fits the board', () => {
    expect(GARDENS).toHaveLength(6);
    expect(new Set(GARDENS.map((g) => JSON.stringify([g.map, g.tracks, g.wrap]))).size).toBe(6);
    for (const garden of GARDENS) {
      expect(garden.map).toHaveLength(ROWS);
      for (const row of garden.map) expect(row).toHaveLength(COLS);
    }
  });

  it('2: one of the two gates in each wall is always open', () => {
    const state = game(2);
    placed(state, [[8, 8], [8, 9], [8, 10]], 'up');
    for (let i = 0; i < GATE_EVERY * 4; i++) {
      for (const x of [5, 11]) expect(state.gates.filter((g) => g.x === x && g.open)).toHaveLength(2);
      if (i % 2 === 0) turn(state, state.dir === 'up' ? 'right' : state.dir === 'right' ? 'down' : state.dir === 'down' ? 'left' : 'up');
      step(state);
      expect(state.status).toBe('playing');
    }
  });

  it('2: a gate never closes on you, or right in front of you', () => {
    const state = game(2);
    const gate = state.gates.find((g) => g.open)!;
    placed(state, [[gate.x, gate.y], [gate.x + 1, gate.y], [gate.x + 2, gate.y]], 'left');
    state.steps = GATE_EVERY - 1;
    step(state);
    expect(state.gates.find((g) => key(g) === key(gate))!.open).toBe(true);
    const near = game(2);
    placed(near, [[gate.x + 2, gate.y], [gate.x + 3, gate.y], [gate.x + 4, gate.y]], 'left');
    near.steps = GATE_EVERY - 1;
    step(near);
    expect(near.gates.find((g) => key(g) === key(gate))!.open).toBe(true);
  });

  it('3: the edges join, and are the only way between the four parts', () => {
    const state = placed(game(3), [[0, 3], [1, 3], [2, 3]], 'left');
    step(state);
    expect(state.snake[0]).toEqual({ x: COLS - 1, y: 3 });
    const inside = structuredClone(state);
    inside.wrap = false;
    expect(distancesFrom(inside, { x: 3, y: 3 }).size).toBeLessThan((COLS * ROWS) / 3);
    expect(distancesFrom(state, { x: 3, y: 3 }).size).toBeGreaterThan((COLS * ROWS) / 2);
  });

  it('4: an arrow can be crossed but never taken the wrong way', () => {
    const state = game(4);
    expect(state.arrows.length).toBeGreaterThan(5);
    for (const arrow of state.arrows) {
      const back = OPPOSITE[arrow.dir];
      const ahead = { x: arrow.x + DELTA[arrow.dir].x, y: arrow.y + DELTA[arrow.dir].y };
      expect(blockedBy(placed(state, [[ahead.x, ahead.y], [ahead.x, ahead.y]], back), back)).toBe('arrow');
      const behind = { x: arrow.x - DELTA[arrow.dir].x, y: arrow.y - DELTA[arrow.dir].y };
      expect(blockedBy(placed(state, [[behind.x, behind.y], [behind.x, behind.y]], arrow.dir), arrow.dir)).toBe(null);
    }
  });

  it('5: a block goes back and forth, and waits rather than hit you', () => {
    const state = placed(game(5), [[8, 0], [7, 0], [6, 0]], 'right');
    const at = state.blocks.map((b) => b.at);
    for (let i = 0; i < 12; i++) step(state);
    expect(state.blocks.map((b) => b.at)).not.toEqual(at);
    for (let seed = 1; seed <= 10; seed++)
      fly(5, seed, 1500, (one) => {
        const cells = one.blocks.flatMap((b) => b.cells.map((c) => key({ x: c.x + DELTA[b.axis].x * b.at, y: c.y + DELTA[b.axis].y * b.at })));
        for (const part of one.snake) expect(cells).not.toContain(key(part));
        if (one.status === 'playing') expect(cells).not.toContain(key(one.foods[0]));
      });
  });

  it('6: a cutter shortens you, then rests', () => {
    const state = game(6);
    const [cutter] = state.cutters;
    const long = Array.from({ length: 20 }, (_, i): [number, number] => [cutter.x + 1 + (i < 6 ? i : 11 - Math.min(i, 11)), cutter.y + (i < 6 ? 0 : i < 12 ? 1 : i - 10)]);
    placed(state, long, 'left');
    expect(step(state).map((e) => e.type)).toEqual(['cut']);
    expect(state.snake).toHaveLength(10);
    expect(state.cutters[0].rest).toBeGreaterThan(10);
    placed(state, long, 'left');
    expect(step(state)).toEqual([]);
    expect(state.snake).toHaveLength(20);
  });
});

describe('every garden can be won', () => {
  it.each([1, 2, 3, 4, 5, 6] as const)('garden %i, by a simple pilot, from almost any seed', (garden) => {
    const runs = Array.from({ length: 20 }, (_, i) => fly(garden, i + 1));
    const won = runs.filter((run) => run.status === 'won');
    expect(won.length).toBeGreaterThanOrEqual(16);
    for (const run of won) expect(run.eaten).toBe(GARDENS[garden - 1].bases);
    // The time to beat is a little slower than clean play, so it is within reach and not a gift.
    const middle = won.map((run) => run.time).sort((x, y) => x - y)[Math.floor(won.length / 2)];
    expect(GARDENS[garden - 1].par / middle).toBeGreaterThan(1.1);
    expect(GARDENS[garden - 1].par / middle).toBeLessThan(1.4);
  });

  it('plays the same run again from the same seed', () => {
    expect(fly(5, 42)).toEqual(fly(5, 42));
    expect(createGame({ garden: 'endless', seed: 1 }).foods).not.toEqual(createGame({ garden: 'endless', seed: 2 }).foods);
  });
});

describe('endless', () => {
  it('gets faster with every base, down to a limit', () => {
    const state = game('endless');
    const speeds = [0, 5, 20, 40, 200].map((eaten) => stepMs({ ...state, eaten }));
    for (let i = 1; i < speeds.length; i++) expect(speeds[i]).toBeLessThanOrEqual(speeds[i - 1]);
    expect(speeds[0]).toBeGreaterThan(140);
    expect(speeds.at(-1)).toBeGreaterThanOrEqual(70);
  });
});

describe('motif hunt', () => {
  it('reads the end of your own sequence', () => {
    expect(matchedBy([...'CCAT'] as never, 'ATG')).toBe(2);
    expect(matchedBy([...'AATA'] as never, 'AATAAA')).toBe(4);
    // A wrong base need not lose everything: AATAA then T still ends in AAT.
    expect(matchedBy([...'AATAAT'] as never, 'AATAAA')).toBe(3);
    expect(matchedBy([...'ATC'] as never, 'ATG')).toBe(0);
  });

  it('always has the base you need on the board', () => {
    for (let seed = 1; seed <= 5; seed++)
      fly('motif', seed, 700, (state) => {
        if (state.status !== 'playing') return;
        const need = MOTIFS[state.motif].letters[state.matched];
        expect(state.foods.map((f) => f.base)).toContain(need);
        expect(new Set(state.foods.map((f) => f.base)).size).toBe(state.foods.length);
      });
  });

  it('pays for a finished motif and moves on to another', () => {
    const state = placed(game('motif'), [[5, 5], [4, 5], [3, 5]], 'right');
    const [first] = [state.motif];
    expect(MOTIFS[first].letters).toBe('ATG');
    const events: SnakeEvent[] = [];
    for (const base of 'ATG') { state.foods = [{ x: state.snake[0].x + 1, y: 5, base: base as 'A', reach: 1 }]; events.push(...step(state)); }
    expect(events.at(-1)).toMatchObject({ type: 'motif', name: MOTIFS[first].name });
    expect([state.motifs, state.matched]).toEqual([1, 0]);
    expect(state.motif).not.toBe(first);
  });

  it('uses real motifs, each with a name and a fact', () => {
    expect(MOTIFS.length).toBeGreaterThanOrEqual(12);
    expect(new Set(MOTIFS.map((m) => m.letters)).size).toBe(MOTIFS.length);
    for (const { letters, name, fact } of MOTIFS) {
      expect(letters).toMatch(/^[ACGT]{3,7}$/);
      expect(name.length).toBeGreaterThan(3);
      expect(fact.length).toBeGreaterThan(15);
      expect(fact.length).toBeLessThan(75);
    }
  });
});

describe('goals', () => {
  it('follow the run', () => {
    const state = fly(1, 5);
    const [quick, chips, time] = state.goals;
    expect([quick.kind, chips.kind, time.kind]).toEqual(['quick', 'chips', 'time']);
    expect(quick.done).toBe(Math.min(quick.target, state.bestQuick));
    expect(chips.done).toBe(Math.min(chips.target, state.chips));
    expect(time.met).toBe(state.status === 'won' && state.time <= time.target);
  });
});
