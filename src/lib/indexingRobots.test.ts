import { describe, expect, it } from 'vitest';
import { allowsCrawl, robotsRules } from '../../scripts/lib/indexing-html.mjs';
import { GET as getRobotsTxt } from '../pages/robots.txt.js';
import { isSitemapPath, noindexPaths } from '../data/indexingPolicy.mjs';

describe('robots.txt crawl policy', () => {
  async function loadRules() {
    const res = await getRobotsTxt({
      site: new URL('https://khchao.com'),
    } as Parameters<typeof getRobotsTxt>[0]);
    return robotsRules(await res.text());
  }

  it('allows /posts/ HTML and same-directory PDFs for Google Scholar', async () => {
    const rules = await loadRules();
    expect(allowsCrawl('/posts/', rules)).toBe(true);
    expect(allowsCrawl('/posts/lifton/', rules)).toBe(true);
    expect(allowsCrawl('/posts/lifton/lifton.pdf', rules)).toBe(true);
  });

  it('allows public report HTML while blocking report PDFs and unlisted reports', async () => {
    const rules = await loadRules();
    expect(allowsCrawl('/reports/', rules)).toBe(true);
    expect(allowsCrawl('/reports/full-snv-scoring-technical-report/', rules)).toBe(true);
    expect(
      allowsCrawl(
        '/reports/full-snv-scoring-technical-report/full-snv-scoring-technical-report.pdf',
        rules
      )
    ).toBe(false);
    expect(allowsCrawl('/reports/unlisted-report/', rules)).toBe(false);
  });

  it('allows downloads HTML to expose noindex while blocking figure PDFs and zips', async () => {
    const rules = await loadRules();
    expect(allowsCrawl('/downloads/full-snv-concordance-20260909.html', rules)).toBe(true);
    expect(
      allowsCrawl('/downloads/full-snv-concordance-20260910-r2/figures/main01_progress.pdf', rules)
    ).toBe(false);
    expect(allowsCrawl('/downloads/full-snv-concordance-20260911-figures.zip', rules)).toBe(false);
  });

  it('lets crawlers read noindex on personal pages, and never names those pages', async () => {
    const res = await getRobotsTxt({
      site: new URL('https://khchao.com'),
    } as Parameters<typeof getRobotsTxt>[0]);
    const text = await res.text();
    const rules = robotsRules(text);
    // The count is pinned so that adding a page to the list is a deliberate act: the wedding page
    // was one of five until December 2026, when it was withdrawn.
    expect(noindexPaths).toHaveLength(4);
    for (const path of noindexPaths) {
      expect(allowsCrawl(path, rules), path).toBe(true);
      expect(text).not.toContain(path.replaceAll('/', ''));
      expect(isSitemapPath(path), path).toBe(false);
    }
  });
});
