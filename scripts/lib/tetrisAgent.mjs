/**
 * A scripted Tetris player. It finds every place the current piece can really be steered to, turns and
 * slides included, and then either searches a puzzle for a solution or picks the tidiest place in a run.
 *
 * The browser checks use it too, through the same moves a person has. It is evidence that a run can be
 * finished, not a measure of how hard it is.
 */
import {
  COLS, HIDDEN, PIECES, PUZZLES, ROWS,
  advance, createPuzzle, moved, press, release, start, turned,
} from '../../src/lib/tetris.ts';

const T = 2;
const STEPS = [
  ['left', (board, piece) => moved(board, piece, -1, 0)],
  ['right', (board, piece) => moved(board, piece, 1, 0)],
  ['cw', (board, piece) => turned(board, piece, 1)],
  ['ccw', (board, piece) => turned(board, piece, -1)],
  ['soft', (board, piece) => moved(board, piece, 0, 1)],
];
const cellsOf = (piece) => PIECES[piece.type].cells[piece.rotation].map(([x, y]) => [piece.x + x, piece.y + y]);

/** Every resting place of a piece, with the moves that lead there. `without` leaves out a kind of move. */
export function placements(board, piece, without) {
  const top = board.findIndex((row) => row.some(Boolean));
  const clear = (top < 0 ? ROWS : top) - 4;
  // Nothing is in the way above the stack, so start just over it.
  const path = [];
  while (piece.y + 3 < clear && moved(board, piece, 0, 1)) {
    piece = moved(board, piece, 0, 1);
    path.push('soft');
  }
  const high = piece.y;
  const seen = new Set();
  const found = new Map();
  const line = [{ piece, kick: null, path }];
  for (const at of line) {
    const low = at.piece.y > high + 1;
    for (const [name, move] of STEPS) {
      if (without === 'slide' && low && name !== 'soft') continue;
      if (without === 'spin' && low && (name === 'cw' || name === 'ccw')) continue;
      const result = move(board, at.piece);
      if (!result) continue;
      const next = result.piece ?? result;
      const kick = result.piece ? result.kick : null;
      const spin = piece.type === T && kick !== null ? (kick === 4 ? 2 : 1) : 0;
      const key = next.x + 4 + 16 * (next.y + ROWS * (next.rotation + 4 * spin));
      if (seen.has(key)) continue;
      seen.add(key);
      const step = { piece: next, kick, path: [...at.path, name] };
      line.push(step);
      if (moved(board, next, 0, 1)) continue;
      const place = `${cellsOf(next).map(([x, y]) => x + COLS * y).sort((a, b) => a - b)}/${spin}`;
      if (!found.has(place)) found.set(place, step);
    }
  }
  return [...found.values()];
}

/** The board after a piece rests there, and how many rows went. */
function settle(board, piece) {
  const rows = [...board];
  for (const [x, y] of cellsOf(piece)) {
    if (rows[y] === board[y]) rows[y] = [...board[y]];
    rows[y][x] = 1;
  }
  const kept = rows.filter((row) => !row.every(Boolean));
  const cleared = ROWS - kept.length;
  return { board: [...Array.from({ length: cleared }, () => Array(COLS).fill(0)), ...kept], cleared };
}

export function make(game, moves) {
  for (const move of moves) {
    press(game, move);
    release(game, move);
  }
}

const flat = (board) => board.map((row) => row.map((cell) => (cell ? 1 : 0)).join('')).join('').replace(/^0+/, '');
const blocks = (board) => board.reduce((n, row) => n + row.filter(Boolean).length, 0);

/** Whether an ending is what the puzzle asks for. A named clear is left to the real rules. */
function reaches(aim, game, moves, { board, lines, streak }) {
  if (aim.kind === 'empty') return !board.some((row) => row.some(Boolean));
  if (aim.kind === 'lines') return lines >= aim.lines;
  if (aim.kind === 'combo') return streak >= aim.clears;
  const real = structuredClone(game);
  make(real, moves);
  return real.status === 'won';
}

/** Whether the pieces left could still do it, which is what keeps the search short. */
function hopeless(aim, { board, lines, streak, hold, queue }) {
  const left = queue.length + (hold === null ? 0 : 1);
  if (aim.kind === 'lines') return blocks(board) + 4 * left < COLS * (aim.lines - lines);
  if (aim.kind === 'combo') return streak + left < aim.clears;
  if (aim.kind !== 'empty') return false;
  const height = (blocks(board) + 4 * left) / COLS;
  return height % 1 !== 0 || board.findIndex((row) => row.some(Boolean)) < ROWS - height;
}

/**
 * The moves that solve a puzzle, or null when nothing does. Every piece is tried in every place it can be
 * steered to, now or after holding it. `without` leaves out holding, slides or turns under a ledge.
 */
export function solvePuzzle(index, { without } = {}) {
  const game = createPuzzle(index);
  start(game);
  const { aim } = PUZZLES[index];
  const seen = new Set();
  const atTop = (type) => {
    const piece = { type, rotation: 0, x: PIECES[type].spawnX, y: 0 };
    piece.y = HIDDEN - Math.max(...PIECES[type].cells[0].map(([, y]) => y));
    return piece;
  };
  const search = (at, moves) => {
    // The held piece comes back when no other is left.
    const { board, hold, queue } = at.queue.length ? at : { ...at, hold: null, queue: [at.hold] };
    const key = `${flat(board)}|${hold}|${queue}|${at.lines}|${at.streak}`;
    if (queue[0] === null || seen.has(key) || hopeless(aim, at)) return null;
    seen.add(key);
    const [type, ...later] = queue;
    const turns = [{ type, hold, queue: later, first: [] }];
    if (without !== 'hold' && hold !== null) turns.push({ type: hold, hold: type, queue: later, first: ['hold'] });
    else if (without !== 'hold' && later.length) turns.push({ type: later[0], hold: type, queue: later.slice(1), first: ['hold'] });
    for (const turn of turns)
      for (const { piece, path } of placements(board, atTop(turn.type), without)) {
        const result = settle(board, piece);
        const steps = [...moves, ...turn.first, ...path, 'hard'];
        const after = {
          board: result.board, hold: turn.hold, queue: turn.queue,
          lines: at.lines + result.cleared, streak: result.cleared ? at.streak + 1 : 0,
        };
        if (reaches(aim, game, steps, after)) return steps;
        const rest = search(after, steps);
        if (rest) return rest;
      }
    return null;
  };
  return search({ board: game.board, hold: null, queue: [game.current.type, ...game.queue], lines: 0, streak: 0 }, []);
}

/** Lower is tidier: tall columns, buried gaps and a jagged top all count against a place. */
function mess(board, cleared) {
  let holes = 0;
  let total = 0;
  let bumps = 0;
  let before = -1;
  for (let x = 0; x < COLS; x++) {
    let height = 0;
    for (let y = 0; y < ROWS; y++) {
      if (board[y][x]) height ||= ROWS - y;
      else if (height) holes++;
    }
    total += height;
    if (before >= 0) bumps += Math.abs(height - before);
    before = height;
  }
  return 0.51 * total + 0.36 * holes * 2 + 0.18 * bumps - 0.76 * cleared;
}

/** The tidiest place for this piece or the held one, as moves ending in a drop. */
export function bestMoves(game) {
  const options = [{ piece: game.current, first: [] }];
  if (game.canHold) {
    const after = structuredClone(game);
    make(after, ['hold']);
    if (after.status === 'playing') options.push({ piece: after.current, first: ['hold'] });
  }
  let best = null;
  for (const { piece, first } of options)
    for (const { piece: at, path } of placements(game.board, piece)) {
      const { board, cleared } = settle(game.board, at);
      const cost = mess(board, cleared);
      if (!best || cost < best.cost) best = { cost, moves: [...first, ...path, 'hard'] };
    }
  return best?.moves ?? ['hard'];
}

/** Plays on, one piece every `perPiece` milliseconds, until the run ends. */
export function playRun(game, { perPiece = 900, pieces = 2000 } = {}) {
  start(game);
  const moves = [];
  for (let i = 0; i < pieces && game.status === 'playing'; i++) {
    advance(game, perPiece);
    if (game.status !== 'playing') break;
    const next = bestMoves(game);
    make(game, next);
    moves.push(...next);
  }
  return moves;
}
