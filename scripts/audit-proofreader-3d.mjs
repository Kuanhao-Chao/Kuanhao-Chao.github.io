/** Local/manual browser checks for the WebGL edition. Never part of push CI. */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium, webkit } from 'playwright';
import { waitForPageReady, clickControl } from './lib/gameAuditUi.mjs';
import { builtAuditOrigin, newAuditContext } from './lib/builtSiteBrowser.mjs';

const baseURL = process.env.GAME_UI_AUDIT_BASE_URL ??
  (process.env.GAME_UI_AUDIT_OFFLINE === '1' ? builtAuditOrigin : 'http://127.0.0.1:4321');
const evidence = process.env.PROOF_3D_EVIDENCE ?? '/tmp/khc-proofreader-3d';
const engines = (process.env.PROOF_3D_BROWSERS ?? 'chromium,webkit').split(',');
const widths = (process.env.PROOF_3D_WIDTHS ?? '1440,390').split(',').map(Number);
const measurements = [];

/** The longest words the game puts on the picture. */
const LONGEST = 'The first console joins the pieces of the right arm. A running jump can cross the gaps before that.';
const HUD = '.proof-goal, .proof-toast, .proof-map, .proof-vitals, .proof-gun > p, .proof-arsenal button, .proof-touch-actions button';
/** What is laid over the picture and covers a neighbour, or leaves the board. */
const covering = (page, selector = HUD, texts = {}) =>
  page.evaluate(([selector, texts]) => {
    // Set and measured in one step, before the game can write its own words again.
    for (const [at, text] of Object.entries(texts)) {
      const el = document.querySelector(at);
      el.textContent = text;
      el.dataset.old = 'false';
      el.style.transition = 'none';
    }
    const boardBox = document.querySelector('.arcade-stage').getBoundingClientRect();
    const items = [...document.querySelectorAll(selector)]
      .filter((el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && el.getBoundingClientRect().width)
      .map((el) => [el.className || el.dataset.proofWeapon || el.textContent, el.getBoundingClientRect()]);
    const bad = [];
    for (const [name, r] of items) if (r.left < boardBox.left - 1 || r.right > boardBox.right + 1 || r.top < boardBox.top - 1 || r.bottom > boardBox.bottom + 1) bad.push(`${name} leaves the board`);
    items.forEach(([a, p], i) => items.slice(i + 1).forEach(([b, q]) => {
      if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1) bad.push(`${a} over ${b}`);
    }));
    return bad;
  }, [selector, texts]);
/** The same, once a fade has had time to finish. */
const settled = async (page, selector) => {
  let bad = [];
  for (let i = 0; i < 20 && (bad = await covering(page, selector)).length; i++) await page.waitForTimeout(100);
  return bad;
};

/** The game takes the mouse when you press Start with one. Only the full Chromium build can grant that without a screen. */
async function mouseHold() {
  const browser = await chromium.launch({ channel: 'chromium' });
  try {
    const context = await newAuditContext(browser, { viewport: { width: 1280, height: 900 }, baseURL });
    const page = await context.newPage();
    await page.goto('/games/proofreader/?mode=practice&stage=1', { waitUntil: 'networkidle' });
    await waitForPageReady(page);
    await page.waitForFunction(() => Boolean(window.__proofreader));
    await clickControl(page.locator('[data-arcade-primary]'));
    await page.waitForFunction(() => document.pointerLockElement?.matches('[data-proof-canvas]'));
    const player = () => page.evaluate(() => ({ ...window.__proofreader.state().player, shots: window.__proofreader.state().shots }));
    const before = await player();
    assert.equal(before.shots, 0, 'pressing Start fired a shot');
    await page.mouse.move(700, 500);
    await page.mouse.move(790, 460, { steps: 4 });
    await page.waitForFunction((yaw) => window.__proofreader.state().player.yaw !== yaw, before.yaw);
    await page.mouse.wheel(0, 120);
    await page.waitForFunction(() => window.__proofreader.state().player.weapon === 'scatter');
    await page.evaluate(() => document.exitPointerLock());
    await page.waitForFunction(() => window.__proofreader.state().status === 'paused');
    await page.locator('[data-proof-canvas]').click({ position: { x: 300, y: 80 }, force: true });
    await clickControl(page.locator('[data-arcade-primary]')).catch(() => {});
    await page.waitForFunction(() => window.__proofreader.state().status === 'playing' && document.pointerLockElement);
    assert.equal((await player()).shots, 0, 'the click that resumed the game fired a shot');
    console.log('PASS chromium: Start holds the mouse, the wheel changes weapon, letting go pauses');
  } finally {
    await browser.close();
  }
}
await mkdir(evidence, { recursive: true });
if (engines.includes('chromium') && widths.includes(1440)) await mouseHold();
for (const engine of engines) {
  assert.ok({ chromium, webkit }[engine], `Unknown browser: ${engine}`);
  const browser = await { chromium, webkit }[engine].launch({ headless: true });
  try {
    for (const width of widths) {
      const context = await newAuditContext(browser, {
        viewport: { width, height: 1000 },
        hasTouch: width === 390,
        deviceScaleFactor: width === 390 ? 2 : 1,
        baseURL,
      });
      // The game holds a real mouse while you play. These checks need the mouse free; the hold has its own below.
      await context.addInitScript(() => localStorage.setItem('khc-arcade-proofreader-settings-v4', JSON.stringify({ capture: false })));
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.goto('/games/proofreader/?mode=practice&stage=3', { waitUntil: 'networkidle' });
        await waitForPageReady(page);
        await page.waitForFunction(() => Boolean(window.__proofreader));
        const surface = page.locator('[data-proof-canvas]'),
          part = (name) => page.locator(`[data-proof-${name}]`),
          state = () => page.evaluate(() => window.__proofreader.state()),
          tick = (frames) => page.evaluate((n) => window.__proofreader.tick(n), frames);
        const phone = width === 390;
        await clickControl(page.locator('[data-arcade-primary]'));
        assert.equal(await surface.evaluate((c) => getComputedStyle(c).imageRendering), 'auto');
        const graphics = await page.evaluate(() => window.__proofreader.graphics());
        for (const name of ['fire', 'jump', 'reload', 'cycle']) {
          const control = part(name);
          assert.equal(await control.isVisible(), phone, `${name}: touch buttons belong to touch screens only`);
          if (!phone) continue;
          const target = await control.boundingBox();
          assert.ok(target.width >= 43.5 && target.height >= 43.5, `${name} is smaller than 44 CSS pixels`);
          const appearance = await control.evaluate((button) => ({
            radius: getComputedStyle(button).borderRadius,
            labelFits: button.scrollWidth <= button.clientWidth,
          }));
          assert.equal(appearance.radius, '50%', 'shared styles overrode round touch controls');
          assert.ok(appearance.labelFits, 'touch control label is clipped');
        }
        assert.equal(await page.locator('[data-proof-weapon]').first().isVisible(), !phone, 'weapon chips belong to the desktop layout');
        assert.ok(graphics.width > 320 && graphics.height > 240, 'renderer is still a fixed pixel buffer');
        // The dev server and a build can load the styles in a different order, which once made this board 4:3.
        const shape = await page.locator('.arcade-stage').evaluate((el) => el.clientWidth / el.clientHeight);
        assert.ok(Math.abs(shape - (phone ? 0.9 : 16 / 9)) < 0.03, `the board is ${shape.toFixed(2)} wide for 1 tall`);
        const position = (await state()).player.position;
        const box = await surface.boundingBox();
        if (phone) {
          const left = { pointerId: 11, pointerType: 'touch', clientX: box.x + box.width * 0.2, clientY: box.y + box.height * 0.65 };
          await surface.dispatchEvent('pointerdown', left);
          await surface.dispatchEvent('pointermove', { ...left, clientY: left.clientY - 54 });
          const fire = part('fire'),
            fireBox = await fire.boundingBox();
          const right = { pointerId: 12, pointerType: 'touch', clientX: fireBox.x + 20, clientY: fireBox.y + 20 };
          await fire.dispatchEvent('pointerdown', right);
          await fire.dispatchEvent('pointermove', { ...right, clientX: right.clientX + 35, clientY: right.clientY - 20 });
          await tick(48);
          const moved = await state();
          assert.ok(moved.player.position.z < position.z - 0.5, 'left thumb did not move');
          assert.ok(moved.player.yaw > 0.05 && moved.player.pitch > 0.03, 'Fire-drag did not aim on both axes');
          assert.ok(moved.shots >= 2, 'second thumb did not fire while moving');
          await fire.dispatchEvent('pointercancel', right);
          await surface.dispatchEvent('pointercancel', left);
        } else {
          // The mouse is not held here: moving over the picture aims, and pressing fires as well.
          await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5);
          await page.mouse.move(box.x + box.width * 0.6 + 45, box.y + box.height * 0.5 - 25);
          assert.ok((await state()).player.yaw > 0.05 && (await state()).player.pitch > 0.03, 'moving the mouse did not aim');
          assert.equal((await state()).shots, 0, 'aiming alone fired');
          await page.mouse.down();
          await page.keyboard.down('w');
          await tick(48);
          await page.keyboard.up('w');
          await page.mouse.up();
          const moved = await state();
          assert.ok(moved.player.position.z < position.z - 0.5, 'W did not walk');
          assert.ok(moved.shots >= 2, 'holding the mouse did not fire');
        }
        const shots = (await state()).shots;
        await tick(60);
        assert.equal((await state()).shots, shots, 'pointer release left firing stuck');
        // Practice never empties a magazine, so begin from a part-used one.
        await page.evaluate(() => (window.__proofreader.state().player.magazines.carbine = 9));
        if (phone) await part('reload').tap();
        else await page.keyboard.press('r');
        await tick(4);
        assert.ok((await state()).player.reloading > 0, 'Reload did not reload');
        assert.equal(await part('weapon-name').textContent(), 'Reloading');
        await tick(180);
        assert.equal((await state()).player.magazines.carbine, 24);
        await page.evaluate(() => window.__proofreader.restart());
        await surface.focus();
        await tick(10);
        if (phone) await part('jump').dispatchEvent('pointerdown', { pointerId: 5, pointerType: 'touch' });
        else await page.keyboard.down(' ');
        await tick(22);
        assert.ok((await state()).player.position.y > 0.2, 'jump did not jump');
        if (phone) await part('jump').dispatchEvent('pointerup', { pointerId: 5, pointerType: 'touch' });
        else await page.keyboard.up(' ');
        await tick(120);
        for (const [n, weapon] of ['scatter', 'pulse', 'carbine'].entries()) {
          if (phone) await part('cycle').tap();
          else await page.locator(`[data-proof-weapon="${weapon}"]`).click();
          assert.equal((await state()).player.weapon, weapon, `weapon change ${n + 1}`);
          if (!phone) assert.equal(await page.locator(`[data-proof-weapon="${weapon}"]`).getAttribute('aria-pressed'), 'true');
        }
        // The prompt is a button, and exists only where there is something to use.
        assert.equal(await part('use').isVisible(), false, 'a prompt with nothing to use');
        await page.evaluate(() => {
          const g = window.__proofreader, s = g.state(), at = s.level.terminals[0];
          for (const [x, z] of [[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]]) {
            s.player.position = { x: at.x + x, y: at.y + 0.02, z: at.z + z };
            g.tick(2);
            if (s.context) break;
          }
          s.player.reserves.pulse = 1;
        });
        assert.match(await part('use').textContent(), /ammunition/);
        const prompt = await part('use').boundingBox();
        assert.ok(prompt.height >= 43.5, 'the prompt is too small to press');
        // Neither the aiming cross nor a neighbour may be under it, with short and long texts, on the narrowest phone too.
        const usual = await part('use').textContent();
        for (const w of phone ? [320, 360, 390, 430] : [1440])
          for (const text of [usual, 'Second floor console', 'The mast']) {
            await page.setViewportSize({ width: w, height: 1000 });
            const texts = { '.proof-use': text, '.proof-toast': LONGEST };
            assert.deepEqual(await covering(page, `${HUD}, .proof-use, .proof-reticle`, texts), [], `“${text}” at ${w} px`);
          }
        await page.setViewportSize({ width, height: 1000 });
        if (phone) await part('use').tap();
        else await part('use').click();
        assert.ok((await state()).player.reserves.pulse > 1, 'the prompt did not refill');
        const map = part('map-toggle'),
          small = await map.boundingBox();
        const inked = await part('map').evaluate((c) => {
          const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
          let n = 0;
          for (let i = 3; i < px.length; i += 4) if (px[i] > 200) n++;
          return n / (px.length / 4);
        });
        assert.ok(inked > 0.1, 'the map is empty');
        if (phone) await map.tap();
        else await page.keyboard.press('m');
        assert.equal(await map.getAttribute('aria-expanded'), 'true');
        assert.ok((await map.boundingBox()).width > small.width * 1.8, 'the map did not grow');
        // The goal and messages step aside for the large map; half-covered words are worse than none.
        assert.deepEqual(await settled(page, '.proof-goal, .proof-toast, .proof-boss, .proof-use, .proof-map, .proof-touch-actions button'), [], 'the large map covers words or buttons');
        await page.locator('.arcade-stage').screenshot({ path: `${evidence}/${engine}-${width}-map.png` });
        await map.click();
        assert.equal(await map.getAttribute('aria-expanded'), 'false');
        assert.deepEqual(await covering(page), []);
        const plate = () => page.evaluate(() => getComputedStyle(document.querySelector('[data-game-root]')).getPropertyValue('--proof-plate'));
        const light = await plate();
        await page.evaluate(() => { const root = document.documentElement; root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark'; dispatchEvent(new Event('khc:theme-change')); document.dispatchEvent(new Event('khc:theme-change')); });
        await page.waitForFunction((was) => getComputedStyle(document.querySelector('[data-game-root]')).getPropertyValue('--proof-plate') !== was, light);
        await page.locator('[data-arcade-game]').screenshot({ path: `${evidence}/${engine}-${width}-playing.png` });
        await clickControl(part('pause'));
        assert.equal((await state()).status, 'paused');
        const frozen = await page.evaluate(() => ({
          time: window.__proofreader.state().time,
          frames: window.__proofreader.graphics().frames,
        }));
        await page.waitForTimeout(200);
        assert.deepEqual(
          await page.evaluate(() => ({
            time: window.__proofreader.state().time,
            frames: window.__proofreader.graphics().frames,
          })),
          frozen,
          'paused game kept scheduling frames'
        );
        await clickControl(page.locator('[data-proof-pause]'));
        await surface.scrollIntoViewIfNeeded();
        const supported = await page.evaluate(() => {
          const c = document.querySelector('[data-proof-canvas]'),
            ext = c.getContext('webgl2')?.getExtension('WEBGL_lose_context');
          if (!ext) return false;
          ext.loseContext();
          setTimeout(() => ext.restoreContext(), 180);
          return true;
        });
        if (supported) {
          await page.waitForFunction(() => window.__proofreader.state().status === 'paused');
          await page.waitForFunction(() => !window.__proofreader.graphics().lost);
          assert.equal(
            await page.evaluate(() => window.__proofreader.state().status),
            'paused',
            'context recovery auto-resumed'
          );
          await clickControl(page.locator('[data-arcade-primary]'));
        } else console.log(`[proofreader-3d] ${engine}: context-loss extension unavailable`);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.locator('[data-proof-canvas]').scrollIntoViewIfNeeded();
        await page.evaluate(() => window.__proofreader.resume());
        const frame0 = await page.evaluate(() => window.__proofreader.graphics().frames),
          t0 = Date.now();
        await page.waitForTimeout(700);
        const stats = await page.evaluate(() => window.__proofreader.graphics());
        assert.ok(
          stats.geometries < 750 && stats.textures < 80,
          'unexpectedly unbounded GPU resources'
        );
        measurements.push({
          engine,
          viewportWidth: width,
          environment: 'headless desktop; phone viewport is emulated',
          approxFps: ((stats.frames - frame0) * 1000) / (Date.now() - t0),
          ...stats,
        });
        await page.evaluate(() => window.__proofreader.pause());
        await page
          .locator('[data-arcade-game]')
          .screenshot({ path: `${evidence}/${engine}-${width}.png` });
        assert.deepEqual(errors, []);
        console.log(
          `PASS ${engine}/${width}: aim, move and fire together, reload, jump, weapons, prompt, map, layout, themes, pause, context recovery`
        );
      } finally {
        await context.close();
      }
    }
    const context = await newAuditContext(browser, { baseURL });
    const page = await context.newPage();
    try {
      await page.addInitScript(() => {
        const previous = {
          version: 2,
          unlocked: 2,
          cleared: [1],
          records: {
            'campaign:1:standard:standard': {
              score: 1234,
              seconds: 70,
              medals: [true, false, false],
            },
          },
        };
        localStorage.setItem('khc-arcade-proofreader-v2', JSON.stringify(previous));
        localStorage.setItem(
          'khc-arcade-proofreader-settings-v2',
          JSON.stringify({ sound: false, bindings: { fire: ' ' } })
        );
      });
      await page.goto('/games/proofreader/?rules=2&stage=1', { waitUntil: 'networkidle' });
      await page.waitForFunction(() => Boolean(window.__proofreader));
      assert.match(await page.locator('[data-arcade-legacy]').textContent(), /earlier version/);
      await clickControl(page.locator('[data-arcade-primary]'));
      await page.evaluate(() => window.__proofreader.tick(60));
      await page.evaluate(() => window.__proofreader.endRun());
      assert.match(await page.locator('[data-arcade-primary]').textContent(), /checkpoint/i);
      await clickControl(page.locator('[data-arcade-primary]'));
      assert.equal(await page.evaluate(() => window.__proofreader.state().retries), 1);
      assert.equal(await page.evaluate(() => window.__proofreader.state().player.health), 100);
      assert.equal(
        await page.evaluate(
          () =>
            JSON.parse(localStorage.getItem('khc-arcade-proofreader-v2')).records[
              'campaign:1:standard:standard'
            ].score
        ),
        1234
      );
      console.log(
        `PASS ${engine}: previous-edition preservation, conflicting-key reset, checkpoint retry`
      );
    } finally {
      await context.close();
    }
    // Six buildings, each drawn within budget.
    const campaign = await newAuditContext(browser, { viewport: { width: 1280, height: 900 }, baseURL });
    try {
      const looks = new Set();
      for (let stage = 1; stage <= 6; stage++) {
        const page = await campaign.newPage();
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.goto(`/games/proofreader/?mode=practice&stage=${stage}`, { waitUntil: 'networkidle' });
        await waitForPageReady(page);
        await page.waitForFunction(() => Boolean(window.__proofreader));
        await clickControl(page.locator('[data-arcade-primary]'));
        await page.evaluate(() => window.__proofreader.tick(30));
        await page.waitForFunction(() => window.__proofreader.graphics().calls > 0);
        const { calls, triangles } = await page.evaluate(() => window.__proofreader.graphics());
        assert.ok(calls > 12 && triangles > 5000, `mission ${stage} was not drawn: ${calls} calls, ${triangles} triangles`);
        assert.ok(calls < 200, `mission ${stage}: ${calls} draw calls on entry`);
        looks.add(await page.evaluate(() => ['wall', 'floor', 'accent'].map((n) => getComputedStyle(document.querySelector('[data-game-root]')).getPropertyValue(`--proof-${n}`)).join()));
        await page.locator('.arcade-stage').screenshot({ path: `${evidence}/${engine}-mission-${stage}.png` });
        assert.deepEqual(errors, []);
        await page.close();
      }
      assert.equal(looks.size, 6, 'two missions share their colours');
      console.log(`PASS ${engine}: six missions drawn within budget, each in its own colours`);
    } finally {
      await campaign.close();
    }
    const fallbackContext = await newAuditContext(browser, { baseURL });
    const fallback = await fallbackContext.newPage();
    try {
      await fallback.addInitScript(() => {
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...args) {
          if (type === 'webgl2' || type === 'webgl') return null;
          return original.call(this, type, ...args);
        };
      });
      await fallback.goto('/games/proofreader/', { waitUntil: 'networkidle' });
      await fallback.waitForSelector('[data-proof-unavailable="true"]');
      assert.match(
        await fallback.locator('[data-arcade-overlay-title]').textContent(),
        /unavailable/
      );
      assert.equal(
        await fallback
          .getByRole('heading', { name: 'The biological inspiration', includeHidden: true })
          .count(),
        1
      );
      console.log(`PASS ${engine}: accessible WebGL2-unavailable fallback`);
    } finally {
      await fallbackContext.close();
    }
  } finally {
    await browser.close();
  }
}
await writeFile(`${evidence}/measurements.json`, JSON.stringify(measurements, null, 2));
console.log(`Proofreader 3D audit passed. Evidence: ${evidence}`);
