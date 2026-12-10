import { describe, expect, it } from 'vitest';
import { identity, site } from '../data/site';
import { PAPERS } from '../data/papers';
import { isSitemapPath } from '../data/indexingPolicy.mjs';
import {
  formatSerpDescription,
  formatSerpTitle,
  getAlgorithmSeo,
  getDeepDiveSeo,
  getPaperPageSeo,
  getPostSeo,
  getPublicationSeo,
  getResearchSeo,
  HUB_SEO,
  LAB_SEO,
  SEO_LIMITS,
} from './seo';

describe('Name-variant entity graph', () => {
  it('links all requested romanization, case, initial, citation, and Chinese name variants', () => {
    const names = new Set([site.name, ...identity.alternateNames]);
    const required = [
      'Kuan-Hao Chao',
      'Kuan Hao Chao',
      'Kuan-hao Chao',
      'Kuan hao Chao',
      'kuan hao chao',
      'Kuanhao Chao',
      'KuanHao Chao',
      'kuanhao chao',
      'KH Chao',
      'K-H Chao',
      'K.-H. Chao',
      'K. H. Chao',
      'K.H. Chao',
      'Chao Kuan-Hao',
      'Chao, Kuan-Hao',
      'Chao, K.-H.',
      'Chao KH',
      '趙冠豪',
      '赵冠豪',
      'khchao',
      'khc',
    ];
    for (const variant of required) {
      expect(names.has(variant), `missing alternateName: ${variant}`).toBe(true);
    }
    expect(identity.givenName).toBe('Kuan-Hao');
    expect(identity.familyName).toBe('Chao');
    expect(identity.orcidId).toBe('0000-0003-0099-0692');
    expect(identity.websiteAlternateNames).toContain('KH Chao');
    expect(identity.websiteAlternateNames).toContain('K-H Chao');
    expect(identity.websiteAlternateNames).toContain('Kuanhao Chao');
    expect(identity.websiteAlternateNames).toContain('趙冠豪');
    expect(identity.websiteAlternateNames).toContain('赵冠豪');
  });
});

describe('SERP title and description formatting', () => {
  it('keeps curated hub and lab titles within 70 chars and descriptions within 95-160 chars', () => {
    const all = { ...HUB_SEO, ...LAB_SEO };
    for (const [key, meta] of Object.entries(all)) {
      expect(
        meta.seoTitle.length,
        `${key} seoTitle too long (${meta.seoTitle.length}): ${meta.seoTitle}`
      ).toBeLessThanOrEqual(SEO_LIMITS.maxTitle);
      expect(meta.seoTitle, `${key} seoTitle missing author name`).toContain(site.name);
      expect(
        meta.description.length,
        `${key} description too short (${meta.description.length}): ${meta.description}`
      ).toBeGreaterThanOrEqual(SEO_LIMITS.minDesc);
      expect(
        meta.description.length,
        `${key} description too long (${meta.description.length}): ${meta.description}`
      ).toBeLessThanOrEqual(SEO_LIMITS.maxDesc);
    }
  });

  it('truncates long titles cleanly while preserving the Kuan-Hao Chao suffix', () => {
    const long =
      'A Foundational Model for Joint Sequence-Function Multi-Species Modeling at Scale for Long-Range Genomic Prediction';
    const formatted = formatSerpTitle(long);
    expect(formatted.length).toBeLessThanOrEqual(SEO_LIMITS.maxTitle);
    expect(formatted.endsWith(` · ${site.name}`)).toBe(true);
  });

  it('formats long and short descriptions cleanly within 95-160 chars', () => {
    const longDesc =
      'LOEUF, pLI, missense z, pext, CCR and s_het — how a mutational model turns an absence of variants into a measure of selection, why LOEUF is an upper bound rather than a ratio, and why short genes cannot be called constrained however perfectly they are observed.';
    const trimmed = formatSerpDescription(longDesc);
    expect(trimmed.length).toBeGreaterThanOrEqual(SEO_LIMITS.minDesc);
    expect(trimmed.length).toBeLessThanOrEqual(SEO_LIMITS.maxDesc);

    const shortDesc = 'Short summary of a genomics method.';
    const expanded = formatSerpDescription(
      shortDesc,
      'Statistical Genetics guide by Kuan-Hao Chao covering derivations, diagnostics, and variant interpretation.'
    );
    expect(expanded.length).toBeGreaterThanOrEqual(SEO_LIMITS.minDesc);
    expect(expanded.length).toBeLessThanOrEqual(SEO_LIMITS.maxDesc);
  });

  it('produces valid non-Scholar paper summary SEO metadata for every published paper', () => {
    const published = PAPERS.filter((p) => p.status === 'published');
    expect(published.length).toBe(18);
    const seenTitles = new Set<string>();
    const seenDescs = new Set<string>();
    for (const paper of published) {
      const seo = getPaperPageSeo(paper.id);
      expect(seo.seoTitle.length).toBeLessThanOrEqual(SEO_LIMITS.maxTitle);
      expect(seo.seoTitle).toContain(site.name);
      expect(seo.description.length).toBeGreaterThanOrEqual(SEO_LIMITS.minDesc);
      expect(seo.description.length).toBeLessThanOrEqual(SEO_LIMITS.maxDesc);
      expect(seenTitles.has(seo.seoTitle)).toBe(false);
      expect(seenDescs.has(seo.description)).toBe(false);
      seenTitles.add(seo.seoTitle);
      seenDescs.add(seo.description);
      const types = [seo.extraLd['@type']].flat();
      expect(types).toContain('TechArticle');
      expect(types).toContain('LearningResource');
      expect(types).not.toContain('ScholarlyArticle');
    }
  });

  it('generates bounded SEO metadata for publications, posts, research, algorithms, and deep dives', () => {
    const pub = getPublicationSeo('openspliceai', { title: 'OpenSpliceAI', venue: 'eLife' }, '2025');
    expect(pub.seoTitle.length).toBeLessThanOrEqual(SEO_LIMITS.maxTitle);
    expect(pub.description.length).toBeGreaterThanOrEqual(SEO_LIMITS.minDesc);
    expect(pub.description.length).toBeLessThanOrEqual(SEO_LIMITS.maxDesc);

    const post = getPostSeo('hg002-diploid-benchmark', 'Long title', 'Concise description '.repeat(6));
    expect(post.seoTitle.length).toBeLessThanOrEqual(SEO_LIMITS.maxTitle);
    expect(post.image).toBe('/og/posts/hg002-diploid-benchmark.jpg');

    const res = getResearchSeo('splice-sites', 'RNA splicing', 'Summary');
    expect(res.description).toContain(site.name);

    const algo = getAlgorithmSeo('wfa', 'Wavefront alignment', 'Compute affine-gap alignment in O(Ns) time by tracking furthest-reaching wavefronts across diagonals.');
    expect(algo.seoTitle.length).toBeLessThanOrEqual(SEO_LIMITS.maxTitle);
    expect(algo.description.length).toBeGreaterThanOrEqual(SEO_LIMITS.minDesc);

    const dd = getDeepDiveSeo({
      slug: 'gwas-study-design',
      title: 'GWAS Study Design and Power Analysis',
      shortTitle: 'GWAS Study Design',
      description: 'How case-control sampling, ascertainment bias, heritability, and effective sample size govern statistical power in GWAS.',
      hub: 'gwas',
      hubLabel: 'GWAS Workflows',
    });
    expect(dd.seoTitle.length).toBeLessThanOrEqual(SEO_LIMITS.maxTitle);
    expect(dd.description.length).toBeGreaterThanOrEqual(SEO_LIMITS.minDesc);
    expect(dd.description.length).toBeLessThanOrEqual(SEO_LIMITS.maxDesc);
    expect(dd.image).toBe('/og/deep-dives/gwas.jpg');
  });
});

describe('Sitemap indexing policy', () => {
  it('includes algorithms, papers, and deep_dives while excluding private utility routes', () => {
    expect(isSitemapPath('/algorithms/')).toBe(true);
    expect(isSitemapPath('/algorithms/wfa/')).toBe(true);
    expect(isSitemapPath('/papers/')).toBe(true);
    expect(isSitemapPath('/papers/alphagenome/')).toBe(true);
    expect(isSitemapPath('/deep_dives/')).toBe(true);
    expect(isSitemapPath('/deep_dives/gwas-study-design/')).toBe(true);
    expect(isSitemapPath('/reports/full-snv-scoring-technical-report/')).toBe(true);
    expect(isSitemapPath('/reports/unlisted-report/')).toBe(false);
    expect(isSitemapPath('/photos/')).toBe(false);
    expect(isSitemapPath('/logo-options/')).toBe(false);
    expect(isSitemapPath('/search/')).toBe(false);
  });
});
