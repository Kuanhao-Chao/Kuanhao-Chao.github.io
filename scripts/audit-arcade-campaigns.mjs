/** Local/manual only: actual input witnesses for all twelve campaign stages of the two Proofreaders. */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, webkit } from 'playwright';
import { newAuditContext } from './lib/builtSiteBrowser.mjs';
import { startPreview } from './lib/previewServer.mjs';
import { clickControl, waitForPageReady } from './lib/gameAuditUi.mjs';
import { driveProofreader3D } from './lib/proofreaderAgent.mjs';
import { driveProofreaderClassic } from './lib/proofreaderClassicAgent.mjs';

const registry = [
  { slug: 'proofreader', game: 'proofreader', api: '__proofreader', prefix: 'proof' },
  { slug: 'proofreader-classic', game: 'proofreader-classic', api: '__proofreaderClassic', prefix: 'proofclassic' },
];
const evidence = process.env.ARCADE_UI_EVIDENCE ?? '/tmp/khc-arcade-campaigns';

async function campaignCheck(browser, baseURL, engine, game) {
  const context = await newAuditContext(browser, { viewport: { width: 1440, height: 1000 }, baseURL });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto(`/games/${game.slug}/`, { waitUntil: 'networkidle' });
    await page.waitForFunction((name) => Boolean(window[name]), game.api);
    await waitForPageReady(page);
    if (process.env.ARCADE_UI_DIFFICULTY === 'expert')
      await page.locator('[data-arcade-difficulty]').selectOption('expert');
    await clickControl(page.locator('[data-arcade-primary]'));
    for (let stage = 1; stage <= 6; stage++) {
      const result =
        game.game === 'proofreader'
          ? await page.evaluate(driveProofreader3D)
          : await page.evaluate(driveProofreaderClassic);
      console.log(`[arcade] ${engine}/${game.slug}/stage-${stage}`, JSON.stringify(result));
      assert.equal(
        result.status,
        'won',
        `${engine}/${game.slug}/stage-${stage}: ${JSON.stringify(result)}`
      );
      const progress = await page.evaluate(
        (id) =>
          JSON.parse(localStorage.getItem(`khc-arcade-${id}-v${id === 'proofreader' ? 4 : 2}`)),
        game.game
      );
      assert.ok(progress.cleared.includes(stage), 'clear was not saved');
      assert.equal(progress.unlocked, Math.min(6, stage + 1));
      if ([1, 6].includes(stage))
        await page
          .locator('[data-game-root]')
          .screenshot({ path: `${evidence}/${engine}-${game.slug}-stage-${stage}.png` });
      if (stage < 6) await clickControl(page.locator('[data-arcade-next]'));
    }
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForFunction((name) => Boolean(window[name]), game.api);
    assert.equal(
      await page.locator('[data-arcade-stage] option:disabled').count(),
      0,
      'unlocks did not survive reload'
    );
    assert.equal(
      await page.locator('[data-arcade-palette] option:disabled').count(),
      0,
      'cosmetics did not unlock'
    );
    assert.deepEqual(errors, []);
  } catch (error) {
    await page
      .screenshot({ path: `${evidence}/${engine}-${game.slug}-failure.png` })
      .catch(() => {});
    throw error;
  } finally {
    await context.close();
  }
}

async function presentationCheck(browser, baseURL, engine, game, quick) {
  for (const width of quick ? [390] : [1440, 768, 390, 320, 844]) {
    const context = await newAuditContext(browser, {
      baseURL,
      viewport: { width, height: width === 844 ? 390 : width === 1440 ? 1000 : 844 },
      hasTouch: width !== 1440,
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      await page.goto(`/games/${game.slug}/?mode=practice&stage=3`, { waitUntil: 'networkidle' });
      await page.waitForFunction((name) => Boolean(window[name]), game.api);
      await waitForPageReady(page);
      for (const theme of ['light', 'dark', 'parchment', 'nord', 'monokai', 'cyberdeck']) {
        await page.evaluate((t) => {
          document.documentElement.dataset.theme = t;
          document.dispatchEvent(new CustomEvent('khc:theme-change', { detail: { theme: t } }));
        }, theme);
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
          `${engine}/${game.slug}/${width}/${theme}: overflow`
        );
        for (const control of await page
          .locator('.game-bar button, .arcade-fields select, .arcade-action-row button')
          .all()) {
          if (!(await control.isVisible())) continue;
          const box = await control.boundingBox();
          if (box) assert.ok(box.height >= 43.5, `small control: ${await control.textContent()}`);
        }
      }
      await clickControl(page.locator('[data-arcade-primary]'));
      const surface = page.locator(`[data-${game.prefix}-canvas]`);
      await surface.scrollIntoViewIfNeeded();
      const button = page.locator(
        `[data-${game.prefix}-fire]`
      );
      // The 3D game shows its Fire button on touch screens only. With a mouse you press the picture.
      const control = game.game === 'proofreader' && !(await button.isVisible()) ? surface : button;
      if (width < 700) assert.equal(control, button, 'a phone has no Fire button');
      await control.scrollIntoViewIfNeeded();
      const box = await control.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(100);
      await page.mouse.up();
      await clickControl(page.locator(`[data-${game.prefix}-pause]`));
      assert.equal(await page.evaluate((name) => window[name].state().status, game.api), 'paused');
      const before =
        game.game === 'proofreader'
          ? await page.evaluate(() =>
              JSON.stringify({
                frames: window.__proofreader.graphics().frames,
                time: window.__proofreader.state().time,
              })
            )
          : await surface.evaluate((c) => c.toDataURL());
      await page.waitForTimeout(180);
      assert.equal(
        game.game === 'proofreader'
          ? await page.evaluate(() =>
              JSON.stringify({
                frames: window.__proofreader.graphics().frames,
                time: window.__proofreader.state().time,
              })
            )
          : await surface.evaluate((c) => c.toDataURL()),
        before,
        'paused pixels kept animating'
      );
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await clickControl(page.locator('[data-game-focus]'));
      assert.equal(await page.locator('.game-focus-view').count(), 1);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      if ([390, 1440].includes(width))
        await page.screenshot({ path: `${evidence}/${engine}-${game.slug}-${width}-focus.png` });
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('.game-focus-view').count(), 0);
      assert.notEqual(await page.evaluate(() => document.body.style.overflow), 'hidden');
      assert.deepEqual(errors, []);
      console.log(
        `[arcade] ${engine}/${game.slug}/${width}: six themes, controls, paused pixels, focus exit`
      );
    } finally {
      await context.close();
    }
  }
}

const quick = process.argv.includes('--quick');
const engines = (process.env.ARCADE_UI_BROWSERS ?? (quick ? 'chromium' : 'chromium,webkit'))
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const filter = process.env.ARCADE_UI_GAMES?.split(',')
  .map((s) => s.trim())
  .filter(Boolean);
if (!engines.length || engines.some((engine) => !['chromium', 'webkit'].includes(engine)))
  throw new Error('ARCADE_UI_BROWSERS must select chromium and/or webkit');
if (
  filter &&
  (!filter.length || filter.some((slug) => !registry.some((game) => game.slug === slug)))
)
  throw new Error('ARCADE_UI_GAMES must select known game slugs');
if (process.argv.includes('--campaigns-only') && process.argv.includes('--presentation-only'))
  throw new Error('Choose campaigns-only OR presentation-only, not both');
await mkdir(evidence, { recursive: true });
let preview;
try {
  preview = process.env.GAME_UI_AUDIT_BASE_URL
    ? { baseURL: process.env.GAME_UI_AUDIT_BASE_URL, stop: async () => {} }
    : await startPreview({ port: 4399, route: '/games/proofreader/' });
  for (const engine of engines) {
    const browser = await { chromium, webkit }[engine].launch({ headless: true });
    try {
      for (const game of registry.filter((g) => !filter || filter.includes(g.slug))) {
        if (!process.argv.includes('--presentation-only'))
          await campaignCheck(browser, preview.baseURL, engine, game);
        if (!process.argv.includes('--campaigns-only'))
          await presentationCheck(browser, preview.baseURL, engine, game, quick);
      }
    } finally {
      await browser.close();
    }
  }
  console.log(`Arcade campaign audit passed. Evidence: ${evidence}`);
} finally {
  await preview?.stop();
}
