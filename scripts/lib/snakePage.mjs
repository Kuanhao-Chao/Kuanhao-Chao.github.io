/**
 * Snake through its own page: the keys, swipes and arrow buttons, pausing, practice, the cards and what is
 * remembered. The rules have unit tests of their own in `src/lib/snake.test.ts`.
 */
import { MOTIFS, createGame, startGame, step, turn } from '../../src/lib/snake.ts';
import { nextTurn } from './snakePilot.mjs';
import { clickControl } from './gameAuditUi.mjs';

const SEED = 3;
/** A scripted run, as one turn (or none) for every step, so the page can play it in a moment. */
function scriptedRun(garden, enough) {
  const game = createGame({ garden, seed: SEED });
  startGame(game);
  const turns = [];
  while (game.status === 'playing' && !enough(game) && turns.length < 4000) {
    const dir = nextTurn(game, garden === 'motif' ? MOTIFS[game.motif].letters[game.matched] : null);
    turns.push(dir);
    if (dir) turn(game, dir);
    step(game);
  }
  if (!enough(game)) throw new Error(`The scripted player did not finish garden ${garden}`);
  return { turns, score: game.score };
}

export async function checkSnake(page, report, touch) {
  /** Waits for a thing to become true, for as long as a slow machine may need. */
  const expect = (condition, message) => report(async () => {
    for (let tries = 0; tries < 60; tries++) { if (await condition()) return true; await page.waitForTimeout(50); }
    return false;
  }, message);
  const state = () => page.evaluate(() => {
    const { status, won, garden, dir, turns, steps, snake, score, practice, motifs, eaten } = window.__snake.state();
    return { status, won, garden, dir, turns, steps, head: snake[0], score, practice, motifs, eaten };
  });
  const saved = (key) => page.evaluate((name) => localStorage.getItem(name), key);
  const card = page.locator('[data-game-card]');
  const answer = page.locator('[data-game-again]');
  const pause = page.locator('[data-snake-pause]');
  const canvas = page.locator('[data-snake-canvas]');
  /** The buttons of a result only answer once it has been up for a moment. */
  const press = async (button) => { await button.locator('xpath=self::*[not(@aria-disabled)]').waitFor(); await clickControl(button); };
  const play = (garden, turns) => page.evaluate(([garden, seed, turns]) => {
    const game = window.__snake;
    game.load(garden, seed); game.start();
    for (const dir of turns) { if (dir) game.turn(dir); game.tick(1); }
  }, [garden, SEED, turns]);

  await page.evaluate(() => { localStorage.clear(); window.__snake.load(1, 3); });
  await clickControl(answer);
  await expect(async () => (await state()).status === 'playing', 'Start did not start a garden');

  // One turn, by the arrows under the board or by a key, at the game's own speed.
  if (touch) await clickControl(page.locator('[data-snake-dir="up"]')); else await page.keyboard.press('ArrowUp');
  await expect(async () => { const s = await state(); return s.dir === 'up' && s.steps > 0; }, 'the snake did not turn up');

  // A swipe, and a second one without lifting.
  await page.evaluate(() => { window.__snake.load(1, 3); window.__snake.start(); });
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 40, { steps: 3 });
  await expect(async () => (await state()).dir === 'down', 'a swipe down did not turn the snake');
  await page.mouse.move(x - 60, y + 40, { steps: 3 });
  await expect(async () => (await state()).dir === 'left', 'a second swipe in the same touch did not turn the snake');
  await page.mouse.up();

  // Pausing stops the world.
  await page.evaluate(() => { window.__snake.load(1, 3); window.__snake.start(); });
  await clickControl(pause);
  await expect(async () => (await state()).status === 'paused', 'Pause did not pause');
  const { steps } = await state();
  await page.waitForTimeout(350);
  await expect(async () => (await state()).steps === steps, 'the snake went on while the game was paused');
  await clickControl(pause);
  await expect(async () => (await state()).status === 'playing', 'Pause did not resume');

  // Practice only stops at a wall, and remembers nothing.
  await clickControl(page.locator('[data-snake-practice]'));
  await page.evaluate(() => { window.__snake.start(); window.__snake.tick(60); });
  await expect(async () => { const s = await state(); return s.practice && s.status === 'playing' && s.head.x === 16; }, 'practice did not wait at the edge');
  await expect(async () => (await saved('khc-snake-progress-v3')) === null, 'practice was remembered as a real run');
  await clickControl(page.locator('[data-snake-practice]'));

  // A whole garden, won, remembered, and followed by the next one.
  const run = scriptedRun(1, (game) => game.status === 'won');
  await play(1, run.turns);
  await expect(async () => { const s = await state(); return s.won && s.score === run.score; }, 'the scripted garden was not won in the page');
  await expect(async () => (await card.innerText()).includes('Garden cleared') && (await card.locator('li').count()) === 3, 'the result card did not show the garden and its three goals');
  await expect(async () => (JSON.parse((await saved('khc-snake-progress-v3')) ?? '[0]')[0] & 8) === 8, 'the cleared garden was not remembered');
  await press(answer);
  await expect(async () => { const s = await state(); return s.garden === 2 && s.status === 'ready'; }, 'Next garden did not bring the next garden');

  // Motif Hunt shows its letters as text, and keeps a best of its own.
  await page.locator('[data-snake-mode]').selectOption('motif');
  await expect(async () => (await page.locator('[data-snake-letters]').innerText()).replace(/\s/g, '') === MOTIFS[0].letters, 'the motif is not spelled above the board');
  await play('motif', scriptedRun('motif', (game) => game.motifs === 1 && game.eaten > 3).turns);
  await expect(async () => (await state()).motifs === 1, 'the scripted player did not find a motif in the page');
  await page.evaluate(() => window.__snake.endRun());
  await expect(async () => { const s = await state(); return s.status === 'over' && !s.won && s.score > 0; }, 'a second blocked step did not end the run');
  await expect(async () => Number(await saved('khc-snake-motif-v3')) === (await state()).score, 'the Motif Hunt best was not remembered');
  await press(answer);
  await expect(async () => (await state()).status === 'playing', 'Try again did not start a new run');
}
