import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PAPERS } from '../data/papers';
import { PAPER_LINKS, relatedPaths } from '../data/paperLinks';
import { pubSlug } from './slug';

/** Every page a paper may link to: published, with a page of its own on this site. */
const published = new Set(
  (
    [
      ['publications', 'publications', pubSlug, /^externalUrl:/m],
      ['posts', 'posts', (id: string) => id, /^draft:\s*true/m],
      ['deepDives', 'deep_dives', (id: string) => id, /^draft:\s*true/m],
    ] as const
  ).flatMap(([folder, section, slug, excluded]) =>
    readdirSync(`src/content/${folder}`)
      .filter((file) => /\.mdx?$/.test(file))
      .filter((file) => !excluded.test(readFileSync(`src/content/${folder}/${file}`, 'utf8').split(/^---$/m)[1]))
      .map((file) => `/${section}/${slug(file.replace(/\.mdx?$/, ''))}/`)
  )
);

describe('paper links', () => {
  it('covers every paper summary and nothing else', () => {
    expect(Object.keys(PAPER_LINKS).sort()).toEqual(PAPERS.map((paper) => paper.id).sort());
  });

  it.each(Object.entries(PAPER_LINKS))('%s is linked with at least two published pages', (_, paths) => {
    expect(paths.filter((path) => !published.has(path))).toEqual([]);
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths.length).toBeGreaterThanOrEqual(2);
  });

  it('reads the same pairs from either side', () => {
    for (const [id, paths] of Object.entries(PAPER_LINKS)) {
      expect(relatedPaths(`/papers/${id}/`)).toEqual(paths);
      for (const path of paths) expect(relatedPaths(path)).toContain(`/papers/${id}/`);
    }
    expect(relatedPaths('/deep_dives/sc-pca/')).toEqual([]);
  });
});
