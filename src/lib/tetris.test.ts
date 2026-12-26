import { describe, expect, it } from 'vitest';
import {
  COLS,
  HIDDEN,
  LOCK_MS,
  MARATHON_LINES,
  PIECES,
  PUZZLES,
  REPEAT_AFTER,
  REPEAT_EVERY,
  ROWS,
  SPRINT_LINES,
  ULTRA_MS,
  advance,
  createGame,
  createPuzzle,
  ghostY,
  goalsOf,
  gravityMs,
  hash,
  keepGoing,
  pause,
  press,
  release,
  resume,
  start,
  takeBack,
  type Action,
  type ClearEvent,
  type GameState,
  type Mode,
} from './tetris';
import { playRun, solvePuzzle } from '../../scripts/lib/tetrisAgent.mjs';

const ACTIONS: Action[] = ['left', 'right', 'soft', 'cw', 'ccw', 'hard', 'hold'];
const NAMES = 'IOTSZJL';

function playing(mode: Mode = 'marathon', seed = 7): GameState {
  const game = createGame(mode, seed);
  start(game);
  return game;
}

/** Fills the bottom rows: '#' is a block, '.' is empty. The last string is the floor row. */
function rows(game: GameState, ...picture: string[]): GameState {
  picture.forEach((row, i) => {
    game.board[ROWS - picture.length + i] = [...row].map((c) => (c === '.' ? 0 : 1));
  });
  return game;
}

/** Puts one piece in play. `up` is how many rows its box sits above the floor row. */
function give(game: GameState, name: string, x: number, up: number, rotation = 0): GameState {
  game.current = { type: NAMES.indexOf(name), rotation, x, y: ROWS - 1 - up };
  return game;
}

const lowest = (game: GameState) =>
  game.current.y + Math.max(...PIECES[game.current.type].cells[game.current.rotation].map(([, y]) => y));
const filled = (game: GameState) => game.board.flat().filter(Boolean).length;
const clears = (game: GameState) => game.events.filter((e): e is ClearEvent => e.type === 'clear');
const lastClear = (game: GameState) => clears(game).at(-1);

describe('the pieces', () => {
  it('come in bags of seven, one of each, and the same start number gives the same order', () => {
    const order = (seed: number) => {
      const game = playing('marathon', seed);
      const seen: number[] = [];
      for (let i = 0; i < 14; i++) {
        seen.push(game.current.type);
        game.board = game.board.map((row) => row.map(() => 0));
        press(game, 'hard');
      }
      return seen;
    };
    const a = order(42);
    expect([...a.slice(0, 7)].sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect([...a.slice(7)].sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(order(42)).toEqual(a);
    expect(order(43)).not.toEqual(a);
  });

  it('start in the middle, with their lowest row on the first row you can see', () => {
    for (let type = 0; type < 7; type++) {
      const game = playing();
      game.queue[0] = type;
      press(game, 'hard');
      expect(game.current).toMatchObject({ type, rotation: 0, x: type === 1 ? 4 : 3 });
      expect(lowest(game)).toBe(HIDDEN);
    }
  });

  it('always show at least five pieces ahead', () => {
    const game = playing();
    for (let i = 0; i < 30; i++) {
      expect(game.queue.length).toBeGreaterThanOrEqual(5);
      game.board = game.board.map((row) => row.map(() => 0));
      press(game, 'hard');
    }
  });
});

describe('moving a piece', () => {
  it('stops at the walls and on the stack', () => {
    const game = give(playing(), 'O', 4, 5);
    for (let i = 0; i < 12; i++) press(game, 'left');
    expect(game.current.x).toBe(0);
    for (let i = 0; i < 12; i++) press(game, 'right');
    expect(game.current.x).toBe(COLS - 2);
    rows(game, '.......##.');
    give(game, 'O', 5, 1);
    press(game, 'right');
    expect(game.current.x).toBe(5);
  });

  it('turns both ways and comes back to where it was', () => {
    for (const name of NAMES) {
      const game = give(playing(), name, 4, 8);
      const before = { ...game.current };
      press(game, 'cw');
      press(game, 'ccw');
      expect(game.current).toEqual(before);
      for (let i = 0; i < 4; i++) press(game, 'cw');
      expect(game.current).toEqual(before);
    }
  });

  it('is nudged off a wall by the standard kicks', () => {
    const game = give(playing(), 'I', -2, 8, 1);
    press(game, 'cw');
    expect(game.current.rotation).toBe(2);
    expect(game.current.x).toBe(0);
  });

  it('repeats a held key after a short wait, then steadily', () => {
    const game = give(playing(), 'O', 8, 18);
    press(game, 'left');
    expect(game.current.x).toBe(7);
    advance(game, REPEAT_AFTER - 10);
    expect(game.current.x).toBe(7);
    advance(game, 10);
    expect(game.current.x).toBe(6);
    advance(game, REPEAT_EVERY * 2);
    expect(game.current.x).toBe(4);
    release(game, 'left');
    advance(game, 200);
    expect(game.current.x).toBe(4);
  });

  it('follows the last direction pressed when both are held, then the one still held', () => {
    const game = give(playing(), 'O', 4, 18);
    press(game, 'left');
    press(game, 'right');
    expect(game.current.x).toBe(4);
    advance(game, REPEAT_AFTER);
    expect(game.current.x).toBe(5);
    release(game, 'right');
    advance(game, REPEAT_AFTER + REPEAT_EVERY * 20);
    expect(game.current.x).toBe(0);
  });

  it('shows where the piece will land', () => {
    const game = give(rows(playing(), '####......', '####......'), 'O', 1, 10);
    expect(ghostY(game)).toBe(ROWS - 4);
    game.current.x = 6;
    expect(ghostY(game)).toBe(ROWS - 2);
  });
});

describe('falling and locking', () => {
  it('falls one row each step of the level, whatever the frame rate', () => {
    for (const frame of [5, 16, 50, 1000]) {
      const game = give(playing(), 'T', 3, 18);
      const y = game.current.y;
      for (let t = 0; t < 4000; t += frame) advance(game, Math.min(frame, 4000 - t));
      expect(game.current.y - y).toBe(Math.floor(4000 / gravityMs(1)));
    }
  });

  it('gets faster with every level', () => {
    for (let level = 2; level <= 15; level++) expect(gravityMs(level)).toBeLessThan(gravityMs(level - 1));
    expect(gravityMs(1)).toBe(1000);
    expect(Math.round(gravityMs(10))).toBe(64);
  });

  it('gives half a second on the ground before the piece locks', () => {
    const game = give(playing(), 'O', 4, 1);
    advance(game, LOCK_MS - 5);
    expect(filled(game)).toBe(0);
    advance(game, 5);
    expect(filled(game)).toBe(4);
  });

  it('lets a move on the ground restart that half second', () => {
    const game = give(playing(), 'O', 4, 1);
    advance(game, LOCK_MS - 50);
    press(game, 'left');
    release(game, 'left');
    advance(game, LOCK_MS - 50);
    expect(filled(game)).toBe(0);
    advance(game, 50);
    expect(filled(game)).toBe(4);
  });

  it('cannot be kept off the ground forever by spinning or by shuffling', () => {
    for (const moves of [['cw'], ['left', 'right'], ['cw', 'ccw']] as Action[][]) {
      for (const name of 'ITSZJL') {
        const game = give(playing(), name, 4, 2);
        let waited = 0;
        while (!filled(game) && waited < 60_000) {
          const move = moves[(waited / 100) % moves.length];
          press(game, move);
          release(game, move);
          advance(game, 100);
          waited += 100;
        }
        expect(waited, `${name} ${moves}`).toBeLessThan(15_000);
      }
    }
  });

  it('keeps the blocks that end up above the top line, and ends when a whole piece is there', () => {
    const game = playing();
    for (let y = HIDDEN + 1; y < ROWS; y++) game.board[y] = [0, ...Array(9).fill(1)];
    game.board[HIDDEN] = Array(10).fill(0);
    const before = filled(game);
    game.current = { type: 1, rotation: 0, x: 7, y: HIDDEN - 1 };
    press(game, 'hard');
    expect(filled(game)).toBe(before + 4);

    const full = playing();
    for (let y = HIDDEN; y < ROWS; y++) full.board[y] = [0, ...Array(9).fill(1)];
    full.current = { type: 1, rotation: 0, x: 8, y: HIDDEN - 2 };
    press(full, 'hard');
    expect(full.status).toBe('over');
  });

  it('ends when the next piece has no room', () => {
    const game = playing();
    for (let y = HIDDEN - 1; y < ROWS; y++) game.board[y] = [0, ...Array(8).fill(1), 0];
    game.current = { type: 0, rotation: 1, x: -2, y: HIDDEN - 4 };
    press(game, 'hard');
    expect(game.status).toBe('over');
  });
});

describe('holding a piece', () => {
  it('swaps it once per piece, and gives it back upright', () => {
    const game = playing();
    const [first, second] = [game.current.type, game.queue[0]];
    press(game, 'cw');
    press(game, 'hold');
    expect(game.hold).toBe(first);
    expect(game.current).toMatchObject({ type: second, rotation: 0 });
    press(game, 'hold');
    expect(game.current.type).toBe(second);
    press(game, 'hard');
    press(game, 'hold');
    expect(game.current).toMatchObject({ type: first, rotation: 0 });
  });

  it('gives the new piece its own full half second on the ground', () => {
    const game = give(playing(), 'O', 4, 1);
    advance(game, LOCK_MS - 20);
    press(game, 'hold');
    game.current.y = ghostY(game);
    advance(game, LOCK_MS - 20);
    expect(filled(game)).toBe(0);
  });
});

describe('what the drawing needs to know', () => {
  const [UP, RIGHT, DOWN, LEFT] = [1, 2, 4, 8];
  const bottom = (game: GameState, n: number) => game.joins.slice(ROWS - n);

  it('remembers which blocks came from one piece', () => {
    const game = give(playing(), 'T', 0, 3);
    press(game, 'hard');
    expect(bottom(game, 2)[0].slice(0, 4)).toEqual([0, DOWN, 0, 0]);
    expect(bottom(game, 2)[1].slice(0, 4)).toEqual([RIGHT, LEFT | UP | RIGHT, LEFT, 0]);
    // A second one of the same kind beside it is still another piece.
    give(game, 'T', 3, 3);
    press(game, 'hard');
    expect(bottom(game, 1)[0].slice(0, 6)).toEqual([RIGHT, LEFT | UP | RIGHT, LEFT, RIGHT, LEFT | UP | RIGHT, LEFT]);
  });

  it('cuts a piece where a line went, and moves the rest down with its blocks', () => {
    const game = give(rows(playing(), '#########.', '.########.'), 'I', 7, 6, 1);
    press(game, 'hard');
    const column = game.joins.map((row) => row[9]);
    expect(column.slice(-4)).toEqual([0, DOWN, UP, 0]);
    expect(game.board.map((row) => row[9]).slice(-4)).toEqual([0, 1, 1, 1]);
  });

  it('says what was in the rows that went', () => {
    const game = give(rows(playing(), '######....'), 'I', 6, 3);
    press(game, 'hard');
    expect(lastClear(game)).toMatchObject({ rows: [ROWS - 1], cut: [new Array(COLS).fill(1)] });
  });

  it('draws a puzzle as one mass, and puts it back as it was after a piece is taken back', () => {
    const game = createPuzzle(0);
    start(game);
    const before = structuredClone(game.joins);
    expect(bottom(game, 3)[0].slice(0, 5)).toEqual([RIGHT | DOWN, LEFT | RIGHT | DOWN, LEFT | RIGHT | DOWN, LEFT | RIGHT, LEFT]);
    press(game, 'hard');
    expect(game.joins).not.toEqual(before);
    takeBack(game);
    expect(game.joins).toEqual(before);
  });
});

describe('while the game is not being played', () => {
  const still = (game: GameState) => JSON.stringify([game.board, game.current, game.queue, game.hold, game.score, game.time, game.lines]);

  it('nothing moves, falls, scores or counts time while it is paused', () => {
    for (const mode of ['marathon', 'sprint', 'ultra'] as Mode[]) {
      const game = playing(mode);
      press(game, 'left');
      press(game, 'soft');
      pause(game);
      const before = still(game);
      for (const action of ACTIONS) press(game, action);
      advance(game, 5000);
      for (const action of ACTIONS) release(game, action);
      expect(still(game)).toBe(before);
      expect(game.status).toBe('paused');
    }
  });

  it('nothing moves before the start or after the end', () => {
    const ready = createGame('marathon', 3);
    const over = playing();
    over.status = 'over';
    for (const game of [ready, over]) {
      const before = still(game);
      for (const action of ACTIONS) press(game, action);
      advance(game, 5000);
      expect(still(game)).toBe(before);
    }
  });

  it('forgets a held key over a pause, because its release may never arrive', () => {
    const game = give(playing(), 'O', 6, 18);
    press(game, 'left');
    pause(game);
    resume(game);
    advance(game, 400);
    expect(game.current.x).toBe(5);
  });
});

describe('what a clear is worth', () => {
  const well = (n: number) => Array(n).fill('#########.');
  const drop = (game: GameState) => {
    press(game, 'hard');
    return lastClear(game)!;
  };

  it('pays 100, 300, 500 and 800 for one to four lines', () => {
    const worth = [100, 300, 500, 800];
    const names = ['Single', 'Double', 'Triple', 'Tetris'];
    for (let n = 1; n <= 4; n++) {
      const game = give(rows(playing(), '#.........', ...well(n)), 'I', 7, 3, 1);
      const clear = drop(game);
      expect(clear).toMatchObject({ name: names[n - 1], points: worth[n - 1], combo: 0, backToBack: false });
      expect(clear.rows).toHaveLength(n);
      expect(game.lines).toBe(n);
    }
  });

  it('multiplies by the level the piece was played on', () => {
    const game = give(rows(playing(), '#.........', ...well(1)), 'I', 7, 3, 1);
    game.lines = 29;
    game.level = 3;
    expect(drop(game).points).toBe(300);
    expect(game.level).toBe(4);
  });

  it('adds one point a row for a soft drop and two for a hard drop', () => {
    const game = give(playing(), 'O', 4, 10);
    press(game, 'soft');
    release(game, 'soft');
    expect(game.score).toBe(1);
    press(game, 'hard');
    expect(game.score).toBe(1 + 2 * 8);
  });

  it('adds 50 for each clear in a row, and starts again after a piece that clears nothing', () => {
    const game = playing();
    const points: number[] = [];
    for (let i = 0; i < 3; i++) {
      give(rows(game, '#.........', ...well(1)), 'I', 7, 3, 1);
      points.push(drop(game).points);
      rows(game, '..........', '..........', '..........', '..........');
    }
    expect(points).toEqual([100, 150, 200]);
    give(game, 'O', 0, 1);
    press(game, 'hard');
    give(rows(game, '#.........', ...well(1)), 'I', 7, 3, 1);
    expect(drop(game).points).toBe(100);
  });

  it('pays half as much again for a second hard clear with nothing easier in between', () => {
    const four = (game: GameState) => drop(give(rows(game, '#.........', ...well(4)), 'I', 7, 3, 1));
    const game = playing();
    const wipe = () => {
      rows(game, '..........', '..........', '..........', '..........', '..........');
      give(game, 'O', 0, 1);
      press(game, 'hard');
      rows(game, '..........', '..........');
    };
    expect(four(game).points).toBe(800);
    wipe();
    expect(four(game)).toMatchObject({ points: 1200, backToBack: true });
    wipe();
    drop(give(rows(game, '#.........', ...well(1)), 'I', 7, 3, 1));
    wipe();
    expect(four(game)).toMatchObject({ points: 800, backToBack: false });
  });

  it('pays extra when the board is left empty', () => {
    const game = give(rows(playing(), ...well(4)), 'I', 7, 3, 1);
    expect(drop(game)).toMatchObject({ name: 'Tetris', perfect: true, points: 800 + 2000 });
  });
});

describe('T-spins', () => {
  // The usual slot: a T turned in under the overhang fills both rows.
  const slot = ['...#......', '#...######', '##.#######'];

  it('names and pays a T-spin double', () => {
    const game = give(rows(playing(), '#.........', ...slot), 'T', 1, 2, 1);
    press(game, 'cw');
    expect(game.current).toMatchObject({ rotation: 2, x: 1 });
    press(game, 'hard');
    expect(lastClear(game)).toMatchObject({ name: 'T-spin double', points: 1200 });
  });

  it('needs the last move to be a turn', () => {
    const game = give(rows(playing(), '#.........', '..........', '#...######', '##.#######'), 'T', 1, 4, 2);
    press(game, 'hard');
    expect(lastClear(game)).toMatchObject({ name: 'Double', points: 300 });
  });

  it('forgets the turn once the piece slides, even into a tight corner', () => {
    const game = give(rows(playing(), '......####', '.......###'), 'T', 1, 1, 3);
    press(game, 'cw');
    expect(game.current.rotation).toBe(0);
    for (let i = 0; i < 6; i++) press(game, 'right');
    expect(game.current.x).toBe(4);
    press(game, 'hard');
    expect(clears(game)).toEqual([]);
  });

  it('counts a T-spin that clears nothing, without breaking a run of hard clears', () => {
    const game = give(rows(playing(), '#.........', '...#......', '#...#####.', '##.######.'), 'T', 1, 2, 1);
    game.backToBack = true;
    press(game, 'cw');
    press(game, 'hard');
    expect(lastClear(game)).toMatchObject({ name: 'T-spin', points: 400, rows: [] });
    expect(game.backToBack).toBe(true);
  });

  it('calls it a mini when only one of the corners in front is filled', () => {
    const game = give(rows(playing(), '.........#', '..#.......', '...#######'), 'T', -1, 2, 1);
    press(game, 'ccw');
    expect(game.current).toMatchObject({ rotation: 0, x: 0 });
    press(game, 'hard');
    expect(lastClear(game)).toMatchObject({ name: 'Mini T-spin single', points: 200 });
  });

  it('reaches a T-spin triple with the last of the five nudges', () => {
    const game = give(rows(playing(), '###.......', '##........', '##.#######', '##..######', '##.#######'), 'T', 2, 4);
    press(game, 'cw');
    expect(game.turned).toBe(4);
    press(game, 'hard');
    expect(lastClear(game)).toMatchObject({ name: 'T-spin triple', points: 1600 });
  });

  it('counts that last nudge as a full T-spin, whichever corners are filled', () => {
    const game = give(rows(playing(), '###.......', '##........', '##.#######', '##..######', '##..######'), 'T', 2, 4);
    press(game, 'cw');
    press(game, 'hard');
    expect(lastClear(game)).toMatchObject({ name: 'T-spin double', points: 1200 });
  });
});

describe('the ways to play', () => {
  const clearFour = (game: GameState) => {
    give(rows(game, '#.........', ...Array(4).fill('#########.')), 'I', 7, 3, 1);
    press(game, 'hard');
    rows(game, '..........');
  };

  it('marathon: a new level every ten lines, and it ends', () => {
    const game = playing('marathon');
    while (game.status === 'playing') {
      clearFour(game);
      if (game.status === 'playing') expect(game.level).toBe(1 + Math.floor(game.lines / 10));
      expect(game.lines).toBeLessThan(MARATHON_LINES + 4);
    }
    expect(game.status).toBe('won');
    expect(game.lines).toBeGreaterThanOrEqual(MARATHON_LINES);
    expect(game.level).toBe(MARATHON_LINES / 10);
  });

  it('marathon can go on after the end, and then only a full board stops it', () => {
    const game = playing('marathon');
    while (game.status === 'playing') clearFour(game);
    const { score, lines } = game;
    keepGoing(game);
    expect(game).toMatchObject({ status: 'playing', score, lines, level: 1 + MARATHON_LINES / 10 });
    for (let i = 0; i < 40; i++) clearFour(game);
    expect(game.status).toBe('playing');
    const sprint = playing('sprint');
    sprint.status = 'won';
    keepGoing(sprint);
    expect(sprint.status).toBe('won');
  });

  it('40 lines: ends at forty, keeps one speed, and counts only the time played', () => {
    const game = playing('sprint');
    advance(game, 100);
    pause(game);
    advance(game, 9000);
    resume(game);
    advance(game, 100);
    expect(game.time).toBe(200);
    while (game.status === 'playing') clearFour(game);
    expect(game).toMatchObject({ status: 'won', level: 1, time: 200 });
    expect(game.lines).toBe(SPRINT_LINES);
  });

  it('two minutes: ends on the second, whatever the frame rate', () => {
    for (const frame of [5, 16, 333]) {
      const game = playing('ultra');
      while (game.status === 'playing') {
        game.board = game.board.map((row) => row.map(() => 0));
        advance(game, frame);
      }
      expect(game).toMatchObject({ status: 'won', time: ULTRA_MS, level: 1 });
    }
  });

  it('are lost by doing nothing, and by only dropping', () => {
    for (const mode of ['marathon', 'sprint'] as Mode[]) {
      const idle = playing(mode);
      for (let i = 0; i < 4000 && idle.status === 'playing'; i++) advance(idle, 100);
      expect(idle.status).toBe('over');
      const dropper = playing(mode);
      for (let i = 0; i < 400 && dropper.status === 'playing'; i++) press(dropper, 'hard');
      expect(dropper.status).toBe('over');
    }
  });

  it('can be finished by someone who places about one piece a second', () => {
    for (const seed of [1, 2, 3]) {
      const run = playing('marathon', seed);
      playRun(run, { perPiece: 900 });
      expect(run.status, `marathon ${seed}`).toBe('won');
      const sprint = playing('sprint', seed);
      playRun(sprint, { perPiece: 900 });
      expect(sprint.status, `sprint ${seed}`).toBe('won');
    }
  });

  it('play out the same way from the same start number', () => {
    const a = playing('marathon', 11);
    const b = playing('marathon', 11);
    playRun(a, { perPiece: 700, pieces: 60 });
    playRun(b, { perPiece: 700, pieces: 60 });
    expect(hash(a)).toBe(hash(b));
  });
});

describe('small goals', () => {
  it('come three at a time, start unmet, and get harder', () => {
    for (const mode of ['marathon', 'sprint', 'ultra'] as Mode[]) {
      const texts = new Set<string>();
      for (let tier = 0; tier < 3; tier++) {
        const game = createGame(mode, 5, tier);
        const goals = goalsOf(game);
        expect(goals).toHaveLength(3);
        expect(goals.every(({ met }) => !met)).toBe(true);
        goals.forEach(({ text }) => texts.add(text));
      }
      expect(texts.size).toBe(9);
    }
  });

  it('are met by doing what they say', () => {
    const game = playing('marathon');
    const met = (text: RegExp) => goalsOf(game).find((goal) => text.test(goal.text))!.met;
    expect(met(/two lines at once/i)).toBe(false);
    give(rows(game, '#.........', '#########.', '#########.'), 'I', 7, 3, 1);
    press(game, 'hard');
    expect(met(/two lines at once/i)).toBe(true);
  });
});

describe('the puzzles', () => {
  it('are twelve different boards, each with a name, an idea and no full row', () => {
    expect(PUZZLES).toHaveLength(12);
    expect(new Set(PUZZLES.map(({ name }) => name)).size).toBe(12);
    expect(new Set(PUZZLES.map(({ board }) => board.join())).size).toBe(12);
    for (const { board, idea } of PUZZLES) {
      expect(idea.length).toBeGreaterThan(20);
      for (const row of board) {
        expect(row).toHaveLength(COLS);
        expect(row).toContain('.');
      }
    }
  });

  it('can each be solved', () => {
    PUZZLES.forEach((puzzle, i) => {
      const moves = solvePuzzle(i);
      expect(moves, puzzle.name).not.toBeNull();
      const game = createPuzzle(i);
      start(game);
      for (const move of moves!) {
        press(game, move);
        release(game, move);
      }
      expect(game.status, puzzle.name).toBe('won');
    });
  });

  it('need the move they are about', () => {
    PUZZLES.forEach((puzzle, i) => {
      if (puzzle.needs) expect(solvePuzzle(i, { without: puzzle.needs }), puzzle.name).toBeNull();
    });
    expect(new Set(PUZZLES.map(({ needs }) => needs))).toEqual(new Set([undefined, 'slide', 'hold', 'spin']));
  });

  it('wait for you: nothing falls and nothing locks by itself', () => {
    const game = createPuzzle(0);
    start(game);
    const before = JSON.stringify([game.board, game.current]);
    advance(game, 60_000);
    expect(JSON.stringify([game.board, game.current])).toBe(before);
    for (let i = 0; i < 30; i++) press(game, 'soft');
    release(game, 'soft');
    advance(game, 60_000);
    expect(filled(game)).toBe(PUZZLES[0].board.join('').replaceAll('.', '').length);
  });

  it('end when the pieces run out, and a move can be taken back', () => {
    const game = createPuzzle(0);
    start(game);
    const before = JSON.stringify([game.board, game.current, game.queue, game.hold]);
    press(game, 'left');
    release(game, 'left');
    while (game.status === 'playing') press(game, 'hard');
    expect(game.status).toBe('over');
    for (let i = 0; i < 10; i++) takeBack(game);
    expect(game.status).toBe('playing');
    expect(JSON.stringify([game.board, game.current, game.queue, game.hold])).toBe(before);
  });

  it('bring a held piece back when nothing else is left', () => {
    const game = createPuzzle(0);
    start(game);
    const count = 1 + game.queue.length;
    if (count > 1) press(game, 'hold');
    let placed = 0;
    while (game.status === 'playing' && placed < 20) {
      press(game, 'hard');
      placed++;
    }
    expect(placed).toBe(count);
  });
});
