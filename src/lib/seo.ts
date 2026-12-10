import { site } from '../data/site';
import { PAPERS } from '../data/papers';
import type { BreadcrumbItem } from './breadcrumbs';

export const SEO_LIMITS = {
  maxTitle: 70,
  minDesc: 95,
  maxDesc: 160,
} as const;

export interface PageSeoMeta {
  seoTitle: string;
  description: string;
  image?: string;
}

const DEFAULT_SUFFIX = site.name;

function normalizeSpaces(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/**
 * Trim prose cleanly to a maximum character budget without slicing mid-word.
 * Prefers ending at a full sentence or clause boundary when one sits close to the budget.
 */
export function trimToLength(raw: string, maxLen: number): string {
  const clean = normalizeSpaces(raw);
  if (clean.length <= maxLen) return clean;

  // Prefer a full sentence boundary within the top 30% of the budget.
  const floor = Math.max(60, Math.floor(maxLen * 0.68));
  const slice = clean.slice(0, maxLen + 1);
  const sentenceEnd = Math.max(
    slice.lastIndexOf('. '),
    slice.lastIndexOf('! '),
    slice.lastIndexOf('? ')
  );
  if (sentenceEnd >= floor) {
    return slice.slice(0, sentenceEnd + 1).trim();
  }

  // Next, try a semicolon, em-dash, or comma boundary near the limit.
  const clauseSlice = clean.slice(0, maxLen);
  const clauseEnd = Math.max(
    clauseSlice.lastIndexOf('; '),
    clauseSlice.lastIndexOf(' — '),
    clauseSlice.lastIndexOf(', ')
  );
  if (clauseEnd >= Math.floor(maxLen * 0.72)) {
    return `${clauseSlice.slice(0, clauseEnd).trim().replace(/[,;:\-—]+$/, '')}.`;
  }

  // Fallback: trim cleanly on a word boundary with an ellipsis.
  const wordLimit = maxLen - 1;
  const wordCut = clean.slice(0, wordLimit);
  const lastSpace = wordCut.lastIndexOf(' ');
  const base = (lastSpace > 40 ? wordCut.slice(0, lastSpace) : wordCut).replace(/[,;:\-—.\s]+$/, '');
  return `${base}…`;
}

/**
 * Format a Google SERP title (`<= 70` chars) while preserving the trailing brand suffix
 * so `Kuan-Hao Chao` is never pushed past Google's title truncation point.
 */
export function formatSerpTitle(
  core: string,
  suffix = DEFAULT_SUFFIX,
  maxLen = SEO_LIMITS.maxTitle
): string {
  const cleanCore = normalizeSpaces(core);
  if (!suffix) return cleanCore.length <= maxLen ? cleanCore : trimToLength(cleanCore, maxLen);

  const separator = ' · ';
  const candidate = `${cleanCore}${separator}${suffix}`;
  if (candidate.length <= maxLen) return candidate;

  const budget = maxLen - separator.length - suffix.length;
  if (budget <= 12) return `${cleanCore.slice(0, Math.max(8, budget)).trim()}${separator}${suffix}`;

  // Try dropping trailing subtitle after " — ", ": ", or " · " if the lead phrase is substantive.
  for (const sep of [' — ', ': ', ' · ']) {
    const idx = cleanCore.indexOf(sep);
    if (idx >= 18 && idx <= budget) {
      return `${cleanCore.slice(0, idx).trim()}${separator}${suffix}`;
    }
  }

  const cut = cleanCore.slice(0, budget);
  const lastSpace = cut.lastIndexOf(' ');
  const trimmed = (lastSpace >= 16 ? cut.slice(0, lastSpace) : cut).replace(/[,;:\-—.\s]+$/, '');
  return `${trimmed}${separator}${suffix}`;
}

/**
 * Format a Google SERP meta description in the 100–160 char window without mid-word truncation.
 * If `raw` is too short and `extra` is supplied, appends `extra` cleanly.
 */
export function formatSerpDescription(
  raw: string,
  extra?: string,
  maxLen = SEO_LIMITS.maxDesc
): string {
  let text = normalizeSpaces(raw);
  if (extra) {
    const cleanExtra = normalizeSpaces(extra);
    if (
      cleanExtra &&
      text.length < 115 &&
      !text.toLowerCase().includes(cleanExtra.toLowerCase())
    ) {
      const sep = /[.!?]$/.test(text) ? ' ' : '. ';
      const combined = `${text}${sep}${cleanExtra}`;
      if (combined.length <= maxLen) text = combined;
      else if (text.length < SEO_LIMITS.minDesc) text = trimToLength(combined, maxLen);
    }
  }
  return trimToLength(text, maxLen);
}

/** Curated SERP titles, meta descriptions, and OG images for the homepage and all hub routes. */
export const HUB_SEO: Record<string, PageSeoMeta> = {
  home: {
    seoTitle: 'Kuan-Hao Chao · ML Scientist at Calico | AI & Genomics',
    description: site.description,
    image: '/og.jpg',
  },
  cv: {
    seoTitle: 'Curriculum Vitae (CV) — ML Scientist at Calico · Kuan-Hao Chao',
    description:
      'Curriculum Vitae (CV) and résumé of Kuan-Hao Chao (KH Chao / 趙冠豪), Machine Learning Scientist at Calico Life Sciences LLC and Johns Hopkins CS Ph.D.',
    image: '/og/cv.jpg',
  },
  research: {
    seoTitle: 'Research — AI for Genomics & Splicing · Kuan-Hao Chao',
    description:
      'Research by Kuan-Hao Chao on sequence-to-function models, DNA language models, RNA splicing, genome annotation, complete assemblies, and pangenome graphs.',
    image: '/og/research.jpg',
  },
  publications: {
    seoTitle: 'Publications — Genomics & Deep Learning · Kuan-Hao Chao',
    description:
      'Peer-reviewed papers, preprints, and JHU CS Ph.D. dissertation by Kuan-Hao Chao in Cell, eLife, Nature Communications, Genome Research & Genome Biology.',
    image: '/og/publications.jpg',
  },
  software: {
    seoTitle: 'Open-Source Genomics Software & Tools · Kuan-Hao Chao',
    description:
      'Open-source bioinformatics and ML tools by Kuan-Hao Chao: Shorkie, OpenSpliceAI, LiftOn, gffbase, Splam, sangeranalyseR, and the Wheeler Graph Toolkit.',
    image: '/og/software.jpg',
  },
  posts: {
    seoTitle: 'Posts — Computational Genomics Writing · Kuan-Hao Chao',
    description:
      'Technical posts and research explainers by Kuan-Hao Chao covering Shorkie, OpenSpliceAI, LiftOn, Splam, T2T-HG002, Han1, WGT, and sangeranalyseR.',
    image: '/og/posts.jpg',
  },
  talks: {
    seoTitle: 'Talks & Posters — ISMB, RECOMB, CSHL · Kuan-Hao Chao',
    description:
      'Conference talks, invited seminars, and research posters by Kuan-Hao Chao at ISMB, RECOMB-Seq, ProbGen, Bioconductor, and Cold Spring Harbor Laboratory.',
    image: '/og/talks.jpg',
  },
  teaching: {
    seoTitle: 'Teaching, Mentorship & Peer Review · Kuan-Hao Chao',
    description:
      'Johns Hopkins teaching assistantships, student research mentorship, interactive algorithm visualizers, and journal peer review by Kuan-Hao Chao.',
    image: '/og/teaching.jpg',
  },
  news: {
    seoTitle: 'News & Research Updates · Kuan-Hao Chao',
    description:
      'Recent news and milestones from Kuan-Hao Chao: publications, open-source software releases, invited talks, awards, and work at Calico Life Sciences.',
    image: '/og/news.jpg',
  },
  projects: {
    seoTitle: 'Research Projects Map — Papers & Tools · Kuan-Hao Chao',
    description:
      'Connected map of computational genomics projects by Kuan-Hao Chao, linking peer-reviewed papers, open-source repositories, technical posts, and talks.',
    image: '/og/projects.jpg',
  },
  terminal: {
    seoTitle: 'Interactive UNIX Terminal & AI Shell · Kuan-Hao Chao',
    description:
      'Explore khchao.com from an interactive UNIX shell: browse Kuan-Hao Chao’s papers, software, research, labs, and talks, or query the built-in AI assistant.',
    image: '/og/terminal.jpg',
  },
  'fun-lab': {
    seoTitle: 'Fun Lab — 3D Chromatin & DNA Audio Apps · Kuan-Hao Chao',
    description:
      'Interactive browser playgrounds for genome biology by Kuan-Hao Chao: 3D human chromosome compaction, real-time DNA audio synthesis, and Cell Lab automata.',
    image: '/og/labs/fun-lab.jpg',
  },
  'shorkie-lab': {
    seoTitle: 'Shorkie Lab — In-Browser DNA LM & ISM · Kuan-Hao Chao',
    description:
      'Interactive interpretability for Shorkie and Shorkie_LM by Kuan-Hao Chao: run a fungal DNA language model, variant scoring, and yeast genome browser live.',
    image: '/og/labs/shorkie-lab.jpg',
  },
  'nn-lab': {
    seoTitle: 'NN Lab — Interactive CNN & Deep Learning · Kuan-Hao Chao',
    description:
      'Interactive neural network laboratory by Kuan-Hao Chao: visualize 2D/1D convolutions, biological motif scanning, receptive fields, FLOPs, and PyTorch code.',
    image: '/og/labs/nn-lab.jpg',
  },
  algorithms: {
    seoTitle: 'Bioinformatics Algorithms — Interactive Labs · Kuan-Hao Chao',
    description:
      'Interactive computational biology algorithm lessons by Kuan-Hao Chao: WFA, Minimap2, FM-index, De Bruijn graphs, string graphs, profile HMMs, ISM, and GWAS.',
    image: '/og/algorithms.jpg',
  },
  papers: {
    seoTitle: 'Genomics & AI Paper Summaries · Kuan-Hao Chao',
    description:
      'Mathematically rigorous paper summaries and architecture deconstructions by Kuan-Hao Chao: AlphaGenome, Borzoi, AlphaMissense, DeepVariant, GEARS & GTEx.',
    image: '/og/papers.jpg',
  },
  deep_dives: {
    seoTitle: 'Deep Dives — ML, GWAS & Genomics Guides · Kuan-Hao Chao',
    description:
      'First-principles study guides by Kuan-Hao Chao covering statistical genetics, GWAS workflows, genomic datasets, single-cell analysis, and ML/DL interviews.',
    image: '/og/deep-dives.jpg',
  },
};

/** Curated SERP metadata for standalone interactive lab routes. */
export const LAB_SEO: Record<string, PageSeoMeta> = {
  chromatin: {
    seoTitle: 'Chromatin 3D Compaction — DNA to Mitosis · Kuan-Hao Chao',
    description:
      'Interactive 3D WebGL model of human chromosome compaction by Kuan-Hao Chao, from B-form DNA and nucleosomes to loop domains and mitotic chromosomes.',
    image: '/og/labs/chromatin.jpg',
  },
  'sonic-genome': {
    seoTitle: 'Sonic Genome — Real-Time DNA Audio Synth · Kuan-Hao Chao',
    description:
      'Interactive browser DNA synthesizer by Kuan-Hao Chao mapping nucleotide sequences, codons, GC content, and regulatory motifs into real-time Web Audio.',
    image: '/og/labs/sonic-genome.jpg',
  },
  lab: {
    seoTitle: 'Cell Lab — Interactive Cellular Automata · Kuan-Hao Chao',
    description:
      'Interactive cellular automata biology playground by Kuan-Hao Chao simulating cell proliferation, homeostasis, chemotaxis, apoptosis, and fluorescence.',
    image: '/og/labs/cell-lab.jpg',
  },
  'shorkie-shorkie': {
    seoTitle: 'Shorkie Live Variant Playground (ONNX) · Kuan-Hao Chao',
    description:
      'Run the 14M-parameter Shorkie fungal sequence-to-function model in your browser: edit yeast DNA and inspect conv-stem activations and RNA-seq tracks.',
    image: '/og/labs/shorkie.jpg',
  },
  'shorkie-genome': {
    seoTitle: 'Yeast Genome Browser · Shorkie & Shorkie_LM · Kuan-Hao Chao',
    description:
      'Explore the yeast reference genome with Shorkie expression predictions, Shorkie_LM sequence constraint, phastCons conservation, and curated annotations.',
    image: '/og/labs/genome.jpg',
  },
  'shorkie-lm': {
    seoTitle: 'Shorkie_LM — Masked DNA Language Model · Kuan-Hao Chao',
    description:
      'In-browser interpretability of Shorkie_LM by Kuan-Hao Chao: inspect four-way base probabilities and sequence constraint across 16,384-bp yeast windows.',
    image: '/og/labs/shorkie-lm.jpg',
  },
  'shorkie-attention': {
    seoTitle: 'DNA Attention & Receptive Field Studio · Kuan-Hao Chao',
    description:
      'Interactive genomic deep-learning visualizer by Kuan-Hao Chao: trace receptive field growth, multi-head self-attention maps, and enhancer-to-TSS links.',
    image: '/og/labs/attention.jpg',
  },
  'nn-transformer': {
    seoTitle: 'Transformer Studio — Attention Visualizer · Kuan-Hao Chao',
    description:
      'Interactive Transformer architecture lab by Kuan-Hao Chao: explore scaled dot-product attention heatmaps, GQA heads, forward passes, and PyTorch code.',
    image: '/og/labs/transformer.jpg',
  },
  'nn-mamba': {
    seoTitle: 'Mamba Studio — State Space Model Lab · Kuan-Hao Chao',
    description:
      'Interactive Mamba & State Space Model (SSM) lab by Kuan-Hao Chao: inspect recurrent vs parallel prefix scans, Delta gating, ZOH discretization, and memory.',
    image: '/og/labs/mamba.jpg',
  },
};

/** Hand-crafted short SERP titles & venue/author-attributed descriptions for the 15 local publication pages. */
const PUBLICATION_SEO_MAP: Record<string, { seoTitle: string; description: string }> = {
  chess3: {
    seoTitle: 'CHESS 3 Human Gene Catalog (Genome Biol. 2023) · Kuan-Hao Chao',
    description:
      'CHESS 3 (Genome Biology, 2023), co-authored by Kuan-Hao Chao: combines RNA-seq, evolutionary evidence, and AlphaFold structures to refine human genes.',
  },
  'diploid-benchmark': {
    seoTitle: 'T2T-HG002 Diploid Human Genome Benchmark (Cell) · Kuan-Hao Chao',
    description:
      'A complete diploid human genome benchmark (Cell, 2026), co-authored by Kuan-Hao Chao: T2T-Q100 assembly and annotation of both HG002 parental haplotypes.',
  },
  dissertation: {
    seoTitle: 'Ph.D. Dissertation: Decoding Genomes (JHU 2025) · Kuan-Hao Chao',
    description:
      'Johns Hopkins CS Ph.D. dissertation by Kuan-Hao Chao (2025): genome assembly, Wheeler-graph indexing, LiftOn annotation, and deep learning for splicing.',
  },
  eastr: {
    seoTitle: 'EASTR: Spliced Alignment Filtering (Nat. Comm.) · Kuan-Hao Chao',
    description:
      'EASTR (Nature Communications, 2023), co-authored by Kuan-Hao Chao: identifies and removes systematic spliced RNA-seq alignment errors in multi-exon genes.',
  },
  han1: {
    seoTitle: 'Han1 Gapless Han Chinese Genome (G3 2023) · Kuan-Hao Chao',
    description:
      'Han1 (G3, 2023) by Kuan-Hao Chao et al.: the first gapless, reference-quality, fully annotated reference genome from a Southern Han Chinese individual.',
  },
  lifton: {
    seoTitle: 'LiftOn Genome Annotation (Genome Res. 2025) · Kuan-Hao Chao',
    description:
      'LiftOn (Genome Research, 2025) by Kuan-Hao Chao et al.: combines DNA and protein alignments to transfer accurate coding gene models across assemblies.',
  },
  openspliceai: {
    seoTitle: 'OpenSpliceAI: PyTorch SpliceAI (eLife 2025) · Kuan-Hao Chao',
    description:
      'OpenSpliceAI (eLife, 2025) by Kuan-Hao Chao et al.: modular PyTorch implementation of SpliceAI enabling fast retraining and variant scoring across species.',
  },
  'perturb-seq': {
    seoTitle: '100M-Cell Genome-Wide Perturb-seq (ACMG 2026) · Kuan-Hao Chao',
    description:
      'ACMG 2026 abstract P588 (Genetics in Medicine Open), co-authored by Kuan-Hao Chao: AI and drug discovery using 100 million cells of Perturb-seq data.',
  },
  rnaseqr: {
    seoTitle: 'RNASeqR: Two-Group RNA-Seq in R (IEEE TCBB) · Kuan-Hao Chao',
    description:
      'RNASeqR (IEEE/ACM TCBB, 2021) by Kuan-Hao Chao et al.: automated R workflow unifying alignment, quantification, differential expression, and RNA-seq plots.',
  },
  sangeranalyser: {
    seoTitle: 'sangeranalyseR: Sanger Sequencing in R (GBE) · Kuan-Hao Chao',
    description:
      'sangeranalyseR (Genome Biology and Evolution, 2021) by Kuan-Hao Chao et al.: interactive R/Bioconductor toolkit for Sanger chromatograms and contigs.',
  },
  'sars-cov2-neutrophil': {
    seoTitle: 'SARS-CoV-2 Neutrophil Degranulation (Sci. TM) · Kuan-Hao Chao',
    description:
      'Science Translational Medicine (2025), co-authored by Kuan-Hao Chao: profiles neutrophil degranulation and MDSC differentiation across COVID-19 severity.',
  },
  shorkie: {
    seoTitle: 'Shorkie Fungal DNA Language Model (eLife 2026) · Kuan-Hao Chao',
    description:
      'Shorkie (eLife, 2026) by Kuan-Hao Chao et al.: a fungal DNA language model predicting dynamic gene expression and regulatory variant effects in yeast.',
  },
  spiffed: {
    seoTitle: 'SPIFFED Protein Interactome Inference (BIB) · Kuan-Hao Chao',
    description:
      'SPIFFED (Briefings in Bioinformatics, 2023), co-first-authored by Kuan-Hao Chao: feature-extraction-free protein complex prediction from co-elution data.',
  },
  splam: {
    seoTitle: 'Splam Splice-Site Predictor (Genome Biol. 2024) · Kuan-Hao Chao',
    description:
      'Splam (Genome Biology, 2024) by Kuan-Hao Chao et al.: deep-learning splice-junction recognizer that cleans RNA-seq alignments and improves assembly.',
  },
  wgt: {
    seoTitle: 'WGT: Wheeler Graph Toolkit (iScience 2023) · Kuan-Hao Chao',
    description:
      'Wheeler Graph Toolkit (iScience, 2023) by Kuan-Hao Chao et al.: tools and algorithms for generating, recognizing, and visualizing indexable Wheeler graphs.',
  },
};

export function getPublicationSeo(
  slug: string,
  data: { title: string; venue: string; summary?: string },
  year: string
): PageSeoMeta {
  const curated = PUBLICATION_SEO_MAP[slug];
  if (curated) {
    return { ...curated, image: `/og/publications/${slug}.jpg` };
  }
  const shortCore = `${data.title} (${data.venue} ${year})`;
  const descBase =
    data.summary ?? `${data.title}, published in ${data.venue} (${year}) with ${site.name}.`;
  return {
    seoTitle: formatSerpTitle(shortCore),
    description: formatSerpDescription(descBase, `${data.venue} (${year}) — ${site.name}.`),
    image: `/og/publications/${slug}.jpg`,
  };
}

/** Curated SERP titles for the 8 live scholarly posts and public report (leaving h1 & citation_title verbatim). */
const POST_SEO_TITLES: Record<string, string> = {
  han1: 'Han1: Gapless Annotated Human Genome · Kuan-Hao Chao',
  'hg002-diploid-benchmark': 'T2T-HG002 Diploid Human Genome Annotation · Kuan-Hao Chao',
  lifton: 'LiftOn: DNA & Protein Genome Annotation · Kuan-Hao Chao',
  openspliceai: 'OpenSpliceAI: PyTorch Splice Prediction · Kuan-Hao Chao',
  sangeranalyser: 'sangeranalyseR: Sanger Workflows in R · Kuan-Hao Chao',
  shorkie: 'Shorkie: Fungal DNA LM for Yeast Regulation · Kuan-Hao Chao',
  splam: 'Splam: Cleaner Spliced RNA-Seq Alignments · Kuan-Hao Chao',
  wgt: 'WGT: Wheeler Graphs & Pangenome Indexing · Kuan-Hao Chao',
};

export function getPostSeo(slug: string, title: string, description: string): PageSeoMeta {
  return {
    seoTitle: POST_SEO_TITLES[slug] ?? formatSerpTitle(title),
    description: formatSerpDescription(description),
    image: `/og/posts/${slug}.jpg`,
  };
}

export function getReportSeo(slug: string, title: string, description: string): PageSeoMeta {
  const customTitles: Record<string, string> = {
    'full-snv-scoring-technical-report':
      'OpenSpliceAI vs SpliceAI Genome-Wide SNV Report · Kuan-Hao Chao',
  };
  return {
    seoTitle: customTitles[slug] ?? formatSerpTitle(title),
    description: formatSerpDescription(description),
  };
}

/** Third-person, entity-attributed SERP descriptions for the 5 research area pages (visible cards keep frontmatter summary). */
const RESEARCH_SEO_MAP: Record<string, { seoTitle: string; description: string }> = {
  'gene-expression': {
    seoTitle: 'Gene Regulation & DNA Language Models · Kuan-Hao Chao',
    description:
      'Research by Kuan-Hao Chao on sequence-to-function models and the Shorkie fungal DNA language model for predicting gene expression and variant effects.',
  },
  'splice-sites': {
    seoTitle: 'RNA Splicing Deep Learning (Splam & OpenSpliceAI) · Kuan-Hao Chao',
    description:
      'Research by Kuan-Hao Chao on RNA splicing models, including Splam, OpenSpliceAI, and SpliceAI2, for cleaning alignments and scoring splicing variants.',
  },
  'genome-annotation': {
    seoTitle: 'Genome Annotation & LiftOn Research · Kuan-Hao Chao',
    description:
      'Research by Kuan-Hao Chao on LiftOn, combining DNA and protein alignments to transfer accurate coding gene annotations across assemblies and species.',
  },
  'genome-assembly': {
    seoTitle: 'Complete Reference Genomes (Han1 & T2T-HG002) · Kuan-Hao Chao',
    description:
      'Research by Kuan-Hao Chao on gapless human genome assembly and annotation, including Han1 and the T2T Consortium diploid HG002 benchmark.',
  },
  'pangenome-indexing': {
    seoTitle: 'Pangenome Indexing & Wheeler Graphs (WGT) · Kuan-Hao Chao',
    description:
      'Research by Kuan-Hao Chao on pangenome sequence graphs and the Wheeler Graph Toolkit (WGT) for testing BWT-style indexability and graph algorithms.',
  },
};

export function getResearchSeo(slug: string, title: string, summary: string): PageSeoMeta {
  const curated = RESEARCH_SEO_MAP[slug];
  if (curated) {
    return { ...curated, image: `/og/research/${slug}.jpg` };
  }
  return {
    seoTitle: formatSerpTitle(title),
    description: formatSerpDescription(summary, `Research by ${site.name}.`),
    image: `/og/research/${slug}.jpg`,
  };
}

/** Curated SERP titles for the 11 interactive algorithm lessons. */
const ALGORITHM_SEO_TITLES: Record<string, string> = {
  debruijn: 'De Bruijn Graphs — Interactive Genome Assembly · Kuan-Hao Chao',
  duel: 'Affine DP vs WFA — Alignment Comparison Lab · Kuan-Hao Chao',
  'fm-index': 'FM-Index & BWT Backward Search Visualizer · Kuan-Hao Chao',
  ghmm: 'Semi-Markov GHMM Gene Finding Visualizer · Kuan-Hao Chao',
  gwas: 'GWAS Association, PCA & LD Interactive Lab · Kuan-Hao Chao',
  ism: 'In Silico Mutagenesis (ISM) Sequence Lab · Kuan-Hao Chao',
  minimap2: 'Minimap2 Minimizers & Chaining Visualizer · Kuan-Hao Chao',
  pairwise: 'Pairwise Sequence Alignment DP Visualizer · Kuan-Hao Chao',
  phmm: 'Profile HMMs: Viterbi & Forward–Backward · Kuan-Hao Chao',
  'string-graph': 'String Graphs & Unitig Assembly Visualizer · Kuan-Hao Chao',
  wfa: 'Wavefront Alignment (WFA) Interactive Lab · Kuan-Hao Chao',
};

export function getAlgorithmSeo(id: string, title: string, lead: string): PageSeoMeta {
  return {
    seoTitle: ALGORITHM_SEO_TITLES[id] ?? formatSerpTitle(title),
    description: formatSerpDescription(lead, `Interactive bioinformatics lesson by ${site.name}.`),
    image: '/og/algorithms.jpg',
  };
}

/** Curated SERP titles for the 18 literature paper summaries, explicitly framed as technical summaries by Kuan-Hao Chao. */
const PAPER_SEO_TITLES: Record<string, string> = {
  alphagenome: 'AlphaGenome Paper Summary (Nature 2026) · Kuan-Hao Chao',
  alphamissense: 'AlphaMissense Paper Summary (Science 2023) · Kuan-Hao Chao',
  borzoi: 'Borzoi Paper Summary (Nature Genetics 2025) · Kuan-Hao Chao',
  'borzoi-finemapped': 'Borzoi Fine-Mapping (Sniff) Summary · Kuan-Hao Chao',
  'borzoi-peft': 'Borzoi PEFT (Locon4) Paper Summary · Kuan-Hao Chao',
  'borzoi-prime': 'Borzoi Prime Paper Summary (Calico) · Kuan-Hao Chao',
  decima: 'Decima Paper Summary (Genentech) · Kuan-Hao Chao',
  deepvariant: 'DeepVariant Paper Summary (Nat. Biotech.) · Kuan-Hao Chao',
  encode: 'ENCODE 4 Paper Summary & Guide · Kuan-Hao Chao',
  gears: 'GEARS Perturbation Paper Summary (NBT 2024) · Kuan-Hao Chao',
  gpnstar: 'GPN-Star DNA Language Model Summary · Kuan-Hao Chao',
  gtex: 'GTEx v8 Flagship Paper Summary (Science) · Kuan-Hao Chao',
  'nucleotide-transformer': 'Nucleotide Transformer Summary (Nat. Meth.) · Kuan-Hao Chao',
  'nucleotide-transformer-v3': 'Nucleotide Transformer v3 Paper Summary · Kuan-Hao Chao',
  scooby: 'scooby Single-Cell Sequence Model Summary · Kuan-Hao Chao',
  traitgym: 'TraitGym Benchmark Paper Summary · Kuan-Hao Chao',
  zoonomia: 'Zoonomia Constraint & Disease Summary · Kuan-Hao Chao',
  'zoonomia-constraint': 'Zoonomia Mammalian Constraint Summary · Kuan-Hao Chao',
};

export interface PaperPageSeo extends PageSeoMeta {
  breadcrumbs: BreadcrumbItem[];
  extraLd: Record<string, unknown>;
}

/**
 * Derive SERP metadata, breadcrumbs, and non-Scholar TechArticle + LearningResource JSON-LD
 * for `/papers/<slug>/` literature deconstructions from the single `PAPERS` registry.
 */
export function getPaperPageSeo(slug: string): PaperPageSeo {
  const paper = PAPERS.find((p) => p.id === slug);
  if (!paper) {
    throw new Error(`Unknown paper summary slug: ${slug}`);
  }
  const canonical = new URL(paper.href, site.url).href;
  const label = paper.shortTitle ?? paper.title;
  const seoTitle = PAPER_SEO_TITLES[slug] ?? formatSerpTitle(`${label} Summary`);
  const description = formatSerpDescription(
    `Technical paper summary by ${site.name} of ${label} (${paper.venue} ${paper.year}): ${paper.summary}`
  );
  const breadcrumbs: BreadcrumbItem[] = [
    { name: 'Papers', path: '/papers/' },
    { name: label, path: paper.href },
  ];
  const extraLd: Record<string, unknown> = {
    '@type': ['TechArticle', 'LearningResource'],
    '@id': `${canonical}#summary`,
    headline: `${label} — Technical Paper Summary`,
    name: `${label} — Technical Paper Summary`,
    description,
    author: { '@id': `${site.url}/#person` },
    publisher: { '@id': `${site.url}/#person` },
    learningResourceType: 'Paper Summary',
    about: {
      '@type': 'CreativeWork',
      name: paper.title,
      author: paper.authors.map((name) => ({ '@type': 'Person', name })),
      datePublished: String(paper.year),
      sameAs: paper.doiUrl,
      url: paper.doiUrl,
    },
    inLanguage: 'en',
    url: canonical,
    mainEntityOfPage: canonical,
  };

  return {
    seoTitle,
    description,
    image: '/og/papers.jpg',
    breadcrumbs,
    extraLd,
  };
}

/** Format tight SERP title & description for `/deep_dives/<slug>/` lessons without mutating visible card summaries. */
export function getDeepDiveSeo(params: {
  slug: string;
  title: string;
  shortTitle?: string;
  description: string;
  hub: string;
  hubLabel: string;
}): PageSeoMeta {
  const core = params.shortTitle?.trim() || params.title;
  return {
    seoTitle: formatSerpTitle(core),
    description: formatSerpDescription(
      params.description,
      `${params.hubLabel} guide by ${site.name}.`
    ),
    image: `/og/deep-dives/${params.hub}.jpg`,
  };
}
