/**
 * Jetpack Joyride through its own page: the keys, the Fly button, practice, pausing, the cards and what is
 * remembered. The rules have unit tests of their own in `src/lib/jetpackJoyride.test.ts`.
 */
import { DT, createGame, setHold, startGame, step } from '../../src/lib/jetpackJoyride.ts';
import { bestHeight, holdsFor } from './jetpackPilot.mjs';
import { clickControl } from './gameAuditUi.mjs';

/** A won flight, as what is held on every step, so the page can fly it in a moment. */
function wonFlight(flight) {
  const game = createGame({ flight });
  startGame(game);
  const holds = [];
  let y = game.y;
  while (game.status === 'playing') {
    if (holds.length % 6 === 0) y = bestHeight(game, 540, y);
    if (holds.length % 3 === 0) setHold(game, holdsFor(game, y));
    holds.push(game.hold);
    step(game, DT);
  }
  if (game.status !== 'won') throw new Error(`The scripted player did not finish flight ${flight}`);
  return holds;
}

export async function checkJetpack(page, report, touch) {
  /** Waits for a thing to become true, for as long as a slow machine may need. */
  const expect = (condition, message) => report(async () => {
    for (let tries = 0; tries < 60; tries++) { if (await condition()) return true; await page.waitForTimeout(50); }
    return false;
  }, message);
  const state = () => page.evaluate(() => {
    const { status, won, flight, y, vy, d, hold, shield, practice, hits, score, goals } = window.__jetpackJoyride.state();
    return { status, won, flight, y, vy, d, hold, shield, practice, hits, score, met: goals.filter((goal) => goal.met).length };
  });
  const saved = (key) => page.evaluate((name) => localStorage.getItem(name), key);
  const card = page.locator('[data-game-card]');
  const answer = page.locator('[data-game-again]');
  const pause = page.locator('[data-jetpack-pause]');
  const pad = page.locator('[data-jetpack-thrust]');
  /** The buttons of a result only answer once it has been up for a moment. */
  const press = async (button) => { await button.locator('xpath=self::*[not(@aria-disabled)]').waitFor(); await clickControl(button); };
  // A finger holds the button under the board, a keyboard holds Space.
  let box = null;
  const down = async () => {
    if (!touch) { await page.keyboard.down('Space'); return; }
    await pad.scrollIntoViewIfNeeded();
    box = await pad.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
  };
  const up = () => (touch ? page.mouse.up() : page.keyboard.up('Space'));

  await page.evaluate(() => { localStorage.clear(); window.__jetpackJoyride.load(1); });
  await clickControl(answer);
  await expect(async () => (await state()).status === 'playing', 'Start did not start a flight');

  // Hold to rise, let go to fall. Read from the board itself, at the game's own speed.
  await down();
  const low = (await state()).y;
  await expect(async () => { const s = await state(); return s.hold && s.y < low - 40; }, 'holding did not lift the flyer');
  await up();
  const high = (await state()).y;
  await expect(async () => { const s = await state(); return !s.hold && s.y > high + 40; }, 'letting go did not let the flyer fall');

  // Pausing stops the world and lets go of the jet, even with the key still down.
  await page.evaluate(() => { window.__jetpackJoyride.load(1); window.__jetpackJoyride.start(); });
  if (!touch) await page.keyboard.down('Space');
  await clickControl(pause);
  if (!touch) await page.keyboard.up('Space');
  await expect(async () => { const s = await state(); return s.status === 'paused' && !s.hold; }, 'Pause did not pause, or kept the jet on');
  const { d } = await state();
  await page.waitForTimeout(200);
  await expect(async () => (await state()).d === d, 'the flight went on while it was paused');
  await clickControl(pause);
  await expect(async () => (await state()).status === 'playing', 'Pause did not resume');

  // One press to rise, one more to fall, for anyone who cannot hold.
  await page.evaluate(() => window.__jetpackJoyride.pause());
  await clickControl(page.locator('[data-jetpack-tap]'));
  await page.evaluate(() => { window.__jetpackJoyride.load(1); window.__jetpackJoyride.start(); });
  await down(); await up();
  await expect(async () => (await state()).hold, 'one tap did not turn the jet on');
  await down(); await up();
  await expect(async () => !(await state()).hold, 'a second tap did not turn it off');
  await page.evaluate(() => window.__jetpackJoyride.pause());
  await clickControl(page.locator('[data-jetpack-tap]'));

  // Practice goes on after a hit and remembers nothing.
  await clickControl(page.locator('[data-jetpack-practice]'));
  await page.evaluate(() => { window.__jetpackJoyride.start(); for (let i = 0; i < 90 && window.__jetpackJoyride.state().status === 'playing'; i++) window.__jetpackJoyride.tick(60); });
  await expect(async () => { const s = await state(); return s.won && s.practice && s.hits > 2; }, 'practice did not reach the exit after some hits');
  await expect(async () => (await card.innerText()).includes('Practice done'), 'practice did not say that it was practice');
  await expect(async () => (await saved('khc-jetpack-joyride-progress')) === null, 'practice was remembered as a real flight');
  await clickControl(page.locator('[data-jetpack-practice]'));

  // A whole flight, won, remembered, and followed by the next one.
  await page.evaluate((holds) => {
    const game = window.__jetpackJoyride;
    game.load(1); game.start();
    for (const hold of holds) { game.hold(hold); game.tick(1); }
  }, wonFlight(1));
  await expect(async () => { const s = await state(); return s.won && s.hits <= 1; }, 'the scripted flight was not won in the page');
  await expect(async () => (await card.innerText()).includes('You made it') && (await card.locator('li').count()) === 3, 'the result card did not show the flight and its three goals');
  await expect(async () => (JSON.parse((await saved('khc-jetpack-joyride-progress')) ?? '[0]')[0] & 8) === 8, 'the won flight was not remembered');
  await press(answer);
  await expect(async () => { const s = await state(); return s.flight === 2 && s.status === 'ready'; }, 'Next flight did not bring the next flight');

  // Endless keeps a best score of its own.
  await page.locator('[data-jetpack-mode]').selectOption('endless');
  await clickControl(answer);
  await page.evaluate(() => { window.__jetpackJoyride.tick(60); window.__jetpackJoyride.endRun(); });
  await expect(async () => { const s = await state(); return s.status === 'over' && !s.won && s.score > 0; }, 'a hit without a shield did not end the run');
  await expect(async () => Number(await saved('khc-jetpack-joyride-best-v3')) === (await state()).score, 'the endless best was not remembered');
  await press(answer);
  await expect(async () => (await state()).status === 'playing', 'Try again did not start a new run');
}
