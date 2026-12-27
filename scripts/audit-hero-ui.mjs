/**
 * Browser checks for the homepage's opening screen and its Diffusion dust, and for the type sizes of
 * the eight main pages: `npm run audit:hero` (needs a build).
 *
 * WebGL keeps nothing a script can read back after a frame, so what is drawn is measured from
 * screenshots with and without the canvas. Time runs on Playwright's fake clock, so two screenshots
 * a second apart really are, and `khc:dust` goes straight to a moment of the loop.
 *
 * HERO_UI_BASE_URL uses a running server. HERO_UI_BROWSERS picks engines. --quick is one engine.
 */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { chromium, webkit } from 'playwright';
import sharp from 'sharp';
import { startPreview } from './lib/previewServer.mjs';

const quick = process.argv.includes('--quick');
const names = (process.env.HERO_UI_BROWSERS || (quick ? 'chromium' : 'chromium,webkit')).split(',');
const artifacts = await mkdtemp(join(tmpdir(), 'khc-hero-ui-'));
console.log(`[hero-ui] Screenshots: ${artifacts}`);

// Written out here, not imported, so a change to the page's own numbers has to be made twice.
const REST = 5;
const CHANGE = 4;
const SHAPES = ['helix', 'chromosome', 'cell', 'network', 'signal'];
const FLAG = 'diffusion-1';
/** Shares of the first screen, in percent. */
const LIMIT = { cover: 2.5, rest: 4, change: 5 };
/** Share of the space round the photo. The network goes all round it, and the small laptop has little space there. */
const FILL = { desktop: { cell: 35, network: 55, other: 35 }, laptop: { cell: 35, network: 65, other: 40 } };
/** The first two shapes have to leave two of the four corners round the photo quiet. */
const QUIET = ['helix', 'chromosome'];
/** The cell was once so large and pale that it was hard to tell what it was. The cells have to stay small, and nearly as dark as the helix. */
const CELL_INK = 0.9;
/** The least distance between dust and text, in pixels. */
const CLEAR = { desktop: 24, laptop: 24, tablet: 6, phone: 6 };
const CANVAS = '[data-hero-dust]';
const TEXT =
  '.hero-title, .hero-role, .hero-lead, .hero-actions a, .hero-bio p, .hero-name, .hero-terminal, .hero-socials li';
const PROFILES = {
  desktop: { viewport: { width: 1440, height: 790 } },
  laptop: { viewport: { width: 1024, height: 768 } },
  tablet: { viewport: { width: 820, height: 1180 }, hasTouch: true },
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
};

const failures = [];
let passed = 0;
async function check(name, run) {
  try {
    const note = await run();
    passed++;
    console.log(`[hero-ui] ok   ${name}${note ? `: ${note}` : ''}`);
  } catch (error) {
    failures.push(name);
    console.log(`[hero-ui] FAIL ${name}: ${String(error.message).split('\n').slice(0, 6).join(' ')}`);
  }
}

async function open(browser, options, { route = '/', theme = 'light', saved, clock = false, init } = {}) {
  const context = await browser.newContext({ baseURL, ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const errors = [];
  page.on('pageerror', (error) => {
    // WebKit reports this one on a slow compositor; audit:background tolerates it too.
    if (!/ResizeObserver loop/.test(error.message)) errors.push(error.message);
  });
  await page.addInitScript(
    ([theme, saved, flag]) => {
      localStorage.setItem('khc-theme', theme);
      if (saved && !localStorage.getItem('khc-background-v1')) {
        localStorage.setItem('khc-background-v1', JSON.stringify(saved));
        localStorage.setItem('khc-background-default', flag);
      }
    },
    [theme, saved, FLAG]
  );
  if (init) await page.addInitScript(init);
  if (clock) await page.clock.install({ time: 0 });
  await page.goto(route);
  // An installed clock keeps running by itself. Stop it, so screenshots show an exact moment.
  if (clock) await page.clock.pauseAt(60_000);
  return { context, page, errors };
}
const state = (page) =>
  page.evaluate((selector) => {
    const canvas = document.querySelector(selector);
    return { ...canvas?.dataset, frames: Number(canvas?.dataset.frames || 0), shown: !!canvas?.checkVisibility() };
  }, CANVAS);
async function until(page, test, what, step) {
  for (let i = 0; i < 150; i++) {
    if (test(await state(page))) return;
    if (step) await page.clock.runFor(step);
    await page.waitForTimeout(40);
  }
  throw new Error(`${what}: ${JSON.stringify(await state(page))}`);
}
/** Frames drawn over a while. Waits for a quiet spell, since a pause reaches the page a little later. */
async function stopped(page) {
  let last = (await state(page)).frames;
  let quiet = 0;
  for (let i = 0; i < 40 && quiet < 4; i++) {
    await page.waitForTimeout(120);
    const { frames } = await state(page);
    quiet = frames === last ? quiet + 1 : 0;
    last = frames;
  }
  assert.ok(quiet >= 4, 'the dust kept moving');
  return last;
}
/** The loop's own clock has to advance. A still picture may be redrawn too, for a resize or a theme. */
const moving = async (page) => {
  for (let i = 0; i < 3; i++) {
    const { seconds } = await state(page);
    await until(page, (s) => s.seconds !== undefined && s.seconds !== seconds, 'the dust never moved');
  }
};
const goTo = (page, moment) =>
  page.evaluate((moment) => document.querySelector('.hero').dispatchEvent(new CustomEvent('khc:dust', { detail: moment })), moment);
const pixels = async (page) => {
  const png = await page.screenshot({ scale: 'css' });
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { png, data, width: info.width, height: info.height };
};
const differ = (a, b, i) =>
  Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) > 12;
const share = (a, b) => {
  let n = 0;
  for (let i = 0; i < a.data.length; i += 3) if (differ(a.data, b.data, i)) n++;
  return (300 * n) / a.data.length;
};

/** What the dust covers, how dark its darkest tenth is, how close it comes to text, and how much of the space round the photo it fills. */
function measure(drawn, empty, { text, photo, left }) {
  const { width, height } = drawn;
  const on = new Uint8Array(width * height);
  let covered = 0;
  let onText = 0;
  let nearest = Infinity;
  const strength = new Uint32Array(256);
  for (let i = 0; i < on.length; i++) {
    if (!differ(drawn.data, empty.data, i * 3)) continue;
    on[i] = 1;
    strength[Math.max(...[0, 1, 2].map((c) => Math.abs(drawn.data[i * 3 + c] - empty.data[i * 3 + c])))]++;
    covered++;
  }
  for (let i = width + 1; i < on.length - width - 1; i++) {
    // One pixel on its own is an icon drawn a little differently, not dust.
    if (!on[i] || ![1, width - 1, width, width + 1].some((d) => on[i - d] || on[i + d])) continue;
    const [x, y] = [i % width, Math.floor(i / width)];
    for (const [l, t, r, b] of text) {
      const away = Math.hypot(Math.max(l - x, x - r, 0), Math.max(t - y, y - b, 0));
      if (away === 0) onText++;
      nearest = Math.min(nearest, away);
    }
  }
  const cell = 24;
  const used = [0, 0, 0, 0];
  const all = [0, 0, 0, 0];
  /** Blocks with dust left of the photo, right of it, above and below. */
  const sides = [0, 0, 0, 0];
  for (let y = 69; y + cell <= height; y += cell)
    for (let x = left; x + cell <= width; x += cell) {
      if (x + cell > photo[0] && x < photo[2] && y + cell > photo[1] && y < photo[3]) continue;
      let n = 0;
      for (let j = 0; j < cell; j++) for (let i = 0; i < cell; i++) n += on[(y + j) * width + x + i];
      const corner = (x + cell / 2 > (photo[0] + photo[2]) / 2 ? 1 : 0) + (y + cell / 2 > (photo[1] + photo[3]) / 2 ? 2 : 0);
      all[corner]++;
      if (n <= cell * cell * 0.03) continue;
      used[corner]++;
      const beside = y + cell > photo[1] && y < photo[3];
      sides[beside ? (x < photo[0] ? 0 : 1) : y < photo[1] ? 2 : 3]++;
    }
  const sum = (v) => v.reduce((a, b) => a + b, 0);
  let ink = 255;
  for (let above = 0; ink > 0 && (above += strength[ink]) < covered / 10; ) ink--;
  return {
    ink,
    cover: (100 * covered) / on.length,
    onText,
    nearest,
    fill: (100 * sum(used)) / sum(all),
    corners: used.map((n, i) => (100 * n) / all[i]),
    sides,
  };
}

async function drawing(browser, engine, profile, theme) {
  const scope = `${engine}/${profile}/${theme}`;
  const { context, page, errors } = await open(browser, PROFILES[profile], { theme, clock: true });
  try {
    await until(page, (s) => s.frames > 2, 'the dust never drew', 100);
    await page.evaluate(() => document.fonts.ready);
    // The toolbar of a development server is not part of the page.
    await page.addStyleTag({ content: 'astro-dev-toolbar { display: none !important }' });
    await page.clock.runFor(1500);
    const boxes = await page.evaluate((selector) => {
      const text = [...document.querySelectorAll(selector)].map((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        // A closed box still has a range round its hidden words.
        const r = (el.matches('.hero-terminal, .hero-name, a') ? el : range).getBoundingClientRect();
        return [r.left, r.top, r.right, r.bottom];
      });
      const p = document.querySelector('.hero-portrait img').getBoundingClientRect();
      const words = document.querySelector('.hero-bio').getBoundingClientRect();
      const beside = words.right < p.left;
      return { text: text.filter((r) => r[1] < innerHeight), photo: [p.left, p.top, p.right, p.bottom], left: beside ? Math.round(words.right + 8) : 0, beside };
    }, TEXT);
    const show = (visible) =>
      page.evaluate(([s, v]) => void (document.querySelector(s).style.visibility = v ? '' : 'hidden'), [CANVAS, visible]);
    await show(false);
    const empty = await pixels(page);
    await show(true);
    const ink = {};
    for (const [i, shape] of SHAPES.entries()) {
      await check(`${scope}: ${shape} at rest`, async () => {
        await goTo(page, i);
        await page.clock.runFor(1500);
        const drawn = await pixels(page);
        await page.clock.runFor(1000);
        const moved = share(drawn, await pixels(page));
        await writeFile(join(artifacts, `${scope.replaceAll('/', '-')}-${shape}.png`), drawn.png);
        const m = measure(drawn, empty, boxes);
        const note = `covers ${m.cover.toFixed(2)}%, changes ${moved.toFixed(2)}%/s, ${Math.round(m.nearest)}px from text, fills ${Math.round(m.fill)}%, corners ${m.corners.map(Math.round).join('/')}, sides ${m.sides.join('/')}, ink ${m.ink}`;
        ink[shape] = m.ink;
        assert.ok(m.cover > 0.25, `nothing to see: ${note}`);
        assert.ok(m.cover <= LIMIT.cover && moved <= LIMIT.rest, note);
        assert.equal(m.onText, 0, `dust on text: ${note}`);
        assert.ok(m.nearest >= CLEAR[profile], `too close to text: ${note}`);
        if (shape === 'cell') assert.ok(m.ink >= CELL_INK * ink.helix, `paler than the helix (${ink.helix}): ${note}`);
        if (boxes.beside) assert.ok(m.fill <= (FILL[profile][shape] ?? FILL[profile].other), note);
        if (profile === 'desktop') {
          if (shape === 'network') assert.ok(Math.min(...m.sides) >= 8, `not on every side of the photo: ${note}`);
          if (QUIET.includes(shape)) assert.ok(m.corners.filter((c) => c < 12).length >= 2, note);
        }
        return note;
      });
      await check(`${scope}: ${shape} to ${SHAPES[(i + 1) % SHAPES.length]}`, async () => {
        await goTo(page, i + (REST + CHANGE / 2 - 0.5) / (REST + CHANGE));
        await page.clock.runFor(50);
        const drawn = await pixels(page);
        await page.clock.runFor(1000);
        const moved = share(drawn, await pixels(page));
        const m = measure(drawn, empty, boxes);
        const note = `covers ${m.cover.toFixed(2)}%, changes ${moved.toFixed(2)}%/s`;
        assert.ok(m.cover > 0.25 && m.cover <= 2 * LIMIT.cover && moved <= LIMIT.change, note);
        assert.equal(m.onText, 0, `dust on text: ${note}`);
        return note;
      });
    }
    await check(`${scope}: a signal takes another way through the network in the next loop`, async () => {
      // Time stands still in between, so only the lit dots and links can differ.
      const [network, loop, middle] = [SHAPES.indexOf('network'), SHAPES.length, 0.3];
      const seen = [];
      await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
      for (const moment of [0, loop, 0]) {
        await goTo(page, network + middle + moment);
        seen.push(await pixels(page));
      }
      const [other, same] = [share(seen[0], seen[1]), share(seen[0], seen[2])];
      const note = `${other.toFixed(3)}% of the screen differs, and ${same.toFixed(3)}% for the same way`;
      assert.ok(other > 0.01 && other > 3 * same, note);
      return note;
    });
    assert.deepEqual(errors, [], scope);
  } finally {
    await context.close();
  }
}

async function controls(browser, engine, profile) {
  const scope = `${engine}/${profile}`;
  const { context, page, errors } = await open(browser, PROFILES[profile]);
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('khc-background-v1')));
  const pause = page.locator('.hero-pause');
  try {
    await check(`${scope}: pause and play`, async () => {
      await moving(page);
      assert.equal(await page.getByRole('button', { name: 'Pause background', exact: true }).count(), 1);
      const [target, name] = [await pause.boundingBox(), await page.locator('.hero-title').boundingBox()];
      assert.ok(target.width >= 44 && target.height >= 44, 'the target is at least 44px');
      if (profile === 'phone') {
        const icon = await pause.locator('svg').first().boundingBox();
        assert.ok(icon.y + icon.height < name.y + 6, 'the icon stays clear of the name');
      }
      await pause.click();
      await stopped(page);
      assert.deepEqual(await saved(), { scene: 'diffusion', motion: 'paused' });
      assert.equal(await page.getByRole('button', { name: 'Play background', exact: true }).count(), 1);
      await page.reload();
      await until(page, (s) => s.frames > 0, 'a paused visit still shows the dust');
      await stopped(page);
      assert.equal((await state(page)).shape, '0', 'a paused visit opens on the helix');
      await pause.click();
      await moving(page);
      assert.equal((await saved()).motion, 'ambient');
    });
    await check(`${scope}: stops off screen and starts again`, async () => {
      await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
      await stopped(page);
      await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
      await moving(page);
    });
    await check(`${scope}: reduced motion`, async () => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await stopped(page);
      assert.equal(await pause.isVisible(), false, 'nothing to pause');
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await moving(page);
    });
    await check(`${scope}: only on the homepage, through real navigation`, async () => {
      for (let i = 0; i < 3; i++) {
        await page.evaluate(() => document.querySelector('.hero-actions a[href="/research/"]').click());
        await page.waitForURL('**/research/');
        await page.waitForFunction((s) => !document.querySelector(s), CANVAS);
        for (const canvas of await page.locator('[data-site-bg-canvas], [data-art-bg-canvas]').all())
          assert.equal(await canvas.isVisible(), false, 'other pages stay plain');
        await page.evaluate(() => document.querySelector('header a[href="/"]').click());
        await page.waitForURL((url) => url.pathname === '/');
        await moving(page);
      }
    });
    await check(`${scope}: gives way to another background`, async () => {
      const choose = (scene) =>
        page.evaluate((scene) => {
          const select = document.querySelector('[data-background-scene-select]');
          select.value = scene;
          select.dispatchEvent(new Event('change', { bubbles: true }));
        }, scene);
      for (const scene of ['off', 'cells', 'morph']) {
        await choose(scene);
        await until(page, (s) => !s.shown, `${scope}: the dust is hidden under ${scene}`);
        await stopped(page);
        assert.equal(await pause.isVisible(), false);
      }
      await choose('diffusion');
      await moving(page);
      assert.equal(await pause.isVisible(), true);
    });
    await check(`${scope}: no page errors`, () => assert.deepEqual(errors, []));
  } finally {
    await context.close();
  }

  await check(`${scope}: a visitor who chose Off downloads none of it`, async () => {
    const context = await browser.newContext({ baseURL, ...PROFILES[profile] });
    try {
      await context.addInitScript((flag) => {
        localStorage.setItem('khc-background-v1', '{"scene":"off","motion":"ambient"}');
        localStorage.setItem('khc-background-default', flag);
      }, FLAG);
      const page = await context.newPage();
      const asked = [];
      page.on('request', (r) => /diffusionRenderer/.test(r.url()) && asked.push(r.url()));
      await page.goto('/', { waitUntil: 'networkidle' });
      assert.deepEqual(asked, []);
      assert.equal((await state(page)).shown, false);
    } finally {
      await context.close();
    }
  });

  for (const [what, options] of [
    ['without WebGL2', { init: () => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
        return kind === 'webgl2' ? null : get.call(this, kind, ...rest);
      };
    } }],
    ['after losing the graphics card', { lose: true }],
  ])
    await check(`${scope}: a still helix ${what}`, async () => {
      const { context, page, errors } = await open(browser, PROFILES[profile], options);
      try {
        if (options.lose) {
          await moving(page);
          await page.evaluate((s) => document.querySelector(s).getContext('webgl2').getExtension('WEBGL_lose_context').loseContext(), CANVAS);
        }
        await until(page, (s) => s.still !== undefined, 'no still picture');
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
        const ink = await page.evaluate((s) => {
          const canvas = document.querySelector(s);
          const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
          let n = 0;
          for (let i = 3; i < data.length; i += 4) if (data[i] > 24) n++;
          return (400 * n) / data.length;
        }, CANVAS);
        assert.ok(ink > 0.3 && ink < 6, `${ink.toFixed(2)}% of the canvas is drawn`);
        assert.equal(await page.locator('.hero-pause').isVisible(), false, 'nothing to pause');
        assert.deepEqual(errors, []);
        return `${ink.toFixed(2)}% drawn`;
      } finally {
        await context.close();
      }
    });
}

/** The words first: the same layout the live page had, with a little more room. */
async function layout(browser, engine) {
  const sizes = [[320, 568], [360, 740], [390, 844], [430, 932], [844, 390], [768, 1024], [1024, 768], [1280, 800], [1440, 790], [1920, 1080]];
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  try {
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    for (const [width, height] of sizes)
      await check(`${engine}: opening screen at ${width}x${height}`, async () => {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(120);
        const at = await page.evaluate(() => {
          const box = (s) => document.querySelector(s).getBoundingClientRect();
          return {
            over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            buttons: Math.round(box('.hero-actions').bottom),
            icons: Math.round(box('.hero-socials').bottom),
            card: Math.round(box('.hero-terminal').right - innerWidth),
            offCentre: Math.round(Math.abs(box('.hero-portrait img').left + box('.hero-portrait img').width / 2 - innerWidth / 2)),
          };
        });
        assert.ok(at.over <= 0 && at.card <= 0, `sideways overflow: ${JSON.stringify(at)}`);
        assert.ok(at.buttons <= height, `the buttons fall below the first screen: ${at.buttons}`);
        if (width < 700) assert.ok(at.offCentre <= 1, `the photo is ${at.offCentre}px off centre`);
        if (width === 1440) assert.ok(at.icons <= 790, `the contact icons end at ${at.icons}px`);
        return `buttons end at ${at.buttons}, icons at ${at.icons}`;
      });
  } finally {
    await context.close();
  }
}

const MAIN = ['research', 'publications', 'software', 'talks', 'teaching', 'posts', 'news', 'cv'];
/** One sample each of the pages that share tokens.css with them and must keep their sizes. */
const OTHERS = ['deep_dives/statgen-heritability-greml', 'nn-lab', 'games/2048', 'shorkie-lab/shorkie', 'reports/lifton2-technical-report', 'posts/splam'];
async function type(browser, engine) {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  const token = (name) => page.evaluate((name) => {
    const probe = document.createElement('i');
    probe.style.fontSize = `var(${name})`;
    (document.querySelector('.page-body') ?? document.querySelector('main') ?? document.body).append(probe);
    const size = parseFloat(getComputedStyle(probe).fontSize);
    probe.remove();
    return size;
  }, name);
  const tokens = async () => [await token('--fs-body'), await token('--fs-small'), await token('--fs-meta')];
  try {
    for (const route of MAIN)
      await check(`${engine}: type on /${route}/`, async () => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(`/${route}/`);
        await page.evaluate(() => document.fonts.ready);
        assert.deepEqual(await tokens(), [18, 16, 14]);
        const { title, small, wide } = await page.evaluate(() => {
          const h1 = getComputedStyle(document.querySelector('main h1'));
          const small = new Set();
          const wide = [];
          const walk = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT);
          while (walk.nextNode()) {
            const el = walk.currentNode.parentElement;
            if (!walk.currentNode.data.trim() || !el.checkVisibility() || el.closest('svg, dialog, script, style')) continue;
            if (parseFloat(getComputedStyle(el).fontSize) < 13) small.add(`${el.className || el.tagName} ${getComputedStyle(el).fontSize}`);
          }
          for (const p of document.querySelectorAll('main p')) {
            if (!p.checkVisibility() || p.textContent.length < 160) continue;
            const probe = document.createElement('span');
            probe.style.cssText = 'position:absolute;width:1ch';
            p.append(probe);
            const ch = p.getBoundingClientRect().width / probe.getBoundingClientRect().width;
            probe.remove();
            if (ch > 72) wide.push(`${p.className || p.parentElement.className}: ${Math.round(ch)}ch`);
          }
          return { title: [h1.fontSize, h1.fontWeight], small: [...small], wide: [...new Set(wide)] };
        });
        assert.deepEqual(title, ['44px', '400']);
        assert.deepEqual(small, [], 'nothing under 13px');
        assert.deepEqual(wide, [], 'long paragraphs stay narrow enough to read');
        for (const width of [320, 390]) {
          await page.setViewportSize({ width, height: 844 });
          assert.deepEqual(await tokens(), [16, 15, 13]);
          const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          assert.ok(over <= 0, `${over}px of sideways overflow at ${width}px`);
        }
      });
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const route of OTHERS)
      await check(`${engine}: /${route}/ keeps its sizes`, async () => {
        const response = await page.goto(`/${route}/`);
        assert.ok(response.ok() || response.status() === 304, `HTTP ${response.status()}`);
        assert.deepEqual(await tokens(), [17, 15, 13]);
      });
  } finally {
    await context.close();
  }
}

async function cost() {
  // Two budgets, because the worker is fetched beside the page rather than before it. It carries
  // its own copy of the shape arithmetic: the main thread keeps one for the fallback.
  const sized = async (name, pattern, limit) =>
    check(`download size: ${name}`, async () => {
      const files = (await readdir('dist/_astro')).filter((f) => pattern.test(f));
      assert.ok(files.length >= 1, 'no compiled files found');
      let total = 0;
      for (const file of files) total += gzipSync(await readFile(join('dist/_astro', file))).length;
      assert.ok(total < limit * 1024, `${total} bytes`);
      return `${(total / 1024).toFixed(1)} KB compressed in ${files.length} files`;
    });
  await sized('the page', /^(HeroArt|diffusionRenderer)[.-].*js$/, 20);
  await sized('the shapes worker', /^dustShapes[.-].*js$/, 10);
  const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu'] });
  try {
    const { context, page } = await open(browser, { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    await moving(page);
    const result = await page.evaluate((selector) => {
      const gl = document.querySelector(selector).getContext('webgl2');
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      const card = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
      const hero = document.querySelector('.hero');
      const out = new Uint8Array(4);
      // Reading one pixel back makes the browser finish the frame, so this is the whole cost of it.
      const run = (n) => {
        const start = performance.now();
        for (let i = 0; i < n; i++) {
          hero.dispatchEvent(new CustomEvent('khc:dust', { detail: 0.78 })); // The busiest change.
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
        }
        return (performance.now() - start) / n;
      };
      run(20);
      return { card, ms: run(100) };
    }, CANVAS);
    if (/swiftshader|llvmpipe|software/i.test(result.card)) console.log(`[hero-ui] skip frame time: no graphics card (${result.card})`);
    else
      await check('frame time at 1440x900, double density', () => {
        assert.ok(result.ms < 4, `${result.ms.toFixed(2)} ms`);
        return `${result.ms.toFixed(2)} ms`;
      });
    await context.close();
  } finally {
    await browser.close();
  }
}

const freePort = () =>
  new Promise((done, fail) => {
    const server = createServer();
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });
let preview;
let baseURL = process.env.HERO_UI_BASE_URL;
try {
  if (!baseURL) {
    const port = await freePort();
    baseURL = `http://127.0.0.1:${port}`;
    preview = await startPreview({ baseURL, port, label: 'hero-ui' });
  }
  // Alone, so that nothing else is using the graphics card.
  await cost();
  const mac = process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : [];
  await Promise.all(
    names.map(async (engine) => {
      const browser = await { chromium, webkit }[engine].launch(engine === 'chromium' ? { args: mac } : {});
      try {
        await Promise.all([
          drawing(browser, engine, 'desktop', 'light').then(() => drawing(browser, engine, 'phone', 'dark')),
          drawing(browser, engine, 'desktop', 'dark').then(() => drawing(browser, engine, 'phone', 'light')),
        ]);
        await Promise.all([drawing(browser, engine, 'laptop', 'light'), drawing(browser, engine, 'tablet', 'dark')]);
        await Promise.all([layout(browser, engine), type(browser, engine)]);
        await controls(browser, engine, 'desktop');
        await controls(browser, engine, 'phone');
      } finally {
        await browser.close();
      }
    })
  );
} finally {
  await preview?.stop?.();
}
if (failures.length) {
  console.error(`[hero-ui] ${failures.length} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`[hero-ui] audit passed: ${passed} checks`);
