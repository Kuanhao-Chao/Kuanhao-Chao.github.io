// Deterministic local generator for 1200x630 branded Open Graph preview cards.
// Run on macOS/Linux (uses sharp + librsvg, already present via astro:assets):
//   node scripts/gen-og-cards.mjs
//
// Writes into public/og/**/*.jpg (committed; CI does not run this script).

import sharp from 'sharp';
import { mkdirSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCollectionFrontmatter } from './lib/content-frontmatter.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const PUBLIC_OG = join(ROOT, 'public', 'og');
const PORTRAIT = join(ROOT, 'src/assets/profile/portrait.jpg');
const LOGO_DIR = join(ROOT, 'src/assets/logos/software');

const W = 1200;
const H = 630;
const C = {
  bg: '#fafaf8',
  surface: '#f2f5f2',
  ink: '#141414',
  accent: '#1a753f',
  accentSoft: '#e4f0e8',
  muted: '#525856',
  rule: '#d8e0db',
};
const FONT = "'Helvetica Neue', Helvetica, Arial, sans-serif";

function escapeXml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

const cutShort = [];

/** Break text into lines, ending with "…" only when it needs more than `maxLines`. */
function wrapLines(text, maxChars, maxLines = Infinity) {
  const lines = [''];
  for (const word of String(text).trim().split(/\s+/)) {
    const line = `${lines.at(-1)} ${word}`.trim();
    if (line.length <= maxChars || !lines.at(-1)) lines[lines.length - 1] = line;
    else lines.push(word);
  }
  if (lines.length <= maxLines) return lines;
  cutShort.push(text);
  let last = lines[maxLines - 1];
  if (last.length >= maxChars) last = last.slice(0, last.lastIndexOf(' '));
  return [...lines.slice(0, maxLines - 1), `${last.replace(/[,;:\-—.\s]+$/, '')}…`];
}

// Pre-render compact circular author avatar for the footer badge.
const AVATAR_SIZE = 54;
const avatarMask = Buffer.from(
  `<svg width="${AVATAR_SIZE}" height="${AVATAR_SIZE}"><circle cx="${AVATAR_SIZE / 2}" cy="${AVATAR_SIZE / 2}" r="${AVATAR_SIZE / 2}" fill="#fff"/></svg>`
);
const avatarBuf = await sharp(PORTRAIT)
  .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: 'cover', position: 'attention' })
  .composite([{ input: avatarMask, blend: 'dest-in' }])
  .png()
  .toBuffer();

async function renderCard({ outPath, eyebrow, title, subtitle, badge, logo }) {
  const fullPath = join(PUBLIC_OG, outPath);
  mkdirSync(dirname(fullPath), { recursive: true });

  const hasLogo = Buffer.isBuffer(logo) || existsSync(logo ?? '');
  let titleLines = wrapLines(title, hasLogo ? 24 : 31);
  let titleSize = titleLines.length >= 3 ? 46 : titleLines.length === 2 ? 54 : 60;
  if (titleLines.length > 3) {
    titleLines = wrapLines(title, hasLogo ? 34 : 40, 4);
    titleSize = 36;
  }
  const titleLineHeight = Math.round(titleSize * 1.18);
  const titleStartY = 212;

  const subStartY = titleStartY + titleLines.length * titleLineHeight + 24;
  // As many lines as fit above the footer band.
  const subLines = wrapLines(subtitle, hasLogo ? 58 : 62, Math.floor((470 - subStartY) / 32) + 1);

  const composites = [];

  if (hasLogo) {
    const logoResized = await sharp(logo)
      .resize(260, 180, { fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer();
    const meta = await sharp(logoResized).metadata();
    const lw = meta.width ?? 220;
    const lh = meta.height ?? 140;
    const boxX = 835;
    const boxY = 165;
    const boxW = 290;
    const boxH = 220;
    composites.push({
      input: logoResized,
      left: Math.round(boxX + (boxW - lw) / 2),
      top: Math.round(boxY + (boxH - lh) / 2),
    });
  }

  // Subtle decorative nucleotide/signal ticks along the right margin when no logo is present.
  const motifSvg = hasLogo
    ? `<rect x="835" y="165" width="290" height="220" rx="18" fill="#ffffff" stroke="${C.rule}" stroke-width="2"/>`
    : `<g opacity="0.22" stroke="${C.accent}" stroke-width="2" fill="none">
        <path d="M 960 72 C 1020 140, 1110 140, 1150 220 S 1020 320, 1080 410" />
        <path d="M 1015 72 C 1075 140, 1165 140, 1185 220 S 1075 320, 1135 410" stroke-dasharray="6 6"/>
        <circle cx="1032" cy="148" r="6" fill="${C.accent}"/>
        <circle cx="1126" cy="212" r="5" fill="${C.accent}"/>
        <circle cx="1055" cy="312" r="6" fill="${C.accent}"/>
        <circle cx="1102" cy="382" r="5" fill="${C.accent}"/>
      </g>`;

  const badgeSvg = badge
    ? `<rect x="82" y="84" width="${Math.max(150, badge.length * 13 + 38)}" height="38" rx="19" fill="${C.accentSoft}"/>
       <text x="102" y="109" font-size="18" font-weight="700" letter-spacing="1.8" fill="${C.accent}">${escapeXml(badge.toUpperCase())}</text>`
    : `<text x="82" y="112" font-size="21" font-weight="700" letter-spacing="3.2" fill="${C.accent}">${escapeXml(eyebrow.toUpperCase())}</text>`;

  const svg = Buffer.from(`
<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
  <rect x="0" y="0" width="${W}" height="${H}" fill="${C.bg}"/>
  <rect x="0" y="0" width="16" height="${H}" fill="${C.accent}"/>
  <rect x="16" y="492" width="${W - 16}" height="${H - 492}" fill="${C.surface}"/>
  <line x1="16" y1="492" x2="${W}" y2="492" stroke="${C.rule}" stroke-width="1.5"/>
  ${motifSvg}
  <g font-family="${FONT}">
    ${badgeSvg}
    ${
      badge && eyebrow
        ? `<text x="82" y="152" font-size="20" font-weight="600" letter-spacing="2.2" fill="${C.muted}">${escapeXml(eyebrow.toUpperCase())}</text>`
        : ''
    }
    ${titleLines
      .map(
        (line, i) =>
          `<text x="82" y="${titleStartY + i * titleLineHeight}" font-size="${titleSize}" font-weight="700" fill="${C.ink}">${escapeXml(line)}</text>`
      )
      .join('\n    ')}
    ${subLines
      .map(
        (line, i) =>
          `<text x="82" y="${subStartY + i * 32}" font-size="23" font-weight="400" fill="${C.muted}">${escapeXml(line)}</text>`
      )
      .join('\n    ')}
    <text x="154" y="556" font-size="26" font-weight="700" fill="${C.ink}">Kuan-Hao Chao</text>
    <text x="154" y="586" font-size="19" font-weight="500" fill="${C.muted}">Machine Learning Scientist · Calico Life Sciences LLC</text>
    <text x="1126" y="572" text-anchor="end" font-size="24" font-weight="700" fill="${C.accent}">khchao.com</text>
  </g>
</svg>`);

  await sharp(svg)
    .composite([
      ...composites,
      { input: avatarBuf, left: 82, top: 534 },
    ])
    .jpeg({ quality: 84, mozjpeg: true })
    .toFile(fullPath);
}

/** Mix two #rrggbb colors the way CSS `color-mix(in srgb, a share%, b)` does. */
const mix = (a, share, b) =>
  `#${[1, 3, 5]
    .map((i) => Math.round((parseInt(a.slice(i, i + 2), 16) * share + parseInt(b.slice(i, i + 2), 16) * (100 - share)) / 100))
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('')}`;

/** A game's logo as a standalone SVG, from the component its page draws (light theme colors). */
function gameLogo(name) {
  const read = (file) => readFileSync(join(ROOT, 'src/components/games', `${file}.astro`), 'utf8');
  const logo = read(`${name}Logo`);
  const accent = logo.match(/accent="(#[0-9a-f]{6})"/i)[1];
  const frame = read('GameIconFrame').match(/<title>[\s\S]*<\/svg>/)[0].replace('<title>{label}</title>', '');
  // The mixes are GameIconFrame's own.
  const colors = {
    accent,
    deep: mix(accent, 58, '#17252c'),
    mid: mix(accent, 72, '#ffffff'),
    light: mix(accent, 20, '#ffffff'),
    plate: mix(accent, 12, '#ffffff'),
    border: mix(accent, 24, '#e5e4df'),
  };
  const drawing = logo.match(/<GameIconFrame[^>]*>([\s\S]*)<\/GameIconFrame>/)[1];
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="180" height="180">${frame.replace('<slot />', drawing)}`.replace(
      /var\(--gi-(\w+)\)/g,
      (_, key) => colors[key]
    )
  );
}

const cards = [
  // Section hubs
  {
    outPath: 'cv.jpg',
    eyebrow: 'Curriculum Vitae',
    title: 'Kuan-Hao Chao — Academic CV & Résumé',
    subtitle: 'Machine Learning Scientist at Calico Life Sciences (Alphabet) · Ph.D. in CS, Johns Hopkins University.',
    badge: 'Profile & CV',
  },
  {
    outPath: 'research.jpg',
    eyebrow: 'Research Program',
    title: 'AI for Genomics, Splicing & Genome Annotation',
    subtitle: 'Sequence-to-function models, DNA language models, reference assemblies, and pangenome indexing.',
    badge: 'Research',
  },
  {
    outPath: 'publications.jpg',
    eyebrow: 'Peer-Reviewed Papers & Preprints',
    title: 'Publications in Computational Genomics & ML',
    subtitle: 'Cell, eLife, Nature Communications, Genome Research, Genome Biology, Science Translational Medicine & more.',
    badge: 'Publications',
  },
  {
    outPath: 'software.jpg',
    eyebrow: 'Open-Source Tools',
    title: 'Genomics Software & Deep Learning Packages',
    subtitle: 'Shorkie, OpenSpliceAI, LiftOn, gffbase, Splam, sangeranalyseR, and the Wheeler Graph Toolkit.',
    badge: 'Open Source',
  },
  {
    outPath: 'posts.jpg',
    eyebrow: 'Technical Writing',
    title: 'Research Explainers & Algorithm Notes',
    subtitle: 'In-depth walkthroughs of genomic models, annotation pipelines, and sequence indexing methods.',
    badge: 'Posts',
  },
  {
    outPath: 'talks.jpg',
    eyebrow: 'Speaking & Presentations',
    title: 'Conference Talks, Invited Lectures & Posters',
    subtitle: 'ISMB, RECOMB-Seq, ProbGen, Bioconductor, and Cold Spring Harbor Laboratory.',
    badge: 'Talks',
  },
  {
    outPath: 'teaching.jpg',
    eyebrow: 'Education & Service',
    title: 'Teaching, Mentorship & Peer Review',
    subtitle: 'Johns Hopkins courses, student mentorship, interactive algorithm visualizers, and journal reviewing.',
    badge: 'Teaching',
  },
  {
    outPath: 'news.jpg',
    eyebrow: 'Milestones & Releases',
    title: 'News & Research Updates',
    subtitle: 'Latest publications, open-source releases, conference talks, awards, and career updates.',
    badge: 'Updates',
  },
  {
    outPath: 'projects.jpg',
    eyebrow: 'Connected Portfolio',
    title: 'Computational Genomics Project Map',
    subtitle: 'Every research project connecting peer-reviewed papers, code repositories, docs, posts, and talks.',
    badge: 'Projects',
  },
  {
    outPath: 'terminal.jpg',
    eyebrow: 'Interactive Shell',
    title: 'UNIX Terminal & AI Research Assistant',
    subtitle: 'Browse papers, software, labs, and talks from a browser shell or ask the built-in AI assistant.',
    badge: '$ khc@genome',
  },
  {
    outPath: 'algorithms.jpg',
    eyebrow: 'Interactive Lessons',
    title: 'Bioinformatics & Genomics Algorithm Labs',
    subtitle: 'Step-by-step interactive traces for WFA, Minimap2, FM-index, De Bruijn graphs, HMMs, ISM, and GWAS.',
    badge: 'Algorithms',
  },
  {
    outPath: 'papers.jpg',
    eyebrow: 'Literature Deconstructions',
    title: 'Computational Genomics & AI Paper Summaries',
    subtitle: 'Mathematical breakdowns of AlphaGenome, Borzoi, AlphaMissense, DeepVariant, GEARS, GTEx, and Zoonomia.',
    badge: 'Paper Summaries',
  },
  {
    outPath: 'deep-dives.jpg',
    eyebrow: 'Technical Curricula',
    title: 'Deep Dives in Statistical Genetics, GWAS & ML',
    subtitle: 'First-principles derivations, genomic dataset guides, single-cell workflows, and ML interview prep.',
    badge: 'Deep Dives',
  },

  // Interactive labs
  {
    outPath: 'labs/shorkie-lab.jpg',
    eyebrow: 'In-Browser DNA Language Model',
    title: 'Shorkie Lab — Expression & Constraint',
    subtitle: 'Run Shorkie and Shorkie_LM directly in WebAssembly ONNX to interpret yeast regulatory code.',
    badge: 'Shorkie Lab',
    logo: join(LOGO_DIR, 'shorkie.png'),
  },
  {
    outPath: 'labs/shorkie.jpg',
    eyebrow: 'Live Variant Playground',
    title: 'Shorkie: Edit DNA & Inspect Layer Activations',
    subtitle: '14M-parameter fungal sequence-to-function model running live in the browser with RNA-seq tracks.',
    badge: 'ONNX Web',
    logo: join(LOGO_DIR, 'shorkie.png'),
  },
  {
    outPath: 'labs/genome.jpg',
    eyebrow: 'Interactive Reference Browser',
    title: 'Yeast Genome Browser under Shorkie & Shorkie_LM',
    subtitle: 'Compare predicted expression, masked LM sequence constraint, phastCons conservation, and genes.',
    badge: 'Genome Browser',
    logo: join(LOGO_DIR, 'shorkie.png'),
  },
  {
    outPath: 'labs/shorkie-lm.jpg',
    eyebrow: 'Masked DNA Language Model',
    title: 'Shorkie_LM: Base-Pair Sequence Constraint',
    subtitle: 'Inspect four-way nucleotide probability distributions across 16,384-bp yeast regulatory windows.',
    badge: 'Shorkie_LM',
    logo: join(LOGO_DIR, 'shorkie.png'),
  },
  {
    outPath: 'labs/attention.jpg',
    eyebrow: 'Interpretability Studio',
    title: 'DNA Attention & Receptive Field Studio',
    subtitle: 'Multi-head self-attention heatmaps, enhancer-to-TSS dependency tracing, and receptive field ladders.',
    badge: 'Shorkie Lab',
    logo: join(LOGO_DIR, 'shorkie.png'),
  },
  {
    outPath: 'labs/nn-lab.jpg',
    eyebrow: 'Deep Learning Lab',
    title: 'NN Lab: Interactive 2D & 1D Convolution Studio',
    subtitle: 'Real-time spatial convolutions, biological sequence motif scanning, FLOPs analysis, and PyTorch export.',
    badge: 'NN Lab',
  },
  {
    outPath: 'labs/transformer.jpg',
    eyebrow: 'Attention Architecture Studio',
    title: 'Transformer Studio: Dot-Product & GQA Lab',
    subtitle: 'Interactive scaled dot-product attention heatmaps, Grouped-Query Attention, and forward-pass tracing.',
    badge: 'NN Lab',
  },
  {
    outPath: 'labs/mamba.jpg',
    eyebrow: 'State Space Models',
    title: 'Mamba Studio: Selective SSM & Prefix Scans',
    subtitle: 'Explore recurrent vs parallel associative scans, dynamic Delta gating, and ZOH discretization.',
    badge: 'NN Lab',
  },
  {
    outPath: 'labs/fun-lab.jpg',
    eyebrow: 'Biophysics & Soundscapes',
    title: 'Lab for Fun: Interactive Genome Playgrounds',
    subtitle: '3D WebGL human chromosome compaction, real-time DNA audio synthesis, and Cell Lab microcosms.',
    badge: 'Fun Lab',
  },
  {
    outPath: 'labs/chromatin.jpg',
    eyebrow: '3D WebGL Biophysics',
    title: 'Chromatin Compaction: DNA to Metaphase',
    subtitle: 'Scrub through 8,500-fold human chromosome packaging from B-form DNA and nucleosomes to mitosis.',
    badge: 'Fun Lab',
  },
  {
    outPath: 'labs/sonic-genome.jpg',
    eyebrow: 'Web Audio Genomics',
    title: 'Sonic Genome: Real-Time DNA Synthesizer',
    subtitle: 'Transform nucleotide sequences, codons, GC content, and regulatory motifs into polyphonic audio.',
    badge: 'Fun Lab',
  },
  {
    outPath: 'labs/cell-lab.jpg',
    eyebrow: 'Cellular Automata',
    title: 'Cell Lab: Interactive Cellular Microcosm',
    subtitle: 'Simulate cell proliferation, homeostasis, chemotaxis, apoptosis, and fluorescent microscopy live.',
    badge: 'Fun Lab',
  },

  // Deep-dive tracks
  {
    outPath: 'deep-dives/statistical-genetics.jpg',
    eyebrow: 'Deep Dive Track',
    title: 'Statistical Genetics: First-Principles Theory',
    subtitle: 'Hardy-Weinberg equilibrium, linkage disequilibrium, mixed models, fine-mapping, and heritability.',
    badge: 'Statistical Genetics',
  },
  {
    outPath: 'deep-dives/gwas.jpg',
    eyebrow: 'Deep Dive Track',
    title: 'GWAS Workflows: QC, Imputation & PRS Practice',
    subtitle: 'End-to-end genome-wide association studies: study design, PCA, REGENIE/SAIGE, fine-mapping, and PRS.',
    badge: 'GWAS Workflow',
  },
  {
    outPath: 'deep-dives/genomic-data.jpg',
    eyebrow: 'Deep Dive Track',
    title: 'Genomic Data Resources & Variant Benchmarks',
    subtitle: 'Reference assemblies, gnomAD, ClinVar, GTEx, ENCODE, MAVE assays, ProteinGym, and constraint metrics.',
    badge: 'Genomic Data',
  },
  {
    outPath: 'deep-dives/ml-dl-interview.jpg',
    eyebrow: 'Deep Dive Track',
    title: 'ML & Deep Learning Technical Interview Guide',
    subtitle: 'Structured theory, derivations, system design, and curated practice questions across modern AI.',
    badge: 'ML / DL Guide',
  },
  {
    outPath: 'deep-dives/single-cell.jpg',
    eyebrow: 'Deep Dive Track',
    title: 'Single-Cell Genomics & Perturbation Analysis',
    subtitle: 'QC, normalization, batch integration, trajectory inference, differential expression, and Perturb-seq.',
    badge: 'Single-Cell',
  },
];

// Games
const game = (slug, logo, eyebrow, title, subtitle, badge = 'Games') =>
  cards.push({
    outPath: `games/${slug}.jpg`,
    eyebrow,
    title,
    subtitle,
    badge,
    logo: logo.endsWith('.png') ? join(ROOT, 'public/apps', logo) : gameLogo(logo),
  });
game('2048', 'Game2048', 'Number puzzle', '2048', 'Slide matching tiles together and build toward 2048, on three board sizes with full undo.');
game('tetris', 'Tetris', 'Falling blocks', 'Tetris', 'A 100-line marathon, a race to 40 lines, two minutes for points, and twelve small puzzles.');
game('minesweeper', 'Minesweeper', 'Logic puzzle', 'Minesweeper', 'Clear the minefield from number clues. The first click is always safe.');
game('chinese-chess', 'ChineseChess', 'Board game', 'Chinese Chess (Xiangqi)', 'Play a friend or the computer, with every move checked and written down.');
game('snake', 'Snake', 'Arcade', 'Snake', 'Eat DNA bases, grow longer, and keep off your own tail. Six gardens, each with a new idea.');
game('dino-run', 'DinoRun', 'Runner', 'Dino Run', 'Run along a gene from promoter to poly-A tail: jump the blocks, duck the arches, leap the gaps.');
game('genome-jumper', 'GenomeJumper', 'Endless jumper', 'Genome Jumper', 'Climb a gene as a small RNA polymerase, through four chapters that each change the rules.');
game('jetpack-joyride', 'JetpackJoyride', 'Arcade', 'Jetpack Joyride', 'Hold to rise, let go to fall. Six flights through a cell, from the membrane to the nucleus.');
game('100-floor-descent', 'FloorDescent', 'Platform game', '100-Floor Descent', 'Drop from platform to platform down a cave, in English or Traditional Chinese.');
game('crispr-commander', 'CrisprCommander', 'Molecular arcade', 'CRISPR Commander', 'Read the letters at the ends of each strand, pick Cas9 or Cas12a, and cut the phage DNA.');
game('phage-defense', 'PhageDefense', 'Tower defense', 'Phage Defense', 'Each phage is made differently. Read the next wave, then build what can stop it.');
game('proofreader', 'Proofreader', '3D shooter', 'Proofreader', 'Six buildings, each with its own trick: bridges, launch pads, a sweeping beam and a guardian.');
game('proofreader-classic', 'ProofreaderClassic', 'Pixel-art shooter', 'Proofreader Classic', 'Six small buildings, and an answer for each kind of copying error.');
game('bay-route', 'BayRoute', 'Pathfinding lab', 'BayRoute', 'Compare Dijkstra, A*, BFS and other route-finding algorithms on worked examples and city roads.', 'Learning tool');
const lantern = 'little-light-below/icon.png';
game('little-light-below-support', lantern, 'Help and support', 'Little Light Below', 'Controls, saved games and contact details for the cave adventure 光落深境.');
game('little-light-below-privacy', lantern, 'Privacy policy', 'Little Light Below', 'The cave adventure 光落深境 works offline, with no accounts and no tracking.');

// Live posts
const postLogoMap = {
  lifton: 'lifton.png',
  openspliceai: 'openspliceai.png',
  shorkie: 'shorkie.png',
  splam: 'splam.png',
  wgt: 'wgt.png',
};
for (const { slug, data } of readCollectionFrontmatter('posts').filter(({ data }) => !data.draft)) {
  const logoFile = postLogoMap[slug];
  cards.push({
    outPath: `posts/${slug}.jpg`,
    eyebrow: data.category === 'opinion' ? 'Opinion Essay' : 'Research Post',
    title: data.title,
    subtitle: data.description,
    badge: 'Blog Post',
    logo: logoFile ? join(LOGO_DIR, logoFile) : undefined,
  });
}

// Research areas
for (const { slug, data } of readCollectionFrontmatter('research')) {
  cards.push({
    outPath: `research/${slug}.jpg`,
    eyebrow: data.area || 'Research Area',
    title: data.title,
    subtitle: data.summary,
    badge: 'Research',
  });
}

// Local publication records
for (const { slug, data } of readCollectionFrontmatter('publications').filter(({ data }) => !data.externalUrl)) {
  const shortSlug = slug.replace(/^\d{4}-\d{2}-/, '');
  const year = String(data.date ?? '').slice(0, 4);
  const badge = [data.venue, year].filter(Boolean).join(' · ');
  cards.push({
    outPath: `publications/${shortSlug}.jpg`,
    eyebrow: 'Publication Record',
    title: data.title,
    subtitle: data.summary ?? `${data.venue} (${year}) — Kuan-Hao Chao.`,
    badge,
  });
}

for (const card of cards) {
  await renderCard(card);
}

if (cutShort.length) console.log(`Cut short:\n  ${cutShort.join('\n  ')}`);
console.log(`Generated ${cards.length} 1200x630 OG cards in public/og/`);
