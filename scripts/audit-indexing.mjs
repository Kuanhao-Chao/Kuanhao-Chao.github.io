import { access, readdir, readFile, stat } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { pageLastModified, profileModifiedAt } from '../src/data/indexingDates.mjs';
import { publicReportSlugs, publicReportPaths } from '../src/data/indexingPolicy.mjs';
import { pubSlug } from '../src/lib/slug.ts';
import { readCollectionFrontmatter } from './lib/content-frontmatter.mjs';
import { allowsCrawl, inspectHtml, robotsRules } from './lib/indexing-html.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DIST = join(ROOT, 'dist');
const SITE = 'https://khchao.com';
const PERSON_ID = `${SITE}/#person`;
const SCHOLAR_MAX_PDF_BYTES = 5_000_000;

const errors = [];
const warnings = [];

async function pathExists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function walkFiles(dir) {
  if (!(await pathExists(dir))) return [];
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walkFiles(path)));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

async function readSitemap() {
  const entries = new Map();
  if (!(await pathExists(DIST))) {
    errors.push('dist/ does not exist. Run npm run build before npm run audit:indexing.');
    return entries;
  }

  const files = (await readdir(DIST)).filter((file) => /^sitemap.*\.xml$/.test(file));
  for (const file of files) {
    const xml = await readFile(join(DIST, file), 'utf8');
    for (const [, entry] of xml.matchAll(/<url\b[^>]*>([\s\S]*?)<\/url>/g)) {
      const url = entry.match(/<loc>([^<]+)<\/loc>/)?.[1];
      const lastmod = entry.match(/<lastmod>([^<]+)<\/lastmod>/)?.[1];
      if (!url) {
        errors.push(`Sitemap entry without a URL in ${file}`);
        continue;
      }
      if (entries.has(url)) errors.push(`Duplicate sitemap URL: ${url}`);
      if (/<priority>|<changefreq>/.test(entry)) errors.push(`Obsolete sitemap field: ${url}`);
      if (lastmod && (!Number.isFinite(Date.parse(lastmod)) || Date.parse(lastmod) > Date.now())) {
        errors.push(`Invalid sitemap lastmod: ${url} (${lastmod})`);
      }
      entries.set(url, lastmod);
    }
  }
  return entries;
}

function metaContents(html, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tags = html.match(new RegExp(`<meta\\s+[^>]*name=["']${escaped}["'][^>]*>`, 'gi')) ?? [];
  return tags
    .map((tag) => tag.match(/\scontent=["']([^"']*)["']/i)?.[1])
    .filter(Boolean);
}

function structuredDataNodes(html, url) {
  const nodes = [];
  for (const [, text] of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const data = JSON.parse(text);
      nodes.push(...(data?.['@graph'] ?? [data]).flat());
    } catch {
      errors.push(`Invalid JSON-LD on ${url}`);
    }
  }
  return nodes;
}

function careerFields(nodes) {
  const person = nodes.find((node) => node?.['@type'] === 'Person' && node['@id'] === PERSON_ID);
  return [person?.jobTitle, person?.worksFor?.name, person?.worksFor?.parentOrganization?.name];
}

function htmlPathForUrl(url) {
  const { pathname } = new URL(url);
  if (pathname === '/') return join(DIST, 'index.html');
  if (!pathname.endsWith('/')) return null;
  return join(DIST, pathname.slice(1), 'index.html');
}

function normalizeText(text) {
  return text.replace(/\s+/g, ' ').trim();
}

function textFingerprint(text) {
  return normalizeText(text).toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function pdfText(pdfPath) {
  const result = spawnSync('pdftotext', [pdfPath, '-'], {
    encoding: 'utf8',
    timeout: 20_000,
    maxBuffer: 20 * 1024 * 1024,
  });

  if (result.error?.code === 'ENOENT') return null;
  if (result.error) return { error: result.error.message };
  if (result.status !== 0) return { error: result.stderr || result.stdout || 'pdftotext failed' };
  return { text: result.stdout };
}

async function auditPost(entry, urls) {
  const expectedUrl = `${SITE}/posts/${entry.slug}/`;
  const htmlPath = join(DIST, 'posts', entry.slug, 'index.html');
  const pdfPath = join(DIST, 'posts', entry.slug, `${entry.slug}.pdf`);

  if (!(await pathExists(htmlPath))) {
    errors.push(`Live post is missing built HTML: ${entry.slug}`);
    return;
  }

  const html = await readFile(htmlPath, 'utf8');
  const title = entry.data.title;

  if (!urls.has(expectedUrl)) errors.push(`Live post is missing from sitemap: ${expectedUrl}`);
  if (title && !html.includes(title)) errors.push(`Post HTML does not include its title text: ${entry.slug}`);

  const page = inspectHtml(html);
  auditScholarAbsence(page, expectedUrl);
  const articleTypes = structuredDataNodes(html, expectedUrl).map((node) => node['@type']);
  if (!articleTypes.includes('BlogPosting') || articleTypes.includes('ScholarlyArticle')) {
    errors.push(`Post must describe a single blog article: ${entry.slug}`);
  }
  if (!html.includes('post-abstract') || !html.includes('>Abstract<')) {
    errors.push(`Post is missing visible abstract section: ${entry.slug}`);
  }

  const refsSection = html.match(/<section class="post-references"[\s\S]*?<\/section>/)?.[0] ?? '';
  if (!refsSection) {
    errors.push(`Post is missing visible References section: ${entry.slug}`);
  } else if (!/(doi:10\.|https?:\/\/)/i.test(refsSection)) {
    errors.push(`References do not expose DOI/URL text visibly: ${entry.slug}`);
  }

  await auditPdf(pdfPath, title, entry.data.authors ?? ['Kuan-Hao Chao'], entry.slug);
}

async function auditPdf(path, title, authors, label, scholar = false) {
  if (!(await pathExists(path))) {
    errors.push(`PDF is missing: ${label}`);
    return;
  }

  const info = await stat(path);
  if (!info.size || info.size > SCHOLAR_MAX_PDF_BYTES) {
    errors.push(`PDF size is outside 1–${SCHOLAR_MAX_PDF_BYTES} bytes: ${label} (${info.size} bytes)`);
  }

  const extracted = pdfText(path);
  if (!extracted) {
    const message = 'pdftotext is required for PDF text checks. Install Poppler and rerun the audit.';
    (scholar || process.env.CI ? errors : warnings).push(message);
    return;
  }
  if (extracted.error) {
    errors.push(`Could not extract PDF text for ${label}: ${extracted.error}`);
    return;
  }

  const text = normalizeText(extracted.text);
  const firstPage = normalizeText(extracted.text.split('\f', 1)[0]);
  if (!firstPage || (title && !textFingerprint(firstPage).includes(textFingerprint(title)))) {
    errors.push(`PDF first page is missing searchable title text: ${label}`);
  }
  if (authors.some((author) => !textFingerprint(firstPage).includes(textFingerprint(author)))) {
    errors.push(`PDF first page is missing citation authors: ${label}`);
  }
  if (!/\bReferences\b/i.test(text)) errors.push(`PDF text is missing references: ${label}`);
  if (!/\bAbstract\b/i.test(text)) errors.push(`PDF text is missing an abstract: ${label}`);
}

function auditScholarAbsence(page, url) {
  if ([...page.meta.keys()].some((name) => name.startsWith('citation_'))) {
    errors.push(`Unexpected Scholar citation metadata: ${url}`);
  }
}

function exactMeta(page, key, expected, url) {
  const actual = page.meta.get(`citation_${key}`) ?? [];
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    errors.push(`Incorrect citation_${key}: ${url}`);
  }
}

function auditCitationIdentity(page, { title, authors, date }, url) {
  exactMeta(page, 'title', [title], url);
  exactMeta(page, 'author', authors, url);
  exactMeta(page, 'publication_date', [date.replaceAll('-', '/')], url);
}

async function auditPublication(entry, urls, pages) {
  const source = entry.data;
  const url = `${SITE}/publications/${pubSlug(entry.slug)}/`;
  const page = pages.get(url);
  const listing = pages.get(`${SITE}/publications/`);
  if (source.externalUrl) {
    if (urls.has(url) || (page && page.refresh === undefined)) {
      errors.push(`External publication has a local detail page: ${url}`);
    }
    if (!listing?.hrefs.includes(source.externalUrl)) {
      errors.push(`Publication list is missing the publisher destination: ${source.title}`);
    }
    return;
  }
  if (!page || !urls.has(url) || !listing?.hrefs.includes(new URL(url).pathname)) {
    errors.push(`Publication is missing its listed canonical landing page: ${url}`);
    return;
  }
  if (!source.scholar) {
    auditScholarAbsence(page, url);
    return;
  }

  const authors = source.authorList ?? source.authors.replace(/[*†]/g, '').split(',').map((name) => name.trim());
  if (authors.some((name) => !name || /…|\.{3}|\bet al\./i.test(name))) {
    errors.push(`Incomplete publication author list: ${url}`);
  }
  const date = source.datePrecision === 'year' ? source.date.slice(0, 4) : source.date;
  auditCitationIdentity(page, { title: source.title, authors, date }, url);
  if (!source.abstract || page.abstracts.length !== 1 ||
      normalizeText(page.abstracts[0]) !== normalizeText(source.abstract)) {
    errors.push(`Scholar publication lacks a visible complete abstract: ${url}`);
  }
  if (!page.hrefs.includes(source.scholar.abstractSource) ||
      (source.scholar.license && !page.hrefs.includes(source.scholar.license))) {
    errors.push(`Missing abstract attribution: ${url}`);
  }
  if (source.type === 'thesis') {
    exactMeta(page, 'dissertation_institution', [source.institution], url);
  } else if (source.type === 'conference' && !source.volume) {
    exactMeta(page, 'conference_title', [source.venue], url);
  } else {
    exactMeta(page, 'journal_title', [source.venue], url);
  }
  for (const key of ['volume', 'issue']) {
    exactMeta(page, key, source[key] ? [source[key]] : [], url);
  }
  const joinedPages = source.pages?.split(/\s*[–—-]\s*/, 2) ?? [];
  exactMeta(page, 'firstpage', joinedPages.slice(0, 1), url);
  exactMeta(page, 'lastpage', joinedPages.slice(1), url);
}

async function auditDraftPost(entry, urls) {
  const url = `${SITE}/posts/${entry.slug}/`;
  const htmlPath = join(DIST, 'posts', entry.slug, 'index.html');
  if (urls.has(url)) errors.push(`Draft post appears in sitemap: ${url}`);
  if (await pathExists(htmlPath)) errors.push(`Draft post has built HTML: ${entry.slug}`);
}

async function auditRobots() {
  const robotsPath = join(DIST, 'robots.txt');
  if (!(await pathExists(robotsPath))) {
    errors.push('dist/robots.txt is missing.');
    return;
  }
  const robots = await readFile(robotsPath, 'utf8');
  const groups = [...robots.matchAll(/^User-agent:\s*(.+)$/gim)].map((match) => match[1].trim());
  if (groups.length !== 1 || groups[0] !== '*' ||
      !robots.includes(`Sitemap: ${SITE}/sitemap-index.xml`)) {
    errors.push('robots.txt must declare the shared crawler rules and canonical sitemap index.');
  }
  const rules = robotsRules(robots);
  for (const path of ['/reports/', '/papers/', '/algorithms/', '/deep_dives/', '/search/']) {
    if (!allowsCrawl(path, rules)) errors.push(`Crawler cannot read noindex at ${path}`);
  }
  for (const path of ['/reports/unlisted-report/', '/photos/', '/logo-options/']) {
    if (allowsCrawl(path, rules)) errors.push(`Restricted page is crawlable at ${path}`);
  }
  for (const path of publicReportPaths) {
    if (!allowsCrawl(path, rules)) errors.push(`Public report is blocked by robots.txt: ${path}`);
  }
  return rules;
}

async function auditPhotosIndex(urls) {
  const photoUrl = `${SITE}/photos/`;
  const htmlPath = join(DIST, 'photos', 'index.html');
  if (urls.has(photoUrl)) {
    errors.push('/photos/ appears in sitemap while photo gallery is non-indexable.');
  }
  if (await pathExists(htmlPath)) {
    const html = await readFile(htmlPath, 'utf8');
    if (!metaContents(html, 'robots').some((v) => v.includes('noindex'))) {
      errors.push('/photos/ is missing noindex meta while photo gallery is non-indexable.');
    }
  }
}

async function auditStaticPhotoAsset() {
  const photoPath = join(DIST, 'photos', 'ismb_2024_present_kuan-hao_chao.jpg');
  if (!(await pathExists(photoPath))) {
    errors.push('dist/photos/ismb_2024_present_kuan-hao_chao.jpg is missing.');
    return;
  }
  const photoStat = await stat(photoPath);
  if (photoStat.size < 100_000) {
    errors.push(`dist/photos/ismb_2024_present_kuan-hao_chao.jpg is unexpectedly small (${photoStat.size} bytes).`);
  }
}

async function auditPublicRichSnippets() {
  const chromatinPath = join(DIST, 'chromatin', 'index.html');
  if (await pathExists(chromatinPath)) {
    const html = await readFile(chromatinPath, 'utf8');
    if (!html.includes('"@type":"WebApplication"')) {
      errors.push('Chromatin page is missing WebApplication JSON-LD schema.');
    }
  }

  const vpPath = join(DIST, 'shorkie-lab', 'shorkie', 'index.html');
  if (await pathExists(vpPath)) {
    const html = await readFile(vpPath, 'utf8');
    if (!html.includes('"@type":"WebApplication"')) {
      errors.push('Variant playground is missing WebApplication JSON-LD schema.');
    }
  }
}

async function auditReportsIndex(reports, urls) {
  const url = `${SITE}/reports/`;
  const htmlPath = join(DIST, 'reports', 'index.html');

  if (urls.has(url)) errors.push('/reports/ appears in sitemap while reports are non-indexable.');
  if (!(await pathExists(htmlPath))) return;

  const html = await readFile(htmlPath, 'utf8');
  if (!metaContents(html, 'robots').includes('noindex, nofollow')) {
    errors.push('/reports/ is missing noindex while reports are non-indexable.');
  }

  for (const report of reports.filter((entry) => entry.data.unlisted === false && entry.data.listed !== false)) {
    if (report.data.title && !html.includes(report.data.title)) {
      errors.push(`Report is missing from /reports/ listing: ${report.slug}`);
    }
  }
  for (const report of reports.filter((entry) => entry.data.unlisted !== false || entry.data.listed === false)) {
    if (html.includes(`/reports/${report.slug}/`) || (report.data.title && html.includes(report.data.title))) {
      errors.push(`Hidden report appears in /reports/ listing: ${report.slug}`);
    }
  }
}

/**
 * The /terminal/ shell serves its whole knowledge base as one public JSON file, so
 * it is a second front door to the content — and it re-derives the draft/unlisted
 * gates itself rather than inheriting them. The two collections use *different*
 * fields (`posts.draft` vs `reports.unlisted`), so a single filter silently misses
 * one; this asserts the outcome instead of trusting the filter.
 */
async function auditTerminalIndex(posts, reports) {
  const indexPath = join(DIST, 'terminal.json');
  if (!(await pathExists(indexPath))) {
    errors.push('dist/terminal.json is missing; the /terminal/ shell has no knowledge index.');
    return;
  }
  const raw = await readFile(indexPath, 'utf8');

  for (const post of posts.filter((p) => p.data.draft === true)) {
    if (raw.includes(`/posts/${post.slug}`) || raw.includes(`posts/${post.slug}.txt`)) {
      errors.push(`Draft post leaked into terminal.json: ${post.slug}`);
    }
  }
  for (const report of reports.filter((r) => r.data.unlisted !== false)) {
    if (raw.includes(report.slug)) {
      errors.push(`Unlisted report leaked into terminal.json: ${report.slug}`);
    }
  }
  if (raw.includes('/reports/')) {
    errors.push('terminal.json references the non-indexable /reports/ subtree.');
  }
}

async function auditResearchResources() {
  const slug = 'splice-sites';
  const htmlPath = join(DIST, 'research', slug, 'index.html');
  if (!(await pathExists(htmlPath))) {
    errors.push(`RNA-splicing research page is missing built HTML: ${slug}`);
    return;
  }
  const html = await readFile(htmlPath, 'utf8');
  const paperLinks = [
    { label: 'Splam paper', href: 'https://doi.org/10.1186/s13059-024-03379-4' },
    { label: 'OpenSpliceAI paper', href: 'https://doi.org/10.7554/eLife.107454.3' },
    { label: 'SpliceAI2 preprint', href: 'https://www.biorxiv.org/content/10.64898/2026.10.08.757673v1' },
  ];
  const resourceBar =
    [...html.matchAll(/<div class="entry-links"[^>]*>[\s\S]*?<\/div>/g)]
      .map((match) => match[0])
      .find((bar) => paperLinks.every(({ label, href }) => bar.includes(label) && bar.includes(href))) ?? '';
  for (const { label, href } of paperLinks) {
    if (!resourceBar.includes(label) || !resourceBar.includes(href)) {
      errors.push(`RNA-splicing resource bar is missing ${label}.`);
    }
  }
}

async function auditCareerMetadata(urls) {
  const homeUrl = `${SITE}/`;
  const homePath = htmlPathForUrl(homeUrl);
  const homeHtml = (await pathExists(homePath)) ? await readFile(homePath, 'utf8') : '';
  const homeNodes = structuredDataNodes(homeHtml, homeUrl);
  const expectedCareer = careerFields(homeNodes);
  const hasCareer = expectedCareer.every((field) => typeof field === 'string' && field.trim().length > 0);
  if (!hasCareer) errors.push('Homepage Person JSON-LD is missing its title, employer, or parent organization.');

  const profile = homeNodes.find((node) => node?.['@type'] === 'ProfilePage');
  if (profile?.mainEntity?.['@id'] !== PERSON_ID || profile?.dateModified !== profileModifiedAt) {
    errors.push('Homepage ProfilePage JSON-LD has an incorrect main entity or dateModified.');
  }

  for (const url of urls) {
    if (!url.startsWith(SITE)) continue;
    if (url.endsWith('.xml')) continue;
    const htmlPath = htmlPathForUrl(url);
    if (!htmlPath) continue;
    if (!(await pathExists(htmlPath))) {
      errors.push(`Sitemap URL is missing built HTML: ${url}`);
      continue;
    }

    const html = url === homeUrl ? homeHtml : await readFile(htmlPath, 'utf8');
    if (hasCareer && url !== homeUrl) {
      const career = careerFields(structuredDataNodes(html, url));
      if (expectedCareer.some((field, index) => field !== career[index])) {
        errors.push(`Sitemap page Person JSON-LD does not match the homepage: ${url}`);
      }
    }

    if (hasCareer && url === `${SITE}/cv/`) {
      const [title, employer, parent] = expectedCareer;
      const affiliation = `${title} at ${employer}`;
      const lead = html.match(/<p\b[^>]*class=["'][^"']*\bpage-lead\b[^"']*["'][^>]*>([^<]*)<\/p>/i)?.[1];
      if (!lead?.includes(`${affiliation} (${parent})`)) {
        errors.push('CV page is missing the current affiliation in its visible introduction.');
      }
      if (!metaContents(html, 'description').some((description) => description.includes(affiliation))) {
        errors.push('CV meta description is missing the current affiliation.');
      }
    }
  }
}

function auditSitemapDates(sitemap, collections) {
  const dates = new Map(pageLastModified);
  for (const [section, entries] of Object.entries(collections)) {
    for (const { slug, data } of entries) {
      const pathSlug = section === 'publications' ? pubSlug(slug) : slug;
      const path = `/${section}/${pathSlug}/`;
      if (data.updated && sitemap.has(`${SITE}${path}`)) dates.set(path, data.updated);
    }
  }
  for (const [path, date] of dates) {
    if (Date.parse(sitemap.get(`${SITE}${path}`) ?? '') !== Date.parse(date)) {
      errors.push(`Sitemap page is missing its verified lastmod date: ${path}`);
    }
  }
}

async function auditPageInventory(urls, rules, reports) {
  const pages = new Map();
  const unlisted = new Set(reports.filter(({ data }) => data.unlisted !== false)
    .map(({ slug }) => `/reports/${slug}/`));
  const files = (await walkFiles(DIST)).filter((file) => file.endsWith('.html'));
  for (const file of files) {
    const path = file.slice(DIST.length).replace(/\/index\.html$/, '/');
    const url = `${SITE}${path}`;
    const html = inspectHtml(await readFile(file, 'utf8'));
    pages.set(url, html);
    const { noindex, refresh, canonicals } = html;
    if (!noindex && refresh === undefined && !urls.has(url)) {
      errors.push(`Indexable built HTML is missing from the sitemap: ${url}`);
    }
    if (/^\/(?:algorithms|deep_dives|downloads|papers|search)\//.test(path) &&
        (!noindex || !allowsCrawl(path, rules))) {
      errors.push(`Excluded public HTML must be crawlable and emit noindex: ${url}`);
    }
    if (refresh !== undefined) {
      const destination = refresh.match(/^0\s*;\s*url=(.+)$/i)?.[1];
      if (!noindex || !destination || canonicals.length !== 1 ||
          new URL(destination, url).href !== new URL(canonicals[0], url).href) {
        errors.push(`Redirect must agree with its canonical destination: ${url}`);
      }
    }
  }

  for (const url of urls) {
    const page = pages.get(url);
    if (!page) {
      errors.push(`Sitemap URL has no built page: ${url}`);
      continue;
    }
    const path = new URL(url).pathname;
    if (page.noindex || page.refresh !== undefined || !allowsCrawl(path, rules)) {
      errors.push(`Sitemap advertises an excluded or blocked page: ${url}`);
    }
    if (page.canonicals.length !== 1 || page.canonicals[0] !== url ||
        !page.title || page.headings !== 1 || page.meta.get('description')?.length !== 1) {
      errors.push(`Missing or conflicting search metadata: ${url}`);
    }
    for (const href of page.hrefs) {
      const target = new URL(href, url);
      if (target.origin === SITE && unlisted.has(target.pathname.replace(/\/?$/, '/'))) {
        errors.push(`Public page links to an unlisted report: ${url} -> ${target.pathname}`);
      }
    }
    const pdfUrls = page.meta.get('citation_pdf_url') ?? [];
    for (const pdfUrl of pdfUrls) {
      const pdf = new URL(pdfUrl, url);
      if (pdf.href !== pdfUrl || pdf.search || pdf.hash || new URL('./', pdf).href !== url ||
          !/\.pdf$/i.test(pdf.pathname) || !page.hrefs.some((href) => new URL(href, url).href === pdfUrl) ||
          !allowsCrawl(pdf.pathname, rules)) {
        errors.push(`Citation PDF must be a crawlable same-directory download: ${url}`);
        continue;
      }
      if (!url.startsWith(`${SITE}/reports/`)) {
        await auditPdf(join(DIST, pdf.pathname), page.meta.get('citation_title')?.[0],
          page.meta.get('citation_author') ?? [], pdfUrl, true);
      }
    }
  }

  const reached = new Set([`${SITE}/`]);
  for (const url of reached) {
    for (const href of pages.get(url)?.hrefs ?? []) {
      const target = new URL(href, url);
      target.hash = '';
      target.search = '';
      if (urls.has(target.href)) reached.add(target.href);
    }
  }
  for (const url of urls) {
    if (!reached.has(url)) errors.push(`Sitemap URL is unreachable through HTML links from home: ${url}`);
  }
  return pages;
}

async function auditUtilityPages(urls) {
  const searchUrl = `${SITE}/search/`;
  const searchHtmlPath = join(DIST, 'search', 'index.html');
  const searchJsonPath = join(DIST, 'search.json');

  if (urls.has(searchUrl)) errors.push('/search/ appears in sitemap despite being a utility page.');

  if (await pathExists(searchHtmlPath)) {
    const html = await readFile(searchHtmlPath, 'utf8');
    if (!metaContents(html, 'robots').includes('noindex, nofollow')) {
      errors.push('/search/ is missing noindex.');
    }
  } else {
    errors.push('/search/ is missing built HTML.');
  }

  if (!(await pathExists(searchJsonPath))) {
    errors.push('/search.json index is missing from dist.');
  }

  const errorPath = join(DIST, '404.html');
  if (urls.has(`${SITE}/404.html`) || urls.has(`${SITE}/404/`)) {
    errors.push('The 404 page appears in the sitemap.');
  }
  if (!(await pathExists(errorPath))) {
    errors.push('/404.html is missing built HTML.');
    return;
  }

  const errorHtml = await readFile(errorPath, 'utf8');
  if (!metaContents(errorHtml, 'robots').includes('noindex, nofollow')) {
    errors.push('/404.html is missing noindex.');
  }
}

async function auditGeneratedPdfs(posts, reports) {
  const expected = [
    ['posts', posts.filter(({ data }) => data.draft !== true)],
    ['reports', reports.filter(({ data }) => data.unlisted === false)],
  ];
  for (const [section, entries] of expected) {
    const allowed = new Set(entries.map(({ slug }) => join(DIST, section, slug, `${slug}.pdf`)));
    const files = await walkFiles(join(DIST, section));
    for (const pdf of files.filter((file) => extname(file).toLowerCase() === '.pdf')) {
      if (!allowed.has(pdf)) errors.push(`Unexpected generated PDF: ${pdf.slice(DIST.length)}`);
    }
  }
}

async function auditReport(entry, urls) {
  const url = `${SITE}/reports/${entry.slug}/`;
  const htmlPath = join(DIST, 'reports', entry.slug, 'index.html');
  const pdfPath = join(DIST, 'reports', entry.slug, `${entry.slug}.pdf`);
  if (!(await pathExists(htmlPath))) {
    errors.push(`Report is missing built HTML: ${entry.slug}`);
    return;
  }

  const html = await readFile(htmlPath, 'utf8');
  const page = inspectHtml(html);
  const unlisted = entry.data.unlisted !== false;
  if (unlisted) {
    if (urls.has(url)) errors.push(`Unlisted report appears in sitemap: ${url}`);
    if (!metaContents(html, 'robots').includes('noindex, nofollow')) {
      errors.push(`Unlisted report is missing noindex: ${entry.slug}`);
    }
    auditScholarAbsence(page, url);
    if (html.includes('"@type":"ScholarlyArticle"')) {
      errors.push(`Unlisted report emits ScholarlyArticle JSON-LD: ${entry.slug}`);
    }
    if (html.includes(`${entry.slug}.pdf`)) {
      errors.push(`Unlisted report links a generated PDF: ${entry.slug}`);
    }
    if (await pathExists(pdfPath)) {
      errors.push(`Unlisted report PDF exists in dist: ${entry.slug}`);
    }
    return;
  }

  if (!urls.has(url)) errors.push(`Public report is missing from sitemap: ${url}`);
  if (!metaContents(html, 'robots').includes('index, follow')) {
    errors.push(`Public report is not indexable: ${entry.slug}`);
  }

  if (entry.data.scholar === true) {
    auditCitationIdentity(page, {
      title: entry.data.title,
      authors: entry.data.authors ?? ['Kuan-Hao Chao'],
      date: entry.data.date,
    }, url);
    exactMeta(page, 'pdf_url', [`${url}${entry.slug}.pdf`], url);
    exactMeta(page, 'technical_report_institution', [entry.data.institution ?? 'Johns Hopkins University'], url);
    if (!html.includes('"@type":"ScholarlyArticle"') || !html.includes('>Abstract<')) {
      errors.push(`Public Scholar report is missing scholarly structure: ${entry.slug}`);
    }
  } else {
    auditScholarAbsence(page, url);
    if (html.includes('"@type":"ScholarlyArticle"')) {
      errors.push(`Web-only report emits ScholarlyArticle JSON-LD: ${entry.slug}`);
    }
  }
  await auditPdf(pdfPath, entry.data.title, entry.data.authors ?? ['Kuan-Hao Chao'],
    entry.slug, entry.data.scholar === true);
}

async function auditReportPolicy(reports, crawlRules) {
  const publicSlugs = reports.filter(({ data }) => data.unlisted === false).map(({ slug }) => slug);
  if (publicSlugs.length !== publicReportSlugs.size ||
      publicSlugs.some((slug) => !publicReportSlugs.has(slug))) {
    errors.push('Report frontmatter and the shared public report list disagree.');
  }
  for (const { slug, data } of reports) {
    if (allowsCrawl(`/reports/${slug}/`, crawlRules) !== (data.unlisted === false)) {
      errors.push(`Report crawl rules conflict with frontmatter: ${slug}`);
    }
  }

  const searchPath = join(DIST, 'search.json');
  if (await pathExists(searchPath)) {
    const { items } = JSON.parse(await readFile(searchPath, 'utf8'));
    const links = new Set(items.map(({ href }) => href));
    for (const { slug, data } of reports) {
      if (links.has(`/reports/${slug}/`) !== (data.unlisted === false)) {
        errors.push(`Report site-search visibility conflicts with frontmatter: ${slug}`);
      }
    }
  }
}

async function main() {
  const sitemap = await readSitemap();
  const urls = new Set(sitemap.keys());
  const posts = readCollectionFrontmatter('posts');
  const reports = readCollectionFrontmatter('reports');
  const publications = readCollectionFrontmatter('publications');
  const snvSupplement = reports.find((entry) => entry.slug === 'full-snv-scoring-supplement');
  if (!snvSupplement) {
    // The main report formerly deep-linked the supplement; verify its indexing contract.
    errors.push('The SNV supplement entry is missing; its indexing contract cannot be checked.');
  } else if (snvSupplement.data.unlisted !== true || snvSupplement.data.listed !== false) {
    errors.push('The SNV supplement must be unlisted and hidden from the reports listing.');
  }

  const rules = (await auditRobots()) ?? [];
  const pages = await auditPageInventory(urls, rules, reports);
  await auditReportPolicy(reports, rules);
  await auditReportsIndex(reports, urls);
  await auditPhotosIndex(urls);
  await auditStaticPhotoAsset();
  await auditPublicRichSnippets();
  await auditGeneratedPdfs(posts, reports);
  await auditTerminalIndex(posts, reports);
  await auditResearchResources();
  await auditCareerMetadata(urls);
  auditSitemapDates(sitemap, { posts, publications, reports });
  await auditUtilityPages(urls);

  for (const post of posts) {
    if (post.data.draft === true) await auditDraftPost(post, urls);
    else await auditPost(post, urls);
  }

  for (const report of reports) {
    await auditReport(report, urls);
  }

  for (const entry of publications) await auditPublication(entry, urls, pages);

  if (warnings.length) {
    console.warn('Indexing audit warnings:');
    for (const warning of [...new Set(warnings)]) console.warn(`- ${warning}`);
  }

  if (errors.length) {
    console.error('Indexing audit failed:');
    for (const error of errors) console.error(`- ${error}`);
    process.exit(1);
  }

  const livePosts = posts.filter((post) => post.data.draft !== true).length;
  console.log(
    `Indexing audit passed for ${urls.size} canonical URLs, ${publications.length} publication records, ${livePosts} posts, and ${reports.length} reports.`
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
