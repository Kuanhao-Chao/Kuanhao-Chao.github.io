/**
 * Browser checks for the Cell division background: `npm run audit:division` (needs a build).
 *
 * WebGL keeps nothing a script can read back after a frame, so every check on what is drawn compares
 * screenshots taken with and without the scene's canvas. Time runs on Playwright's fake clock, which
 * makes a 42 second loop take a few seconds and lets the label be checked at exact moments.
 *
 * DIVISION_UI_BASE_URL uses a running server. DIVISION_UI_BROWSERS picks engines. --quick is one
 * engine and one theme.
 */
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright';
import sharp from 'sharp';
import { startPreview } from './lib/previewServer.mjs';

const quick = process.argv.includes('--quick');
const engines = (
  process.env.DIVISION_UI_BROWSERS || (quick ? 'chromium' : 'chromium,webkit')
).split(',');
const themes = quick ? ['light'] : ['light', 'dark'];
const artifacts = await mkdtemp(join(tmpdir(), 'khc-division-ui-'));
console.log(`[division-ui] Screenshots: ${artifacts}`);

// Written out here, not imported, so a change to the page's own numbers has to be made twice.
const LOOP = 42;
const LABELS = [
  'Interphase: the cell grows and copies its DNA',
  'Prophase: DNA packs into chromosomes',
  'Metaphase: the chromosomes line up',
  'Anaphase: the copies are pulled apart',
  'Telophase: two nuclei form',
  'Two cells, each with a full copy',
];
const PROFILES = {
  desktop: { viewport: { width: 1440, height: 900 } },
  phone: {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  },
};
// The least of the first screen that has to change when the scene is drawn: for the round cell every
// visit opens on, and for the longer, thinner forms after it. The background this replaced changed
// under 1% on a desktop.
const COVERAGE = { desktop: [0.1, 0.05], phone: [0.08, 0.05] };
// How far art may shift a pixel behind running text, out of 255: the limits audit:background uses.
const TEXT_LIMIT = { home: 48, content: 28 };

const canvas = '[data-gl-bg-canvas]';
const failures = [];
let passed = 0;

async function check(name, run) {
  try {
    const note = await run();
    passed++;
    console.log(`[division-ui] ok   ${name}${note ? `: ${note}` : ''}`);
  } catch (error) {
    failures.push(name);
    console.log(
      `[division-ui] FAIL ${name}: ${String(error.message).split('\n').slice(0, 6).join(' ')}`
    );
  }
}

async function open(
  browser,
  options,
  { route = '/', theme = 'light', saved, clock = true, init } = {}
) {
  const context = await browser.newContext({ baseURL, ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const errors = [];
  page.on('pageerror', (error) => {
    // WebKit reports this one on a slow compositor; audit:background tolerates it too.
    if (!/ResizeObserver loop/.test(error.message)) errors.push(error.message);
  });
  await page.addInitScript(
    ([theme, saved]) => {
      localStorage.setItem('khc-theme', theme);
      if (saved && !localStorage.getItem('khc-background-v1')) {
        localStorage.setItem('khc-background-v1', JSON.stringify(saved));
        localStorage.setItem('khc-background-default', 'cell-division-1');
      }
    },
    [theme, saved]
  );
  if (init) await page.addInitScript(init);
  if (clock) await page.clock.install({ time: 0 });
  await page.goto(route);
  // An installed clock keeps running by itself. Stop it, so two screenshots show the same moment and
  // the stage label can't change between them.
  if (clock) await page.clock.pauseAt(60_000);
  return { context, page, errors };
}
const state = (page) =>
  page.evaluate((selector) => {
    const element = document.querySelector(selector);
    return {
      ...element?.dataset,
      hidden: element?.hidden,
      time: Number(element?.dataset.bgTime),
      frames: Number(element?.dataset.bgFrames || 0),
      label: document.querySelector('[data-division-label]')?.textContent,
    };
  }, canvas);
/** Run the page's clock in small steps until the scene has drawn. */
async function started(page) {
  for (let i = 0; i < 200; i++) {
    if ((await state(page)).frames > 2) return;
    await page.clock.runFor(100);
    await page.waitForTimeout(20);
  }
  throw new Error(`the scene never drew: ${JSON.stringify(await state(page))}`);
}
async function runTo(page, seconds) {
  for (let i = 0; i < 80; i++) {
    const { time } = await state(page);
    const left = (seconds - time + LOOP) % LOOP;
    if (left < 0.05 || left > LOOP - 0.05) return;
    await page.clock.runFor(Math.max(17, Math.min(3000, left * 1000 - 8)));
  }
  throw new Error(`the scene never reached ${seconds}s: ${JSON.stringify(await state(page))}`);
}
const pixels = async (page) => {
  const png = await page.screenshot({ animations: 'disabled' });
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { png, data, width: info.width, height: info.height };
};
const show = (page, visible) =>
  page.evaluate(
    ([selector, visible]) => {
      document.querySelector(selector).style.visibility = visible ? '' : 'hidden';
    },
    [canvas, visible]
  );
/** The same moment with and without the scene, and the biggest channel shift at every pixel. */
async function art(page) {
  const drawn = await pixels(page);
  await show(page, false);
  const bare = await pixels(page);
  await show(page, true);
  const shift = new Uint8Array(drawn.width * drawn.height);
  for (let i = 0; i < shift.length; i++)
    for (let c = 0; c < 3; c++)
      shift[i] = Math.max(shift[i], Math.abs(drawn.data[i * 3 + c] - bare.data[i * 3 + c]));
  return { ...drawn, shift };
}
const share = ({ shift }, over = 10) =>
  shift.reduce((n, value) => n + (value > over), 0) / shift.length;

async function loop(browser, name, profile, theme) {
  const { context, page, errors } = await open(browser, PROFILES[profile], { theme });
  const scope = `${name} ${profile} ${theme}`;
  try {
    await started(page);
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await check(`${scope}: every stage draws and is named`, async () => {
      const seen = [];
      const buttons = new Set();
      const shares = [];
      for (let stage = 0; stage < LABELS.length; stage++) {
        await runTo(page, stage * 7 + 1.5);
        const now = await state(page);
        assert.equal(now.label, LABELS[stage], `label at ${now.time}s`);
        const shot = await art(page);
        await writeFile(join(artifacts, `${name}-${profile}-${theme}-${stage}.png`), shot.png);
        const covered = share(shot);
        shares.push(covered);
        assert.ok(
          covered >= COVERAGE[profile][Math.min(1, stage)],
          `${LABELS[stage]} covers ${(covered * 100).toFixed(1)}%`
        );
        for (const other of seen) {
          let different = 0;
          for (let i = 0; i < shot.data.length; i += 3)
            different += Math.abs(shot.data[i] - other[i]) > 16;
          assert.ok(different > 2000, `stage ${stage} looks like an earlier one`);
        }
        seen.push(shot.data);
        buttons.add((await page.locator('[data-division-pause]').boundingBox()).x);
      }
      assert.equal(buttons.size, 1, 'the Pause button keeps its place while the label changes');
      return `${shares.map((share) => (share * 100).toFixed(1)).join(', ')}% of the first screen`;
    });
    await check(`${scope}: pauses, keeps the choice, and plays on`, async () => {
      const button = page.locator('[data-division-pause]');
      await button.click();
      await page.clock.runFor(200);
      const before = await state(page);
      const still = await pixels(page);
      await page.clock.runFor(3000);
      assert.equal((await state(page)).time, before.time, 'time stands still');
      assert.ok(still.data.equals((await pixels(page)).data), 'and so does the picture');
      assert.match(await button.textContent(), /^Play/);
      assert.equal(
        await page.evaluate(() => JSON.parse(localStorage.getItem('khc-background-v1')).motion),
        'paused'
      );
      await button.click();
      await page.clock.runFor(1500);
      assert.notEqual((await state(page)).time, before.time, 'Play moves it again');
      assert.match(await button.textContent(), /^Pause/);
    });
    await check(`${scope}: art stays faint behind running text`, async () => {
      let worst = 0;
      for (const y of [500, 1100, 1900]) {
        await page.evaluate((y) => scrollTo(0, y), y);
        await page.clock.runFor(1200);
        await settled(page);
        await page.clock.runFor(400);
        const found = await behindText(page);
        assert.ok(
          found.shift <= TEXT_LIMIT.home,
          `behind "${found.text}" a pixel moved by ${found.shift}`
        );
        worst = Math.max(worst, found.shift);
      }
      return `at most ${worst} of 255`;
    });
    await check(`${scope}: no errors`, () => assert.deepEqual(errors, []));
  } finally {
    await context.close();
  }
}

/**
 * Wait for headings to finish sliding in. The mask is measured again when they stop, and transitions
 * run on real time, whatever the fake clock says.
 */
const settled = (page) =>
  page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => {}))
    ).then(() => true)
  );
/** The largest shift the scene makes inside the text boxes on screen. */
async function behindText(page) {
  const boxes = await page.evaluate(() => {
    const top = document.querySelector('.site-header').getBoundingClientRect().bottom;
    return [...document.querySelectorAll('main :is(h1, h2, h3, p, dd, summary)')].flatMap(
      (element) => {
        if (element.closest('details:not([open]) > :not(summary), dialog, .visually-hidden'))
          return [];
        return [...element.getClientRects()]
          .filter((r) => r.width > 4 && r.height > 4 && r.bottom > top + 2 && r.top < innerHeight)
          .map((r) => [
            r.left,
            Math.max(top + 2, r.top),
            r.right,
            Math.min(innerHeight, r.bottom),
            element.textContent.trim().slice(0, 40),
          ]);
      }
    );
  });
  assert.ok(boxes.length, 'there is text on screen to check');
  const { shift, width, height } = await art(page);
  const ratio = width / page.viewportSize().width;
  let worst = { shift: 0 };
  for (const [left, top, right, bottom, text] of boxes)
    for (let y = Math.ceil(top * ratio); y < Math.min(height, bottom * ratio); y++)
      for (let x = Math.max(0, Math.ceil(left * ratio)); x < Math.min(width, right * ratio); x++)
        if (shift[y * width + x] > worst.shift) worst = { shift: shift[y * width + x], text };
  return worst;
}

async function layout(browser, name) {
  const first = [
    [390, 844],
    [768, 1024],
    [844, 390],
    [1024, 768],
    [1440, 900],
  ];
  for (const [width, height] of [...first, [320, 640]]) {
    const { context, page } = await open(browser, { viewport: { width, height } });
    try {
      await started(page);
      await page.evaluate(() => document.fonts.ready.then(() => true));
      await check(`${name} ${width}x${height}: first screen`, async () => {
        const box = await page.evaluate(() => {
          const rect = (selector) =>
            document.querySelector(selector).getBoundingClientRect().toJSON();
          return {
            name: rect('h1'),
            actions: rect('.hero-actions'),
            text: rect('.hero-text'),
            space: rect('[data-hero-space]'),
            caption: rect('.hero-caption'),
            wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          };
        });
        assert.ok(box.wide <= 0, `the page is ${box.wide}px too wide`);
        assert.ok(box.name.bottom <= height, 'the name is on the first screen');
        assert.ok(box.actions.bottom <= height, 'and so are the buttons');
        assert.ok(
          box.space.left >= box.text.right - 1 || box.space.top >= box.text.bottom - 1,
          'the scene has its own space, clear of the text'
        );
        assert.ok(box.caption.right <= width && box.caption.left >= 0, 'the caption fits');
        if (width > 320) assert.ok(box.caption.bottom <= height, 'Pause is on the first screen');
      });
    } finally {
      await context.close();
    }
  }
}

async function visits(browser, name) {
  await check(`${name}: reduced motion shows one still frame`, async () => {
    const { context, page } = await open(browser, { ...PROFILES.desktop, reducedMotion: 'reduce' });
    try {
      for (let i = 0; i < 100 && !(await state(page)).frames; i++) {
        await page.clock.runFor(100);
        await page.waitForTimeout(20);
      }
      await page.clock.runFor(500);
      const before = await pixels(page);
      assert.equal((await state(page)).label, LABELS[2]);
      assert.equal((await state(page)).time, 15.5);
      await page.clock.runFor(5000);
      assert.ok(before.data.equals((await pixels(page)).data), 'nothing moves');
      assert.equal(await page.locator('[data-division-pause]').isVisible(), false);
    } finally {
      await context.close();
    }
  });
  await check(`${name}: a paused visitor opens on a still frame`, async () => {
    const { context, page } = await open(browser, PROFILES.desktop, {
      saved: { scene: 'division', motion: 'paused' },
    });
    try {
      for (let i = 0; i < 100 && !(await state(page)).frames; i++) {
        await page.clock.runFor(100);
        await page.waitForTimeout(20);
      }
      await page.clock.runFor(3000);
      assert.equal((await state(page)).time, 15.5);
      assert.ok(share(await art(page)) > 0.05, 'the still frame is drawn');
    } finally {
      await context.close();
    }
  });
  await check(`${name}: carries on across pages and survives the terminal`, async () => {
    const { context, page, errors } = await open(browser, PROFILES.desktop, { clock: false });
    try {
      const loads = [];
      page.on('load', () => loads.push(page.url()));
      const running = (after) =>
        page.waitForFunction(
          ([selector, after]) => Number(document.querySelector(selector)?.dataset.bgTime) > after,
          [canvas, after]
        );
      await running(0.8);
      loads.length = 0;
      const { time } = await state(page);
      await page.locator('.hero-actions a[href="/research/"]').click();
      await page.waitForURL('**/research/');
      await running(time);
      const inside = await state(page);
      assert.ok(inside.time < time + 6, 'the next page picks up where the last one was');
      assert.ok(Number(inside.bgStrength) < 0.5, 'and draws it faintly');
      await settled(page);
      await page.waitForTimeout(300);
      const found = await behindText(page);
      assert.ok(
        found.shift <= TEXT_LIMIT.content,
        `behind "${found.text}" a pixel moved by ${found.shift}`
      );
      await page.goBack();
      await page.waitForSelector('[data-hero-first]');
      await page.locator('.hero-term').click();
      await page.waitForSelector('.term');
      await page.waitForFunction((selector) => !document.querySelector(selector), canvas);
      await page.goBack();
      await page.waitForSelector('[data-hero-first]');
      await running(inside.time);
      await page.evaluate(() => scrollTo(0, 0));
      await page.waitForFunction(
        (s) => document.querySelector(s).dataset.bgStrength === '1.00',
        canvas
      );
      await page.locator('[data-division-pause]').click();
      await page.waitForTimeout(150);
      assert.ok(share(await art(page)) > 0.05, 'the canvas is not blank after the round trip');
      assert.deepEqual(loads, [], 'these were client-side navigations');
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
  const fallback = async (page) => {
    await page.waitForFunction(
      () => document.querySelector('[data-art-bg-canvas]')?.dataset.bgFallback === 'no-webgl2'
    );
    assert.equal(await page.locator('[data-art-bg-canvas]').isVisible(), true);
    assert.equal(
      await page.locator('.hero-caption').isVisible(),
      false,
      'no label for a scene not shown'
    );
    assert.equal(
      await page.evaluate(() => JSON.parse(localStorage.getItem('khc-background-v1')).scene),
      'division',
      'the saved choice stays'
    );
  };
  await check(`${name}: without WebGL2 the older scene stands in`, async () => {
    const { context, page, errors } = await open(browser, PROFILES.desktop, {
      clock: false,
      init: () => {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
          return kind === 'webgl2' ? null : get.call(this, kind, ...rest);
        };
      },
    });
    try {
      await fallback(page);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
  await check(`${name}: a lost context comes back, or falls back`, async () => {
    const { context, page, errors } = await open(browser, PROFILES.desktop, { clock: false });
    try {
      await page.waitForFunction(
        (s) => Number(document.querySelector(s)?.dataset.bgFrames) > 5,
        canvas
      );
      await page.evaluate((selector) => {
        window.__lose = document
          .querySelector(selector)
          .getContext('webgl2')
          .getExtension('WEBGL_lose_context');
        window.__lose.loseContext();
      }, canvas);
      await page.waitForTimeout(300);
      const { frames } = await state(page);
      await page.evaluate(() => window.__lose.restoreContext());
      await page.waitForFunction(
        ([selector, frames]) =>
          Number(document.querySelector(selector).dataset.bgFrames) > frames + 5,
        [canvas, frames]
      );
      await page.locator('[data-division-pause]').click();
      await page.waitForTimeout(150);
      assert.ok(share(await art(page)) > 0.05, 'it draws again');
      await page.evaluate(() => window.__lose.loseContext());
      await fallback(page);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
  await check(`${name}: the explorer steps through the stages`, async () => {
    const { context, page, errors } = await open(browser, PROFILES.desktop, { clock: false });
    try {
      await page.waitForFunction(
        (s) => Number(document.querySelector(s)?.dataset.bgFrames) > 2,
        canvas
      );
      await page.locator('[data-top-theme-btn]').click();
      await page.locator('[data-background-explore]').click();
      const status = page.locator('[data-background-demo-status]');
      const stages = page.locator('[data-division-form]');
      assert.equal(await stages.count(), LABELS.length);
      assert.equal(await page.locator('[data-background-form]').first().isVisible(), false);
      for (let i = LABELS.length - 1; i >= 0; i--) {
        await stages.nth(i).click();
        await page.waitForFunction(
          (label) =>
            document.querySelector('[data-background-demo-status]').textContent === label &&
            document.querySelector(`[data-division-form][title="${label}"]`).ariaPressed === 'true',
          LABELS[i]
        );
      }
      assert.equal(await status.textContent(), LABELS[0]);
      await page.locator('[data-background-close]').click();
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}

/** The page's own work per frame. It leaves out the GPU, which a headless browser may not have. */
async function cost(browser) {
  for (const [profile, throttle, limit] of [
    ['desktop', 1, 6],
    ['phone', 4, 10],
  ])
    await check(`chromium ${profile}: frame cost`, async () => {
      const { context, page } = await open(browser, PROFILES[profile], { clock: false });
      try {
        const session = await context.newCDPSession(page);
        await session.send('Emulation.setCPUThrottlingRate', { rate: throttle });
        await page.waitForFunction(
          (s) => Number(document.querySelector(s)?.dataset.bgFrames) > 20,
          canvas
        );
        const costs = await page.evaluate(async (selector) => {
          const found = [];
          const element = document.querySelector(selector);
          for (let i = 0; i < 60; i++) {
            await new Promise(requestAnimationFrame);
            found.push(Number(element.dataset.bgCost));
          }
          return found.sort((a, b) => a - b);
        }, canvas);
        const p95 = costs[Math.floor(costs.length * 0.95)];
        assert.ok(p95 < limit, `95th percentile ${p95} ms, limit ${limit}`);
        return `95th percentile ${p95} ms${throttle > 1 ? ` at ${throttle}x throttling` : ''}`;
      } finally {
        await context.close();
      }
    });
}

async function port() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

const preview = process.env.DIVISION_UI_BASE_URL
  ? null
  : await startPreview({ port: await port() });
const baseURL = process.env.DIVISION_UI_BASE_URL || preview.baseURL;
const browsers = [];
try {
  await Promise.all(
    engines.map(async (name) => {
      const browser = await { chromium, webkit }[name].launch(
        // Headless Chromium otherwise draws WebGL on the processor, which is several times slower.
        name === 'chromium' && process.platform === 'darwin' ? { args: ['--use-angle=metal'] } : {}
      );
      browsers.push(browser);
      const loops = async () => {
        for (const profile of Object.keys(PROFILES))
          for (const theme of themes) await loop(browser, name, profile, theme);
      };
      await Promise.all([loops(), layout(browser, name).then(() => visits(browser, name))]);
      // Alone, so the timing is not of a busy machine.
      if (name === 'chromium') await cost(browser);
    })
  );
} finally {
  await Promise.all(browsers.map((browser) => browser.close()));
  await preview?.stop();
}
console.log(
  failures.length
    ? `[division-ui] FAILED ${failures.length} of ${failures.length + passed}: ${failures.join('; ')}`
    : `[division-ui] Passed: ${passed} checks`
);
process.exitCode = failures.length ? 1 : 0;
