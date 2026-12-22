/**
 * What the /deep_dives/ index cannot read from the lessons themselves: the order of the tracks, and
 * what is planned. A lesson needs nothing here; its `hub`, `moduleId` and `order` place it.
 */

/** Hub ids, in the order the index shows their tracks. */
export const DEEP_DIVE_TRACKS = [
  'statistical-genetics',
  'gwas',
  'genomic-data',
  'ml-dl-interview',
  'single-cell',
] as const;

/** Outlined but not written. The ids keep old links to their cards working. */
export const PLANNED_DEEP_DIVES = [
  { id: 'dna-foundation-models', title: 'DNA language models' },
  { id: 'splice-neural-mechanisms', title: 'the neural splicing code' },
  { id: 'wheeler-pangenome-graphs', title: 'pangenome graphs' },
];
