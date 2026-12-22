/**
 * Which of this site's own pages cover the same ground as each paper summary.
 *
 * One list, read both ways: a paper page links to these, and each of them links back to the paper.
 * Matched by topic and checked by hand, since few pages mention these papers by name. Keyed by the
 * ids in papers.ts.
 */
export const PAPER_LINKS: Record<string, string[]> = {
  alphamissense: [
    '/deep_dives/data-variant-effect-scores/',
    '/deep_dives/data-protein-benchmarks/',
    '/deep_dives/data-mave-assays/',
  ],
  deepvariant: [
    '/publications/diploid-benchmark/',
    '/posts/hg002-diploid-benchmark/',
    '/deep_dives/ml-interview-cnn-vision/',
  ],
  gears: ['/publications/perturb-seq/', '/deep_dives/ml-interview-graph-time-series/'],
  'nucleotide-transformer': [
    '/publications/shorkie/',
    '/posts/shorkie/',
    '/deep_dives/ml-interview-llm-foundations/',
  ],
  'nucleotide-transformer-v3': [
    '/publications/shorkie/',
    '/deep_dives/statgen-deep-learning-synthesis/',
    '/deep_dives/ml-interview-llm-foundations/',
  ],
  traitgym: [
    '/deep_dives/data-variant-benchmarks/',
    '/deep_dives/statgen-deep-learning-synthesis/',
  ],
  zoonomia: [
    '/deep_dives/data-constraint-intolerance/',
    '/deep_dives/statgen-ldsc-sldsc/',
    '/deep_dives/data-reference-annotation/',
  ],
  'zoonomia-constraint': [
    '/deep_dives/data-reference-annotation/',
    '/deep_dives/statgen-detecting-selection/',
  ],
  gtex: ['/deep_dives/data-expression-qtl/', '/deep_dives/statgen-molecular-qtl-twas/'],
  encode: ['/deep_dives/data-regulatory-maps/', '/deep_dives/data-reference-annotation/'],
  borzoi: [
    '/publications/shorkie/',
    '/posts/shorkie/',
    '/deep_dives/statgen-deep-learning-synthesis/',
  ],
  'borzoi-prime': [
    '/deep_dives/sc-differential-expression/',
    '/deep_dives/statgen-deep-learning-synthesis/',
  ],
  decima: ['/deep_dives/sc-differential-expression/', '/deep_dives/sc-annotation/'],
  scooby: ['/deep_dives/sc-multiomic-spatial/', '/deep_dives/sc-embeddings/'],
  alphagenome: [
    '/publications/openspliceai/',
    '/posts/openspliceai/',
    '/deep_dives/data-variant-effect-scores/',
    '/deep_dives/statgen-deep-learning-synthesis/',
  ],
  gpnstar: [
    '/deep_dives/data-constraint-intolerance/',
    '/deep_dives/data-variant-effect-scores/',
  ],
  'borzoi-finemapped': [
    '/deep_dives/gwas-fine-mapping-practice/',
    '/deep_dives/statgen-bayesian-fine-mapping/',
  ],
  'borzoi-peft': [
    '/publications/shorkie/',
    '/deep_dives/ml-interview-llm-adaptation-rag-agents/',
  ],
};

const PAPER_PATH = /^\/papers\/([^/]+)\/$/;

/** The pages to list on `path`: a paper's own pages, or the papers that name this page. */
export function relatedPaths(path: string): string[] {
  const paper = path.match(PAPER_PATH)?.[1];
  if (paper) return PAPER_LINKS[paper] ?? [];
  return Object.keys(PAPER_LINKS)
    .filter((id) => PAPER_LINKS[id].includes(path))
    .map((id) => `/papers/${id}/`);
}
