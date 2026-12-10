import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { chromium } from 'playwright';
import { newAuditContext } from './lib/builtSiteBrowser.mjs';
import { startPreview } from './lib/previewServer.mjs';

const MINIMAL_PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj\n3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>endobj\ntrailer<< /Root 1 0 R >>\n%%EOF\n'
);

const CV_PDF = 'https://storage.googleapis.com/storage.khchao.com/CV.pdf';
const RESUME_PDF = 'https://storage.googleapis.com/storage.khchao.com/Resume.pdf';

function findOpenPort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 4329;
      server.close(() => resolve(port));
    });
  });
}

async function inspectPanels(page) {
  return page.evaluate(() => {
    const quickDl = document.querySelector('[data-cv-quick-downloads]');
    const panels = Object.fromEntries(
      Array.from(document.querySelectorAll('[data-panel]')).map((el) => {
        const cs = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        const frame = el.querySelector('[data-pdf-frame]');
        const iframe = el.querySelector('iframe[data-pdf-iframe]');
        const iframeRect = iframe?.getBoundingClientRect();
        return [
          el.dataset.panel,
          {
            hidden: el.hidden,
            display: cs.display,
            top: Math.round(rect.top),
            height: Math.round(rect.height),
            frameDisplay: frame ? getComputedStyle(frame).display : null,
            iframeSrc: iframe?.getAttribute('src') ?? null,
            iframeW: iframeRect ? Math.round(iframeRect.width) : 0,
            iframeH: iframeRect ? Math.round(iframeRect.height) : 0,
          },
        ];
      })
    );
    const tabs = Object.fromEntries(
      Array.from(document.querySelectorAll('[data-tab]')).map((el) => [
        el.dataset.tab,
        {
          selected: el.getAttribute('aria-selected'),
          tabIndex: el.tabIndex,
        },
      ])
    );
    return {
      tabs,
      panels,
      quickDownloadsDisplay: quickDl ? getComputedStyle(quickDl).display : null,
      overflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
    };
  });
}

async function auditViewport(browser, baseURL, { name, width, height }) {
  const context = await newAuditContext(browser, { viewport: { width, height } });
  const errors = [];
  await context.route('https://storage.googleapis.com/storage.khchao.com/*.pdf', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/pdf',
      body: MINIMAL_PDF,
    });
  });

  const page = await context.newPage();
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });

  try {
    // 1. Initial load: Web CV visible, PDFs collapsed and not yet hydrated.
    await page.goto(`${baseURL}/cv/`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-cv][data-cv-bound="true"]');

    const initial = await inspectPanels(page);
    assert.equal(initial.tabs.web.selected, 'true', `${name}: web tab active initially`);
    assert.equal(initial.tabs.web.tabIndex, 0, `${name}: active tab tabindex=0`);
    assert.equal(initial.tabs.cv.tabIndex, -1, `${name}: inactive tab tabindex=-1`);
    assert.equal(initial.panels.web.display, 'flex', `${name}: web panel flex`);
    assert.ok(initial.panels.web.height > 1000, `${name}: web panel rendered full CV`);
    assert.equal(initial.panels.cv.display, 'none', `${name}: cv panel hidden initially`);
    assert.equal(initial.panels.cv.height, 0, `${name}: cv panel zero height initially`);
    assert.equal(initial.panels.cv.iframeSrc, null, `${name}: cv iframe stays lazy before click`);
    assert.equal(initial.panels.resume.display, 'none', `${name}: resume panel hidden initially`);
    assert.equal(initial.panels.resume.iframeSrc, null, `${name}: resume iframe stays lazy`);
    assert.equal(initial.overflowPx, 0, `${name}: no horizontal overflow on Web CV`);

    // Verify all 8 structured Web CV sections exist.
    for (const id of [
      'cv-identity',
      'cv-experience',
      'cv-education',
      'cv-publications',
      'cv-software',
      'cv-talks',
      'cv-honors',
      'cv-service',
    ]) {
      assert.ok(await page.locator(`#${id}`).count(), `${name}: missing Web CV section #${id}`);
    }

    // 2. Click CV (PDF) tab: Web CV MUST collapse to display:none (height 0) and CV iframe must appear in upper viewport.
    await page.click('#tab-cv');
    await page.waitForFunction(
      (expectedSrc) =>
        document.querySelector('#panel-cv iframe[data-pdf-iframe]')?.getAttribute('src') ===
        expectedSrc,
      CV_PDF
    );
    const onCv = await inspectPanels(page);
    assert.equal(onCv.tabs.cv.selected, 'true', `${name}: cv tab selected`);
    assert.equal(onCv.panels.web.display, 'none', `${name}: web panel hidden after clicking CV (PDF)`);
    assert.equal(onCv.panels.web.height, 0, `${name}: web panel height 0 on CV (PDF)`);
    assert.equal(onCv.panels.cv.display, 'block', `${name}: cv panel visible`);
    assert.ok(onCv.panels.cv.top < 750, `${name}: cv panel positioned in upper viewport (top=${onCv.panels.cv.top})`);
    assert.equal(onCv.panels.cv.frameDisplay, 'block', `${name}: cv-frame visible on ${name}`);
    assert.equal(onCv.panels.cv.iframeSrc, CV_PDF, `${name}: cv iframe src hydrated`);
    assert.ok(onCv.panels.cv.iframeW > 280, `${name}: cv iframe width > 280 (${onCv.panels.cv.iframeW})`);
    assert.ok(onCv.panels.cv.iframeH > 350, `${name}: cv iframe height > 350 (${onCv.panels.cv.iframeH})`);
    assert.equal(onCv.quickDownloadsDisplay, 'none', `${name}: top quick downloads hidden on PDF tab`);
    assert.equal(onCv.overflowPx, 0, `${name}: no horizontal overflow on CV (PDF)`);

    // 3. Keyboard ArrowRight from CV (PDF) -> Résumé (PDF).
    await page.locator('#tab-cv').focus();
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(
      (expectedSrc) =>
        document.querySelector('#panel-resume iframe[data-pdf-iframe]')?.getAttribute('src') ===
        expectedSrc,
      RESUME_PDF
    );
    const onResume = await inspectPanels(page);
    assert.equal(onResume.tabs.resume.selected, 'true', `${name}: ArrowRight selects Résumé tab`);
    assert.equal(onResume.panels.web.display, 'none', `${name}: web panel hidden on Résumé`);
    assert.equal(onResume.panels.cv.display, 'none', `${name}: cv panel hidden on Résumé`);
    assert.equal(onResume.panels.resume.display, 'block', `${name}: resume panel visible`);
    assert.ok(onResume.panels.resume.top < 750, `${name}: resume panel in upper viewport`);
    assert.equal(onResume.panels.resume.iframeSrc, RESUME_PDF, `${name}: resume iframe src hydrated`);
    assert.ok(onResume.panels.resume.iframeH > 350, `${name}: resume iframe height > 350`);

    // 4. Keyboard Home returns to Web CV cleanly.
    await page.keyboard.press('Home');
    const backWeb = await inspectPanels(page);
    assert.equal(backWeb.tabs.web.selected, 'true', `${name}: Home key selects Web CV`);
    assert.equal(backWeb.panels.web.display, 'flex', `${name}: web panel visible again`);
    assert.equal(backWeb.panels.cv.display, 'none', `${name}: cv panel hidden again`);
    assert.equal(backWeb.panels.resume.display, 'none', `${name}: resume panel hidden again`);

    // 5. Direct deep-link hash /cv/#resume opens Résumé PDF immediately.
    await page.goto(`${baseURL}/cv/#resume`, { waitUntil: 'networkidle' });
    await page.waitForFunction(
      (expectedSrc) =>
        document.querySelector('#panel-resume iframe[data-pdf-iframe]')?.getAttribute('src') ===
        expectedSrc,
      RESUME_PDF
    );
    const hashResume = await inspectPanels(page);
    assert.equal(hashResume.tabs.resume.selected, 'true', `${name}: /cv/#resume activates Résumé`);
    assert.equal(hashResume.panels.web.display, 'none', `${name}: /cv/#resume hides Web CV`);
    assert.equal(hashResume.panels.resume.iframeSrc, RESUME_PDF, `${name}: /cv/#resume loads PDF`);

    // 6. ClientRouter navigation from homepage -> /cv/, then click CV (PDF).
    await page.goto(`${baseURL}/`, { waitUntil: 'networkidle' });
    await page.locator('a[href="/cv/"]').first().click();
    await page.waitForURL('**/cv/');
    await page.waitForSelector('[data-cv][data-cv-bound="true"]');
    await page.click('#tab-cv');
    await page.waitForFunction(
      (expectedSrc) =>
        document.querySelector('#panel-cv iframe[data-pdf-iframe]')?.getAttribute('src') ===
        expectedSrc,
      CV_PDF
    );
    const afterTransition = await inspectPanels(page);
    assert.equal(afterTransition.panels.web.display, 'none', `${name}: ClientRouter /cv/ hides Web CV`);
    assert.equal(afterTransition.panels.cv.display, 'block', `${name}: ClientRouter /cv/ shows CV PDF`);
    assert.equal(afterTransition.panels.cv.iframeSrc, CV_PDF, `${name}: ClientRouter /cv/ hydrates PDF`);

    assert.deepEqual(errors, [], `${name}: zero console/page errors`);
    console.log(`[audit-cv] PASS ${name} (${width}x${height})`);
  } finally {
    await context.close();
  }
}

async function main() {
  const port = await findOpenPort();
  const preview = await startPreview({ port, route: '/cv/' });
  const browser = await chromium.launch();
  try {
    await auditViewport(browser, preview.baseURL, { name: 'desktop', width: 1280, height: 900 });
    await auditViewport(browser, preview.baseURL, { name: 'mobile', width: 390, height: 844 });
    console.log('CV UI audit passed on desktop and mobile.');
  } finally {
    await browser.close();
    await preview.stop();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
