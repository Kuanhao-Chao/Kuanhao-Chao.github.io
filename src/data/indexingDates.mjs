/** Dates of significant edits to the career pages, recorded in UTC. */
export const profileModifiedAt = '2026-11-30T15:50:22Z';

export const careerPageLastModified = new Map([
  ['/', profileModifiedAt],
  ['/cv/', '2026-12-01'],
  ['/news/', '2026-11-30'],
  ['/terminal/', '2026-11-30'],
]);

/** Substantive edits to pages outside the dated content collections. */
export const pageLastModified = new Map([
  ...careerPageLastModified,
  ['/publications/', '2026-12-02'],
  ['/research/', '2026-12-01'],
  ['/research/splice-sites/', '2026-12-02'],
  ['/research/gene-expression/', '2026-12-01'],
  ['/research/genome-annotation/', '2026-12-01'],
  ['/research/genome-assembly/', '2026-12-01'],
  ['/research/pangenome-indexing/', '2026-12-01'],
  ['/posts/', '2026-12-01'],
  ['/software/', '2026-12-02'],
  ['/teaching/', '2026-12-02'],
  ['/fun-lab/', '2026-12-02'],
]);
