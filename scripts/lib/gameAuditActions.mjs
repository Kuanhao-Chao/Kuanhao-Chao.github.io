import assert from 'node:assert/strict';
import { centerControl, clickControl } from './gameAuditUi.mjs';

/** Where EcoRI goes before each wave of the first mission. */
const WINS_FIRST = [[[7, 2], [7, 3]], [], [[7, 5]], []];

/** Exercise keyboard steering without mistaking an auto-paused run for play. */
export async function checkGenomeKeyboardSteering(page) {
  await page.locator('[data-game-root]').focus();
  if (await page.evaluate(() => window.__genomeJumper.state().status === 'paused')) {
    await clickControl(page.locator('[data-jumper-pause]'));
    await page.locator('[data-game-root]').focus();
  }
  await page.keyboard.down('ArrowRight');
  try {
    await page.waitForFunction(() => window.__genomeJumper.state().status === 'playing' && window.__genomeJumper.state().steering === 1);
    await page.evaluate(() => window.__genomeJumper.tick(12));
    assert.ok(await page.evaluate(() => window.__genomeJumper.state().player.vx > 0), 'Keyboard steering did not accelerate right');
  } finally {
    await page.keyboard.up('ArrowRight');
  }
}

/** Exercise the real pause control, observing the public runner state. */
export async function checkDinoPauseResume(page) {
  const pause = page.locator('[data-dino-pause]');
  // Blur legitimately auto-pauses. Resume explicitly before testing Pause; a
  // manual physics tick is not evidence that the animation loop is running.
  if (await pause.getAttribute('aria-label') === 'Resume') await clickControl(pause);
  await page.waitForFunction(() => window.__dinoRun.isRunning());
  assert.equal(await pause.getAttribute('aria-label'), 'Pause');
  await clickControl(pause);
  await page.waitForFunction(() => window.__dinoRun.status() === 'playing' && !window.__dinoRun.isRunning());
  assert.equal(await pause.getAttribute('aria-label'), 'Resume');
  const distance = await page.evaluate(() => window.__dinoRun.state().distance);
  // Sample over elapsed real time, without the manual tick API which bypasses pause.
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(() => window.__dinoRun.state().distance), distance, 'Paused Dino distance kept advancing');
  await clickControl(pause);
  await page.waitForFunction(() => window.__dinoRun.isRunning());
  await page.waitForFunction(before => window.__dinoRun.state().distance > before, distance);
  assert.equal(await pause.getAttribute('aria-label'), 'Pause');
}

/** Choose a square, then a defense; look at it, upgrade it, and take it back. All through the page. */
export async function checkPhagePlacement(page, touch) {
  const canvas = page.locator('[data-phage-canvas]');
  const state = () => page.evaluate(() => window.__phageDefense.state());
  const square = async (c, r) => {
    await centerControl(canvas);
    const { x, y } = await page.evaluate(([c, r]) => window.__phageDefense.where(c, r), [c, r]);
    await (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  };
  if ((await state()).status === 'ready') await clickControl(page.locator('[data-game-again]'));
  await page.waitForFunction(() => window.__phageDefense.state().status === 'playing');
  const { energy } = await state();

  await square(6, 2);
  assert.deepEqual((await state()).spot, [6, 2], 'The square that was pressed is not the one chosen');
  assert.equal((await state()).towers.length, 0, 'Choosing a square already built something');
  await clickControl(page.locator('[data-phage-tower="ecori"]'));
  assert.deepEqual((await state()).towers.map(({ kind, c, r }) => [kind, c, r]), [['ecori', 6, 2]], 'EcoRI was not built on the chosen square');

  await square(6, 2);
  await page.locator('[data-phage-upgrade]').waitFor({ state: 'visible' });
  await clickControl(page.locator('[data-phage-upgrade]'));
  assert.equal((await state()).towers[0].level, 2, 'Upgrade did not raise the level');
  await clickControl(page.locator('[data-phage-aim]'));
  assert.equal((await state()).towers[0].aim, 'strong', 'Aim did not change');
  await clickControl(page.locator('[data-phage-recycle]'));
  assert.equal((await state()).towers.length, 0, 'Recycle left the defense standing');
  assert.equal((await state()).energy, energy, 'Recycling before the wave did not give everything back');

  // The other way round: the defense first, then the square.
  await clickControl(page.locator('[data-phage-tower="ecori"]'));
  await square(6, 2);
  assert.equal((await state()).towers.length, 1, 'A defense in hand was not built on the next square');
}

/** Wins the first mission by pressing the page's own buttons; only the waiting is skipped. */
export async function winFirstPhageMission(page, touch) {
  const canvas = page.locator('[data-phage-canvas]');
  await page.evaluate(() => window.__phageDefense.load(1));
  await clickControl(page.locator('[data-game-again]'));
  for (const spots of WINS_FIRST) {
    for (const [c, r] of spots) {
      await centerControl(canvas);
      const { x, y } = await page.evaluate(([c, r]) => window.__phageDefense.where(c, r), [c, r]);
      await (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
      await clickControl(page.locator('[data-phage-tower="ecori"]'));
    }
    await clickControl(page.locator('[data-phage-send]'));
    assert.equal(await page.evaluate(() => { const game = window.__phageDefense; for (let i = 0; i < 400 && game.state().active; i++) game.tick(30); return game.state().active; }), false, 'The wave did not end');
  }
  assert.equal(await page.evaluate(() => window.__phageDefense.state().won), true, 'The first mission was not won');
  await page.waitForFunction(() => document.querySelector('[data-game-card-title]')?.textContent === 'The cell is safe');
}
