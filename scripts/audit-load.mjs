#!/usr/bin/env node
/**
 * What a page downloads before anyone touches it, and what it draws while that happens.
 *
 * The homepage carries a genome browser, a shell and a cell engine, and ordinary pages carry a
 * command palette and a pile of keyboard toys. None of that belongs in the first screen, so each one
 * is fetched when it is reached, opened or chosen. A chunk that creeps back into the first load is
 * invisible to every other gate here: the page still works, it is simply slower, and only a list of
 * requests shows it.
 *
 * Three things are asserted, because each failed once:
 *   1. The named modules and data files are NOT requested on arrival -- and the shell IS requested
 *      once the card is clicked, so "nothing was fetched" cannot pass by the feature being dead.
 *   2. No text that is already on the first screen is hidden waiting to be revealed. The reveal
 *      animation used to hold the whole page at opacity 0 until its script ran.
 *   3. The pages this round made lighter stay light: element count, document height, script bytes.
 *
 * Usage: node scripts/audit-load.mjs [--ci]
 *        LOAD_BASE_URL=http://127.0.0.1:4321 node scripts/audit-load.mjs   (an existing preview)
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { chromium } from 'playwright';

const ci = process.argv.includes('--ci');
const failures = [];
const fail = (scope, message) => failures.push(`${scope}: ${message}`);
const ok = (scope, detail) => console.log(`[load] ok   ${scope}${detail ? ` -- ${detail}` : ''}`);
const check = (scope, condition, message, detail) =>
  condition ? ok(scope, detail) : fail(scope, message);

/** Modules and data a first load must not reach for. The name is what a reader would call it. */
const DEFERRED = [
  ['the terminal shell', /\/_astro\/terminal\.[^/]*\.js$/],
  ['the Living Cells engine', /\/_astro\/livingCellsEngine\.[^/]*\.js$/],
  ['the genome browser', /\/_astro\/genomeBrowser\.[^/]*\.js$/],
  ['the command list', /\/_astro\/commandPalette\.[^/]*\.js$/],
  ['genome data', /\/genome-data\//],
  ['playground data', /\/vp-data\//],
  ['the full Latin font', /inter-latin-ext-wght-normal/],
];

const PROFILES = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'phone', width: 390, height: 844 },
];

/**
 * Pages whose weight this gate holds in place, with the budget each has to stay under.
 *
 * `scripts` counts DECODED bytes, which is what a slow processor has to parse, and it is the weakest
 * of the three numbers on the homepage: most of that page's win is in what is no longer fetched at
 * all, and the dust renderer and its worker (47 KB between them) are the first screen itself. The
 * build this replaced came to 120 KB here against today's 109, so the budget sits just above what
 * the page honestly needs rather than at the saving.
 */
const PAGES = [
  { path: '/', scripts: 115, elements: 1_600, height: 12_000 },
  { path: '/deep_dives/', scripts: 90, elements: 6_000, height: 15_000 },
  { path: '/talks/', scripts: 60, elements: 3_000, height: 30_000 },
  { path: '/papers/', scripts: 60, elements: 8_000, height: 30_000 },
];

async function availablePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function waitForSite(url, child) {
  for (let i = 0; i < 120; i++) {
    if (child?.exitCode != null) throw new Error(`preview exited with ${child.exitCode}`);
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

/** Load a page and record every request it makes, plus the bytes that came back as script. */
async function load(context, path) {
  const page = await context.newPage();
  const requests = [];
  let scriptBytes = 0;
  page.on('request', (request) => requests.push(new URL(request.url()).pathname));
  page.on('response', async (response) => {
    if (response.request().resourceType() !== 'script') return;
    try {
      scriptBytes += (await response.body()).length;
    } catch {}
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(path, { waitUntil: 'load' });
  // A deferred import that arrives late is still a first-load cost: give it time to show up.
  await page.waitForTimeout(1_500);
  return { page, requests, errors, scriptBytes: () => scriptBytes };
}

/**
 * Text already on the first screen must be readable before the scripts arrive, not after.
 *
 * Sampling a settled page cannot see this: by then the reveal observers have run and everything is
 * visible however it got there. The failure being guarded is the two seconds /talks/ spent blank on
 * a phone, so the scripts are held back and the page is read while they are still in flight -- a
 * paint the reader really gets. Verified both ways: the pre-December-2026 build, whose pre-paint
 * script put every section away, fails this on four pages.
 */
async function firstScreenBeforeScripts(context, path) {
  const page = await context.newPage();
  await page.route('**/_astro/*.js', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2_500));
    await route.continue();
  });
  try {
    await page.goto(path, { waitUntil: 'commit' });
    // Long enough for the first paint and the stylesheet, far short of the held-back scripts.
    await page.waitForTimeout(900);
    return await firstScreenText(page);
  } finally {
    await page.unroute('**/_astro/*.js');
    await page.close();
  }
}

/** Every piece of text on the first screen, with the opacity it is actually painted at. */
async function firstScreenText(page) {
  return page.evaluate(() => {
    const hidden = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seen = new Set();
    let node;
    while ((node = walker.nextNode())) {
      const el = node.parentElement;
      if (!el || seen.has(el) || !node.data.trim()) continue;
      if (el.closest('svg, script, style, template, noscript, [hidden], [aria-hidden="true"]')) continue;
      seen.add(el);
      const box = el.getBoundingClientRect();
      if (box.top >= innerHeight || box.bottom <= 0 || box.width < 2 || box.height < 2) continue;
      let opacity = 1;
      for (let x = el; x; x = x.parentElement) opacity *= Number(getComputedStyle(x).opacity);
      if (opacity < 0.99) {
        const name = `${el.tagName.toLowerCase()}.${[...el.classList].filter((c) => !c.startsWith('astro-')).join('.')}`;
        hidden.push(`${name} at ${opacity.toFixed(2)} ("${node.data.trim().slice(0, 28)}")`);
      }
    }
    return hidden;
  });
}

async function auditPage(context, profile, spec) {
  const scope = `${profile.name}${spec.path}`;
  const { page, requests, errors, scriptBytes } = await load(context, spec.path);
  try {
    for (const [name, pattern] of DEFERRED) {
      const hit = requests.find((path) => pattern.test(path));
      check(`${scope} defers ${name}`, !hit, `fetched ${hit} on arrival`);
    }
    const settled = await firstScreenText(page);
    const early = await firstScreenBeforeScripts(context, spec.path);
    check(
      `${scope} shows its first screen`,
      settled.length === 0 && early.length === 0,
      `text waiting to be revealed: ${[...early, ...settled].slice(0, 3).join('; ')}`,
      `${early.length + settled.length === 0 ? 'nothing hidden, with the scripts held back or run' : ''}`
    );
    const { elements, height } = await page.evaluate(() => ({
      elements: document.querySelectorAll('*').length,
      height: document.documentElement.scrollHeight,
    }));
    const kb = Math.round(scriptBytes() / 1024);
    check(`${scope} stays light`,
      kb <= spec.scripts && elements <= spec.elements && height <= spec.height,
      `${kb} KB of script (max ${spec.scripts}), ${elements} elements (max ${spec.elements}), ${height}px tall (max ${spec.height})`,
      `${kb} KB of script, ${elements} elements, ${height}px`);
    check(`${scope} has no browser errors`, errors.length === 0, errors.join(' | '));
  } finally {
    await page.close();
  }
}

/** The other half of every "it was not fetched" check: it arrives when someone asks for it. */
async function auditOnDemand(context) {
  const scope = 'desktop/ on demand';
  const { page, requests } = await load(context, '/');
  try {
    const shell = /\/_astro\/terminal\.[^/]*\.js$/;
    const card = page.locator('[data-terminal-min]');
    await card.scrollIntoViewIfNeeded();
    await card.click();
    await page.waitForFunction(() => Boolean(window.__terminal), null, { timeout: 10_000 }).catch(() => {});
    check(
      `${scope}: the terminal card fetches its shell when opened`,
      requests.some((path) => shell.test(path)),
      'clicking the card downloaded no shell, so the deferral check above proves nothing'
    );
    const palette = /\/_astro\/commandPalette\.[^/]*\.js$/;
    await page.locator('[data-open-command-palette]').first().click();
    await page.waitForFunction(
      () => document.querySelectorAll('#command-palette-results > *').length > 0,
      null,
      { timeout: 10_000 }
    ).catch(() => {});
    check(
      `${scope}: the palette fetches its list when opened`,
      requests.some((path) => palette.test(path)),
      'opening the palette downloaded no command list'
    );
  } finally {
    await page.close();
  }
}

async function main() {
  const configured = process.env.LOAD_BASE_URL?.replace(/\/$/, '');
  let baseURL = configured;
  let preview = null;
  if (!baseURL) {
    const port = await availablePort();
    baseURL = `http://127.0.0.1:${port}`;
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    preview = spawn(npm, ['run', 'preview', '--', '--ignore-lock', '--host', '127.0.0.1', '--port', String(port)], {
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    });
  }
  const browser = await chromium.launch({ headless: true });
  try {
    await waitForSite(`${baseURL}/`, preview);
    for (const profile of ci ? PROFILES.slice(0, 1) : PROFILES) {
      const context = await browser.newContext({
        baseURL,
        viewport: { width: profile.width, height: profile.height },
      });
      for (const spec of PAGES) {
        try {
          await auditPage(context, profile, spec);
        } catch (error) {
          fail(`${profile.name}${spec.path}`, error instanceof Error ? error.message : String(error));
        }
      }
      if (profile.name === 'desktop') {
        try {
          await auditOnDemand(context);
        } catch (error) {
          fail('desktop/ on demand', error instanceof Error ? error.message : String(error));
        }
      }
      await context.close();
    }
  } catch (error) {
    failures.push(error instanceof Error ? (error.stack ?? error.message) : String(error));
  } finally {
    await browser.close();
    if (preview?.pid) {
      try {
        process.kill(process.platform === 'win32' ? preview.pid : -preview.pid, 'SIGTERM');
      } catch {}
    }
  }

  if (failures.length) {
    console.error(`\nLoad audit failed with ${failures.length} issue(s):`);
    for (const failure of failures) console.error(`- ${failure}`);
    process.exit(1);
  }
  console.log(`\nLoad audit passed: ${PAGES.length} pages across ${ci ? 1 : PROFILES.length} profile(s).`);
}

await main();
