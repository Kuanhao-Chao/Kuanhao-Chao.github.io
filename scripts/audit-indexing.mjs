import { access, readdir, readFile, stat } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  isIsoDateTimeWithOffset,
  pageLastModified,
  profileDateModifiedFor,
  profileModifiedAt,
} from '../src/data/indexingDates.mjs';
import { noindexPaths, publicReportSlugs, publicReportPaths } from '../src/data/indexingPolicy.mjs';
import { mathmlArityErrors } from '../src/lib/mathmlArity.mjs';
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

async function auditPost(entry, urls, rules) {
  const expectedUrl = `${SITE}/posts/${entry.slug}/`;
  const htmlPath = join(DIST, 'posts', entry.slug, 'index.html');
  const pdfPath = join(DIST, 'posts', entry.slug, `${entry.slug}.pdf`);

  if (!(await pathExists(htmlPath))) {
    errors.push(`Live post is missing built HTML: ${entry.slug}`);
    return;
  }

  const html = await readFile(htmlPath, 'utf8');
  const title = entry.data.title;
  const authors = entry.data.authors ?? ['Kuan-Hao Chao'];
  const dateStr = String(entry.data.date).slice(0, 10);

  if (!urls.has(expectedUrl)) errors.push(`Live post is missing from sitemap: ${expectedUrl}`);
  if (title && !html.includes(title)) errors.push(`Post HTML does not include its title text: ${entry.slug}`);

  const page = inspectHtml(html);
  const articleTypes = structuredDataNodes(html, expectedUrl).map((node) => node['@type']);
  const isScholar = entry.data.scholar !== false;
  if (isScholar) {
    auditCitationIdentity(page, { title, authors, date: dateStr }, expectedUrl);
    exactMeta(page, 'online_date', [dateStr.replaceAll('-', '/')], expectedUrl);
    exactMeta(page, 'language', ['en'], expectedUrl);
    exactMeta(page, 'abstract_html_url', [expectedUrl], expectedUrl);
    exactMeta(page, 'pdf_url', [`${expectedUrl}${entry.slug}.pdf`], expectedUrl);
    if (!allowsCrawl(`/posts/${entry.slug}/${entry.slug}.pdf`, rules)) {
      errors.push(`Scholar post PDF is blocked by robots.txt: ${entry.slug}`);
    }
    if (!articleTypes.includes('BlogPosting') || !articleTypes.includes('ScholarlyArticle')) {
      errors.push(`Scholar post must emit both BlogPosting and ScholarlyArticle JSON-LD: ${entry.slug}`);
    }
  } else {
    auditScholarAbsence(page, expectedUrl);
    if (!articleTypes.includes('BlogPosting') || articleTypes.includes('ScholarlyArticle')) {
      errors.push(`Non-Scholar post must describe a single blog article: ${entry.slug}`);
    }
  }

  if (entry.data.imageAlt && !(page.properties.get('og:image:alt') ?? []).includes(entry.data.imageAlt)) {
    errors.push(`Post og:image:alt does not match frontmatter imageAlt: ${entry.slug}`);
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

  await auditPdf(pdfPath, title, authors, entry.slug, isScholar);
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

async function auditScholarExclusivity(pages) {
  for (const [url, page] of pages) {
    if (url.startsWith(`${SITE}/posts/`)) continue;
    auditScholarAbsence(page, url);
    const path = htmlPathForUrl(url);
    if (path && (await pathExists(path))) {
      const nodes = structuredDataNodes(await readFile(path, 'utf8'), url);
      if (
        nodes.some((node) =>
          [node['@type']].flat().some((type) => /(?:^|\/)(ScholarlyArticle|Thesis)$/.test(type))
        )
      ) {
        errors.push(`Non-post page emits ScholarlyArticle or Thesis JSON-LD: ${url}`);
      }
    }
  }
}

async function auditPublicationPages(pages) {
  for (const [url, page] of pages) {
    if (!url.startsWith(`${SITE}/publications/`)) continue;
    auditScholarAbsence(page, url);
    if (page.hasAbstract) errors.push(`Local publication reproduces an abstract: ${url}`);
    if (url !== `${SITE}/publications/`) {
      for (const anchor of page.anchors) {
        if (/\.pdf(?:$|[?#])/i.test(anchor.href) && !/\bnofollow\b/i.test(anchor.rel)) {
          errors.push(`Local publication PDF link is missing rel="nofollow": ${url} -> ${anchor.href}`);
        }
      }
    }
    const path = htmlPathForUrl(url);
    if (path && await pathExists(path)) {
      const nodes = structuredDataNodes(await readFile(path, 'utf8'), url);
      if (nodes.some((node) => [node['@type']].flat().some((type) => /(?:^|\/)(ScholarlyArticle|Thesis)$/.test(type)))) {
        errors.push(`Local publication emits scholarly article structured data: ${url}`);
      }
    }
  }
}

function auditPublication(entry, urls, pages) {
  const source = entry.data;
  const url = `${SITE}/publications/${pubSlug(entry.slug)}/`;
  const page = pages.get(url);
  const listing = pages.get(`${SITE}/publications/`);
  if ('scholar' in source || 'abstract' in source) {
    errors.push(`Publication frontmatter must use a summary and an external abstract link: ${entry.slug}`);
  }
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
  for (const link of [source.doi, source.preprint, source.pdf, source.abstractUrl].filter(Boolean)) {
    if (!page.hrefs.includes(link)) errors.push(`Publication is missing a reader link: ${url} -> ${link}`);
  }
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
  for (const path of [
    '/posts/',
    '/posts/lifton/lifton.pdf',
    '/reports/',
    '/papers/',
    '/algorithms/',
    '/deep_dives/',
    '/search/',
    '/downloads/full-snv-concordance-20260909.html',
  ]) {
    if (!allowsCrawl(path, rules)) errors.push(`Crawler cannot read expected path at ${path}`);
  }
  for (const path of [
    '/reports/unlisted-report/',
    '/reports/full-snv-scoring-technical-report/full-snv-scoring-technical-report.pdf',
    '/downloads/full-snv-concordance-20260910-r2/figures/main01_progress.pdf',
    '/downloads/full-snv-concordance-20260911-figures.zip',
  ]) {
    if (allowsCrawl(path, rules)) errors.push(`Restricted or non-Scholar PDF path is crawlable at ${path}`);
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

  const homePerson = homeNodes.find((node) => node?.['@type'] === 'Person' && node['@id'] === PERSON_ID);
  const altNames = new Set(Array.isArray(homePerson?.alternateName) ? homePerson.alternateName : []);
  const requiredAltNames = [
    'Kuan Hao Chao',
    'Kuanhao Chao',
    'KuanHao Chao',
    'KH Chao',
    'K-H Chao',
    'K.-H. Chao',
    'Chao KH',
    '趙冠豪',
    '赵冠豪',
  ];
  if (homePerson?.givenName !== 'Kuan-Hao' || homePerson?.familyName !== 'Chao') {
    errors.push('Homepage Person JSON-LD must declare givenName "Kuan-Hao" and familyName "Chao".');
  }
  if (homePerson?.identifier?.propertyID !== 'ORCID' || !homePerson?.identifier?.value) {
    errors.push('Homepage Person JSON-LD is missing its ORCID identifier.');
  }
  for (const variant of requiredAltNames) {
    if (!altNames.has(variant)) {
      errors.push(`Homepage Person JSON-LD alternateName is missing "${variant}".`);
    }
  }
  const visibleNameTokens = ['Kuanhao Chao', 'KH Chao', 'K-H Chao', 'K.-H. Chao', '趙冠豪'];
  for (const token of visibleNameTokens) {
    if (!homeHtml.includes(token)) {
      errors.push(`Homepage HTML is missing name variant "${token}".`);
    }
  }

  const profile = homeNodes.find((node) => node?.['@type'] === 'ProfilePage');
  if (profile?.mainEntity?.['@id'] !== PERSON_ID || profile?.dateModified !== profileModifiedAt) {
    errors.push('Homepage ProfilePage JSON-LD has an incorrect main entity or dateModified.');
  }

  const website = homeNodes.find((node) => node?.['@type'] === 'WebSite');
  if (website?.url !== `${SITE}/` || !Array.isArray(website?.alternateName) || website.alternateName.length === 0) {
    errors.push('Homepage WebSite JSON-LD must declare the canonical trailing-slash URL and alternateName.');
  }

  // Google's ProfilePage rich result requires dateModified to be a full datetime; a date-only
  // value on /cv/ was reported in Search Console as "Invalid datetime value". This covers every
  // ProfilePage on every sitemap page, not just the homepage the check above pins.
  const profilePagePaths = new Set();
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
    const nodes = url === homeUrl ? homeNodes : structuredDataNodes(html, url);
    for (const node of nodes) {
      if (node?.['@type'] !== 'ProfilePage') continue;
      const path = new URL(url).pathname;
      profilePagePaths.add(path);
      const value = node.dateModified;
      if (!isIsoDateTimeWithOffset(value)) {
        errors.push(
          `ProfilePage dateModified on ${url} must be a full ISO 8601 datetime with Z or an offset ` +
            `(Google rejects a date-only value): ${JSON.stringify(value)}`,
        );
        continue;
      }
      if (Date.parse(value) > Date.now()) {
        errors.push(`ProfilePage dateModified on ${url} is in the future: ${value}`);
      }
      let expected;
      try {
        expected = profileDateModifiedFor(path);
      } catch (error) {
        errors.push(error.message);
        continue;
      }
      if (value !== expected) {
        errors.push(
          `ProfilePage dateModified on ${url} is ${value}, expected ${expected} from src/data/indexingDates.mjs.`,
        );
      }
    }
    if (hasCareer && url !== homeUrl) {
      const career = careerFields(nodes);
      if (expectedCareer.some((field, index) => field !== career[index])) {
        errors.push(`Sitemap page Person JSON-LD does not match the homepage: ${url}`);
      }
      if (!nodes.some((node) => node?.['@type'] === 'BreadcrumbList')) {
        errors.push(`Sitemap page is missing BreadcrumbList JSON-LD: ${url}`);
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
      if (!nodes.some((node) => node?.['@type'] === 'ProfilePage' && node?.mainEntity?.['@id'] === PERSON_ID)) {
        errors.push('CV page is missing ProfilePage JSON-LD referencing #person.');
      }
      for (const token of visibleNameTokens) {
        if (!html.includes(token)) {
          errors.push(`CV HTML is missing name variant "${token}".`);
        }
      }
    }
  }
  // A check that examines nothing must fail, not pass.
  for (const path of ['/', '/cv/']) {
    if (!profilePagePaths.has(path)) {
      errors.push(`Expected a ProfilePage on ${path} for the dateModified check; found none.`);
    }
  }
}

function auditSitemapDates(sitemap, collections) {
  for (const [url, lastmod] of sitemap) {
    if (!lastmod) errors.push(`Sitemap URL is missing lastmod: ${url}`);
  }
  const dates = new Map(pageLastModified);
  for (const [section, entries] of Object.entries(collections)) {
    for (const { slug, data } of entries) {
      const pathSlug = section === 'publications' ? pubSlug(slug) : slug;
      const path = `/${section}/${pathSlug}/`;
      const modDate = data.updated ?? data.date;
      if (modDate && sitemap.has(`${SITE}${path}`)) dates.set(path, modDate);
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
    const source = await readFile(file, 'utf8');
    const html = inspectHtml(source);
    // Not an indexing rule, but this is the one gate that already reads every built page. Firefox
    // drops malformed MathML, which screen readers rely on (see src/lib/mathmlArity.mjs).
    for (const error of new Set(mathmlArityErrors(source))) errors.push(`${path}: ${error}`);
    pages.set(url, html);
    const { noindex, refresh, canonicals } = html;
    if (!noindex && refresh === undefined && !urls.has(url)) {
      errors.push(`Indexable built HTML is missing from the sitemap: ${url}`);
    }
    if ((/^\/(?:downloads|search)\//.test(path) || noindexPaths.includes(path)) &&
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

  const seenTitles = new Map();
  const seenDescriptions = new Map();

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
    const description = page.meta.get('description')?.[0]?.trim() ?? '';
    if (page.canonicals.length !== 1 || page.canonicals[0] !== url ||
        !page.title || page.headings !== 1 || page.meta.get('description')?.length !== 1 || !description) {
      errors.push(`Missing or conflicting search metadata: ${url}`);
    }
    if (page.title) {
      const prev = seenTitles.get(page.title);
      if (prev) errors.push(`Duplicate title across sitemap URLs: ${prev} and ${url} (${page.title})`);
      else seenTitles.set(page.title, url);
      if (page.title.length > 72) {
        errors.push(`SERP title exceeds 72 chars (${page.title.length}): ${url} (${page.title})`);
      }
    }
    if (description) {
      const prev = seenDescriptions.get(description);
      if (prev) errors.push(`Duplicate meta description across sitemap URLs: ${prev} and ${url}`);
      else seenDescriptions.set(description, url);
      if (description.length < 95 || description.length > 165) {
        errors.push(`SERP meta description outside 95–165 chars (${description.length}): ${url}`);
      }
    }
    const robotsDirectives = page.meta.get('robots') ?? [];
    if (!robotsDirectives.some((v) => v.includes('max-image-preview:large'))) {
      errors.push(`Sitemap page is missing max-image-preview:large robots directive: ${url}`);
    }
    const ogImageUrl = page.properties.get('og:image')?.[0];
    if (!ogImageUrl) {
      errors.push(`Sitemap page is missing og:image: ${url}`);
    } else if (ogImageUrl.startsWith(`${SITE}/og.jpg`) || ogImageUrl.startsWith(`${SITE}/og/`)) {
      const ogRelPath = new URL(ogImageUrl).pathname;
      const ogDistPath = join(DIST, ogRelPath);
      if (!(await pathExists(ogDistPath))) {
        errors.push(`OG image file is missing from dist: ${ogRelPath} (referenced by ${url})`);
      } else {
        const ogStat = await stat(ogDistPath);
        if (ogStat.size < 10_000) {
          errors.push(`OG image file is unexpectedly small (${ogStat.size} bytes): ${ogRelPath}`);
        }
      }
      if (!(page.properties.get('og:image:width')?.length && page.properties.get('og:image:height')?.length)) {
        errors.push(`Generated OG image is missing og:image:width/height: ${url}`);
      }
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

async function auditReport(entry, urls, rules) {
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
  if (!metaContents(html, 'robots').some((v) => v.startsWith('index, follow'))) {
    errors.push(`Public report is not indexable: ${entry.slug}`);
  }

  // Only /posts/* pages are configured for Google Scholar; reports stay web-search only.
  auditScholarAbsence(page, url);
  const types = structuredDataNodes(html, url).map((node) => node['@type']);
  if (types.includes('ScholarlyArticle')) {
    errors.push(`Public report must not emit ScholarlyArticle JSON-LD: ${entry.slug}`);
  }
  if (!types.includes('TechArticle')) {
    errors.push(`Public report is missing TechArticle JSON-LD: ${entry.slug}`);
  }
  if (allowsCrawl(`/reports/${entry.slug}/${entry.slug}.pdf`, rules)) {
    errors.push(`Public report PDF must be blocked from Google Scholar crawling: ${entry.slug}`);
  }
  const pdfAnchor = page.anchors.find((anchor) => anchor.href.endsWith(`${entry.slug}.pdf`));
  if (!pdfAnchor || !/\bnofollow\b/i.test(pdfAnchor.rel)) {
    errors.push(`Public report PDF button must carry rel="nofollow": ${entry.slug}`);
  }
  if (entry.data.imageAlt && !(page.properties.get('og:image:alt') ?? []).includes(entry.data.imageAlt)) {
    errors.push(`Public report og:image:alt does not match frontmatter imageAlt: ${entry.slug}`);
  }
  await auditPdf(pdfPath, entry.data.title, entry.data.authors ?? ['Kuan-Hao Chao'], entry.slug, false);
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

async function auditLlmsTxt(posts, reports, deepDives) {
  const llmsPath = join(DIST, 'llms.txt');
  if (!(await pathExists(llmsPath))) {
    errors.push('dist/llms.txt is missing.');
    return;
  }
  const text = await readFile(llmsPath, 'utf8');
  for (const required of ['Kuan-Hao Chao', 'KH Chao', 'K-H Chao', '趙冠豪']) {
    if (!text.includes(required)) {
      errors.push(`dist/llms.txt is missing expected identity token: ${required}`);
    }
  }
  for (const post of posts.filter((p) => p.data.draft === true)) {
    if (text.includes(`/posts/${post.slug}`)) {
      errors.push(`Draft post leaked into llms.txt: ${post.slug}`);
    }
  }
  for (const dd of deepDives.filter((d) => d.data.draft === true)) {
    if (text.includes(`/deep_dives/${dd.slug}`)) {
      errors.push(`Draft deep dive leaked into llms.txt: ${dd.slug}`);
    }
  }
  for (const report of reports.filter((r) => r.data.unlisted !== false)) {
    if (text.includes(report.slug)) {
      errors.push(`Unlisted report leaked into llms.txt: ${report.slug}`);
    }
  }
}

async function main() {
  const sitemap = await readSitemap();
  const urls = new Set(sitemap.keys());
  const posts = readCollectionFrontmatter('posts');
  const reports = readCollectionFrontmatter('reports');
  const publications = readCollectionFrontmatter('publications');
  const deepDives = readCollectionFrontmatter('deepDives');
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
  auditSitemapDates(sitemap, {
    posts,
    publications,
    reports,
    deep_dives: deepDives.filter(({ data }) => !data.draft),
  });
  await auditUtilityPages(urls);
  await auditLlmsTxt(posts, reports, deepDives);

  for (const post of posts) {
    if (post.data.draft === true) await auditDraftPost(post, urls);
    else await auditPost(post, urls, rules);
  }

  for (const report of reports) {
    await auditReport(report, urls, rules);
  }

  await auditScholarExclusivity(pages);
  await auditPublicationPages(pages);
  for (const entry of publications) auditPublication(entry, urls, pages);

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
