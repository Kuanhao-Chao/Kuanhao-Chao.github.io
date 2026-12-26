/**
 * How the site reads on a phone: `npm run audit:phone` (needs a build).
 *
 * The phone sizes live in one block at the end of tokens.css and in the last media block of each
 * component. This checks what a reader gets from them: how soon a page's content starts, how tall
 * its rows are, that nothing became too small to read or tap, and that desktop, print and all six
 * themes are left as they should be.
 *
 * PHONE_UI_BASE_URL uses a running server. PHONE_UI_BROWSERS picks engines. PHONE_UI_ROUTES narrows.
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { chromium, webkit } from 'playwright';
import { startPreview } from './lib/previewServer.mjs';

const names = (process.env.PHONE_UI_BROWSERS || 'chromium,webkit').split(',');
const HEIGHT = 664;
const WIDTHS = [320, 360, 390, 430];
const THEMES = ['light', 'dark', 'nord', 'monokai', 'cyberdeck', 'parchment'];
/** Body, small and label text. The eight main pages have a step of their own (`roomy`). */
const MAIN = [16, 15, 13];
const REST = [16, 14.4, 13];

/**
 * `first` is the first real item on the page and `by` the latest it may start at 390px.
 * `row` is an item in a list and `tall` the most its median height may be.
 */
const PAGES = {
  '/': { first: '.hero-actions', by: 380 },
  '/publications/': { main: true, first: '.pub', by: 360, row: '.pub', tall: 345 },
  '/news/': { main: true, first: '.news', by: 355, row: '.news', tall: 140 },
  '/talks/': { main: true, first: '.talk', by: 370, row: '.talk', tall: 320 },
  '/posts/': { main: true, first: '.post', by: 380, row: '.post', tall: 180 },
  '/software/': { main: true, first: '.tool', by: 305, row: '.games-list .tool', tall: 220 },
  '/research/': { main: true, first: '.rcard', by: 330, row: '.rcard--index', tall: 250 },
  '/teaching/': { main: true, first: '.row', by: 305 },
  '/cv/': { main: true, first: '.cv-jump', by: 370 },
  '/fun-lab/': { first: '.fun-card', by: 415 },
  '/deep_dives/': { first: '.track .row', by: 605 },
  '/papers/': { first: '.paper-card', by: 365 },
  '/posts/splam/': {},
  '/deep_dives/statgen-heritability-greml/': {},
  '/games/dino-run/': {},
};
const only = (process.env.PHONE_UI_ROUTES || '').split(',').filter(Boolean);
const pages = Object.entries(PAGES).filter(([route]) => !only.length || only.includes(route));

const failures = [];
let passed = 0;
async function check(name, run) {
  try {
    const note = await run();
    passed++;
    console.log(`[phone] ok   ${name}${note ? `: ${note}` : ''}`);
  } catch (error) {
    failures.push(name);
    console.log(`[phone] FAIL ${name}: ${String(error.message).split('\n').slice(0, 4).join(' ')}`);
  }
}

const tokens = (page) =>
  page.evaluate(() => {
    const probe = document.createElement('i');
    (document.querySelector('.page-body') ?? document.querySelector('main') ?? document.body).append(probe);
    const sizes = ['--fs-body', '--fs-small', '--fs-meta'].map((name) => {
      probe.style.fontSize = `var(${name})`;
      return Math.round(parseFloat(getComputedStyle(probe).fontSize) * 10) / 10;
    });
    probe.remove();
    return sizes;
  });

/** Everything about one page at one width that would make it hard to read or to tap. */
const inspect = (page) =>
  page.evaluate(() => {
    const seen = (el) => el.checkVisibility({ opacityProperty: false }) && !el.closest('.visually-hidden, dialog:not([open])');
    const label = (el) => `${el.tagName.toLowerCase()}.${String(el.className?.baseVal ?? el.className).split(' ')[0]}`;
    const small = new Set();
    const cut = new Set();
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const el = walk.currentNode.parentElement;
      if (!walk.currentNode.data.trim() || el.closest('svg, canvas, script, style, noscript, .katex, [aria-hidden=true]') || !seen(el)) continue;
      if (parseFloat(getComputedStyle(el).fontSize) < 12) small.add(`${label(el)} ${getComputedStyle(el).fontSize}`);
      const range = document.createRange();
      range.selectNodeContents(walk.currentNode);
      if (getComputedStyle(el).clipPath !== 'none') continue;
      if (range.getBoundingClientRect().right <= innerWidth + 1) continue;
      let up = el;
      while (up && !/auto|scroll/.test(getComputedStyle(up).overflowX) && getComputedStyle(up).textOverflow !== 'ellipsis' && getComputedStyle(up).position !== 'fixed') up = up.parentElement;
      if (!up) cut.add(`${label(el)} "${walk.currentNode.data.trim().slice(0, 20)}"`);
    }
    // Buttons and things that look like one. A link inside a sentence is not held to this, nor are the
    // numbered dots under a figure, which repeat what the full-size Back and Next beside them do.
    const buttons = 'button, select, input:not([type=hidden]), summary, .btn, .filter-pill, .pub-link, .talk-links a, .row-links a, .more-link, .nav-toggle';
    const short = new Set();
    const zoom = new Set();
    for (const el of document.querySelectorAll(buttons)) {
      if (!seen(el) || el.closest('.dd-widget, .lvz-jump, astro-dev-toolbar')) continue;
      const box = el.matches('input') ? (el.closest('label, .search, .sort') ?? el).getBoundingClientRect() : el.getBoundingClientRect();
      if (box.height && Math.round(box.height) < 44 && box.width > 1) short.add(`${label(el)} ${Math.round(box.height)}px`);
      // iPhones zoom the whole page into a field whose text is smaller than this.
      if (el.matches('input:not([type=checkbox]):not([type=radio]):not([type=range]), select') && parseFloat(getComputedStyle(el).fontSize) < 16) zoom.add(label(el));
    }
    return { over: document.documentElement.scrollWidth - document.documentElement.clientWidth, small: [...small], cut: [...cut], short: [...short], zoom: [...zoom] };
  });

async function readable(browser, engine) {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: HEIGHT }, hasTouch: true, isMobile: true });
  const queue = [...pages];
  const worker = async () => {
    const page = await context.newPage();
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [route, want] = next;
      await check(`${engine}: ${route}`, async () => {
        await page.setViewportSize({ width: 390, height: HEIGHT });
        await page.goto(route);
        await page.evaluate(() => document.fonts.ready);
        assert.deepEqual(await tokens(page), want.main ? MAIN : REST, 'text sizes');
        const at = await page.evaluate(({ first, row }) => {
          const heights = row ? [...document.querySelectorAll(`main ${row}`)].filter((el) => el.checkVisibility()).map((el) => el.getBoundingClientRect().height).sort((a, b) => a - b) : [];
          const start = first && [...document.querySelectorAll(`main ${first}`)].find((el) => el.checkVisibility());
          return { start: start ? Math.round(start.getBoundingClientRect().top + scrollY) : null, row: Math.round(heights[heights.length >> 1] ?? 0) };
        }, want);
        if (want.first) assert.ok(at.start !== null && at.start <= want.by, `content starts at ${at.start}px, not by ${want.by}px`);
        if (want.row) assert.ok(at.row && at.row <= want.tall, `a row is ${at.row}px tall, not ${want.tall}px`);
        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: HEIGHT });
          const found = await inspect(page);
          assert.ok(found.over <= 0, `${found.over}px wider than a ${width}px screen`);
          for (const [key, what] of [['cut', 'text cut off'], ['small', 'text under 12px'], ['short', 'buttons under 44px'], ['zoom', 'fields an iPhone zooms into']])
            assert.ok(!found[key].length, `${what} at ${width}px: ${found[key].join(', ')}`);
        }
        return want.first ? `content at ${at.start}px${want.row ? `, rows ${at.row}px` : ''}` : '';
      });
    }
    await page.close();
  };
  await Promise.all([worker(), worker(), worker()]);
  await context.close();
}

/** The theme rules name `:root[data-theme]`, so a phone size written as plain `:root` loses to them. */
async function themes(browser, engine) {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: HEIGHT } });
  const page = await context.newPage();
  await check(`${engine}: all six themes get the phone sizes`, async () => {
    for (const [route, sizes] of [['/news/', MAIN], ['/deep_dives/', REST]]) {
      await page.goto(route);
      for (const theme of THEMES) {
        await page.evaluate((name) => (document.documentElement.dataset.theme = name), theme);
        assert.deepEqual(await tokens(page), sizes, `${theme} on ${route}`);
      }
    }
  });
  await check(`${engine}: desktop and print keep theirs`, async () => {
    for (const [route, sizes] of [['/news/', [18, 16, 14]], ['/deep_dives/', [17, 15, 13]]]) {
      await page.goto(route);
      await page.setViewportSize({ width: 641, height: 900 });
      assert.deepEqual(await tokens(page), sizes, `641px on ${route}`);
      await page.setViewportSize({ width: 560, height: 900 });
      await page.emulateMedia({ media: 'print' });
      const [body] = await tokens(page);
      assert.equal(body, sizes[0], `print on ${route}`);
      await page.emulateMedia({ media: 'screen' });
    }
  });
  await context.close();
}

/** The name, the job and the sentence under them sit apart enough to read as three lines. */
async function opening(browser, engine) {
  const context = await browser.newContext({ baseURL, hasTouch: true, isMobile: true, viewport: { width: 390, height: HEIGHT } });
  const page = await context.newPage();
  await check(`${engine}: the name and title have room`, async () => {
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    const notes = [];
    for (const [width, height] of [[320, 568], [360, 640], [390, 664], [430, 740]]) {
      await page.setViewportSize({ width, height });
      const at = await page.evaluate(() => {
        // From letters to letters: a line's own height is part of the room it gets.
        const lines = (selector) => {
          const el = document.querySelector(selector);
          const range = document.createRange();
          range.selectNodeContents(el);
          const size = parseFloat(getComputedStyle(el).fontSize);
          const box = el.getBoundingClientRect();
          const slack = (parseFloat(getComputedStyle(el).lineHeight) - size) / 2;
          return { top: box.top + slack, bottom: box.bottom - slack, leading: parseFloat(getComputedStyle(el).lineHeight) / size };
        };
        const [name, role, lead] = ['.hero-title', '.hero-role', '.hero-lead'].map(lines);
        return { role: role.top - name.bottom, lead: lead.top - role.bottom, leading: lead.leading, roleLeading: role.leading, buttons: document.querySelector('.hero-actions').getBoundingClientRect().bottom };
      });
      assert.ok(at.role >= 13, `${at.role.toFixed(1)}px between the name and the job at ${width}px`);
      assert.ok(at.lead >= 20, `${at.lead.toFixed(1)}px between the job and the sentence at ${width}px`);
      assert.ok(at.leading >= 1.4 && at.roleLeading >= 1.5, `lines set at ${at.leading.toFixed(2)} and ${at.roleLeading.toFixed(2)}`);
      assert.ok(at.buttons <= height, `the buttons end at ${Math.round(at.buttons)}px of ${height}px`);
      notes.push(`${width}: ${at.role.toFixed(0)}+${at.lead.toFixed(0)}px, buttons ${Math.round(at.buttons)}`);
    }
    return notes.join('; ');
  });
  await check(`${engine}: the homepage genome browser stays inside its card`, async () => {
    // It loads when it is approached, and its label is longer then than in the page's own HTML.
    await page.locator('.home-gb-controls').scrollIntoViewIfNeeded();
    await page.waitForFunction(() => document.querySelector('[data-gb-level-out]').textContent.trim(), null, { timeout: 15000 });
    for (const width of [320, 360, 390, 430]) {
      await page.setViewportSize({ width, height: 740 });
      const out = await page.evaluate(() => {
        const row = document.querySelector('.home-gb-controls');
        const edge = row.getBoundingClientRect().right;
        return [...row.querySelectorAll('*')].map((el) => [el.className || el.localName, Math.round(el.getBoundingClientRect().right - edge)]).filter(([, over]) => over > 0);
      });
      assert.deepEqual(out, [], `past the edge at ${width}px`);
    }
  });
  await context.close();
}

const freePort = () =>
  new Promise((done) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });
let preview;
let baseURL = process.env.PHONE_UI_BASE_URL;
try {
  if (!baseURL) {
    preview = await startPreview({ port: await freePort() });
    baseURL = preview.baseURL;
  }
  await Promise.all(
    names.map(async (engine) => {
      const browser = await { chromium, webkit }[engine].launch();
      try {
        await Promise.all([readable(browser, engine), themes(browser, engine), opening(browser, engine)]);
      } finally {
        await browser.close();
      }
    })
  );
} finally {
  await preview?.stop?.();
}
if (failures.length) {
  console.error(`[phone] ${failures.length} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`[phone] audit passed: ${passed} checks`);
