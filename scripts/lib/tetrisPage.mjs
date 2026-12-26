/**
 * Tetris through its own page: the keys, buttons, gestures and cards a person uses. The rules have unit
 * tests of their own in `src/lib/tetris.test.ts`.
 */
import { createGame, start, SPRINT_LINES } from '../../src/lib/tetris.ts';
import { bestMoves, make, solvePuzzle } from './tetrisAgent.mjs';
import { centerControl, clickControl } from './gameAuditUi.mjs';

const KEY = { left: 'ArrowLeft', right: 'ArrowRight', soft: 'ArrowDown', cw: 'ArrowUp', ccw: 'z', hard: 'Space', hold: 'c' };
const SEED = 2026;

/** The moves of a whole 40-line run, so the page can play it in a moment. */
function sprintMoves() {
  const game = createGame('sprint', SEED);
  start(game);
  const moves = [];
  while (game.status === 'playing') {
    const next = bestMoves(game);
    make(game, next);
    moves.push(...next);
  }
  if (game.status !== 'won') throw new Error('The scripted 40-line run did not finish');
  return moves;
}

export async function checkTetris(page, expect, touch) {
  const state = () => page.evaluate(() => {
    const { status, won, mode, current, hold, pieces, lines, score, puzzle, board } = window.__tetris.state();
    return { status, won, mode, current, hold, pieces, lines, score, puzzle, blocks: board.flat().filter(Boolean).length };
  });
  const canvas = page.locator('[data-tetris-canvas]');
  const card = page.locator('[data-game-card]');
  const answer = page.locator('[data-game-again]');
  /** The buttons of a result only answer once it has been up for a moment. */
  const press = async (button) => { await button.locator('xpath=self::*[not(@aria-disabled)]').waitFor(); await clickControl(button); };
  // A finger uses the buttons under the board, a keyboard the keys.
  const does = async (action) => {
    if (touch) await clickControl(page.locator(`[data-tetris-btn="${action}"]`));
    else await page.keyboard.press(KEY[action]);
  };
  const same = (a, b) => JSON.stringify(a.current) === JSON.stringify(b.current) && a.pieces === b.pieces && a.hold === b.hold && a.score === b.score;

  await page.evaluate(() => localStorage.clear());
  await clickControl(answer);
  await expect(async () => (await state()).status === 'playing', 'Start did not start Tetris');

  // Every move, once.
  let before = await state();
  await does('left');
  await expect(async () => (await state()).current.x === before.current.x - 1, 'Left did not move the piece one column');
  await does('right');
  await does('right');
  await expect(async () => (await state()).current.x === before.current.x + 1, 'Right did not move the piece one column');
  await does('cw');
  await expect(async () => (await state()).current.rotation === 1, 'Turn did not turn the piece');
  await does('soft');
  await expect(async () => (await state()).current.y > before.current.y, 'Down did not lower the piece');
  await does('hold');
  await expect(async () => (await state()).hold === before.current.type, 'Hold did not put the piece aside');
  await does('hard');
  await expect(async () => { const now = await state(); return now.pieces === 1 && now.blocks === 4 && now.score > 0; }, 'Drop did not land the piece');

  // Nothing moves while paused, and what wakes the game is not also a move.
  const pause = page.locator('[data-tetris-pause]');
  await clickControl(pause);
  await expect(async () => (await state()).status === 'paused', 'Pause did not pause Tetris');
  before = await state();
  await page.waitForTimeout(1200);
  await expect(async () => same(before, await state()), 'the piece kept falling while paused');
  await page.evaluate(() => window.__tetris.tick(5000));
  await expect(async () => same(before, await state()), 'the clock kept running while paused');
  await centerControl(canvas);
  const box = await canvas.boundingBox();
  const at = [box.x + box.width / 2, box.y + box.height * 0.06];
  await (touch ? page.touchscreen.tap(...at) : page.mouse.click(...at));
  const woke = async () => { const now = await state(); return now.status === 'playing' && now.pieces === before.pieces && now.current.x === before.current.x && now.current.rotation === before.current.rotation; };
  await expect(woke, 'a tap on the paused board did not resume, or also moved the piece');
  await page.keyboard.press('p');
  await expect(async () => (await state()).status === 'paused', 'P did not pause Tetris');
  await page.keyboard.press('ArrowLeft');
  await expect(woke, 'the key that resumes also moved the piece');

  // The board itself: drag to move, tap to turn, flick down to drop, flick up to hold.
  const column = box.width / 10;
  const stroke = async (dx, dy, steps) => {
    const [x, y] = [box.x + box.width * 0.35, box.y + box.height * 0.45];
    await page.mouse.move(x, y);
    await page.mouse.down();
    if (dx || dy) await page.mouse.move(x + dx, y + dy, { steps });
    await page.mouse.up();
  };
  before = await state();
  await stroke(column * 2.2, 0, 8);
  await expect(async () => { const { current, pieces } = await state(); return current.x === before.current.x + 2 && current.rotation === before.current.rotation && pieces === before.pieces; }, 'dragging two columns did not move the piece two columns');
  await stroke(0, 0);
  await expect(async () => (await state()).current.rotation === (before.current.rotation + 1) % 4, 'a tap on the board did not turn the piece');
  await stroke(0, -90, 2);
  await expect(async () => { const now = await state(); return now.hold === before.current.type && now.pieces === before.pieces; }, 'a flick up did not hold the piece');
  await stroke(0, 110, 2);
  await expect(async () => (await state()).pieces === before.pieces + 1, 'a flick down did not drop the piece');

  // A held key repeats by itself, and stops when it is let go of anywhere.
  if (!touch) {
    await does('hard');
    await page.keyboard.down('ArrowLeft');
    await page.waitForTimeout(500);
    await page.keyboard.up('ArrowLeft');
    await expect(async () => (await state()).current.x <= 0, 'holding Left did not carry the piece to the wall');
    const { x } = (await state()).current;
    await does('right');
    await page.waitForTimeout(250);
    await expect(async () => (await state()).current.x === x + 1, 'the piece kept moving after the key was let go of');
  }

  // Losing: the result is a card, and the next run starts from scratch.
  await page.evaluate(() => window.__tetris.endRun());
  await expect(async () => /stacked to the top|new best/i.test(await card.innerText()), 'losing did not show a result');
  const { score } = await state();
  await expect(async () => (await card.innerText()).includes(score.toLocaleString('en-US')), 'the result does not show the score');
  await press(answer);
  await expect(async () => { const now = await state(); return now.status === 'playing' && now.pieces === 0 && now.blocks === 0; }, 'Play again did not start a fresh run');

  // A puzzle, from the start card: one wrong drop taken back, then solved.
  await clickControl(page.locator('[data-tetris-restart]'));
  await page.selectOption('[data-tetris-pick]', 'puzzle-1');
  await expect(async () => { const now = await state(); return now.mode === 'puzzle' && now.status === 'ready'; }, 'the menu did not open the first puzzle');
  await press(answer);
  before = await state();
  await page.waitForTimeout(700);
  await expect(async () => same(before, await state()), 'a puzzle piece fell by itself');
  await does('hard');
  await clickControl(page.locator('[data-tetris-undo]'));
  await expect(async () => { const now = await state(); return now.blocks === before.blocks && now.pieces === before.pieces; }, 'Undo did not take the piece back');
  for (const move of solvePuzzle(0)) await page.keyboard.press(KEY[move]);
  await expect(async () => (await state()).won, 'the first puzzle was not solved');
  await answer.waitFor();
  await expect(async () => /solved/i.test(await card.innerText()), 'solving a puzzle did not say so');
  await press(answer);
  await expect(async () => { const now = await state(); return now.puzzle === 1 && now.status === 'ready'; }, 'Next puzzle did not open the second one');
  await expect(async () => /solved/.test(await page.locator('[data-tetris-pick] option[value="puzzle-1"]').textContent()), 'the menu does not show which puzzle is solved');

  // Forty lines to the end: a time that is still there after a reload, and harder goals for the next race.
  await page.goto(`/games/tetris/?mode=sprint&seed=${SEED}`);
  await page.waitForFunction(() => Boolean(window.__tetris));
  const goals = () => page.locator('[data-game-card-goals] li').allInnerTexts();
  const first = await goals();
  await page.evaluate((moves) => { const a = window.__tetris; a.start(); a.tick(300); for (const m of moves) { a.press(m); a.release(m); } }, sprintMoves());
  await expect(async () => { const now = await state(); return now.won && now.lines >= SPRINT_LINES; }, 'forty lines did not end the race');
  await expect(async () => /40 lines cleared/.test(await card.innerText()), 'the race has no result');
  await page.reload();
  await page.waitForFunction(() => Boolean(window.__tetris));
  const best = page.locator('[data-tetris-stat]').last();
  await expect(async () => /Best0:00\.\d/.test(await best.textContent()), 'the best time was not remembered');
  await expect(async () => { const next = await goals(); return next.length === 3 && first.length === 3 && !next.some((goal) => first.includes(goal)); }, 'meeting all three goals did not bring three new ones');
  await clickControl(answer);
}
