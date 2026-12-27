/**
 * The small drawing beside each page's title: `npm run audit:title-art` (needs a build).
 *
 * A canvas has no elements to inspect, so this reads where it stands, what it says about itself
 * (`data-drawing`, `data-seconds`, `data-state`) and its pixels. It checks that a drawing never touches
 * the page's words, moves nothing, plays once in under five seconds and stops, and gives way to Off,
 * to the backgrounds that already draw on every page, to Paused, to reduced motion and to print.
 *
 * TITLE_ART_BASE_URL uses a running server. TITLE_ART_BROWSERS picks engines.
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { chromium, webkit } from 'playwright';
import { startPreview } from './lib/previewServer.mjs';

const names = (process.env.TITLE_ART_BROWSERS || 'chromium,webkit').split(',');
const WIDTHS = [320, 390, 1024, 1280, 1440];
const THEMES = ['light', 'dark', 'nord', 'monokai', 'cyberdeck', 'parchment'];
/** Sections have a drawing at every width, unless the title leaves no room beside it. */
const SECTIONS = {
  '/research/': 'research',
  '/publications/': 'motif',
  '/software/': 'nucleosome',
  '/posts/': 'fork',
  '/papers/': 'citations',
  '/deep_dives/': 'manhattan',
  '/teaching/': 'network',
  '/algorithms/': 'paths',
  '/talks/': 'signal',
  '/reports/': 'signal',
  '/news/': 'chromosome',
  '/cv/': 'helix',
};
const NO_ROOM = { 320: ['/teaching/'] };
/** Articles have one on a wide screen only. */
const ARTICLES = { '/posts/lifton/': 'fork', '/papers/borzoi/': 'citations', '/deep_dives/sc-pca/': 'manhattan', '/publications/openspliceai/': 'motif' };
const WITHOUT = ['/', '/games/', '/games/dino-run/', '/terminal/', '/shorkie-lab/genome/'];

const failures = [];
let passed = 0;
async function check(name, run) {
  try {
    const note = await run();
    passed++;
    console.log(`[title-art] ok   ${name}${note ? `: ${note}` : ''}`);
  } catch (error) {
    failures.push(name);
    console.log(`[title-art] FAIL ${name}: ${String(error.message).split('\n').slice(0, 3).join(' ')}`);
  }
}

const settled = (page, state = 'done') =>
  page.waitForFunction(
    (want) => {
      const art = document.querySelector('[data-title-art]');
      return art?.dataset.drawing !== undefined && (art.hidden || art.dataset.state === want);
    },
    state,
    { timeout: 15_000 }
  );

/** Where the drawing stands and what is near it. */
const inspect = (page) =>
  page.evaluate(() => {
    const art = document.querySelector('[data-title-art]');
    const wide = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    if (!art || !art.checkVisibility()) return { drawing: null, wide };
    const box = art.getBoundingClientRect();
    let gap = Infinity;
    let near = '';
    const measure = (rect, what) => {
      if (rect.width < 2 || rect.height < 2) return;
      const far = Math.max(rect.left - box.right, box.left - rect.right, rect.top - box.bottom, box.top - rect.bottom);
      if (far < gap) [gap, near] = [far, what];
    };
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (walk.nextNode()) {
      const el = walk.currentNode.parentElement;
      if (!walk.currentNode.data.trim() || !el.checkVisibility() || el.closest('.visually-hidden, script, style')) continue;
      range.selectNodeContents(walk.currentNode);
      for (const rect of range.getClientRects()) measure(rect, walk.currentNode.data.trim().slice(0, 24));
    }
    for (const el of document.querySelectorAll('main :is(img, svg, button, input, select, .btn), header.site-header')) if (el.checkVisibility()) measure(el.getBoundingClientRect(), el.className?.baseVal ?? el.className);
    // The same page without the drawing.
    const place = () => [...document.querySelectorAll('main h1, main h1 ~ *, main p, footer')].slice(0, 40).map((el) => Math.round(el.getBoundingClientRect().top)).join();
    const [before, height] = [place(), document.documentElement.scrollHeight];
    art.style.display = 'none';
    const moved = before !== place() || height !== document.documentElement.scrollHeight;
    art.style.display = '';
    const { data } = art.getContext('2d').getImageData(0, 0, art.width, art.height);
    let ink = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 40) ink++;
    return { drawing: art.dataset.drawing, wide, gap, near, moved, ink: (100 * ink) / (art.width * art.height), right: innerWidth - box.right, box: `${Math.round(box.width)}x${Math.round(box.height)}` };
  });

const seed = (context, scene, motion = 'ambient', theme) =>
  context.addInitScript(
    ([s, m, t]) => {
      if (s) localStorage.setItem('khc-background-v1', JSON.stringify({ scene: s, motion: m }));
      if (s) localStorage.setItem('khc-background-default', 'diffusion-1');
      if (t) localStorage.setItem('khc-theme', t);
    },
    [scene, motion, theme]
  );

async function audit(engine, name, base) {
  const browser = await engine.launch();
  const errors = [];
  const open = async (options = {}, prepare) => {
    const { width = 1440, height = width < 700 ? 780 : 900, ...rest } = options;
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, ...rest });
    await prepare?.(context);
    const page = await context.newPage();
    page.on('pageerror', (error) => {
      // WebKit raises this harmless notice on a busy computer.
      if (!/ResizeObserver loop/.test(error.message)) errors.push(`${error.message} (${new URL(page.url()).pathname})`);
    });
    return { context, page };
  };

  // Reduced motion shows the finished drawing at once, so every size can be measured quickly.
  const places = WIDTHS.map((width) => async () => {
    const { context, page } = await open({ width, reducedMotion: 'reduce' });
    const routes = { ...SECTIONS, ...ARTICLES };
    const seen = [];
    const wrong = [];
    for (const [route, drawing] of Object.entries(routes)) {
      await page.goto(base + route, { waitUntil: 'load' });
      await settled(page);
      const got = await inspect(page);
      const want = route in ARTICLES ? width >= 1180 : !NO_ROOM[width]?.includes(route);
      if ((got.drawing ?? null) !== (want ? drawing : null)) wrong.push(`${route} shows ${got.drawing}`);
      if (got.wide > 0) wrong.push(`${route} is ${got.wide}px too wide`);
      if (!got.drawing) continue;
      seen.push(got.gap);
      if (got.gap < 8) wrong.push(`${route} is ${Math.round(got.gap)}px from "${got.near}"`);
      if (got.moved) wrong.push(`${route} moves the page`);
      if (got.right < 0) wrong.push(`${route} leaves the screen`);
      if (got.ink < 3 || got.ink > 45) wrong.push(`${route} is ${got.ink.toFixed(1)}% ink`);
    }
    await context.close();
    await check(`${name} ${width}px, ${Object.keys(routes).length} pages`, () => {
      assert.equal(wrong.length, 0, wrong.join('; '));
      return `${seen.length} drawings, at least ${Math.round(Math.min(...seen))}px from any words`;
    });
  });

  const plays = async () => {
    const { context, page } = await open();
    await page.goto(`${base}/research/`, { waitUntil: 'load' });
    await page.waitForFunction(() => +document.querySelector('[data-title-art]')?.dataset.seconds > 0);
    const start = Date.now();
    await settled(page);
    const took = (Date.now() - start) / 1000;
    const after = await page.evaluate(
      () =>
        new Promise((resolve) => {
          let drawn = 0;
          new MutationObserver(() => drawn++).observe(document.querySelector('[data-title-art]'), { attributes: true });
          setTimeout(() => resolve({ drawn, ruler: getComputedStyle(document.querySelector('.gaxis'), '::after').animationName }), 700);
        })
    );
    await check(`${name} plays once and stops`, () => {
      assert(took < 5, `took ${took.toFixed(1)}s`);
      assert.equal(after.drawn, 0, `still drew ${after.drawn} times`);
      assert.equal(after.ruler, 'none', 'the ruler under the title moves too');
      return `${took.toFixed(1)}s`;
    });
    await check(`${name} plays again on the next page`, async () => {
      await page.evaluate(() => (window.sameVisit = true));
      await page.click('header.site-header a[href="/publications/"]');
      await page.waitForFunction(() => document.querySelector('[data-title-art]')?.dataset.drawing === 'motif');
      await settled(page);
      assert(await page.evaluate(() => window.sameVisit), 'the page was loaded from scratch, so this tested nothing');
      assert.equal(await page.locator('[data-title-art]').count(), 1);
    });
    await check(`${name} a screen that narrows and widens`, async () => {
      for (const width of [390, 1440]) {
        // Read inside the page, on the first frame at the new width.
        const wide = page.evaluate(() => new Promise((resolve) => addEventListener('resize', () => requestAnimationFrame(() => resolve(document.documentElement.scrollWidth - innerWidth)), { once: true })));
        await page.setViewportSize({ width, height: 900 });
        assert((await wide) <= 0, `${await wide}px too wide at ${width}px`);
        await page.waitForTimeout(300);
        const got = await inspect(page);
        assert.equal(got.drawing, 'motif');
        assert(got.gap >= 8, `${got.gap}px from "${got.near}" at ${width}px`);
      }
    });
    await check(`${name} print leaves it out`, async () => {
      await page.emulateMedia({ media: 'print' });
      assert.equal(await page.locator('[data-title-art]').isVisible(), false);
    });
    await context.close();
  };

  const settings = async () => {
    for (const [scene, motion, shown] of [['off', 'ambient', false], ['cells', 'ambient', false], ['morph', 'ambient', false], ['diffusion', 'paused', true]]) {
      const { context, page } = await open({}, (c) => seed(c, scene, motion));
      await page.goto(`${base}/posts/`, { waitUntil: 'load' });
      await check(`${name} ${scene}, ${motion}`, async () => {
        if (!shown) {
          await page.waitForTimeout(500);
          assert.equal(await page.locator('[data-title-art]').isVisible(), false);
          return 'no drawing';
        }
        await settled(page);
        assert(await page.locator('[data-title-art]').isVisible());
        assert.equal(await page.evaluate(() => document.querySelector('[data-title-art]').dataset.seconds), '4.00');
        return 'the finished drawing';
      });
      await context.close();
    }
    const { context, page } = await open();
    for (const route of WITHOUT) {
      await page.goto(base + route, { waitUntil: 'load' });
      await page.waitForTimeout(400);
      await check(`${name} ${route} has art of its own`, async () => assert.equal(await page.locator('[data-title-art]:visible').count(), 0));
    }
    await context.close();
  };

  const themes = async () => {
    const seen = [];
    for (const theme of THEMES) {
      const { context, page } = await open({ reducedMotion: 'reduce' }, (c) => seed(c, null, null, theme));
      await page.goto(`${base}/posts/`, { waitUntil: 'load' });
      await settled(page);
      seen.push(
        await page.evaluate(() => {
          const art = document.querySelector('[data-title-art]');
          const probe = new OffscreenCanvas(1, 1).getContext('2d');
          probe.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--color-bg');
          probe.fillRect(0, 0, 1, 1);
          const paper = probe.getImageData(0, 0, 1, 1).data;
          const { data } = art.getContext('2d').getImageData(0, 0, art.width, art.height);
          let [sum, count] = [0, 0];
          for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] < 120) continue;
            sum += Math.max(...[0, 1, 2].map((c) => Math.abs(data[i + c] - paper[c])));
            count++;
          }
          return [document.documentElement.dataset.theme, Math.round(sum / count)];
        })
      );
      await context.close();
    }
    await check(`${name} six themes`, () => {
      assert.deepEqual(seen.map(([theme]) => theme), THEMES);
      for (const [theme, apart] of seen) assert(apart > 70, `${theme}: only ${apart}/255 from the page's own colour`);
      return seen.map(([theme, apart]) => `${theme} ${apart}`).join(', ');
    });
  };

  // The one that is timed goes first, alone.
  await plays();
  await Promise.all([...places.map((run) => run()), settings(), themes()]);
  await check(`${name} no page errors`, () => assert.ok(!errors.length, errors.join('; ')));
  await browser.close();
}

const freePort = () =>
  new Promise((resolve) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port: free } = server.address();
      server.close(() => resolve(free));
    });
  });
let preview;
let base = process.env.TITLE_ART_BASE_URL?.replace(/\/$/, '');
if (!base) {
  preview = await startPreview({ port: await freePort() });
  base = preview.baseURL;
}
try {
  await Promise.all(names.map((name) => audit({ chromium, webkit }[name], name, base)));
} finally {
  await preview?.stop?.();
}
if (failures.length) {
  console.error(`[title-art] ${failures.length} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`[title-art] audit passed: ${passed} checks`);
