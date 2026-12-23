#!/usr/bin/env node
/**
 * Who gets counted by Cloudflare Web Analytics, and who does not (`npm run audit:analytics`).
 *
 * Needs a build and the network. dist/ is served as https://khchao.com inside the browser, because the
 * script only loads on that host, and Cloudflare's real script runs against a stand-in for its
 * collector. Nothing this audit does reaches the site's numbers.
 */
import { readFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { chromium, webkit } from 'playwright';
import { builtAuditOrigin, builtFileForUrl } from './lib/builtSiteBrowser.mjs';
import { analyticsToken } from './watch-live.mjs';

const BEACON = 'https://static.cloudflareinsights.com/beacon.min.js';
const COLLECTOR = 'https://cloudflareinsights.com/cdn-cgi/rum';
const PREVIEW = 'http://localhost:4321';
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};

const token = analyticsToken(readFileSync(new URL('../src/data/site.ts', import.meta.url), 'utf8'));
const failures = [];
const check = (scope, passed, message) => {
  if (passed) console.log(`[analytics] ok   ${scope}: ${message}`);
  else failures.push(`${scope}: ${message}`);
};

/** One visitor in a browser of their own, with a record of everything sent to Cloudflare. */
async function visitor(browser, { automated = false, storage = true, blocked = false } = {}) {
  const context = await browser.newContext();
  const seen = { scripts: 0, reports: [], errors: [] };
  await context.addInitScript(
    ({ automated, storage }) => {
      Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => automated });
      if (!storage)
        Object.defineProperty(window, 'localStorage', {
          get() {
            throw new DOMException('denied', 'SecurityError');
          },
        });
    },
    { automated, storage }
  );
  await context.route('**/*', async (route) => {
    const url = route.request().url();
    if (url.startsWith(BEACON)) {
      seen.scripts += 1;
      return blocked ? route.abort('blockedbyclient') : route.continue();
    }
    if (url.startsWith(COLLECTOR)) {
      if (route.request().method() === 'POST') seen.reports.push(route.request().postData());
      return route.fulfill({
        status: 204,
        headers: {
          'access-control-allow-origin': builtAuditOrigin,
          'access-control-allow-credentials': 'true',
        },
      });
    }
    const file = builtFileForUrl(url.replace(PREVIEW, builtAuditOrigin));
    if (!file || !(await stat(file).catch(() => null))?.isFile())
      return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ path: file, contentType: TYPES[extname(file)] });
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => seen.errors.push(error.message));
  page.on('console', (message) => {
    if (/Content.Security.Policy|CORS|Access-Control/i.test(message.text()))
      seen.errors.push(message.text());
  });
  return { context, page, seen };
}

const until = async (condition, timeout = 12_000) => {
  for (const end = Date.now() + timeout; Date.now() < end;) {
    if (condition()) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return condition();
};
const quiet = (page) => page.waitForTimeout(2_500);
const reported = (seen, path) =>
  seen.reports.some((body) => {
    // Playwright cannot read the body of every beacon sent as a page closes. Those still count above.
    const { siteToken, location } = JSON.parse(body ?? '{}') ?? {};
    return siteToken === token && location === `${builtAuditOrigin}${path}`;
  });
const notice = (page) =>
  page
    .locator('[data-count-notice]')
    .textContent({ timeout: 5_000 })
    .catch(() => '');

async function counted(browser, name) {
  const { context, page, seen } = await visitor(browser);
  await page.goto(`${builtAuditOrigin}/`, { waitUntil: 'load' });
  check(name, await until(() => seen.scripts > 0), 'an ordinary visit loads the script');
  await page.waitForLoadState('networkidle');
  await page.locator('header a[href="/publications/"]').first().click();
  await page.waitForURL('**/publications/');
  await quiet(page);
  // The script sends what it still holds when the page goes away.
  await page.goto('about:blank');
  await until(() => reported(seen, '/publications/'), 5_000);
  check(name, reported(seen, '/'), 'the first page is reported with the right token');
  check(name, reported(seen, '/publications/'), 'a page reached by clicking is reported too');
  check(name, seen.scripts === 1, `the script loads once (${seen.scripts})`);
  check(
    name,
    seen.errors.length === 0,
    `no page errors or policy violations ${seen.errors.join(' | ')}`
  );
  await context.close();
}

async function notCounted(browser, name, scope, options, url) {
  const { context, page, seen } = await visitor(browser, options);
  await page.goto(url, { waitUntil: 'load' });
  await quiet(page);
  check(name, seen.scripts === 0 && seen.reports.length === 0, `${scope} sends nothing`);
  await context.close();
}

async function optOut(browser, name) {
  const { context, page, seen } = await visitor(browser);
  await page.goto(`${builtAuditOrigin}/#count-me-out`, { waitUntil: 'load' });
  check(name, /not counted/i.test(await notice(page)), 'the private switch confirms on screen');
  check(name, !page.url().includes('#'), 'the switch leaves the address clean');
  await page.goto(`${builtAuditOrigin}/publications/`, { waitUntil: 'load' });
  await quiet(page);
  check(
    name,
    seen.scripts === 0 && seen.reports.length === 0,
    'an excluded browser sends nothing, now or later'
  );
  // Typed into an open tab, where only the hash changes and nothing reloads by itself.
  await page.evaluate(() => {
    location.hash = 'count-me-in';
  });
  check(
    name,
    await until(() => seen.scripts > 0),
    'the switch turns counting back on in an open tab'
  );
  await context.close();
}

async function hostile(browser, name) {
  const blocked = await visitor(browser, { blocked: true });
  await blocked.page.goto(`${builtAuditOrigin}/`, { waitUntil: 'load' });
  await blocked.page.locator('header a[href="/publications/"]').first().click();
  await blocked.page.waitForURL('**/publications/');
  check(
    name,
    blocked.seen.errors.length === 0,
    `an ad blocker breaks nothing ${blocked.seen.errors.join(' | ')}`
  );
  await blocked.context.close();

  const { context, page, seen } = await visitor(browser, { storage: false });
  await page.goto(`${builtAuditOrigin}/#count-me-out`, { waitUntil: 'load' });
  check(
    name,
    /could not be saved/i.test(await notice(page)),
    'blocked storage is admitted, not hidden'
  );
  check(
    name,
    !seen.errors.some((message) => /denied/.test(message)),
    'blocked storage raises no error of ours'
  );
  await context.close();
}

for (const [name, engine] of Object.entries({ chromium, webkit })) {
  const browser = await engine.launch();
  try {
    if (!token) {
      await notCounted(browser, name, 'a site with no token', {}, `${builtAuditOrigin}/`);
      continue;
    }
    await Promise.all([
      counted(browser, name),
      optOut(browser, name),
      notCounted(
        browser,
        name,
        'an automated browser',
        { automated: true },
        `${builtAuditOrigin}/`
      ),
      notCounted(browser, name, 'a local preview', {}, `${PREVIEW}/`),
      hostile(browser, name),
    ]);
  } finally {
    await browser.close();
  }
}
for (const failure of failures) console.error(`[analytics] FAIL ${failure}`);
console.log(
  failures.length
    ? `Analytics audit failed ${failures.length} check(s).`
    : 'Analytics audit passed.'
);
process.exitCode = failures.length ? 1 : 0;
