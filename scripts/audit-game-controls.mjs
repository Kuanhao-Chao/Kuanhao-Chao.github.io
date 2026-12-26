/**
 * How the browser games start, end and take the keyboard. Each check here is a bug that was live:
 * Space scrolled the page instead of starting, one key after losing threw the result away, Restart
 * kept the keyboard, boards began below the first screen, and the site search lost its arrow keys.
 *
 * GAME_UI_AUDIT_BASE_URL=<address> uses a running server, GAME_UI_AUDIT_OFFLINE=1 a finished build.
 * GAME_CONTROLS_GAMES=<slug,slug> and GAME_CONTROLS_BROWSERS=<name,name> narrow the run.
 */
import { createServer } from 'node:net';
import process from 'node:process';
import { chromium, webkit, firefox } from 'playwright';
import { newAuditContext } from './lib/builtSiteBrowser.mjs';
import { startPreview } from './lib/previewServer.mjs';
import { waitForPageReady } from './lib/gameAuditUi.mjs';

const RESTART_DELAY_MS = 600;
const engines = { chromium, webkit, firefox };
const list = (name, fallback) => (process.env[name] ?? fallback).split(',').map((s) => s.trim()).filter(Boolean);

/** `start` is the key a new visitor presses; `move` are keys still being pressed when a run ends. */
const games = [
  { slug: 'dino-run', api: '__dinoRun', canvas: '[data-dino-canvas]', start: ' ', move: ['ArrowUp', 'ArrowDown', 'w'], restart: '[data-dino-restart]', frame: true, goals: 3 },
  { slug: 'genome-jumper', api: '__genomeJumper', canvas: '[data-jumper-canvas]', start: ' ', move: ['ArrowLeft', 'd'], restart: '[data-jumper-restart]', frame: true, goals: 4 },
  { slug: 'proofreader', api: '__proofreader', canvas: '[data-proof-canvas]', start: 'Enter', move: ['w', 'ArrowLeft', 'f'], restart: '[data-proof-restart]', frame: true, webgl: true },
  { slug: 'proofreader-classic', api: '__proofreaderClassic', canvas: '[data-proofclassic-canvas]', start: ' ', move: ['w', 'ArrowLeft', 'f'], restart: '[data-proofclassic-restart]', frame: true },
  { slug: 'snake', api: '__snake', canvas: '[data-snake-canvas]', start: 'ArrowUp', move: ['ArrowUp', 'w'], restart: '[data-snake-restart]', frame: true, goals: 3, query: '?garden=1' },
  { slug: 'jetpack-joyride', api: '__jetpackJoyride', canvas: '[data-jetpack-canvas]', start: ' ', move: ['ArrowUp', 'w'], restart: '[data-jetpack-restart]', frame: true, goals: 3 },
  { slug: 'crispr-commander', api: '__crisprCommander', canvas: '[data-crispr-canvas]', start: ' ', move: ['ArrowLeft', 'ArrowRight', 'e'], restart: '[data-crispr-restart]', frame: true, goals: 3 },
  { slug: 'phage-defense', api: '__phageDefense', canvas: '[data-phage-canvas]', start: ' ', move: ['ArrowLeft', 'ArrowUp', '1', 'a'], restart: '[data-phage-restart]', frame: true, goals: 3 },
  { slug: 'tetris', api: '__tetris', canvas: '[data-tetris-canvas]', start: ' ', move: ['ArrowLeft', 'ArrowUp', 'c', 'x'], restart: '[data-tetris-restart]', frame: true, goals: 3 },
  { slug: '2048', api: '__game2048', canvas: '[data-2048-grid]', start: 'ArrowLeft', turnBased: true },
];
const desktops = [[1440, 900], [1280, 720]];
const phones = [[390, 844], [390, 664]];

const failures = [];
const check = (scope, ok, message) => { if (!ok) { failures.push(`${scope}: ${message}`); console.error(`[game-controls] FAIL ${scope}: ${message}`); } };
const status = (page, game) => page.evaluate((api) => window[api].state().status, game.api);
/**
 * Call before the press. The page notes a run the moment it starts, because one can also be over before a slow
 * machine looks: with Up as its first key, Snake meets the wall after 1.4 seconds.
 */
const watchStart = (page, game) => page.evaluate((api) => {
  window.__runStarted = false;
  const look = () => { if (window[api].state().status === 'playing') window.__runStarted = true; else requestAnimationFrame(look); };
  look();
}, game.api);
/** Waits for a run to start: a tap can take a quarter of a second in Firefox, and a key four seconds in software 3D. */
const starts = (page) => page.waitForFunction(() => window.__runStarted, undefined, { timeout: 15_000 })
  .then(() => true, (error) => { if (error.name === 'TimeoutError') return false; throw error; });
const scrollTop = (page) => page.evaluate(() => Math.round(scrollY));

async function open(context, baseURL, game, query = game.query ?? '?seed=2026') {
  const page = await context.newPage();
  // GitHub's runner draws 3D in software, where one key press can take four seconds to arrive.
  const slow = Number(process.env.GAME_CONTROLS_CPU_THROTTLE);
  if (slow && context.browser().browserType().name() === 'chromium')
    await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: slow });
  await page.goto(`${baseURL}/games/${game.slug}/${query}`, { waitUntil: 'load' });
  await page.waitForFunction((api) => Boolean(window[api]), game.api);
  await waitForPageReady(page);
  return page;
}

/** Put the board where a visitor would have it, without focusing or clicking anything. */
const showBoard = (page, game) => page.evaluate((selector) => {
  document.querySelector(selector).scrollIntoView({ block: 'center', behavior: 'instant' });
  document.activeElement?.blur?.();
}, game.canvas);

async function endRun(page, game, thenPress = '') {
  const after = await page.evaluate(([api, slug, canvas, key]) => {
    const game = window[api];
    // In the same step as the loss: a key sent from out here can arrive seconds later on a slow machine.
    const press = () => {
      if (key) document.querySelector(canvas).dispatchEvent(new KeyboardEvent('keydown', { key, code: 'Space', bubbles: true, cancelable: true }));
      return game.state().status;
    };
    if (game.endRun) {
      if (game.state().status === 'ready') (game.start ?? game.jump)();
      game.endRun();
      return press();
    }
    game.tick(36_000);
    return press();
  }, [game.api, game.slug, game.canvas, thenPress]);
  if (!thenPress && after !== 'over') throw new Error(`${game.slug}: could not end the run`);
  return after;
}

/** The pause runs from the frame that shows the result, and a slow machine takes its time over that. */
async function resultReadable(page) {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await page.waitForTimeout(RESTART_DELAY_MS + 150);
}

async function arrival(context, baseURL, scope, game) {
  const page = await open(context, baseURL, game, game.turnBased ? '' : undefined);
  if (!game.frame) await showBoard(page, game);
  const top = await scrollTop(page);
  const before = await page.evaluate((api) => JSON.stringify(window[api].state()), game.api);
  if (!game.turnBased) await watchStart(page, game);
  await page.keyboard.press(game.start === ' ' ? 'Space' : game.start);
  // 2048 deals at random, and two tiles already on the left have no move to the left.
  if (game.turnBased) await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(120);
  check(scope, await scrollTop(page) === top, `${JSON.stringify(game.start)} on arrival scrolled the page`);
  if (game.turnBased) check(scope, before !== await page.evaluate((api) => JSON.stringify(window[api].state()), game.api), 'the arrow keys did not make a move');
  else check(scope, await starts(page), `${JSON.stringify(game.start)} on arrival did not start the game`);
  await page.close();
}

/** The page keeps its own keys: search, and scrolling once the board is out of sight. */
async function pageKeys(context, baseURL, scope, game) {
  const page = await open(context, baseURL, game);
  // A short window, so there is page left to scroll once only a strip of the board is showing.
  await page.setViewportSize({ width: 1440, height: 560 });
  const [top, room, showing] = await page.evaluate((selector) => {
    const board = document.querySelector(selector).getBoundingClientRect();
    window.scrollTo({ top: board.bottom + scrollY - board.height * 0.2, behavior: 'instant' });
    const now = document.querySelector(selector).getBoundingClientRect();
    return [Math.round(scrollY), document.documentElement.scrollHeight - innerHeight - scrollY, now.bottom / now.height];
  }, game.canvas);
  if (room < 40 || showing > 0.4) throw new Error(`${scope}: could not scroll the board away (${Math.round(room)}px left, ${showing.toFixed(2)} showing)`);
  await page.evaluate(() => addEventListener('keydown', (event) => setTimeout(() => {
    window.__spacePress = `sent to ${event.target.tagName}, ${event.defaultPrevented ? 'taken by the page' : 'left to the browser'}`;
  }), { capture: true, once: true }));
  await page.keyboard.press('Space');
  const scrolled = await page.waitForFunction((from) => scrollY > from + 1, top, { timeout: 10_000 }).then(() => true, () => false);
  check(scope, scrolled, `Space no longer scrolls the page away from the board (${await page.evaluate(() => window.__spacePress ?? 'never arrived')})`);
  check(scope, await status(page, game) === 'ready', 'Space started a game that was off screen');

  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.keyboard.press('ControlOrMeta+k');
  const input = page.locator('#palette-input, [data-palette-input], dialog[open] input').first();
  await input.waitFor({ state: 'visible' });
  await input.fill('a');
  const selected = () => page.evaluate(() => [...document.querySelectorAll('.palette-item')].findIndex((item) => item.classList.contains('is-selected')));
  // The list is drawn again as its index arrives, which puts the choice back at the top. Let it settle first.
  await page.waitForFunction(() => {
    const now = [...document.querySelectorAll('.palette-item')].map((item) => item.textContent).join('|');
    if (now !== window.__paletteWas) { window.__paletteWas = now; window.__paletteAt = performance.now(); }
    return document.querySelectorAll('.palette-item').length > 1 && performance.now() - window.__paletteAt > 300;
  });
  const first = await selected();
  await page.keyboard.press('ArrowDown');
  const moved = await page.waitForFunction((next) => [...document.querySelectorAll('.palette-item')].findIndex((item) => item.classList.contains('is-selected')) === next, first + 1, { timeout: 5000 }).then(() => true, () => false);
  check(scope, moved, 'arrow keys do not move through the search results on a game page');
  check(scope, await status(page, game) === 'ready', 'typing in search reached the game');
  await page.close();
}

async function afterLosing(context, baseURL, scope, game) {
  const page = await open(context, baseURL, game);
  await showBoard(page, game);
  await page.locator(game.canvas).focus().catch(() => {});
  check(scope, await endRun(page, game, ' ') === 'over', 'Space straight after losing threw the result away');
  await resultReadable(page);
  for (const key of game.move) {
    await page.keyboard.press(key);
    check(scope, await status(page, game) === 'over', `${key} after losing started a new run`);
  }
  await watchStart(page, game);
  await page.keyboard.press('Space');
  check(scope, await starts(page), 'Space does not start another run once the result has been shown');
  await page.close();
}

async function tapAfterLosing(context, baseURL, scope, game) {
  const page = await open(context, baseURL, game);
  await showBoard(page, game);
  await endRun(page, game);
  await resultReadable(page);
  const box = await page.locator(game.canvas).boundingBox();
  await page.touchscreen.tap(box.x + box.width * 0.12, box.y + box.height * 0.9);
  await page.waitForTimeout(120);
  check(scope, await status(page, game) === 'over', 'a steering tap on the board after losing started a new run');
  await watchStart(page, game);
  await page.locator('[data-game-again]:visible, [data-arcade-primary]:visible').first().tap({ timeout: 20_000 })
    .catch(() => check(scope, false, 'the result has no Play again button'));
  check(scope, await starts(page), 'Play again did not start a run');
  await page.close();
}

async function focusAfterRestart(context, baseURL, scope, game) {
  const page = await open(context, baseURL, game);
  await showBoard(page, game);
  await page.locator(game.restart).first().click();
  check(scope, await page.evaluate((selector) => document.activeElement === document.querySelector(selector), game.canvas),
    'Restart kept the keyboard instead of giving it to the board');
  await endRun(page, game);
  if (game.goals) check(scope, await page.locator('[data-game-card-goals]:not([hidden]) li').count() === game.goals, `the result does not list ${game.goals} goals`);
  const clipped = await page.evaluate(() => {
    const card = document.querySelector('.game-overlay:not([hidden]) .game-card');
    return card ? card.parentElement.scrollHeight - card.parentElement.clientHeight : -1;
  });
  check(scope, clipped === 0, clipped < 0 ? 'no result is shown' : `the result is ${clipped}px taller than the board`);
  await page.close();
}

async function boardFits(context, baseURL, scope, game, [width, height]) {
  const page = await open(context, baseURL, game);
  const seen = await page.evaluate((selector) => {
    const box = document.querySelector(selector).getBoundingClientRect();
    const controls = [...document.querySelectorAll('.game-touch button, .tetris-keys button, .jetpack-thrust, .snake-pad button, .jumper-fire, .proof-touch-actions button, [data-game-again], [data-arcade-primary]')]
      .filter((el) => el.checkVisibility({ visibilityProperty: true })).map((el) => ({ name: el.textContent.trim(), box: el.getBoundingClientRect() }));
    return { top: Math.round(box.top), bottom: Math.round(box.bottom), width: Math.round(box.width), scroll: scrollY,
      below: controls.filter(({ box }) => box.bottom > innerHeight).map(({ name }) => name),
      small: controls.filter(({ box }) => box.width < 44 || box.height < 44).map(({ name }) => name),
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  }, game.canvas);
  check(scope, seen.scroll === 0 && seen.bottom <= height, `the board ends at ${seen.bottom}px in a ${width}×${height} window`);
  check(scope, !seen.below.length, `below the first screen: ${seen.below.join(', ')}`);
  check(scope, !seen.small.length, `smaller than 44px: ${seen.small.join(', ')}`);
  check(scope, seen.overflow <= 1, `the page is ${seen.overflow}px wider than the window`);
  await page.close();
}

/** The smallest windows a phone has, upright and on its side. */
const smallest = [[320, 568], [360, 640], [375, 553], [390, 664], [568, 320], [664, 390]];

/** A card in front of a small board must still show all of its main button, before a game and after one. */
async function cardFits(context, baseURL, scope, game) {
  const page = await open(context, baseURL, game);
  const cut = () => page.evaluate(() => {
    const overlay = document.querySelector('.game-overlay:not([hidden])');
    if (!overlay) return null;
    const board = overlay.getBoundingClientRect();
    const cut = [...overlay.querySelectorAll('h2, [data-game-again]')].filter((el) => {
      const box = el.getBoundingClientRect();
      return box.top < board.top || box.bottom > board.bottom;
    }).map((el) => el.textContent.trim());
    const card = overlay.querySelector('.game-card')?.getBoundingClientRect().height ?? 0;
    return { cut, room: Math.round(board.height - 2 * parseFloat(getComputedStyle(overlay).paddingTop) - card) };
  });
  for (const [when, prepare] of [['ready', async () => {}], ['result', () => endRun(page, game)]]) {
    await prepare();
    const seen = await cut();
    if (seen) check(scope, !seen.cut.length, `the ${when} card is cut off: ${seen.cut.join(', ')}`);
    else if (when === 'result') check(scope, false, 'no result is shown');
    // Another computer's fonts can be a little taller than these.
    if (seen && when === 'result') check(scope, seen.room >= 6, `the result fills its board, with ${seen.room}px to spare`);
  }
  await page.close();
}

async function auditGame(browser, name, baseURL, game) {
  const desktop = await newAuditContext(browser, { baseURL, viewport: { width: 1440, height: 900 } });
  const phone = await newAuditContext(browser, { baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, ...(name === 'firefox' ? {} : { isMobile: true }) });
  try {
    const scope = (part) => `${name}/${game.slug}/${part}`;
    if (game.webgl && name === 'firefox') {
      const probe = await desktop.newPage();
      const ok = await probe.evaluate(() => Boolean(document.createElement('canvas').getContext('webgl2')));
      await probe.close();
      if (!ok) return console.log(`[game-controls] ${name}/${game.slug}: no WebGL2 in this browser, skipped`);
    }
    await arrival(desktop, baseURL, scope('arrival'), game);
    if (game.turnBased) return;
    await pageKeys(desktop, baseURL, scope('page keys'), game);
    await afterLosing(desktop, baseURL, scope('after losing'), game);
    await focusAfterRestart(desktop, baseURL, scope('restart'), game);
    await focusAfterRestart(phone, baseURL, scope('phone, restart'), game);
    await tapAfterLosing(phone, baseURL, scope('phone, after losing'), game);
    // The games on the shared card (the older ones still bring their own).
    if (game.goals) for (const [width, height] of smallest) {
      const context = await newAuditContext(browser, { baseURL, viewport: { width, height }, hasTouch: true, ...(name === 'firefox' ? {} : { isMobile: true }) });
      try { await cardFits(context, baseURL, scope(`${width}×${height}, card`), game); } finally { await context.close(); }
    }
    for (const [size, touch] of [...desktops.map((s) => [s, false]), ...phones.map((s) => [s, true])]) {
      const context = await newAuditContext(browser, { baseURL, viewport: { width: size[0], height: size[1] }, hasTouch: touch });
      try { await boardFits(context, baseURL, scope(size.join('×')), game, size); } finally { await context.close(); }
    }
  } catch (error) {
    if (!browser.isConnected()) throw error;
    failures.push(`${name}/${game.slug}: ${error.stack ?? error}`);
  } finally {
    await desktop.close(); await phone.close();
  }
}

async function freePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

const wanted = list('GAME_CONTROLS_GAMES', games.map((game) => game.slug).join(','));
const chosen = games.filter((game) => wanted.includes(game.slug));
if (chosen.length !== wanted.length) throw new Error(`Unknown game in GAME_CONTROLS_GAMES: ${wanted}`);
const browsers = list('GAME_CONTROLS_BROWSERS', 'chromium,webkit');
const preview = process.env.GAME_UI_AUDIT_BASE_URL ? null : await startPreview({ port: await freePort(), route: '/games/dino-run/' });
const baseURL = process.env.GAME_UI_AUDIT_BASE_URL ?? preview.baseURL;
try {
  await Promise.all(browsers.map(async (name) => {
    // Three games at a time, each in a browser of its own: pages of one browser share its graphics
    // process, and the 3D game kept another page's scroll from moving for four seconds.
    const queue = [...chosen];
    await Promise.all(Array.from({ length: Math.min(3, queue.length) }, async () => {
      while (queue.length) {
        const game = queue.shift();
        // Software 3D takes the whole browser down now and then on GitHub's runner. Ask once more in a new one.
        for (let tries = 1; ; tries++) {
          const browser = await engines[name].launch();
          // Nothing asked of a dead browser ever answers, so its end has to be listened for.
          const died = new Promise((done, fail) => browser.once('disconnected', () => fail(new Error('the browser crashed'))));
          died.catch(() => {});
          try { await Promise.race([auditGame(browser, name, baseURL, game), died]); await Promise.race([browser.close(), died]).catch(() => {}); break; } catch (error) {
            if (browser.isConnected()) throw error;
            for (let i = failures.length - 1; i >= 0; i--) if (failures[i].startsWith(`${name}/${game.slug}/`)) failures.splice(i, 1);
            console.log(`[game-controls] ${name}/${game.slug}: the browser crashed${tries === 1 ? ', asking once more in a new one' : ' again'}`);
            if (tries === 2) { failures.push(`${name}/${game.slug}: the browser crashed twice`); break; }
          }
        }
      }
    }));
  }));
} finally { await preview?.stop(); }
if (failures.length) {
  console.error(`Game controls audit failed with ${failures.length} issue(s):`);
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exitCode = 1;
} else console.log(`Game controls audit passed: ${chosen.length} games in ${browsers.join(' and ')}.`);
