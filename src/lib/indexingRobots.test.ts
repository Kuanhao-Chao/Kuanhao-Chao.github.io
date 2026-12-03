import { describe, expect, it } from 'vitest';
import { allowsCrawl, robotsRules } from '../../scripts/lib/indexing-html.mjs';
import { GET as getRobotsTxt } from '../pages/robots.txt.js';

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

  it('allows downloads HTML to expose noindex while blocking figure PDFs, zips, and private paths', async () => {
    const rules = await loadRules();
    expect(allowsCrawl('/downloads/full-snv-concordance-20260909.html', rules)).toBe(true);
    expect(
      allowsCrawl('/downloads/full-snv-concordance-20260910-r2/figures/main01_progress.pdf', rules)
    ).toBe(false);
    expect(allowsCrawl('/downloads/full-snv-concordance-20260909.zip', rules)).toBe(false);
    expect(allowsCrawl('/housewarming/', rules)).toBe(false);
    expect(allowsCrawl('/thesis-defense/', rules)).toBe(false);
    expect(allowsCrawl('/wedding/', rules)).toBe(false);
    expect(allowsCrawl('/photos/', rules)).toBe(false);
    expect(allowsCrawl('/logo-options/', rules)).toBe(false);
  });
});
