/**
 * Pure terminal engine — no DOM, no timers, no fetch, no rendering.
 *
 * Every command is a pure function of an explicit `ShellState` plus the knowledge
 * index served by `/terminal.json`, so the whole shell is unit-testable (see
 * `terminal.test.ts`). Rendering, keyboard input, the index fetch, and wall-clock
 * time live in the controller (`src/scripts/terminal.ts`); anything that needs the
 * clock takes an injected `now`, so a given input reproduces a given transcript.
 *
 * Output is a `Line[]` — never a markup string. The controller turns each line into
 * a text node (and `href` into a real anchor), which is both the house style and the
 * only safe way to echo text the visitor typed.
 */

// ------------------------------------------------------------------ types ---

/**
 * `art` is a layout tone, not just a colour: the block-glyph logo only forms solid
 * letterforms at line-height 1, so those rows opt out of the screen's normal leading.
 */
export type Tone = 'out' | 'dim' | 'accent' | 'err' | 'ok' | 'head' | 'art';

export interface LineAction {
  label: string;
  cmd: string;
}

export interface Line {
  text: string;
  tone?: Tone;
  /** When set the line renders as a link. Internal paths route via ClientRouter. */
  href?: string;
  /** When set (without href) clicking the line executes this command. */
  cmd?: string;
  /** Inline clickable command chips rendered cleanly via textContent buttons. */
  actions?: LineAction[];
  /** Render the active theme's color palette swatches (used by `neofetch`). */
  swatches?: boolean;
  /** Rendered before `text` in the success colour — the boot log's `[  OK  ]`. */
  prefix?: string;
}

export interface FsNode {
  title: string;
  body: string;
  href?: string;
  kind: string;
}

export interface Chunk {
  path: string;
  title: string;
  href?: string;
  kind: string;
  text: string;
}

export interface TermPaper {
  id: string;
  shortTitle: string;
  title: string;
  venue: string;
  year: number;
  area: string;
  tag: string;
  summary: string;
  href: string;
}

export interface TermNewsItem {
  date: string;
  category?: string;
  title: string;
  summary: string;
  link?: string | null;
  href: string;
}

export interface TermIndex {
  generatedAt: string;
  identity: {
    name: string;
    nameZh: string;
    role: string;
    email: string;
    tagline: string;
    philosophy: string;
    bio: string;
    jobTitle: string;
    worksFor: string;
    alumniOf: string[];
    knowsAbout: string[];
    alternateNames: string[];
    socials: { key: string; label: string; href: string }[];
  };
  stats: Record<string, string | number>;
  latest?: {
    news?: TermNewsItem | null;
    publication?: {
      date: string;
      title: string;
      venue: string;
      slug?: string;
      href?: string;
    } | null;
    post?: { date: string; title: string; href: string } | null;
    report?: { date: string; title: string; href: string } | null;
  };
  recentNews?: TermNewsItem[];
  awardNews?: TermNewsItem[];
  papers?: TermPaper[];
  fs: Record<string, FsNode>;
  chunks: Chunk[];
  deepDives?: {
    slug: string;
    title: string;
    href: string;
    hub: string;
    moduleId: string;
    order: number;
    aliases: string[];
  }[];
}

export type Effect =
  | { type: 'clear' }
  | { type: 'navigate'; href: string }
  | { type: 'ask'; question: string }
  | {
      type: 'theme';
      mode: 'light' | 'dark' | 'nord' | 'monokai' | 'cyberdeck' | 'parchment' | 'toggle' | 'crt';
    }
  | { type: 'sound'; mode: 'on' | 'off' | 'toggle' | 'bell' }
  | { type: 'copy'; text?: string }
  | { type: 'custom'; eventName: string; detail?: Record<string, unknown> }
  | { type: 'exit' };

export interface ExecResult {
  lines: Line[];
  effect?: Effect;
}

export interface ShellState {
  cwd: string;
  history: string[];
  /** Cursor into `history` for ↑/↓; equals history.length when composing fresh. */
  histIndex: number;
  /** `chat` mode keeps every bare line going to the bot instead of the parser. */
  chatMode: boolean;
  index: TermIndex | null;
}

export const HOME = '/home/khc';
export const USER = 'khc';
export const HOST = 'genome';

/** Calico Life Sciences LLC start date — the shell's notional boot time for `uptime`. */
const BOOT_ISO = '2026-11-30T09:00:00Z';

const uptimeDays = (now: Date) =>
  Math.max(0, Math.floor((now.getTime() - Date.parse(BOOT_ISO)) / 86_400_000));

export function createShell(index: TermIndex | null = null): ShellState {
  return { cwd: HOME, history: [], histIndex: 0, chatMode: false, index };
}

export const prompt = (state: ShellState) =>
  state.chatMode ? 'ask>' : `${USER}@${HOST}:${shortCwd(state.cwd)}$`;

export const shortCwd = (cwd: string) =>
  cwd === HOME ? '~' : cwd.startsWith(`${HOME}/`) ? `~${cwd.slice(HOME.length)}` : cwd;

// ----------------------------------------------------------------- parsing ---

/** Split a command line into argv, honouring single and double quotes. */
export function parseArgv(input: string): string[] {
  const argv: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  let started = false;
  for (const ch of input.trim()) {
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
      started = true;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      started = true;
    } else if (/\s/.test(ch)) {
      if (started) argv.push(cur);
      cur = '';
      started = false;
    } else {
      cur += ch;
      started = true;
    }
  }
  if (started) argv.push(cur);
  return argv;
}

// -------------------------------------------------------------- filesystem ---

/** Resolve `arg` against `cwd`, collapsing `.`/`..`/`~` and trailing slashes. */
export function resolvePath(cwd: string, arg?: string): string {
  if (!arg || arg === '~') return HOME;
  let base: string[];
  if (arg.startsWith('/')) base = [];
  else if (arg.startsWith('~/')) {
    base = HOME.split('/').filter(Boolean);
    arg = arg.slice(2);
  } else base = cwd.split('/').filter(Boolean);

  for (const part of arg.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') base.pop();
    else base.push(part);
  }
  return `/${base.join('/')}`;
}

const parentOf = (path: string) => path.slice(0, path.lastIndexOf('/')) || '/';
const baseOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** Every directory implied by the flat path map, so `fs` needs no dir entries. */
export function directories(index: TermIndex): Set<string> {
  const dirs = new Set<string>(['/', '/home', HOME]);
  for (const path of Object.keys(index.fs)) {
    let dir = parentOf(path);
    while (dir && dir !== '/' && !dirs.has(dir)) {
      dirs.add(dir);
      dir = parentOf(dir);
    }
  }
  return dirs;
}

export interface Entry {
  name: string;
  path: string;
  dir: boolean;
  title?: string;
}

export function listDir(index: TermIndex, path: string, showHidden = false): Entry[] | null {
  const dirs = directories(index);
  if (!dirs.has(path)) return null;
  const seen = new Map<string, Entry>();
  for (const dir of dirs) {
    if (dir !== path && parentOf(dir) === path) {
      seen.set(baseOf(dir), { name: baseOf(dir), path: dir, dir: true });
    }
  }
  for (const [filePath, node] of Object.entries(index.fs)) {
    if (parentOf(filePath) === path) {
      seen.set(baseOf(filePath), {
        name: baseOf(filePath),
        path: filePath,
        dir: false,
        title: node.title,
      });
    }
  }
  return [...seen.values()]
    .filter((e) => showHidden || !e.name.startsWith('.'))
    .sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1));
}

// ------------------------------------------------------------- retrieval ----

const STOPWORDS = new Set(
  (
    'a an and are as at be but by do does for from has have how i in is it its of on or so ' +
    'that the their there these this to was what when where which who whom why will with you your ' +
    'tell me can could would should did his him he she they them'
  )
    .split(/\s+/)
    .filter(Boolean)
);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9+.-]+/)
    .map((t) => t.replace(/^[.-]+|[.-]+$/g, ''))
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

/**
 * Vocabulary bridges for the handful of questions people actually ask a personal
 * site. "Who does he work for?" survives tokenizing as just `work`, which appears
 * in no CV entry but in plenty of news blurbs — so the literal match is the wrong
 * answer. Expansions are scored at half weight, so they steer without overpowering
 * a genuine term match.
 */
const EXPANSIONS: Record<string, string[]> = {
  work: ['calico', 'scientist', 'experience'],
  works: ['calico', 'scientist', 'experience'],
  working: ['calico', 'scientist', 'experience'],
  job: ['calico', 'scientist', 'experience'],
  employer: ['calico', 'experience'],
  company: ['calico', 'experience'],
  role: ['calico', 'scientist', 'experience'],
  alphabet: ['calico', 'experience'],
  kelley: ['calico', 'shorkie', 'experience'],
  career: ['experience', 'education'],
  phd: ['hopkins', 'dissertation', 'education'],
  doctorate: ['hopkins', 'dissertation', 'education'],
  study: ['education', 'hopkins'],
  studied: ['education', 'hopkins'],
  school: ['education', 'hopkins'],
  university: ['education', 'hopkins'],
  advisor: ['salzberg', 'pertea', 'education'],
  email: ['contact'],
  reach: ['contact', 'email'],
  hire: ['contact', 'experience'],
  award: ['honors', 'virtual', 'cell', 'challenge'],
  awards: ['honors', 'virtual', 'cell', 'challenge'],
  prize: ['honors', 'award'],
  honor: ['honors', 'award'],
  honors: ['honors', 'award'],
  vcc: ['virtual', 'cell', 'challenge', 'cellularai', 'illumina'],
  cellularai: ['virtual', 'cell', 'challenge', 'illumina', 'bioinsight'],
  bioinsight: ['illumina', 'virtual', 'cell', 'cellularai'],
  challenge: ['virtual', 'cell', 'cellularai', 'award'],
  spliceai2: ['splice', 'openspliceai', 'publications'],
  splicecov: ['splice', 'genes', 'publications'],
  teaching: ['teaching', 'mentorship', 'course'],
  course: ['teaching', 'mentorship'],
  courses: ['teaching', 'mentorship'],
  mentor: ['mentorship', 'teaching'],
  report: ['report', 'openspliceai', 'spliceai', 'snv'],
  reports: ['report', 'openspliceai', 'spliceai', 'snv'],
  lab: ['shorkie', 'labs', 'genome'],
  labs: ['shorkie', 'labs', 'genome'],
  browser: ['genome', 'shorkie', 'labs'],
};

/** Query terms with their expansions, each carrying a weight. */
function expandQuery(query: string): Map<string, number> {
  const weights = new Map<string, number>();
  for (const term of tokenize(query)) {
    weights.set(term, 1);
    for (const extra of EXPANSIONS[term] ?? []) {
      if (!weights.has(extra)) weights.set(extra, 0.5);
    }
  }
  return weights;
}

/**
 * Strip a passage down to prose worth quoting: markdown links become their label,
 * bare URLs go, and `Code:`/`DOI:`-style metadata rows drop out entirely. Without
 * this the answer to "what does LiftOn do?" is a pair of GitHub URLs, because those
 * lines genuinely do contain the query term.
 */
export function cleanProse(text: string): string {
  return (
    text
      .split('\n')
      .map((line) =>
        line
          .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
          .replace(/https?:\/\/\S+/g, '')
          .replace(/\s{2,}/g, ' ')
          .trim()
      )
      // Drop rows that were nothing but a URL — `Code: https://…` becomes a bare
      // `Code:` label. Order matters: strip URLs first, then discard what's left, so
      // a genuinely informative `Email: …` row survives.
      .filter((line) => line && !/^[A-Za-z][A-Za-z ]{0,14}:$/.test(line))
      .join('\n')
  );
}

interface Stats {
  df: Map<string, number>;
  tokens: string[][];
  avgLen: number;
}
const statsCache = new WeakMap<TermIndex, Stats>();

function corpusStats(index: TermIndex): Stats {
  const cached = statsCache.get(index);
  if (cached) return cached;
  const tokens = index.chunks.map((c) => tokenize(c.text));
  const df = new Map<string, number>();
  for (const list of tokens) {
    for (const term of new Set(list)) df.set(term, (df.get(term) ?? 0) + 1);
  }
  const avgLen = tokens.reduce((sum, t) => sum + t.length, 0) / Math.max(1, tokens.length);
  const stats = { df, tokens, avgLen };
  statsCache.set(index, stats);
  return stats;
}

export interface Hit {
  chunk: Chunk;
  score: number;
}

/**
 * Per-kind ranking weight. News items are one-line blurbs, and BM25's length
 * normalization would otherwise let "LiftOn v1.0.0 is released" outrank the LiftOn
 * page itself for the query "what does LiftOn do". News stays findable, just not
 * preferred over the canonical entry.
 */
const KIND_WEIGHT: Record<string, number> = { news: 0.55 };

/** BM25 over the chunk corpus, with a title-match boost. Deterministic. */
export function search(index: TermIndex, query: string, limit = 5): Hit[] {
  const weights = expandQuery(query);
  if (!weights.size) return [];
  const { df, tokens, avgLen } = corpusStats(index);
  const N = index.chunks.length;
  const k1 = 1.5;
  const b = 0.75;

  const hits: Hit[] = index.chunks.map((chunk, i) => {
    const docTokens = tokens[i];
    const len = docTokens.length || 1;
    const titleTokens = new Set(tokenize(chunk.title));
    let score = 0;
    for (const [term, weight] of weights) {
      const tf = docTokens.reduce((n, t) => (t === term ? n + 1 : n), 0);
      if (!tf) continue;
      const idf = Math.log(1 + (N - (df.get(term) ?? 0) + 0.5) / ((df.get(term) ?? 0) + 0.5));
      score += weight * idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * len) / avgLen)));
      if (titleTokens.has(term)) score += weight * idf * 0.8;
    }
    return { chunk, score: score * (KIND_WEIGHT[chunk.kind] ?? 1) };
  });

  return hits
    .filter((h) => h.score > 0)
    .sort((a, b2) => b2.score - a.score || a.chunk.path.localeCompare(b2.chunk.path))
    .slice(0, limit);
}

// --------------------------------------------------------------- banners ----

const LOGO = [
  '  ██╗  ██╗██╗  ██╗ ██████╗',
  '  ██║ ██╔╝██║  ██║██╔════╝',
  '  █████╔╝ ███████║██║',
  '  ██╔═██╗ ██╔══██║██║',
  '  ██║  ██╗██║  ██║╚██████╗',
  '  ╚═╝  ╚═╝╚═╝  ╚═╝ ╚═════╝',
];

const stamp = (now: Date) => now.toUTCString().replace('GMT', 'UTC');

/**
 * `narrow` stacks the banner instead of setting it beside the logo. The wide form is
 * ~76 columns, which a phone can only pan across — and a login banner the visitor has
 * to drag sideways to read is a bad first frame. The controller decides by viewport.
 */
/**
 * Hard-wrap prose to `width` columns. The screen is `white-space: pre` so the model
 * can't be trusted to produce terminal-shaped lines — long paragraphs would run off
 * the right edge instead of reflowing. Existing newlines are preserved; a word
 * longer than the column budget is left intact rather than broken mid-token.
 */
export function wrapText(text: string, width = 76): string[] {
  const out: string[] = [];
  for (const paragraph of text.split('\n')) {
    if (!paragraph.trim()) {
      out.push('');
      continue;
    }
    let line = '';
    for (const word of paragraph.trim().split(/\s+/)) {
      if (!line) line = word;
      else if (line.length + 1 + word.length <= width) line += ` ${word}`;
      else {
        out.push(line);
        line = word;
      }
    }
    if (line) out.push(line);
  }
  return out;
}

/**
 * The answer text in one streamed frame. Workers AI has two shapes: older models put it on a
 * top-level `response`, newer ones only on `choices[0].delta.content`, and some send both. A frame
 * that carries reasoning has neither, so thinking is skipped without being parsed.
 */
export function frameText(frame: unknown): string {
  const f = frame as {
    response?: unknown;
    choices?: { delta?: { content?: unknown } }[];
  } | null;
  if (typeof f?.response === 'string' && f.response) return f.response;
  const content = f?.choices?.[0]?.delta?.content;
  return typeof content === 'string' ? content : '';
}

/** Some models write their reasoning into the answer as a block; never show it to the visitor. */
export function stripThinking(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/i, '')
    .trim();
}

/**
 * The sentences in `text` that actually address `query`, in their original order.
 *
 * This is what separates an answer from a lookup: the top passage is usually right
 * but its first lines are rarely the part you asked about. Scoring is overlap with
 * the query's terms, lightly normalised by length so a long sentence doesn't win on
 * volume alone; ties keep document order so the result still reads as prose.
 */
export function pickSentences(text: string, query: string, n = 3): string[] {
  const terms = new Set(expandQuery(query).keys());
  if (!terms.size) return [];

  const sentences = cleanProse(text)
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    // Three words is the floor for something that reads as a statement rather than
    // a leftover label; anything shorter is a heading, not an answer.
    .filter((s) => s.length > 12 && s.split(/\s+/).length >= 3);

  const scored = sentences.map((sentence, order) => {
    const words = tokenize(sentence);
    const hits = words.filter((w) => terms.has(w)).length;
    return { sentence, order, score: hits === 0 ? 0 : hits / Math.sqrt(words.length || 1) };
  });

  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, n)
    .sort((a, b) => a.order - b.order)
    .map((s) => s.sentence);
}

/** The retrieved passages sent to the model as CONTEXT. */
export function buildContext(index: TermIndex, question: string, limit = 6): string {
  return search(index, question, limit)
    .map(({ chunk }) => `## ${chunk.title} (${chunk.path.replace(HOME, '~')})\n${chunk.text}`)
    .join('\n\n');
}

// ------------------------------------------------------------- DNA helix ----

/** Base pairs cycled down the helix, so the rungs read as real complements. */
const PAIRS: readonly (readonly [string, string])[] = [
  ['A', 'T'],
  ['G', 'C'],
  ['T', 'A'],
  ['C', 'G'],
];

/**
 * One frame of a rotating DNA double helix, as `rows` lines of exactly `width`
 * characters.
 *
 * The two strands are a sine and its antiphase, so they cross twice per turn; the
 * sign of the cosine says which one is nearer the viewer, and the near strand takes
 * the uppercase base while the far one takes lowercase. That single trick is what
 * makes a flat monospace grid read as depth. Where the strands meet the rung
 * collapses to a crossing glyph rather than drawing a zero-length bond.
 *
 * Pure and total: same phase in, same frame out, always `rows × width`.
 */
export function dnaFrame(phase: number, rows = 6, width = 11): string[] {
  const cx = (width - 1) / 2;
  const amp = cx - 1;
  const out: string[] = [];
  for (let r = 0; r < rows; r++) {
    const t = r * 0.62 + phase;
    const sin = Math.sin(t);
    const x1 = Math.round(cx + amp * sin);
    const x2 = Math.round(cx - amp * sin);
    const [a, b] = PAIRS[r % PAIRS.length];
    const nearIsFirst = Math.cos(t) >= 0;
    const line = new Array<string>(width).fill(' ');
    const lo = Math.min(x1, x2);
    const hi = Math.max(x1, x2);
    if (hi - lo <= 1) {
      line[Math.round(cx)] = '╳';
    } else {
      for (let x = lo + 1; x < hi; x++) line[x] = '─';
      line[x1] = nearIsFirst ? a : a.toLowerCase();
      line[x2] = nearIsFirst ? b.toLowerCase() : b;
    }
    out.push(line.join(''));
  }
  return out;
}

// ------------------------------------------------------------ boot pipeline --

/**
 * One step of the boot's assembly-then-annotation pipeline.
 *
 * The stages are a real workflow — reads → k-mers → contigs → scaffolds → polish,
 * then mask → lift over → refine splice sites → index — and steps 7 and 8 run the
 * tools this site is about. Deliberately *not* a census of publications and talks:
 * the login screen describes the work rather than counting it. `neofetch` still
 * prints the counts for anyone who asks for them.
 *
 * The figures are plausible for a human HiFi assembly and none of them is a claim
 * about Kuan-Hao; they are set dressing for a fictional `khcOS` boot.
 */
export interface Stage {
  key: string;
  label: string;
  detail: string;
  /** Shorter detail for phones, where the row has ~20 fewer columns to play with. */
  short: string;
}

const STAGES: readonly Stage[] = [
  { key: 'reads', label: 'reads', detail: '1.4 M HiFi · N50 18.6 kb', short: '1.4 M HiFi' },
  { key: 'kmers', label: 'k-mers', detail: 'Meryl · k=31', short: 'k=31' },
  { key: 'assemble', label: 'assemble', detail: 'hifiasm · 412 contigs', short: 'hifiasm' },
  { key: 'scaffold', label: 'scaffold', detail: 'Hi-C · YaHS · 24 chr', short: 'Hi-C · YaHS' },
  { key: 'polish', label: 'polish', detail: 'Merqury · QV 52.4', short: 'QV 52.4' },
  { key: 'mask', label: 'repeat-mask', detail: 'RepeatMasker · 54.1 %', short: '54.1 %' },
  { key: 'lift', label: 'lift-over', detail: 'LiftOn · GRCh38 → CHM13', short: 'LiftOn' },
  { key: 'splice', label: 'splice-refine', detail: 'Splam + OpenSpliceAI', short: 'Splam' },
  { key: 'index', label: 'index', detail: 'knowledge base · ~/', short: '~/' },
];

export const pipelineStages = (): readonly Stage[] => STAGES;

/** Widest label, so every bar starts in the same column. */
const LABEL_W = Math.max(...STAGES.map((s) => s.label.length));

/**
 * A `width`-cell bar filled to `fraction`, always exactly `width` characters.
 *
 * `█` and `░` are both Block Elements and the KHC logo already proves this font
 * stack renders that block at one cell, so the columns stay square.
 */
export function progressBar(fraction: number, width = 20): string {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(fraction) ? fraction : 0));
  const filled = Math.round(clamped * width);
  return '█'.repeat(filled) + '░'.repeat(width - filled);
}

/** One pipeline row. The detail appears only once the stage has finished. */
export function stageLine(
  stage: Stage,
  i: number,
  total: number,
  fraction: number,
  narrow = false
): string {
  const bar = progressBar(fraction, narrow ? 10 : 20);
  const detail = fraction >= 1 ? (narrow ? stage.short : stage.detail) : '';
  const label = stage.label.padEnd(narrow ? stage.label.length : LABEL_W);
  return `  [${i + 1}/${total}] ${label}  ${bar}${detail ? `  ${detail}` : ''}`;
}

/** Header, then one line per stage, then the completion report. */
export function bootHeader(): Line[] {
  return [
    { text: 'khcOS 1.0.0 (GNU/Linux 6.6.0-genome-amd64)', tone: 'dim' },
    { text: 'genome assembly + annotation · GRCh38.p14 → T2T-CHM13v2.0', tone: 'dim' },
    { text: '' },
  ];
}

export function bootFooter(): Line[] {
  return [
    { text: '' },
    { prefix: '[  OK  ]', text: ' assembly · 3.1 Gb in 24 scaffolds · QV 52.4' },
    { prefix: '[  OK  ]', text: ' annotation · BUSCO 98.7 % · LiftOn + Splam' },
    { prefix: '[  OK  ]', text: ' knowledge base mounted at /home/khc' },
    { text: 'starting ksh …', tone: 'dim' },
    { text: '' },
  ];
}

/**
 * The whole boot log in its finished state — what reduced-motion visitors see, and
 * what the tests assert against. The controller animates the same rows.
 */
export function bootLines(narrow = false): Line[] {
  return [
    ...bootHeader(),
    ...STAGES.map((stage, i) => ({ text: stageLine(stage, i, STAGES.length, 1, narrow) })),
    ...bootFooter(),
  ];
}

/**
 * The login banner: logo, who you have reached, and how to start.
 *
 * It deliberately does **not** tabulate publications, talks, software and review
 * venues. A login screen that recites someone's counts at you reads as a CV in a
 * costume; `neofetch` prints them on request, which is where a stat block belongs.
 */
export function motd(index: TermIndex, now: Date, width: number | boolean = false): Line[] {
  const narrow = typeof width === 'number' ? width < 70 : width;
  const id = index.identity;
  const latestNews = index.latest?.news;
  const side = [
    `khchao.com  ·  ${id.name} (${id.nameZh})`,
    id.role,
    `Ph.D. Computer Science, ${id.alumniOf[0]}`,
    '',
    'khcOS 1.0.0 (GNU/Linux 6.6.0-genome-amd64)',
    latestNews
      ? `Latest: ${latestNews.date} · ${latestNews.title}`
      : 'Reference: T2T-CHM13v2.0 · GRCh38.p14',
  ];

  const lines: Line[] = [
    { text: `Last login: ${stamp(now)} from 127.0.0.1`, tone: 'dim' },
    { text: '' },
  ];

  if (narrow) {
    for (const art of LOGO) lines.push({ text: art, tone: 'art' });
    lines.push({ text: '' });
    for (const text of side.filter(Boolean)) lines.push({ text: `  ${text}`, tone: 'head' });
  } else {
    LOGO.forEach((art, i) => {
      lines.push({ text: `${art.padEnd(30)}${side[i] ?? ''}`, tone: 'art' });
    });
  }

  lines.push(
    { text: '' },
    {
      text: ' Type `help` for commands, `recent` for 2026 highlights, `ask <question>` for AI,',
      tone: 'dim',
    },
    { text: ' `neofetch` for the system summary, or `theme` to switch palettes.', tone: 'dim' },
    {
      text: ' Quick start: recent · pubs · software · labs · neofetch · git log · help',
      tone: 'dim',
      actions: [
        { label: 'recent', cmd: 'recent' },
        { label: 'pubs', cmd: 'publications' },
        { label: 'software', cmd: 'software' },
        { label: 'labs', cmd: 'labs' },
        { label: 'neofetch', cmd: 'neofetch' },
        { label: 'git log', cmd: 'git log' },
        { label: 'ask', cmd: 'ask what do you work on?' },
        { label: 'help', cmd: 'help' },
      ],
    },
    { text: '' }
  );
  return lines;
}

// -------------------------------------------------------------- commands ----

interface Cmd {
  summary: string;
  usage?: string;
  needsIndex?: boolean;
  run: (ctx: Ctx) => ExecResult | Line[];
}

interface Ctx {
  state: ShellState;
  index: TermIndex;
  argv: string[];
  args: string[];
  flags: Set<string>;
  now: Date;
  /** Measured monospace columns available in the terminal pane. */
  columns: number;
  /** Viewport is too narrow for two-column output; stack instead. */
  narrow: boolean;
}

const err = (text: string): Line[] => [{ text, tone: 'err' }];
const ok = (text: string): Line[] => [{ text, tone: 'ok' }];
const bodyLines = (body: string, tone?: Tone): Line[] =>
  body.split('\n').map((text) => ({ text, tone }));

/**
 * Read a known file defensively. The shortcut commands (`about`, `cv`, …) point at
 * paths the endpoint always emits, but a shell that throws is far worse than one
 * that prints a diagnostic — so a missing node degrades instead of crashing.
 */
const fileLines = (index: TermIndex, path: string, tone?: Tone): Line[] => {
  const node = index.fs[path];
  return node ? bodyLines(node.body, tone) : err(`${baseOf(path)}: not available in this index`);
};

function hitLines(hits: Hit[]): Line[] {
  if (!hits.length) return [{ text: 'No matches.', tone: 'dim' }];
  const lines: Line[] = [];
  for (const { chunk } of hits) {
    lines.push({ text: chunk.path.replace(HOME, '~'), tone: 'accent' });
    lines.push({ text: `    ${chunk.title}` });
    if (chunk.href) lines.push({ text: `    open ${chunk.href}`, tone: 'dim', href: chunk.href });
  }
  return lines;
}

/**
 * The offline brain: a retrieval answer assembled entirely in the browser.
 *
 * Phase 1 uses this for every `ask`. Phase 2 calls Claude instead and falls back
 * here whenever the endpoint is unreachable, so `ask` never dead-ends. It reads
 * like `apropos` — honest about being a lookup rather than pretending to converse.
 */
export function offlineAnswer(index: TermIndex, question: string): Line[] {
  const hits = search(index, question, 4);
  if (!hits.length) return noAnswer(index, question);

  const terms = new Set(tokenize(question));
  const lines: Line[] = [];
  const cited: Hit[] = [];
  // A paper, its talk and its news item often share a title verbatim; quoting the
  // same sentence three times reads as a bug, not as corroboration.
  const said = new Set<string>();

  // Draw from the top few passages rather than dumping one, so a question that
  // spans a tool and its paper gets both halves of the answer.
  for (const hit of hits.slice(0, 3)) {
    // Only read the file when the chunk *is* that file: several chunks (news items)
    // share one digest path, and printing the digest would answer a different question.
    const node = hit.chunk.kind === 'file' ? index.fs[hit.chunk.path] : undefined;
    const source = node?.body ?? hit.chunk.text;
    const lead = cited.length === 0;
    let picked = pickSentences(source, question, lead ? 3 : 1);

    // Publications and talks are metadata cards, not prose — their only sentence is
    // the title, which alone is a thin answer. Show the card instead.
    if (lead && node && picked.length < 2) {
      picked = cleanProse(node.body).split('\n').filter(Boolean).slice(0, 4);
    }
    picked = picked.filter((s) => {
      const key = s.toLowerCase().replace(/\W+/g, ' ').trim();
      if (said.has(key)) return false;
      said.add(key);
      return true;
    });
    if (!picked.length) continue;

    cited.push(hit);
    for (const sentence of wrapText(picked.join(lead && node ? '\n' : ' '))) {
      lines.push({ text: sentence });
    }
    lines.push({ text: '' });
  }

  // Every passage scored but none produced a sentence worth quoting — fall back to
  // the top passage's own text so the answer is never empty.
  if (!lines.length) {
    const fallback = hits[0];
    cited.push(fallback);
    for (const line of wrapText(fallback.chunk.text)) lines.push({ text: line });
    lines.push({ text: '' });
  }

  lines.push({ text: 'sources', tone: 'dim' });
  for (const { chunk } of cited) {
    // Titles run long; the path is the useful half, so clip the title to keep the
    // whole row inside the terminal's 76-column budget.
    const path = chunk.path.replace(HOME, '~');
    const room = 74 - path.length - 5;
    const title = chunk.title.length > room ? `${chunk.title.slice(0, room - 1)}…` : chunk.title;
    lines.push({
      text: `  ${title}  ·  ${path}`,
      tone: 'dim',
      ...(chunk.href ? { href: chunk.href } : {}),
    });
  }
  if (terms.size) {
    lines.push({ text: '', tone: 'dim' });
    lines.push({
      text: `  grep ${[...terms].slice(0, 2).join(' ')}   for every match`,
      tone: 'dim',
    });
  }
  return lines;
}

/** Nothing scored. Point at the nearest real topic rather than shrugging. */
function noAnswer(index: TermIndex, question: string): Line[] {
  const asked = new Set(tokenize(question));
  const vocabulary = [...index.identity.knowsAbout, ...index.identity.alternateNames];
  const near = vocabulary.find((topic) => tokenize(topic).some((t) => asked.has(t)));
  return [
    { text: 'Nothing in the index matches that.', tone: 'dim' },
    ...(near
      ? [
          {
            text: `Closest topic I do have: ${near} — try \`ask ${near.toLowerCase()}\`.`,
            tone: 'dim' as Tone,
          },
        ]
      : [{ text: 'Try `ls ~` to see what is here, or `ask splice sites`.', tone: 'dim' as Tone }]),
  ];
}

interface CodonEntry {
  one: string;
  three: string;
  name: string;
  type: string;
  prop: string;
  mw: number;
  start?: boolean;
  stop?: boolean;
}

export const CODON_TABLE: Record<string, CodonEntry> = {
  TTT: {
    one: 'F',
    three: 'Phe',
    name: 'Phenylalanine',
    type: 'Hydrophobic / Aromatic',
    prop: 'Non-polar',
    mw: 165.2,
  },
  TTC: {
    one: 'F',
    three: 'Phe',
    name: 'Phenylalanine',
    type: 'Hydrophobic / Aromatic',
    prop: 'Non-polar',
    mw: 165.2,
  },
  TTA: {
    one: 'L',
    three: 'Leu',
    name: 'Leucine',
    type: 'Hydrophobic / Aliphatic',
    prop: 'Non-polar',
    mw: 131.2,
  },
  TTG: {
    one: 'L',
    three: 'Leu',
    name: 'Leucine',
    type: 'Hydrophobic / Aliphatic',
    prop: 'Non-polar',
    mw: 131.2,
  },
  CTT: {
    one: 'L',
    three: 'Leu',
    name: 'Leucine',
    type: 'Hydrophobic / Aliphatic',
    prop: 'Non-polar',
    mw: 131.2,
  },
  CTC: {
    one: 'L',
    three: 'Leu',
    name: 'Leucine',
    type: 'Hydrophobic / Aliphatic',
    prop: 'Non-polar',
    mw: 131.2,
  },
  CTA: {
    one: 'L',
    three: 'Leu',
    name: 'Leucine',
    type: 'Hydrophobic / Aliphatic',
    prop: 'Non-polar',
    mw: 131.2,
  },
  CTG: {
    one: 'L',
    three: 'Leu',
    name: 'Leucine',
    type: 'Hydrophobic / Aliphatic',
    prop: 'Non-polar',
    mw: 131.2,
  },
  ATT: {
    one: 'I',
    three: 'Ile',
    name: 'Isoleucine',
    type: 'Hydrophobic / Aliphatic',
    prop: 'Non-polar',
    mw: 131.2,
  },
  ATC: {
    one: 'I',
    three: 'Ile',
    name: 'Isoleucine',
    type: 'Hydrophobic / Aliphatic',
    prop: 'Non-polar',
    mw: 131.2,
  },
  ATA: {
    one: 'I',
    three: 'Ile',
    name: 'Isoleucine',
    type: 'Hydrophobic / Aliphatic',
    prop: 'Non-polar',
    mw: 131.2,
  },
  ATG: {
    one: 'M',
    three: 'Met',
    name: 'Methionine',
    type: 'Hydrophobic / Sulfur',
    prop: 'Non-polar',
    mw: 149.2,
    start: true,
  },
  GTT: {
    one: 'V',
    three: 'Val',
    name: 'Valine',
    type: 'Hydrophobic / Aliphatic',
    prop: 'Non-polar',
    mw: 117.1,
  },
  GTC: {
    one: 'V',
    three: 'Val',
    name: 'Valine',
    type: 'Hydrophobic / Aliphatic',
    prop: 'Non-polar',
    mw: 117.1,
  },
  GTA: {
    one: 'V',
    three: 'Val',
    name: 'Valine',
    type: 'Hydrophobic / Aliphatic',
    prop: 'Non-polar',
    mw: 117.1,
  },
  GTG: {
    one: 'V',
    three: 'Val',
    name: 'Valine',
    type: 'Hydrophobic / Aliphatic',
    prop: 'Non-polar',
    mw: 117.1,
  },
  TCT: {
    one: 'S',
    three: 'Ser',
    name: 'Serine',
    type: 'Polar / Hydroxyl',
    prop: 'Neutral polar',
    mw: 105.1,
  },
  TCC: {
    one: 'S',
    three: 'Ser',
    name: 'Serine',
    type: 'Polar / Hydroxyl',
    prop: 'Neutral polar',
    mw: 105.1,
  },
  TCA: {
    one: 'S',
    three: 'Ser',
    name: 'Serine',
    type: 'Polar / Hydroxyl',
    prop: 'Neutral polar',
    mw: 105.1,
  },
  TCG: {
    one: 'S',
    three: 'Ser',
    name: 'Serine',
    type: 'Polar / Hydroxyl',
    prop: 'Neutral polar',
    mw: 105.1,
  },
  CCT: {
    one: 'P',
    three: 'Pro',
    name: 'Proline',
    type: 'Cyclic imino',
    prop: 'Non-polar',
    mw: 115.1,
  },
  CCC: {
    one: 'P',
    three: 'Pro',
    name: 'Proline',
    type: 'Cyclic imino',
    prop: 'Non-polar',
    mw: 115.1,
  },
  CCA: {
    one: 'P',
    three: 'Pro',
    name: 'Proline',
    type: 'Cyclic imino',
    prop: 'Non-polar',
    mw: 115.1,
  },
  CCG: {
    one: 'P',
    three: 'Pro',
    name: 'Proline',
    type: 'Cyclic imino',
    prop: 'Non-polar',
    mw: 115.1,
  },
  ACT: {
    one: 'T',
    three: 'Thr',
    name: 'Threonine',
    type: 'Polar / Hydroxyl',
    prop: 'Neutral polar',
    mw: 119.1,
  },
  ACC: {
    one: 'T',
    three: 'Thr',
    name: 'Threonine',
    type: 'Polar / Hydroxyl',
    prop: 'Neutral polar',
    mw: 119.1,
  },
  ACA: {
    one: 'T',
    three: 'Thr',
    name: 'Threonine',
    type: 'Polar / Hydroxyl',
    prop: 'Neutral polar',
    mw: 119.1,
  },
  ACG: {
    one: 'T',
    three: 'Thr',
    name: 'Threonine',
    type: 'Polar / Hydroxyl',
    prop: 'Neutral polar',
    mw: 119.1,
  },
  GCT: {
    one: 'A',
    three: 'Ala',
    name: 'Alanine',
    type: 'Hydrophobic / Aliphatic',
    prop: 'Non-polar',
    mw: 89.1,
  },
  GCC: {
    one: 'A',
    three: 'Ala',
    name: 'Alanine',
    type: 'Hydrophobic / Aliphatic',
    prop: 'Non-polar',
    mw: 89.1,
  },
  GCA: {
    one: 'A',
    three: 'Ala',
    name: 'Alanine',
    type: 'Hydrophobic / Aliphatic',
    prop: 'Non-polar',
    mw: 89.1,
  },
  GCG: {
    one: 'A',
    three: 'Ala',
    name: 'Alanine',
    type: 'Hydrophobic / Aliphatic',
    prop: 'Non-polar',
    mw: 89.1,
  },
  TAT: {
    one: 'Y',
    three: 'Tyr',
    name: 'Tyrosine',
    type: 'Aromatic / Phenol',
    prop: 'Neutral polar',
    mw: 181.2,
  },
  TAC: {
    one: 'Y',
    three: 'Tyr',
    name: 'Tyrosine',
    type: 'Aromatic / Phenol',
    prop: 'Neutral polar',
    mw: 181.2,
  },
  TAA: {
    one: '*',
    three: 'Ochre',
    name: 'Stop Codon',
    type: 'Termination',
    prop: 'N/A',
    mw: 0,
    stop: true,
  },
  TAG: {
    one: '*',
    three: 'Amber',
    name: 'Stop Codon',
    type: 'Termination',
    prop: 'N/A',
    mw: 0,
    stop: true,
  },
  CAT: {
    one: 'H',
    three: 'His',
    name: 'Histidine',
    type: 'Basic / Imidazole',
    prop: 'Positive charge',
    mw: 155.2,
  },
  CAC: {
    one: 'H',
    three: 'His',
    name: 'Histidine',
    type: 'Basic / Imidazole',
    prop: 'Positive charge',
    mw: 155.2,
  },
  CAA: {
    one: 'Q',
    three: 'Gln',
    name: 'Glutamine',
    type: 'Polar / Amide',
    prop: 'Neutral polar',
    mw: 146.1,
  },
  CAG: {
    one: 'Q',
    three: 'Gln',
    name: 'Glutamine',
    type: 'Polar / Amide',
    prop: 'Neutral polar',
    mw: 146.1,
  },
  AAT: {
    one: 'N',
    three: 'Asn',
    name: 'Asparagine',
    type: 'Polar / Amide',
    prop: 'Neutral polar',
    mw: 132.1,
  },
  AAC: {
    one: 'N',
    three: 'Asn',
    name: 'Asparagine',
    type: 'Polar / Amide',
    prop: 'Neutral polar',
    mw: 132.1,
  },
  AAA: {
    one: 'K',
    three: 'Lys',
    name: 'Lysine',
    type: 'Basic / Amino',
    prop: 'Positive charge',
    mw: 146.2,
  },
  AAG: {
    one: 'K',
    three: 'Lys',
    name: 'Lysine',
    type: 'Basic / Amino',
    prop: 'Positive charge',
    mw: 146.2,
  },
  GAT: {
    one: 'D',
    three: 'Asp',
    name: 'Aspartic Acid',
    type: 'Acidic / Carboxyl',
    prop: 'Negative charge',
    mw: 133.1,
  },
  GAC: {
    one: 'D',
    three: 'Asp',
    name: 'Aspartic Acid',
    type: 'Acidic / Carboxyl',
    prop: 'Negative charge',
    mw: 133.1,
  },
  GAA: {
    one: 'E',
    three: 'Glu',
    name: 'Glutamic Acid',
    type: 'Acidic / Carboxyl',
    prop: 'Negative charge',
    mw: 147.1,
  },
  GAG: {
    one: 'E',
    three: 'Glu',
    name: 'Glutamic Acid',
    type: 'Acidic / Carboxyl',
    prop: 'Negative charge',
    mw: 147.1,
  },
  TGT: {
    one: 'C',
    three: 'Cys',
    name: 'Cysteine',
    type: 'Thiol / Disulfide',
    prop: 'Neutral polar',
    mw: 121.2,
  },
  TGC: {
    one: 'C',
    three: 'Cys',
    name: 'Cysteine',
    type: 'Thiol / Disulfide',
    prop: 'Neutral polar',
    mw: 121.2,
  },
  TGA: {
    one: '*',
    three: 'Opal',
    name: 'Stop Codon',
    type: 'Termination',
    prop: 'N/A',
    mw: 0,
    stop: true,
  },
  TGG: {
    one: 'W',
    three: 'Trp',
    name: 'Tryptophan',
    type: 'Aromatic / Indole',
    prop: 'Non-polar',
    mw: 204.2,
  },
  CGT: {
    one: 'R',
    three: 'Arg',
    name: 'Arginine',
    type: 'Basic / Guanidinium',
    prop: 'Positive charge',
    mw: 174.2,
  },
  CGC: {
    one: 'R',
    three: 'Arg',
    name: 'Arginine',
    type: 'Basic / Guanidinium',
    prop: 'Positive charge',
    mw: 174.2,
  },
  CGA: {
    one: 'R',
    three: 'Arg',
    name: 'Arginine',
    type: 'Basic / Guanidinium',
    prop: 'Positive charge',
    mw: 174.2,
  },
  CGG: {
    one: 'R',
    three: 'Arg',
    name: 'Arginine',
    type: 'Basic / Guanidinium',
    prop: 'Positive charge',
    mw: 174.2,
  },
  AGT: {
    one: 'S',
    three: 'Ser',
    name: 'Serine',
    type: 'Polar / Hydroxyl',
    prop: 'Neutral polar',
    mw: 105.1,
  },
  AGC: {
    one: 'S',
    three: 'Ser',
    name: 'Serine',
    type: 'Polar / Hydroxyl',
    prop: 'Neutral polar',
    mw: 105.1,
  },
  AGA: {
    one: 'R',
    three: 'Arg',
    name: 'Arginine',
    type: 'Basic / Guanidinium',
    prop: 'Positive charge',
    mw: 174.2,
  },
  AGG: {
    one: 'R',
    three: 'Arg',
    name: 'Arginine',
    type: 'Basic / Guanidinium',
    prop: 'Positive charge',
    mw: 174.2,
  },
  GGT: {
    one: 'G',
    three: 'Gly',
    name: 'Glycine',
    type: 'Small / Flexible',
    prop: 'Non-polar',
    mw: 75.1,
  },
  GGC: {
    one: 'G',
    three: 'Gly',
    name: 'Glycine',
    type: 'Small / Flexible',
    prop: 'Non-polar',
    mw: 75.1,
  },
  GGA: {
    one: 'G',
    three: 'Gly',
    name: 'Glycine',
    type: 'Small / Flexible',
    prop: 'Non-polar',
    mw: 75.1,
  },
  GGG: {
    one: 'G',
    three: 'Gly',
    name: 'Glycine',
    type: 'Small / Flexible',
    prop: 'Non-polar',
    mw: 75.1,
  },
};

function translateDna(dna: string): string {
  const clean = dna
    .toUpperCase()
    .replace(/U/g, 'T')
    .replace(/[^ACGT]/g, '');
  let aa = '';
  for (let i = 0; i + 3 <= clean.length; i += 3) {
    const codon = clean.slice(i, i + 3);
    const entry = CODON_TABLE[codon];
    aa += entry ? entry.one : 'X';
  }
  return aa;
}

function parseInterval(str: string): { chr: string; start: number; end: number } | null {
  const match = str.trim().match(/^([^:]+):(\d+)-(\d+)$/);
  if (!match) return null;
  return {
    chr: match[1],
    start: parseInt(match[2], 10),
    end: parseInt(match[3], 10),
  };
}

export function alignNeedlemanWunsch(
  seq1: string,
  seq2: string,
  match = 1,
  mismatch = -1,
  gap = -2
): {
  score: number;
  aligned1: string;
  aligned2: string;
  matchLine: string;
  identity: number;
  length: number;
} {
  const s1 = seq1.toUpperCase();
  const s2 = seq2.toUpperCase();
  const m = s1.length;
  const n = s2.length;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i * gap;
  for (let j = 0; j <= n; j++) dp[0][j] = j * gap;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const scoreDiag = dp[i - 1][j - 1] + (s1[i - 1] === s2[j - 1] ? match : mismatch);
      const scoreUp = dp[i - 1][j] + gap;
      const scoreLeft = dp[i][j - 1] + gap;
      dp[i][j] = Math.max(scoreDiag, scoreUp, scoreLeft);
    }
  }

  let aligned1 = '';
  let aligned2 = '';
  let i = m;
  let j = n;

  while (i > 0 || j > 0) {
    if (
      i > 0 &&
      j > 0 &&
      dp[i][j] === dp[i - 1][j - 1] + (s1[i - 1] === s2[j - 1] ? match : mismatch)
    ) {
      aligned1 = s1[i - 1] + aligned1;
      aligned2 = s2[j - 1] + aligned2;
      i--;
      j--;
    } else if (i > 0 && dp[i][j] === dp[i - 1][j] + gap) {
      aligned1 = s1[i - 1] + aligned1;
      aligned2 = '-' + aligned2;
      i--;
    } else {
      aligned1 = '-' + aligned1;
      aligned2 = s2[j - 1] + aligned2;
      j--;
    }
  }

  let matchLine = '';
  let matches = 0;
  for (let k = 0; k < aligned1.length; k++) {
    if (aligned1[k] === aligned2[k]) {
      matchLine += '|';
      matches++;
    } else if (aligned1[k] === '-' || aligned2[k] === '-') {
      matchLine += ' ';
    } else {
      matchLine += '.';
    }
  }

  const identity = aligned1.length > 0 ? (matches / aligned1.length) * 100 : 0;
  return {
    score: dp[m][n],
    aligned1,
    aligned2,
    matchLine,
    identity,
    length: aligned1.length,
  };
}

function getSpecificManPage(topic: string, index: TermIndex): Line[] | null {
  const t = topic.trim().toLowerCase();

  if (t === 'khc' || t === 'kuan-hao' || t === 'chao') {
    const id = index.identity;
    return [
      { text: 'KHC(1)                      khcOS Manual                      KHC(1)', tone: 'dim' },
      { text: '' },
      { text: 'NAME', tone: 'accent' },
      { text: `    ${id.name} — ${id.jobTitle}, ${id.worksFor}` },
      { text: '' },
      { text: 'SYNOPSIS', tone: 'accent' },
      { text: `    ${id.tagline}` },
      { text: '' },
      { text: 'DESCRIPTION', tone: 'accent' },
      ...bodyLines(`    ${id.bio}`.replace(/(.{86}) /g, '$1\n    ')),
      { text: '' },
      { text: 'SEE ALSO', tone: 'accent' },
      { text: `    ${id.knowsAbout.join(', ')}` },
    ];
  }

  if (t === 'minimap2' || t === 'minimap' || t === 'chaining' || t === 'minimizer') {
    return [
      {
        text: 'MINIMAP2(1)                Genomics Algorithms                MINIMAP2(1)',
        tone: 'dim',
      },
      { text: '' },
      { text: 'NAME', tone: 'accent' },
      { text: '    minimap2 — pairwise aligner & minimizer anchor chaining for long reads' },
      { text: '' },
      { text: 'SYNOPSIS', tone: 'accent' },
      { text: '    minimap2 -a -x map-ont <ref.fa> <reads.fq>' },
      { text: '' },
      { text: 'ALGORITHM & TIME COMPLEXITY', tone: 'accent' },
      { text: '    1. Minimizer Indexing: For sliding window w and k-mer size k, selects the' },
      {
        text: '       lexicographically smallest hash h(k-mer). Reduces indexing memory by ~w-fold.',
      },
      {
        text: '    2. 2D Anchor Dot-Plot: Identifies matching (x, y) coordinates between query and target.',
      },
      { text: '    3. Collinear Chaining: Connects anchors using dynamic programming:' },
      { text: '       f(i) = max_j { f(j) + min(l_i, l_j) - gap_cost(d_x, d_y) }' },
      { text: '       Accelerated to O(N log N) via range trees or fast heuristic pruning.' },
      { text: '' },
      { text: 'INTERACTIVE VISUALIZER', tone: 'accent' },
      { text: '    → /algorithms/minimap2/', tone: 'accent', href: '/algorithms/minimap2/' },
      { text: '' },
      { text: 'SEE ALSO', tone: 'accent' },
      { text: '    wfa(1), fmindex(1), samtools(1), lifton(1)' },
    ];
  }

  if (t === 'pairwise' || t === 'needleman' || t === 'smith' || t === 'align' || t === 'gotoh') {
    return [
      {
        text: 'PAIRWISE(1)                Genomics Algorithms                PAIRWISE(1)',
        tone: 'dim',
      },
      { text: '' },
      { text: 'NAME', tone: 'accent' },
      { text: '    pairwise — exact 2D dynamic programming sequence alignment (NW / SW / Gotoh)' },
      { text: '' },
      { text: 'SYNOPSIS', tone: 'accent' },
      { text: '    align <sequence_1> <sequence_2>' },
      { text: '' },
      { text: 'ALGORITHM & TIME COMPLEXITY', tone: 'accent' },
      {
        text: '    Computes optimal edit distance or similarity matrix in O(m · n) time and O(m · n) space:',
      },
      {
        text: '    - Needleman-Wunsch (Global): dp[i][j] = max(dp[i-1][j-1]+S, dp[i-1][j]+g, dp[i][j-1]+g)',
      },
      {
        text: '    - Smith-Waterman (Local): Includes 0 floor for local high-scoring segment pairs (HSPs).',
      },
      {
        text: '    - Gotoh Affine Gaps: Employs 3 matrices (M, Ix, Iy) for gap open + gap extend penalties.',
      },
      { text: '' },
      { text: 'INTERACTIVE VISUALIZER', tone: 'accent' },
      { text: '    → /algorithms/pairwise/', tone: 'accent', href: '/algorithms/pairwise/' },
      { text: '' },
      { text: 'SEE ALSO', tone: 'accent' },
      { text: '    wfa(1), minimap2(1), blastn(1)' },
    ];
  }

  if (t === 'wfa' || t === 'wavefront') {
    return [
      {
        text: 'WFA(1)                     Genomics Algorithms                     WFA(1)',
        tone: 'dim',
      },
      { text: '' },
      { text: 'NAME', tone: 'accent' },
      { text: '    wfa — Wavefront Alignment Algorithm for exact gap-affine sequence alignment' },
      { text: '' },
      { text: 'SYNOPSIS', tone: 'accent' },
      { text: '    wfa <sequence_1> <sequence_2>' },
      { text: '' },
      { text: 'ALGORITHM & TIME COMPLEXITY', tone: 'accent' },
      {
        text: '    Computes diagonal wavefront frontiers W_{s,k} indexed by score s and diagonal k = j - i.',
      },
      {
        text: '    - Extends matches greedily along diagonals using free Longest Common Prefix (LCP).',
      },
      {
        text: '    - Expands score frontiers in O(s · d) exact time where d is the sequence divergence,',
      },
      { text: '      drastically outperforming O(n²) dynamic programming for similar sequences.' },
      { text: '' },
      { text: 'INTERACTIVE VISUALIZER', tone: 'accent' },
      { text: '    → /algorithms/wfa/', tone: 'accent', href: '/algorithms/wfa/' },
      { text: '' },
      { text: 'SEE ALSO', tone: 'accent' },
      { text: '    pairwise(1), minimap2(1)' },
    ];
  }

  if (t === 'debruijn' || t === 'dbg' || t === 'eulerian' || t === 'assembly') {
    return [
      {
        text: 'DEBRUIJN(1)                Genomics Algorithms                DEBRUIJN(1)',
        tone: 'dim',
      },
      { text: '' },
      { text: 'NAME', tone: 'accent' },
      { text: '    debruijn — Eulerian path de novo genome assembly from short k-mers' },
      { text: '' },
      { text: 'SYNOPSIS', tone: 'accent' },
      { text: '    debruijn <sequence_or_reads>' },
      { text: '' },
      { text: 'ALGORITHM & TIME COMPLEXITY', tone: 'accent' },
      {
        text: '    1. K-mer Decomposition: Breaks reads into (k-1)-mer nodes and directed k-mer edges.',
      },
      {
        text: '    2. Graph Compaction: Merges non-branching unambiguous linear paths into unitigs.',
      },
      {
        text: '    3. Heuristic Cleaning: Clips dead-end tips and pops heterozygous/error bubbles.',
      },
      {
        text: '    4. Hierholzer Traversal: Computes Eulerian tour visiting every edge exactly once in O(E).',
      },
      { text: '' },
      { text: 'INTERACTIVE VISUALIZER', tone: 'accent' },
      { text: '    → /algorithms/debruijn/', tone: 'accent', href: '/algorithms/debruijn/' },
      { text: '' },
      { text: 'SEE ALSO', tone: 'accent' },
      { text: '    stringgraph(1), minimap2(1), samtools(1)' },
    ];
  }

  if (t === 'stringgraph' || t === 'olc' || t === 'myers') {
    return [
      {
        text: 'STRINGGRAPH(1)             Genomics Algorithms             STRINGGRAPH(1)',
        tone: 'dim',
      },
      { text: '' },
      { text: 'NAME', tone: 'accent' },
      { text: '    stringgraph — Overlap-Layout-Consensus (OLC) long-read genome assembly' },
      { text: '' },
      { text: 'SYNOPSIS', tone: 'accent' },
      { text: '    stringgraph' },
      { text: '' },
      { text: 'ALGORITHM & TIME COMPLEXITY', tone: 'accent' },
      {
        text: '    1. Overlap Detection: Finds exact prefix-suffix matches without k-mer chopping.',
      },
      { text: '    2. Contained Read Removal: Prunes reads completely subsumed by longer reads.' },
      {
        text: '    3. Myers Transitive Reduction: Eliminates redundant chordal edges in O(V + E) time.',
      },
      { text: '    4. Unitig Layout & Consensus: Assembles unbranched read paths into contigs.' },
      { text: '' },
      { text: 'INTERACTIVE VISUALIZER', tone: 'accent' },
      {
        text: '    → /algorithms/string-graph/',
        tone: 'accent',
        href: '/algorithms/string-graph/',
      },
      { text: '' },
      { text: 'SEE ALSO', tone: 'accent' },
      { text: '    debruijn(1), minimap2(1)' },
    ];
  }

  if (t === 'phmm' || t === 'hmmer' || t === 'plan7') {
    return [
      {
        text: 'PHMM(1)                    Genomics Algorithms                    PHMM(1)',
        tone: 'dim',
      },
      { text: '' },
      { text: 'NAME', tone: 'accent' },
      { text: '    phmm — Profile Hidden Markov Models for biological domain family modeling' },
      { text: '' },
      { text: 'SYNOPSIS', tone: 'accent' },
      { text: '    phmm <sequence>' },
      { text: '' },
      { text: 'ALGORITHM & TIME COMPLEXITY', tone: 'accent' },
      {
        text: '    1. Plan 7 Architecture: Core Match (M_k), Insert (I_k), and Delete (D_k) state topology.',
      },
      { text: '    2. Viterbi Dynamic Programming: Computes optimal state path in O(L · M) time.' },
      {
        text: '    3. Forward-Backward Algorithm: Computes total likelihood and posterior probabilities',
      },
      { text: '       P(state | sequence) for confidence estimation.' },
      { text: '' },
      { text: 'INTERACTIVE VISUALIZER', tone: 'accent' },
      { text: '    → /algorithms/phmm/', tone: 'accent', href: '/algorithms/phmm/' },
      { text: '' },
      { text: 'SEE ALSO', tone: 'accent' },
      { text: '    ghmm(1), pairwise(1), blastn(1)' },
    ];
  }

  if (t === 'ghmm' || t === 'genscan' || t === 'augustus' || t === 'gene') {
    return [
      {
        text: 'GHMM(1)                    Genomics Algorithms                    GHMM(1)',
        tone: 'dim',
      },
      { text: '' },
      { text: 'NAME', tone: 'accent' },
      {
        text: '    ghmm — Generalized Hidden Markov Models for eukaryotic gene structural prediction',
      },
      { text: '' },
      { text: 'SYNOPSIS', tone: 'accent' },
      { text: '    ghmm [sequence]' },
      { text: '' },
      { text: 'ALGORITHM & TIME COMPLEXITY', tone: 'accent' },
      {
        text: '    1. Semi-Markov State Durations: Emits entire substrings of duration d drawn from',
      },
      {
        text: '       explicit biological length models f(d), avoiding geometric decay limitations.',
      },
      {
        text: '    2. Signal Sensor Scoring: Evaluates canonical GT/AG splice sites, start/stop codons,',
      },
      { text: '       and branch points with weight matrices / neural predictors.' },
      {
        text: '    3. Modified Viterbi DP: Optimal parsing of exons, introns, and intergenic regions.',
      },
      { text: '' },
      { text: 'INTERACTIVE VISUALIZER', tone: 'accent' },
      { text: '    → /algorithms/ghmm/', tone: 'accent', href: '/algorithms/ghmm/' },
      { text: '' },
      { text: 'SEE ALSO', tone: 'accent' },
      { text: '    phmm(1), splice(1), splam(1), openspliceai(1)' },
    ];
  }

  if (t === 'fmindex' || t === 'bwt') {
    return [
      {
        text: 'FMINDEX(1)                 Genomics Algorithms                 FMINDEX(1)',
        tone: 'dim',
      },
      { text: '' },
      { text: 'NAME', tone: 'accent' },
      { text: '    fmindex — Burrows-Wheeler Transform and Last-to-First backward search' },
      { text: '' },
      { text: 'SYNOPSIS', tone: 'accent' },
      { text: '    fmindex [pattern]' },
      { text: '' },
      { text: 'ALGORITHM & TIME COMPLEXITY', tone: 'accent' },
      { text: '    1. BWT Construction: Lexicographical sort of all circular string rotations.' },
      {
        text: '    2. LF-Mapping: L[i] = C[c] + Occ(c, i) matches queries backwards in O(m) time,',
      },
      { text: '       completely independent of reference genome length.' },
      {
        text: '    3. Compressed Suffix Arrays: Locates coordinate occurrences with sampled SA pointers.',
      },
      { text: '' },
      { text: 'INTERACTIVE VISUALIZER', tone: 'accent' },
      { text: '    → /algorithms/fm-index/', tone: 'accent', href: '/algorithms/fm-index/' },
      { text: '' },
      { text: 'SEE ALSO', tone: 'accent' },
      { text: '    wgt(1), minimap2(1), samtools(1)' },
    ];
  }

  if (t === 'wgt' || t === 'wheeler' || t === 'wheelie') {
    return [
      {
        text: 'WGT(1)                     Genomics Algorithms                     WGT(1)',
        tone: 'dim',
      },
      { text: '' },
      { text: 'NAME', tone: 'accent' },
      { text: '    wgt — Wheeler graph recognition and pangenome variation graph indexing' },
      { text: '' },
      { text: 'SYNOPSIS', tone: 'accent' },
      { text: '    wgt [graph.gfa]' },
      { text: '' },
      { text: 'ALGORITHM & TIME COMPLEXITY', tone: 'accent' },
      {
        text: '    Generalizes BWT substring indexing to variation graphs. Establishes a total ordering',
      },
      { text: '    of graph nodes where paths sharing prefixes form contiguous intervals.' },
      { text: '' },
      { text: 'DEEP DIVE POST', tone: 'accent' },
      { text: '    → /posts/wgt/', tone: 'accent', href: '/posts/wgt/' },
      { text: '' },
      { text: 'SEE ALSO', tone: 'accent' },
      { text: '    fmindex(1), debruijn(1)' },
    ];
  }

  if (t === 'gwas' || t === 'association' || t === 'manhattan' || t === 'prs' || t === 'plink') {
    return [
      {
        text: 'GWAS(1)                    Statistical Genetics                    GWAS(1)',
        tone: 'dim',
      },
      { text: '' },
      { text: 'NAME', tone: 'accent' },
      { text: '    gwas — Genome-Wide Association Studies, PCA correction, and LD fine-mapping' },
      { text: '' },
      { text: 'SYNOPSIS', tone: 'accent' },
      { text: '    gwas [t2d | ldl | ad | height | stratified]' },
      { text: '' },
      { text: 'ALGORITHM & STATISTICAL MODEL', tone: 'accent' },
      { text: '    1. Single-Variant Association Test: Fits additive dosage OLS regression' },
      { text: '       y = α + x_j · β_j + Z · γ + ε across M genetic variants.' },
      {
        text: '    2. Population Stratification: Corrects confounding using Ancestry PCA covariates',
      },
      { text: '       or Linear Mixed Models (LMM: BOLT-LMM / EMMAX).' },
      { text: '    3. Multiple Testing Threshold: Canonical Bonferroni threshold p < 5 × 10⁻⁸' },
      { text: '       correcting for ~10⁶ independent LD blocks.' },
      {
        text: '    4. Diagnostics: Genomic inflation factor λ_GC = median(χ²_obs) / 0.456 and Q-Q plots.',
      },
      {
        text: '    5. Fine-Mapping: Linkage Disequilibrium (r²) correlation clouds and Polygenic Risk Scores (PRS).',
      },
      { text: '' },
      { text: 'INTERACTIVE VISUALIZER & DEEP DIVE', tone: 'accent' },
      { text: '    → /algorithms/gwas/ (Visualizer)', tone: 'accent', href: '/algorithms/gwas/' },
      {
        text: '    → /deep_dives/gwas/ (Technical Post)',
        tone: 'accent',
        href: '/deep_dives/gwas/',
      },
      { text: '' },
      { text: 'SEE ALSO', tone: 'accent' },
      { text: '    deepdive(1), phmm(1), ghmm(1), ism(1), plink(1)' },
    ];
  }

  if (t === 'deepdive' || t === 'deep_dive' || t === 'concepts' || t === 'foundations') {
    const dynamicHubs: Line[] = [
      { text: '    → /deep_dives/', tone: 'accent', href: '/deep_dives/' },
      {
        text: '    → /deep_dives/ml-dl-interview/ (Machine Learning & Deep Learning Interview Guide)',
        tone: 'accent',
        href: '/deep_dives/ml-dl-interview/',
      },
      {
        text: '    → /deep_dives/statistical-genetics/ (Statistical Genetics: Quantitative Traits & Heritability)',
        tone: 'accent',
        href: '/deep_dives/statistical-genetics/',
      },
      {
        text: '    → /deep_dives/gwas/ (Genome-Wide Association Studies: The Mathematical Engine)',
        tone: 'accent',
        href: '/deep_dives/gwas/',
      },
      {
        text: '    → /deep_dives/genomic-data/ (Genomic Data Formats, Alignment & Pipelines)',
        tone: 'accent',
        href: '/deep_dives/genomic-data/',
      },
      {
        text: '    → /deep_dives/single-cell/ (Single-Cell Genomics & Perturbation Modeling)',
        tone: 'accent',
        href: '/deep_dives/single-cell/',
      },
    ];
    const lessonLines: Line[] = (index.deepDives ?? []).slice(0, 14).map((entry) => ({
      text: `      · /deep_dives/${entry.slug}/ (${entry.title})`,
      tone: 'accent',
      href: entry.href,
    }));
    return [
      {
        text: 'DEEPDIVE(1)          Technical Learning Curricula          DEEPDIVE(1)',
        tone: 'dim',
      },
      { text: '' },
      { text: 'NAME', tone: 'accent' },
      {
        text: '    deepdive — machine learning, deep learning and computational-genomics curricula',
      },
      { text: '' },
      { text: 'SYNOPSIS', tone: 'accent' },
      { text: '    deepdive [topic or exact lesson slug]' },
      { text: '' },
      { text: 'DESCRIPTION', tone: 'accent' },
      {
        text: '    Source-driven lessons with derivations, examples, interview questions and study tools.',
      },
      { text: '    Ambiguous topics print choices; an exact collection slug always wins.' },
      { text: '' },
      { text: 'HUBS & CURRICULA', tone: 'accent' },
      ...dynamicHubs,
      ...(lessonLines.length ? [{ text: '' }, { text: 'SAMPLE LESSONS', tone: 'accent' as Tone }, ...lessonLines] : []),
      { text: '' },
      { text: 'SEE ALSO', tone: 'accent' },
      { text: '    gwas(1), paper(1), minimap2(1), fmindex(1), wfa(1), wgt(1)' },
    ];
  }

  if (t === 'papers' || t === 'paper' || t === 'summaries') {
    const paperList = index.papers ?? [];
    const catalogLines: Line[] = paperList.length
      ? paperList.map((p) => ({
          text: `    → ${p.href} (${p.shortTitle} — ${p.venue} ${p.year})`,
          tone: 'accent',
          href: p.href,
        }))
      : [
          { text: '    → /papers/alphagenome/ (AlphaGenome / DeepMind — Nature 2026)', tone: 'accent', href: '/papers/alphagenome/' },
          { text: '    → /papers/borzoi/ (Borzoi / Calico — Nature Genetics 2025)', tone: 'accent', href: '/papers/borzoi/' },
          { text: '    → /papers/borzoi-prime/ (Borzoi Prime / Calico — bioRxiv 2025)', tone: 'accent', href: '/papers/borzoi-prime/' },
          { text: '    → /papers/decima/ (Decima / Genentech — bioRxiv 2024)', tone: 'accent', href: '/papers/decima/' },
          { text: '    → /papers/scooby/ (scooby / TUM & Broad — Nature Methods 2025)', tone: 'accent', href: '/papers/scooby/' },
          { text: '    → /papers/gpnstar/ (GPN-Star / Song Lab — bioRxiv 2025)', tone: 'accent', href: '/papers/gpnstar/' },
          { text: '    → /papers/borzoi-finemapped/ (Borzoi Fine-Mapping / Sniff — bioRxiv 2025)', tone: 'accent', href: '/papers/borzoi-finemapped/' },
          { text: '    → /papers/borzoi-peft/ (Borzoi PEFT / Locon4 — bioRxiv 2025)', tone: 'accent', href: '/papers/borzoi-peft/' },
        ];
    return [
      {
        text: 'PAPERS(1)               Literature Deconstructions               PAPERS(1)',
        tone: 'dim',
      },
      { text: '' },
      { text: 'NAME', tone: 'accent' },
      {
        text: '    papers — technical literature summaries, methodologies, and figure deconstructions',
      },
      { text: '' },
      { text: 'SYNOPSIS', tone: 'accent' },
      {
        text: '    paper [query | slug]    (e.g. `paper alphagenome`, `paper gears`, `paper borzoi`)',
      },
      { text: '' },
      { text: 'DESCRIPTION', tone: 'accent' },
      {
        text: '    Detailed, clear, and mathematically rigorous literature deconstructions of landmark',
      },
      { text: '    computational genomics, foundation models, and regulatory deep learning papers.' },
      { text: '' },
      { text: `CATALOG (${paperList.length || catalogLines.length} SUMMARIES)`, tone: 'accent' },
      { text: '    → /papers/', tone: 'accent', href: '/papers/' },
      ...catalogLines,
      { text: '' },
      { text: 'SEE ALSO', tone: 'accent' },
      { text: '    deepdive(1), gwas(1), ism(1), lifton(1), splam(1)' },
    ];
  }

  if (t === 'lifton') {
    return [
      {
        text: 'LIFTON(1)                  Genomics Software                  LIFTON(1)',
        tone: 'dim',
      },
      { text: '' },
      { text: 'NAME', tone: 'accent' },
      {
        text: '    lifton — accurate and fast gene annotation lift-over combining DNA and protein alignments',
      },
      { text: '' },
      { text: 'SYNOPSIS', tone: 'accent' },
      { text: '    lifton -g <ref.gff3> -o <out.gff3> <target.fa> <ref.fa>' },
      { text: '' },
      { text: 'DESCRIPTION', tone: 'accent' },
      {
        text: '    LiftOn integrates DNA (Liftoff/minimap2) and protein (miniprot) alignments to lift',
      },
      {
        text: '    gene annotations across assemblies with ORF conservation and paralog resolution.',
      },
      { text: '    Published in Genome Research (2025) · doi:10.1101/gr.279620.124.' },
      { text: '' },
      { text: 'SOFTWARE & POST', tone: 'accent' },
      { text: '    → /posts/lifton/', tone: 'accent', href: '/posts/lifton/' },
      { text: '    → https://khchao.com/LiftOn/', tone: 'accent', href: 'https://khchao.com/LiftOn/' },
      { text: '' },
      { text: 'SEE ALSO', tone: 'accent' },
      { text: '    gffbase(1), splam(1), minimap2(1)' },
    ];
  }

  if (t === 'splam') {
    return [
      {
        text: 'SPLAM(1)                   Genomics Software                   SPLAM(1)',
        tone: 'dim',
      },
      { text: '' },
      { text: 'NAME', tone: 'accent' },
      { text: '    splam — deep learning splice junction recognition and alignment cleaner' },
      { text: '' },
      { text: 'SYNOPSIS', tone: 'accent' },
      { text: '    splam extract <alignment.bam> && splam score && splam clean' },
      { text: '' },
      { text: 'DESCRIPTION', tone: 'accent' },
      {
        text: '    Residual CNN analyzing 800-nt flanking sequence around donor and acceptor splice',
      },
      {
        text: '    junctions. Filters spurious spliced alignments to improve downstream transcript assembly.',
      },
      { text: '    Published in Genome Biology (2024) · doi:10.1186/s13059-024-03379-4.' },
      { text: '' },
      { text: 'SOFTWARE & POST', tone: 'accent' },
      { text: '    → /posts/splam/', tone: 'accent', href: '/posts/splam/' },
      { text: '    → https://khchao.com/splam/', tone: 'accent', href: 'https://khchao.com/splam/' },
      { text: '' },
      { text: 'SEE ALSO', tone: 'accent' },
      { text: '    openspliceai(1), spliceai2(1), lifton(1), ghmm(1)' },
    ];
  }

  if (t === 'openspliceai') {
    return [
      {
        text: 'OPENSPLICEAI(1)            Genomics Software            OPENSPLICEAI(1)',
        tone: 'dim',
      },
      { text: '' },
      { text: 'NAME', tone: 'accent' },
      {
        text: '    openspliceai — efficient, modular PyTorch splice-site prediction framework',
      },
      { text: '' },
      { text: 'SYNOPSIS', tone: 'accent' },
      { text: '    openspliceai predict -i <input.fa> -o <out/>' },
      { text: '' },
      { text: 'DESCRIPTION', tone: 'accent' },
      {
        text: '    Modular PyTorch implementation of SpliceAI supporting fast training, calibration,',
      },
      {
        text: '    variant scoring, and easy retraining across human and non-human genomes.',
      },
      { text: '    Published in eLife (2025) · doi:10.7554/eLife.107454.3.' },
      { text: '' },
      { text: 'SOFTWARE, POST & TECHNICAL REPORT', tone: 'accent' },
      { text: '    → /posts/openspliceai/', tone: 'accent', href: '/posts/openspliceai/' },
      {
        text: '    → /reports/full-snv-scoring-technical-report/ (3.33B SNV comparison)',
        tone: 'accent',
        href: '/reports/full-snv-scoring-technical-report/',
      },
      {
        text: '    → https://khchao.com/OpenSpliceAI/',
        tone: 'accent',
        href: 'https://khchao.com/OpenSpliceAI/',
      },
      { text: '' },
      { text: 'SEE ALSO', tone: 'accent' },
      { text: '    spliceai2(1), splicecov(1), splam(1), shorkie(1)' },
    ];
  }

  if (t === 'spliceai2') {
    return [
      { text: 'SPLICEAI2(1)               Genomics Preprint               SPLICEAI2(1)', tone: 'dim' },
      { text: '' },
      { text: 'NAME', tone: 'accent' },
      { text: '    spliceai2 — next-generation sequence-to-splicing modeling (2026 preprint)' },
      { text: '' },
      { text: 'DESCRIPTION', tone: 'accent' },
      { text: '    Advances deep learning splice-site and variant-effect prediction beyond the' },
      { text: '    original SpliceAI architecture. See ~/publications/ for full citation and links.' },
      { text: '' },
      { text: 'PUBLICATIONS', tone: 'accent' },
      { text: '    → /publications/', tone: 'accent', href: '/publications/' },
      { text: '' },
      { text: 'SEE ALSO', tone: 'accent' },
      { text: '    openspliceai(1), splicecov(1), splam(1)' },
    ];
  }

  if (t === 'splicecov') {
    return [
      { text: 'SPLICECOV(1)               Genomics Publication               SPLICECOV(1)', tone: 'dim' },
      { text: '' },
      { text: 'NAME', tone: 'accent' },
      { text: '    splicecov — RNA splicing coverage & isoform analysis (Genes, Oct 2026)' },
      { text: '' },
      { text: 'DESCRIPTION', tone: 'accent' },
      { text: '    Published in Genes (2026). Explores quantitative splicing coverage signals.' },
      { text: '    See ~/publications/ for full metadata, authors, and DOI.' },
      { text: '' },
      { text: 'PUBLICATIONS', tone: 'accent' },
      { text: '    → /publications/', tone: 'accent', href: '/publications/' },
      { text: '' },
      { text: 'SEE ALSO', tone: 'accent' },
      { text: '    openspliceai(1), spliceai2(1), splam(1)' },
    ];
  }

  if (t === 'gffbase') {
    return [
      { text: 'GFFBASE(1)                 Genomics Software                 GFFBASE(1)', tone: 'dim' },
      { text: '' },
      { text: 'NAME', tone: 'accent' },
      { text: '    gffbase — SIMD Rust + DuckDB + PyArrow genomic-annotation engine' },
      { text: '' },
      { text: 'SYNOPSIS', tone: 'accent' },
      { text: '    gffbase [info | query <region> | benchmark]' },
      { text: '' },
      { text: 'DESCRIPTION', tone: 'accent' },
      { text: '    Drop-in high-performance genomic annotation database combining a SIMD Rust' },
      { text: '    GFF3/GTF parser, DuckDB columnar storage, and zero-copy PyArrow handoff.' },
      { text: '' },
      { text: 'LINKS', tone: 'accent' },
      { text: '    → https://khchao.com/gffbase/', tone: 'accent', href: 'https://khchao.com/gffbase/' },
      { text: '    → https://github.com/Kuanhao-Chao/gffbase', tone: 'accent', href: 'https://github.com/Kuanhao-Chao/gffbase' },
      { text: '' },
      { text: 'SEE ALSO', tone: 'accent' },
      { text: '    lifton(1), bedtools(1)' },
    ];
  }

  if (t === 'sangeranalyser') {
    return [
      { text: 'SANGERANALYSER(1)          Bioconductor Software          SANGERANALYSER(1)', tone: 'dim' },
      { text: '' },
      { text: 'NAME', tone: 'accent' },
      { text: '    sangeranalyseR — interactive R/Bioconductor suite for Sanger sequencing' },
      { text: '' },
      { text: 'DESCRIPTION', tone: 'accent' },
      { text: '    Simple, reproducible quality trimming, contig assembly, and Shiny inspection' },
      { text: '    for Sanger sequencing traces. Published in Genome Biology and Evolution (2021)' },
      { text: '    and winner of the Best Poster Award at Bioconductor Conference (Bioc2021).' },
      { text: '' },
      { text: 'LINKS', tone: 'accent' },
      { text: '    → /posts/sangeranalyser/', tone: 'accent', href: '/posts/sangeranalyser/' },
      { text: '    → https://sangeranalyser.readthedocs.io/en/latest/', tone: 'accent', href: 'https://sangeranalyser.readthedocs.io/en/latest/' },
    ];
  }

  if (t === 'cellularai' || t === 'vcc' || t === 'virtualcell' || t === 'virtual-cell') {
    return [
      { text: 'CELLULARAI(1)              2026 Virtual Cell Challenge              CELLULARAI(1)', tone: 'dim' },
      { text: '' },
      { text: 'NAME', tone: 'accent' },
      { text: '    cellularai — 1st place in Arc Institute’s 2026 Virtual Cell Challenge' },
      { text: '' },
      { text: 'DESCRIPTION', tone: 'accent' },
      { text: '    As part of Illumina’s BioInsight AI Lab team, Kuan-Hao Chao helped evaluate' },
      { text: '    large virtual cell foundation models for Arc Institute’s 2026 Virtual Cell' },
      { text: '    Challenge, where the lab took 1st place with CellularAI (Nov 2026).' },
      { text: '' },
      { text: 'LINKS', tone: 'accent' },
      { text: '    → /news/', tone: 'accent', href: '/news/' },
      {
        text: '    → Illumina press release',
        tone: 'accent',
        href: 'https://www.illumina.com/company/news-center/press-releases/press-release-details.html?newsid=29411',
      },
      {
        text: '    → About CellularAI',
        tone: 'accent',
        href: 'https://www.illumina.com/science/genomics-research/articles/introducing-the-cellularai-algorithm--predicting-single-cell-res.html',
      },
    ];
  }

  if (t === 'shorkie') {
    return [
      {
        text: 'SHORKIE(1)                 Genomics Software                 SHORKIE(1)',
        tone: 'dim',
      },
      { text: '' },
      { text: 'NAME', tone: 'accent' },
      { text: '    shorkie — yeast RNA-seq coverage predictor powered by a fungal DNA language model' },
      { text: '' },
      { text: 'SYNOPSIS', tone: 'accent' },
      { text: '    shorkie predict --seq <dna.fa>' },
      { text: '' },
      { text: 'DESCRIPTION', tone: 'accent' },
      { text: '    Hybrid Conv-Transformer fine-tuned from Shorkie_LM (pretrained across 165' },
      { text: '    Saccharomycetales fungal genomes) to predict 5,215 yeast RNA-seq tracks.' },
      { text: '    Reviewed preprint in eLife · doi:10.7554/eLife.112217.1.' },
      { text: '' },
      { text: 'IN-BROWSER LABS', tone: 'accent' },
      { text: '    → /shorkie-lab/ — Shorkie Lab hub & model overview', tone: 'accent', href: '/shorkie-lab/' },
      { text: '    → /shorkie-lab/genome/ — interactive yeast Genome Browser', tone: 'accent', href: '/shorkie-lab/genome/' },
      { text: '    → /shorkie-lab/shorkie/ — expression model attribution & ISM', tone: 'accent', href: '/shorkie-lab/shorkie/' },
      { text: '    → /shorkie-lab/shorkie_lm/ — masked fungal DNA language model', tone: 'accent', href: '/shorkie-lab/shorkie_lm/' },
      { text: '    → /shorkie-lab/attention/ — multi-head Attention Studio', tone: 'accent', href: '/shorkie-lab/attention/' },
      { text: '' },
      { text: 'SOFTWARE & POST', tone: 'accent' },
      { text: '    → /posts/shorkie/', tone: 'accent', href: '/posts/shorkie/' },
      { text: '' },
      { text: 'SEE ALSO', tone: 'accent' },
      { text: '    openspliceai(1), splam(1), shorkielab(1)' },
    ];
  }

  if (t === 'shorkielab') {
    return [
      {
        text: 'SHORKIELAB(1)              Interactive Tools              SHORKIELAB(1)',
        tone: 'dim',
      },
      { text: '' },
      { text: 'NAME', tone: 'accent' },
      { text: '    shorkielab — in-browser neural interpretability & yeast genome browser for Shorkie' },
      { text: '' },
      { text: 'DESCRIPTION', tone: 'accent' },
      { text: '    Run the published Shorkie and Shorkie_LM ONNX checkpoints directly in the browser.' },
      { text: '    Expression model: 16,384 bp → 896 bins × 5,215 tracks.' },
      { text: '    Language model: masked DNA LM trained on 165 Saccharomycetales genomes.' },
      { text: '' },
      { text: 'METHODS', tone: 'accent' },
      { text: '    Attribution: Saliency, Input × Gradient, SmoothGrad, Integrated Gradients, ISM' },
      { text: '    Analysis:    Occlusion mapping, layer traceback, TF knockout assays, attention maps' },
      { text: '    Browser:     Whole-genome yeast explorer under Shorkie_LM constraint' },
      { text: '' },
      { text: 'LAUNCH', tone: 'accent' },
      { text: '    → /shorkie-lab/', tone: 'accent', href: '/shorkie-lab/' },
      { text: '    → /shorkie-lab/genome/ (yeast genome browser)', tone: 'accent', href: '/shorkie-lab/genome/' },
      { text: '    → /shorkie-lab/shorkie/ (expression model)', tone: 'accent', href: '/shorkie-lab/shorkie/' },
      { text: '    → /shorkie-lab/shorkie_lm/ (language model)', tone: 'accent', href: '/shorkie-lab/shorkie_lm/' },
      { text: '    → /shorkie-lab/attention/ (attention studio)', tone: 'accent', href: '/shorkie-lab/attention/' },
      { text: '' },
      { text: 'SEE ALSO', tone: 'accent' },
      { text: '    shorkie(1), openspliceai(1), ism(1)' },
    ];
  }

  if (t === 'git') {
    return [
      { text: 'GIT(1)                     khcOS Manual                     GIT(1)', tone: 'dim' },
      { text: '' },
      { text: 'NAME', tone: 'accent' },
      { text: '    git — academic version control & career commit graph' },
      { text: '' },
      { text: 'SYNOPSIS', tone: 'accent' },
      { text: '    git [log | tree | status | branch | diff]' },
      { text: '' },
      { text: 'DESCRIPTION', tone: 'accent' },
      { text: '    Inspects the academic commit history, research milestones, software releases,' },
      { text: '    and active branches across Kuan-Hao Chao’s research career.' },
      { text: '' },
      { text: 'SEE ALSO', tone: 'accent' },
      { text: '    cv(1), publications(1), software(1)' },
    ];
  }

  if (t === 'tview' || t === 'samtools') {
    return [
      {
        text: 'TVIEW(1)                   Genomics Alignment                   TVIEW(1)',
        tone: 'dim',
      },
      { text: '' },
      { text: 'NAME', tone: 'accent' },
      { text: '    tview — text alignment viewer for BAM sequence alignments (samtools tview)' },
      { text: '' },
      { text: 'SYNOPSIS', tone: 'accent' },
      { text: '    tview [locus | gene]' },
      { text: '' },
      { text: 'DESCRIPTION', tone: 'accent' },
      { text: '    Displays reference genome sequence, consensus track, and aligned paired reads' },
      { text: '    with highlighted SNPs, insertions (+), and deletions (-).' },
      { text: '' },
      { text: 'SEE ALSO', tone: 'accent' },
      { text: '    samtools(1), align(1)' },
    ];
  }

  if (t === 'duel' || t === 'race' || t === 'benchmark') {
    return [
      {
        text: 'DUEL(1)                     Genomics Benchmarks                     DUEL(1)',
        tone: 'dim',
      },
      { text: '' },
      { text: 'NAME', tone: 'accent' },
      { text: '    duel — Algorithm Duel: Needleman-Wunsch DP vs Wavefront Alignment (WFA)' },
      { text: '' },
      { text: 'SYNOPSIS', tone: 'accent' },
      { text: '    duel [seq1] [seq2]' },
      { text: '' },
      { text: 'DESCRIPTION', tone: 'accent' },
      {
        text: '    Interactive head-to-head performance duel and synchronized pseudocode debugger',
      },
      { text: '    comparing classical O(N²) dynamic programming against diagonal WFA O(s·d).' },
      { text: '' },
      { text: 'INTERACTIVE ARENA', tone: 'accent' },
      { text: '    → /algorithms/duel/', tone: 'accent', href: '/algorithms/duel/' },
      { text: '' },
      { text: 'SEE ALSO', tone: 'accent' },
      { text: '    pairwise(1), wfa(1)' },
    ];
  }

  if (t === 'ism' || t === 'mutagenesis' || t === 'splice') {
    return [
      {
        text: 'ISM(1)                   Genomic Deep Learning                   ISM(1)',
        tone: 'dim',
      },
      { text: '' },
      { text: 'NAME', tone: 'accent' },
      { text: '    ism — In Silico Mutagenesis & Splice Deep Learning (OpenSpliceAI / Splam)' },
      { text: '' },
      { text: 'SYNOPSIS', tone: 'accent' },
      { text: '    ism [sequence]' },
      { text: '' },
      { text: 'DESCRIPTION', tone: 'accent' },
      {
        text: '    Interactive 4×L single-nucleotide mutation matrix, ΔScore variant effect predictions,',
      },
      { text: '    and position importance sequence logos for deep learning splice models.' },
      { text: '' },
      { text: 'INTERACTIVE VISUALIZER', tone: 'accent' },
      { text: '    → /algorithms/ism/', tone: 'accent', href: '/algorithms/ism/' },
      { text: '' },
      { text: 'SEE ALSO', tone: 'accent' },
      { text: '    openspliceai(1), splam(1)' },
    ];
  }

  return null;
}

export const COMMANDS: Record<string, Cmd> = {
  help: {
    summary: 'list available commands or inspect one (`help <cmd>`)',
    usage: 'help [command]',
    run: ({ args }) => {
      if (args.length) {
        const raw = args[0].toLowerCase();
        const target = ALIASES[raw]?.split(/\s+/)[0] ?? raw;
        const cmd = COMMANDS[target];
        if (!cmd) return err(`help: no help topic matches '${args[0]}'`);
        return [
          { text: `${target}${raw !== target ? ` (alias: ${raw})` : ''}`, tone: 'head' },
          { text: `  ${cmd.summary}` },
          ...(cmd.usage ? [{ text: `  Usage: ${cmd.usage}`, tone: 'accent' as Tone }] : []),
        ];
      }
      const groups: [string, string[]][] = [
        [
          'profile & content',
          [
            'recent',
            'about',
            'publications',
            'software',
            'labs',
            'reports',
            'talks',
            'teaching',
            'posts',
            'research',
            'papers',
            'honors',
            'news',
            'cv',
            'projects',
            'contact',
            'socials',
          ],
        ],
        [
          'filesystem & search',
          [
            'ls',
            'cd',
            'pwd',
            'cat',
            'head',
            'tail',
            'wc',
            'sort',
            'uniq',
            'less',
            'tree',
            'find',
            'grep',
            'git',
          ],
        ],
        [
          'genomics & algorithms',
          [
            'gwas',
            'align',
            'duel',
            'minimap2',
            'fmindex',
            'wfa',
            'debruijn',
            'stringgraph',
            'phmm',
            'ghmm',
            'ism',
            'tview',
            'samtools',
            'seqkit',
            'gffbase',
            'fastqc',
            'codon',
            'bedtools',
            'blastn',
            'splice',
            'deepdive',
          ],
        ],
        [
          'system & appearance',
          [
            'man',
            'neofetch',
            'uname',
            'uptime',
            'top',
            'date',
            'cal',
            'curl',
            'env',
            'theme',
            'crt',
            'sound',
            'history',
            'clear',
            'echo',
          ],
        ],
        ['toys & games', ['cowsay', 'fortune', 'matrix', 'games', 'snake', 'tetris', 'eggs']],
        ['navigate & ai', ['open', 'ask', 'chat', 'exit']],
      ];
      const lines: Line[] = [
        { text: 'khcOS shell — a navigable CLI over everything on this site.', tone: 'head' },
        { text: '' },
      ];
      for (const [group, names] of groups) {
        lines.push({ text: `  ${group}`, tone: 'accent' });
        for (const name of names) {
          lines.push({ text: `    ${name.padEnd(14)} ${COMMANDS[name]?.summary ?? ''}` });
        }
        lines.push({ text: '' });
      }
      lines.push(
        {
          text: '  Tab / → completes, ↑/↓ history, pipes `|` chain filters (`grep`, `head`, `wc`, `sort`).',
          tone: 'dim',
        },
        {
          text: '  Try: `recent` · `man cellularai` · `paper alphagenome` · `cat ~/news.txt | grep 2026`',
          tone: 'dim',
          actions: [
            { label: 'recent', cmd: 'recent' },
            { label: 'man cellularai', cmd: 'man cellularai' },
            { label: 'labs', cmd: 'labs' },
            { label: 'reports', cmd: 'reports' },
            { label: 'neofetch', cmd: 'neofetch' },
          ],
        }
      );
      return lines;
    },
  },

  ls: {
    summary: 'list directory contents',
    usage: 'ls [-l] [-a] [path]',
    needsIndex: true,
    run: ({ index, state, args, flags, columns }) => {
      // `.`, not undefined: a bare `ls` lists the *working* directory, whereas
      // resolvePath treats a missing argument as "go home" (which is what `cd` wants).
      const path = resolvePath(state.cwd, args[0] ?? '.');
      const entries = listDir(index, path, flags.has('a'));
      if (!entries) {
        return index.fs[path]
          ? [{ text: baseOf(path) }]
          : err(`ls: cannot access '${args[0] ?? path}': No such file or directory`);
      }
      if (!flags.has('l')) {
        if (columns < 60) return entries.map((e) => ({ text: e.dir ? `${e.name}/` : e.name }));
        return [{ text: entries.map((e) => (e.dir ? `${e.name}/` : e.name)).join('   ') }];
      }
      if (columns < 72) {
        return entries.flatMap((e) => [
          {
            text: `${e.dir ? 'd' : '-'}  ${USER}  ${e.dir ? '-' : String(index.fs[e.path].body.length).padStart(6)}  ${e.dir ? `${e.name}/` : e.name}`,
          },
          ...(e.title && !e.dir ? [{ text: `    — ${e.title}`, tone: 'dim' as Tone }] : []),
        ]);
      }
      return entries.map((e) => ({
        text: `${e.dir ? 'drwxr-xr-x' : '-rw-r--r--'}  ${USER}  ${(e.dir ? '-' : String(index.fs[e.path].body.length)).padStart(6)}  ${e.dir ? `${e.name}/` : e.name}${e.title && !e.dir ? `  — ${e.title}` : ''}`,
      }));
    },
  },

  cd: {
    summary: 'change the working directory',
    usage: 'cd [path]',
    needsIndex: true,
    run: ({ index, state, args }) => {
      const path = resolvePath(state.cwd, args[0]);
      if (!directories(index).has(path)) {
        return err(`cd: ${args[0] ?? path}: No such file or directory`);
      }
      state.cwd = path;
      return [];
    },
  },

  pwd: { summary: 'print the working directory', run: ({ state }) => [{ text: state.cwd }] },

  cat: {
    summary: 'print a file',
    usage: 'cat <file>',
    needsIndex: true,
    run: ({ index, state, args }) => {
      if (!args.length) return err('cat: missing operand');
      const lines: Line[] = [];
      for (const arg of args) {
        const path = resolvePath(state.cwd, arg);
        const node = index.fs[path];
        if (!node) {
          lines.push(...err(`cat: ${arg}: No such file or directory`));
          continue;
        }
        lines.push(...bodyLines(node.body));
        if (node.href) {
          lines.push({ text: '' }, { text: `→ ${node.href}`, tone: 'accent', href: node.href });
        }
      }
      return lines;
    },
  },

  head: {
    summary: 'output the first part of files',
    usage: 'head [-n lines] <file>',
    needsIndex: true,
    run: ({ index, state, argv }) => {
      let n = 10;
      const fileArgs: string[] = [];
      const rest = argv.slice(1);
      for (let i = 0; i < rest.length; i++) {
        if (rest[i] === '-n' && rest[i + 1]) {
          n = Math.max(1, parseInt(rest[i + 1], 10) || 10);
          i++;
        } else if (/^-n\d+$/.test(rest[i])) {
          n = Math.max(1, parseInt(rest[i].slice(2), 10) || 10);
        } else if (/^-\d+$/.test(rest[i])) {
          n = Math.max(1, parseInt(rest[i].slice(1), 10) || 10);
        } else {
          fileArgs.push(rest[i]);
        }
      }
      if (!fileArgs.length) return err('head: missing file operand');
      const lines: Line[] = [];
      for (const arg of fileArgs) {
        const path = resolvePath(state.cwd, arg);
        const node = index.fs[path];
        if (!node) {
          lines.push(...err(`head: cannot open '${arg}' for reading: No such file or directory`));
          continue;
        }
        const rawLines = node.body.split('\n');
        lines.push(...bodyLines(rawLines.slice(0, n).join('\n')));
      }
      return lines;
    },
  },

  tail: {
    summary: 'output the last part of files',
    usage: 'tail [-n lines] <file>',
    needsIndex: true,
    run: ({ index, state, argv }) => {
      let n = 10;
      const fileArgs: string[] = [];
      const rest = argv.slice(1);
      for (let i = 0; i < rest.length; i++) {
        if (rest[i] === '-n' && rest[i + 1]) {
          n = Math.max(1, parseInt(rest[i + 1], 10) || 10);
          i++;
        } else if (/^-n\d+$/.test(rest[i])) {
          n = Math.max(1, parseInt(rest[i].slice(2), 10) || 10);
        } else if (/^-\d+$/.test(rest[i])) {
          n = Math.max(1, parseInt(rest[i].slice(1), 10) || 10);
        } else {
          fileArgs.push(rest[i]);
        }
      }
      if (!fileArgs.length) return err('tail: missing file operand');
      const lines: Line[] = [];
      for (const arg of fileArgs) {
        const path = resolvePath(state.cwd, arg);
        const node = index.fs[path];
        if (!node) {
          lines.push(...err(`tail: cannot open '${arg}' for reading: No such file or directory`));
          continue;
        }
        const rawLines = node.body.split('\n');
        lines.push(...bodyLines(rawLines.slice(-n).join('\n')));
      }
      return lines;
    },
  },

  wc: {
    summary: 'print newline, word, and byte counts',
    usage: 'wc [-l|-w|-c] <file>',
    needsIndex: true,
    run: ({ index, state, args, flags }) => {
      if (!args.length) return err('wc: missing file operand');
      const lines: Line[] = [];
      for (const arg of args) {
        const path = resolvePath(state.cwd, arg);
        const node = index.fs[path];
        if (!node) {
          lines.push(...err(`wc: ${arg}: No such file or directory`));
          continue;
        }
        const l = node.body.split('\n').length;
        const w = node.body.trim() ? node.body.trim().split(/\s+/).length : 0;
        const c = new TextEncoder().encode(node.body).length;
        const parts: string[] = [];
        if (flags.has('l')) parts.push(String(l).padStart(7));
        if (flags.has('w')) parts.push(String(w).padStart(7));
        if (flags.has('c') || flags.has('m')) parts.push(String(c).padStart(7));
        if (!parts.length)
          parts.push(String(l).padStart(7), String(w).padStart(7), String(c).padStart(7));
        lines.push({ text: `${parts.join(' ')} ${arg}` });
      }
      return lines;
    },
  },

  sort: {
    summary: 'sort lines of text files',
    usage: 'sort [-r] <file>',
    needsIndex: true,
    run: ({ index, state, argv }) => {
      const rest = argv.slice(1);
      const reverse = rest.includes('-r');
      const files = rest.filter((f) => !f.startsWith('-'));
      if (!files.length) return err('sort: missing file operand');
      const lines: Line[] = [];
      for (const arg of files) {
        const path = resolvePath(state.cwd, arg);
        const node = index.fs[path];
        if (!node) {
          lines.push(...err(`sort: cannot read '${arg}': No such file or directory`));
          continue;
        }
        const raw = node.body.split('\n');
        raw.sort((a, b) => a.localeCompare(b));
        if (reverse) raw.reverse();
        lines.push(...bodyLines(raw.join('\n')));
      }
      return lines;
    },
  },

  uniq: {
    summary: 'report or omit repeated lines',
    usage: 'uniq <file>',
    needsIndex: true,
    run: ({ index, state, argv }) => {
      const rest = argv.slice(1);
      const files = rest.filter((f) => !f.startsWith('-'));
      if (!files.length) return err('uniq: missing file operand');
      const lines: Line[] = [];
      for (const arg of files) {
        const path = resolvePath(state.cwd, arg);
        const node = index.fs[path];
        if (!node) {
          lines.push(...err(`uniq: cannot read '${arg}': No such file or directory`));
          continue;
        }
        const raw = node.body.split('\n');
        const unique: string[] = [];
        for (let i = 0; i < raw.length; i++) {
          if (i === 0 || raw[i] !== raw[i - 1]) unique.push(raw[i]);
        }
        lines.push(...bodyLines(unique.join('\n')));
      }
      return lines;
    },
  },

  less: {
    summary: 'view file contents with paging',
    usage: 'less <file>',
    needsIndex: true,
    run: ({ index, state, args }) => {
      if (!args.length) return err('less: missing file operand');
      return COMMANDS.cat.run({
        state,
        index,
        argv: ['cat', ...args],
        args,
        flags: new Set(),
        now: new Date(),
        columns: 80,
        narrow: false,
      });
    },
  },

  more: {
    summary: 'view file contents with paging',
    usage: 'more <file>',
    needsIndex: true,
    run: ({ index, state, args }) => {
      if (!args.length) return err('more: missing file operand');
      return COMMANDS.cat.run({
        state,
        index,
        argv: ['cat', ...args],
        args,
        flags: new Set(),
        now: new Date(),
        columns: 80,
        narrow: false,
      });
    },
  },

  tree: {
    summary: 'show the directory tree',
    needsIndex: true,
    run: ({ index, state, args }) => {
      const root = resolvePath(state.cwd, args[0] ?? '.');
      if (!directories(index).has(root)) return err(`tree: ${args[0] ?? root}: Not a directory`);
      const lines: Line[] = [{ text: shortCwd(root), tone: 'accent' }];
      let files = 0;
      let dirs = 0;
      const walk = (dir: string, prefix: string) => {
        const entries = listDir(index, dir) ?? [];
        entries.forEach((e, i) => {
          const last = i === entries.length - 1;
          lines.push({
            text: `${prefix}${last ? '└── ' : '├── '}${e.dir ? `${e.name}/` : e.name}`,
          });
          if (e.dir) {
            dirs++;
            walk(e.path, `${prefix}${last ? '    ' : '│   '}`);
          } else files++;
        });
      };
      walk(root, '');
      lines.push({ text: '' }, { text: `${dirs} directories, ${files} files`, tone: 'dim' });
      return lines;
    },
  },

  find: {
    summary: 'find files whose name matches',
    usage: 'find <pattern>',
    needsIndex: true,
    run: ({ index, args }) => {
      if (!args.length) return err('find: missing pattern');
      const needle = args.join(' ').toLowerCase();
      const found = Object.keys(index.fs)
        .filter((p) => p.toLowerCase().includes(needle))
        .sort();
      return found.length
        ? found.map((p) => ({ text: p.replace(HOME, '~') }))
        : [{ text: 'No files matched.', tone: 'dim' }];
    },
  },

  grep: {
    summary: 'search the corpus for a pattern',
    usage: 'grep <pattern>',
    needsIndex: true,
    run: ({ index, args }) => {
      if (!args.length) return err('grep: missing pattern');
      return hitLines(search(index, args.join(' '), 8));
    },
  },

  whoami: {
    summary: 'print the current user',
    needsIndex: true,
    run: ({ index }) => [
      { text: USER },
      {
        text: `${index.identity.name} (${index.identity.nameZh}) — ${index.identity.role}`,
        tone: 'dim',
      },
    ],
  },

  about: {
    summary: 'a short biography',
    needsIndex: true,
    run: ({ index }) => fileLines(index, `${HOME}/about.txt`),
  },

  contact: {
    summary: 'how to reach me',
    needsIndex: true,
    run: ({ index }) => fileLines(index, `${HOME}/contact.txt`),
  },

  news: {
    summary: 'recent updates',
    needsIndex: true,
    run: ({ index }) => [
      ...fileLines(index, `${HOME}/news.txt`),
      { text: '' },
      { text: '→ /news/', tone: 'accent', href: '/news/' },
    ],
  },

  publications: {
    summary: 'list publications with direct links',
    needsIndex: true,
    run: ({ index }) => {
      const pubs = Object.entries(index.fs)
        .filter(([p]) => p.startsWith(`${HOME}/publications/`))
        .map(([, node]) => node);
      const lines: Line[] = [{ text: 'PUBLICATIONS', tone: 'head' }, { text: '' }];
      for (const pub of pubs) {
        lines.push({ text: pub.title, tone: 'accent' }, ...bodyLines(pub.body, 'dim'));
        if (pub.href) lines.push({ text: `→ ${pub.href}`, tone: 'accent', href: pub.href });
        lines.push({ text: '' });
      }
      return lines;
    },
  },

  software: {
    summary: 'list open-source research software',
    needsIndex: true,
    run: ({ index }) => {
      const tools = Object.entries(index.fs)
        .filter(([p]) => p.startsWith(`${HOME}/software/`))
        .map(([, node]) => node);
      const lines: Line[] = [{ text: 'RESEARCH SOFTWARE', tone: 'head' }, { text: '' }];
      for (const tool of tools) {
        lines.push({ text: tool.title, tone: 'accent' }, ...bodyLines(tool.body, 'dim'));
        if (tool.href) lines.push({ text: `→ ${tool.href}`, tone: 'accent', href: tool.href });
        lines.push({ text: '' });
      }
      return lines;
    },
  },

  talks: {
    summary: 'list presentations and talks',
    needsIndex: true,
    run: ({ index }) => {
      const talksList = Object.entries(index.fs)
        .filter(([p]) => p.startsWith(`${HOME}/talks/`))
        .map(([, node]) => node);
      const lines: Line[] = [{ text: 'TALKS & PRESENTATIONS', tone: 'head' }, { text: '' }];
      for (const talk of talksList.slice(0, 10)) {
        lines.push({ text: talk.title, tone: 'accent' }, ...bodyLines(talk.body, 'dim'), {
          text: '',
        });
      }
      lines.push({ text: '→ /talks/ for all talks & slides', tone: 'accent', href: '/talks/' });
      return lines;
    },
  },

  posts: {
    summary: 'list technical blog posts',
    needsIndex: true,
    run: ({ index }) => {
      const postList = Object.entries(index.fs)
        .filter(([p]) => p.startsWith(`${HOME}/posts/`))
        .map(([, node]) => node);
      const lines: Line[] = [
        { text: 'BLOG POSTS & TECHNICAL DEEP DIVES', tone: 'head' },
        { text: '' },
      ];
      for (const post of postList) {
        lines.push({ text: post.title, tone: 'accent' });
        if (post.href) lines.push({ text: `→ ${post.href}`, tone: 'accent', href: post.href });
        lines.push({ text: '' });
      }
      return lines;
    },
  },

  research: {
    summary: 'list research focus areas',
    needsIndex: true,
    run: ({ index }) => {
      const rList = Object.entries(index.fs)
        .filter(([p]) => p.startsWith(`${HOME}/research/`))
        .map(([, node]) => node);
      const lines: Line[] = [{ text: 'RESEARCH THEMES', tone: 'head' }, { text: '' }];
      for (const r of rList) {
        lines.push({ text: r.title, tone: 'accent' });
        if (r.href) lines.push({ text: `→ ${r.href}`, tone: 'accent', href: r.href });
        lines.push({ text: '' });
      }
      return lines;
    },
  },

  recent: {
    summary: 'latest 2026 highlights across news, papers, posts, and reports',
    needsIndex: true,
    run: ({ index }) => {
      const id = index.identity;
      const lines: Line[] = [
        { text: `RECENT HIGHLIGHTS — ${id.name}`, tone: 'head' },
        { text: `${id.role}`, tone: 'dim' },
        { text: '' },
      ];
      const newsItems = index.recentNews ?? [];
      if (newsItems.length) {
        lines.push({ text: 'LATEST NEWS', tone: 'accent' });
        for (const item of newsItems.slice(0, 4)) {
          const cat = item.category ? `[${item.category}] ` : '';
          lines.push({ text: `  ${item.date}  ${cat}${item.title}`, tone: 'head' });
          if (item.summary) lines.push({ text: `    ${item.summary}`, tone: 'dim' });
        }
        lines.push({ text: '  → /news/', tone: 'accent', href: '/news/' }, { text: '' });
      } else if (index.fs[`${HOME}/news.txt`]) {
        lines.push(
          { text: 'LATEST NEWS', tone: 'accent' },
          ...bodyLines(index.fs[`${HOME}/news.txt`].body.split('\n').slice(0, 5).join('\n')),
          { text: '  → /news/', tone: 'accent', href: '/news/' },
          { text: '' }
        );
      }

      const pubs = Object.entries(index.fs)
        .filter(([p]) => p.startsWith(`${HOME}/publications/`))
        .slice(0, 3);
      if (pubs.length) {
        lines.push({ text: 'RECENT PUBLICATIONS', tone: 'accent' });
        for (const [, node] of pubs) {
          const venueLine = node.body.split('\n').find((l) => l.startsWith('Venue:')) ?? '';
          lines.push({ text: `  ${node.title}`, tone: 'head', href: node.href });
          if (venueLine) lines.push({ text: `    ${venueLine.replace(/^Venue:\s*/, '')}`, tone: 'dim' });
        }
        lines.push({ text: '  → /publications/', tone: 'accent', href: '/publications/' }, { text: '' });
      }

      if (index.latest?.report) {
        lines.push(
          { text: 'PUBLIC TECHNICAL REPORT', tone: 'accent' },
          { text: `  ${index.latest.report.date}  ${index.latest.report.title}`, href: index.latest.report.href },
          { text: '' }
        );
      }

      lines.push({
        text: '  Explore more: pubs · software · labs · honors · git log · neofetch',
        tone: 'dim',
        actions: [
          { label: 'publications', cmd: 'publications' },
          { label: 'software', cmd: 'software' },
          { label: 'labs', cmd: 'labs' },
          { label: 'honors', cmd: 'honors' },
          { label: 'git log', cmd: 'git log' },
        ],
      });
      return lines;
    },
  },

  labs: {
    summary: 'list interactive labs, browsers, and tools',
    needsIndex: true,
    run: ({ index }) => {
      const labNodes = Object.entries(index.fs)
        .filter(([p]) => p.startsWith(`${HOME}/labs/`))
        .map(([, node]) => node);
      const lines: Line[] = [{ text: 'INTERACTIVE LABS & TOOLS', tone: 'head' }, { text: '' }];
      if (labNodes.length) {
        for (const node of labNodes) {
          const sub = node.body.split('\n').find((l, i) => i > 0 && l.trim() && !l.startsWith('URL:')) ?? '';
          lines.push({ text: node.title, tone: 'accent', href: node.href });
          if (sub) lines.push({ text: `  ${sub}`, tone: 'dim' });
          if (node.href) lines.push({ text: `  → ${node.href}`, tone: 'dim', href: node.href });
          lines.push({ text: '' });
        }
      } else {
        lines.push(
          { text: 'Genome Browser — /shorkie-lab/genome/', tone: 'accent', href: '/shorkie-lab/genome/' },
          { text: 'Shorkie Lab — /shorkie-lab/', tone: 'accent', href: '/shorkie-lab/' },
          { text: 'Algorithms — /algorithms/', tone: 'accent', href: '/algorithms/' },
          { text: 'Terminal — /terminal/', tone: 'accent', href: '/terminal/' }
        );
      }
      return lines;
    },
  },

  teaching: {
    summary: 'list teaching experience and mentorship',
    needsIndex: true,
    run: ({ index }) => {
      const courses = Object.entries(index.fs)
        .filter(([p]) => p.startsWith(`${HOME}/teaching/`))
        .map(([, node]) => node);
      const lines: Line[] = [{ text: 'TEACHING & MENTORSHIP', tone: 'head' }, { text: '' }];
      for (const course of courses) {
        lines.push({ text: course.title, tone: 'accent' }, ...bodyLines(course.body, 'dim'), { text: '' });
      }
      const mentorNode = index.fs[`${HOME}/cv/mentorship.txt`];
      if (mentorNode) {
        lines.push({ text: 'MENTORSHIP', tone: 'accent' }, ...bodyLines(mentorNode.body), { text: '' });
      }
      lines.push({ text: '→ /teaching/', tone: 'accent', href: '/teaching/' });
      return lines;
    },
  },

  honors: {
    summary: 'list honors, prizes, and competition awards',
    needsIndex: true,
    run: ({ index }) => {
      const lines: Line[] = [{ text: 'HONORS & AWARDS', tone: 'head' }, { text: '' }];
      const awardNews = index.awardNews ?? [];
      if (awardNews.length) {
        lines.push({ text: 'RECENT AWARD HIGHLIGHTS', tone: 'accent' });
        for (const item of awardNews.slice(0, 5)) {
          lines.push({ text: `  ${item.date}  ${item.title}`, tone: 'ok', href: item.link ?? item.href });
          if (item.summary) lines.push({ text: `    ${item.summary}`, tone: 'dim' });
        }
        lines.push({ text: '' });
      }
      const honorsNode = index.fs[`${HOME}/cv/honors.txt`];
      if (honorsNode) {
        lines.push({ text: 'CV HONORS', tone: 'accent' }, ...bodyLines(honorsNode.body), { text: '' });
      }
      lines.push({ text: '→ /cv/ and /news/', tone: 'accent', href: '/cv/' });
      return lines;
    },
  },

  reports: {
    summary: 'view public technical reports',
    needsIndex: true,
    run: ({ index }) => {
      const repNodes = Object.entries(index.fs)
        .filter(([p]) => p.startsWith(`${HOME}/reports/`))
        .map(([, node]) => node);
      const lines: Line[] = [{ text: 'PUBLIC TECHNICAL REPORTS', tone: 'head' }, { text: '' }];
      if (repNodes.length) {
        for (const rep of repNodes) {
          lines.push({ text: rep.title, tone: 'accent', href: rep.href }, ...bodyLines(rep.body, 'dim'));
          if (rep.href) lines.push({ text: `→ ${rep.href}`, tone: 'accent', href: rep.href });
          lines.push({ text: '' });
        }
        return lines;
      }
      lines.push(
        {
          text: 'Genome-wide comparison of predicted splicing effects between OpenSpliceAI and SpliceAI (Sep 2026)',
          tone: 'accent',
          href: '/reports/full-snv-scoring-technical-report/',
        },
        {
          text: '  Compares predicted variant effects across 3,334,708,099 matched genic SNV annotations.',
          tone: 'dim',
        },
        {
          text: '→ /reports/full-snv-scoring-technical-report/',
          tone: 'accent',
          href: '/reports/full-snv-scoring-technical-report/',
        }
      );
      return lines;
    },
  },

  projects: {
    summary: 'list research and software projects',
    needsIndex: true,
    run: ({ index }) => [
      ...fileLines(index, `${HOME}/projects.txt`),
      { text: '' },
      { text: '→ /projects/', tone: 'accent', href: '/projects/' },
    ],
  },

  socials: {
    summary: 'links to social and scholarly profiles',
    needsIndex: true,
    run: ({ index }) => {
      const lines: Line[] = [{ text: 'SCHOLAR & SOCIAL PROFILES', tone: 'head' }, { text: '' }];
      for (const s of index.identity.socials) {
        lines.push({ text: `  ${s.label.padEnd(16)} ${s.href}`, href: s.href });
      }
      return lines;
    },
  },

  cv: {
    summary: 'experience, education, honors, mentorship, and peer review',
    usage: 'cv [experience|education|honors|mentorship|reviewing]',
    needsIndex: true,
    run: ({ index, args }) => {
      const allSections = ['experience', 'education', 'honors', 'mentorship', 'reviewing'];
      const wanted = args[0]?.toLowerCase();
      const sections = wanted
        ? allSections.filter((s) => s.startsWith(wanted))
        : allSections;
      if (wanted && !sections.length) {
        return err(`cv: unknown section '${args[0]}' (try: ${allSections.join(', ')})`);
      }
      const lines: Line[] = [];
      for (const name of sections) {
        const node = index.fs[`${HOME}/cv/${name}.txt`];
        if (!node) continue;
        lines.push({ text: node.title.toUpperCase(), tone: 'accent' }, ...bodyLines(node.body), {
          text: '',
        });
      }
      lines.push({ text: '→ /cv/ for the full CV & PDF', tone: 'accent', href: '/cv/' });
      return lines;
    },
  },

  man: {
    summary: 'manual page for an algorithm, tool, or topic',
    usage: 'man <topic|algorithm|tool>',
    needsIndex: true,
    run: ({ index, args }) => {
      if (!args.length)
        return err(
          'What manual page do you want? Try `man khc`, `man minimap2`, `man wfa`, `man lifton`, or `man debruijn`.'
        );
      const topic = args.join(' ').toLowerCase();

      const specificMan = getSpecificManPage(topic, index);
      if (specificMan) return specificMan;

      const hits = search(index, topic, 1);
      if (!hits.length) return err(`No manual entry for ${topic}`);
      const node = index.fs[hits[0].chunk.path];
      return node
        ? [
            { text: `${hits[0].chunk.title.toUpperCase()}`, tone: 'accent' },
            { text: '' },
            ...bodyLines(node.body),
          ]
        : hitLines(hits);
    },
  },

  which: {
    summary: 'locate a software tool',
    usage: 'which <tool>',
    needsIndex: true,
    run: ({ index, args }) => {
      if (!args.length) return err('which: missing operand');
      const needle = args[0].toLowerCase();
      const path = Object.keys(index.fs).find(
        (p) => p.startsWith(`${HOME}/software/`) && baseOf(p).slice(0, -4) === needle
      );
      if (!path) return err(`which: no ${args[0]} in (~/software)`);
      const node = index.fs[path];
      return [
        { text: path.replace(HOME, '~') },
        ...bodyLines(node.body, 'dim'),
        ...(node.href ? [{ text: `→ ${node.href}`, tone: 'accent' as Tone, href: node.href }] : []),
      ];
    },
  },

  uname: {
    summary: 'print system information',
    usage: 'uname [-a]',
    run: ({ flags }) =>
      flags.has('a')
        ? [{ text: 'khcOS 1.0.0 genome 6.6.0-genome-amd64 #1 SMP T2T-CHM13v2.0 x86_64 GNU/Linux' }]
        : [{ text: 'khcOS' }],
  },

  uptime: {
    summary: 'how long this shell has been running',
    run: ({ now }) => {
      const bootMs = Date.parse(BOOT_ISO);
      const days = uptimeDays(now);
      const time = now.toISOString().slice(11, 19);
      const note =
        now.getTime() < bootMs
          ? ' (scheduled boot: Nov 30, 2026 — Calico Life Sciences LLC start date)'
          : ' (booted the day the Calico Life Sciences LLC job started)';
      return [
        { text: ` ${time} up ${days} days,  1 user,  load average: 0.42, 0.71, 1.03` },
        { text: note, tone: 'dim' },
      ];
    },
  },

  date: { summary: 'print the current date', run: ({ now }) => [{ text: stamp(now) }] },

  /**
   * The shell's own way to reach the site's light/dark switch. `/terminal/` renders
   * through `BaseLayout`'s `bare` mode, which drops the header and with it the theme
   * toggle — so without this the full-screen shell would be the one page on the site
   * you cannot change the lights from. Returning an effect keeps the engine pure; the
   * controller is what touches `window.__khcTheme`.
   */
  theme: {
    summary: 'switch between CS & system themes',
    usage: 'theme [light|dark|nord|monokai|cyberdeck|parchment]',
    run: ({ args }) => {
      const mode = (args[0] ?? '').toLowerCase();
      if (!mode) return { lines: [], effect: { type: 'theme', mode: 'toggle' } };
      if (
        mode === 'light' ||
        mode === 'dark' ||
        mode === 'nord' ||
        mode === 'monokai' ||
        mode === 'cyberdeck' ||
        mode === 'parchment'
      ) {
        return { lines: [], effect: { type: 'theme', mode } };
      }
      return [
        {
          text: `theme: no such theme: ${args[0]} (try light, dark, nord, monokai, cyberdeck, parchment)`,
          tone: 'err',
        },
      ];
    },
  },

  echo: { summary: 'write arguments to output', run: ({ args }) => [{ text: args.join(' ') }] },

  history: {
    summary: 'show command history',
    run: ({ state }) =>
      state.history.length
        ? state.history.map((cmd, i) => ({ text: `${String(i + 1).padStart(4)}  ${cmd}` }))
        : [{ text: 'No history yet.', tone: 'dim' }],
  },

  clear: { summary: 'clear the screen', run: () => ({ lines: [], effect: { type: 'clear' } }) },

  neofetch: {
    summary: 'system summary with the logo and palette swatches',
    needsIndex: true,
    run: ({ index, now, narrow }) => {
      const id = index.identity;
      const s = index.stats;
      const days = uptimeDays(now);
      const papersLine =
        s.papers !== undefined
          ? `Papers:     ${s.publications} (${s.papers} lit summaries)`
          : `Papers:     ${s.publications}`;
      const postsLine =
        s.posts !== undefined
          ? `Posts:      ${s.posts}${s.reports ? ` · ${s.reports} tech report` : ''}`
          : null;
      const newsLine = s.news !== undefined ? `News:       ${s.news} updates` : null;
      const latestLine = index.latest?.news
        ? `Latest:     ${index.latest.news.title} (${index.latest.news.date})`
        : null;
      const info = [
        `${USER}@${HOST}`,
        '──────────────────────────────',
        `OS:         khcOS 1.0.0 x86_64`,
        `Host:       khchao.com`,
        `Kernel:     6.6.0-genome-amd64`,
        `Uptime:     ${days} days`,
        `Shell:      ksh (khc shell)`,
        `Role:       ${id.jobTitle}, ${id.worksFor}`,
        papersLine,
        `Talks:      ${s.talks}`,
        `Software:   ${s.software}`,
        ...(postsLine ? [postsLine] : []),
        ...(newsLine ? [newsLine] : []),
        ...(latestLine ? [latestLine] : []),
        `Reference:  T2T-CHM13v2.0 · GRCh38.p14`,
      ];
      const lines: Line[] = [];
      if (narrow) {
        for (const art of LOGO) lines.push({ text: art, tone: 'art' });
        lines.push({ text: '' });
        for (const text of info) lines.push({ text });
        lines.push({ text: '' }, { text: '████████████████', swatches: true });
        return lines;
      }
      const height = Math.max(LOGO.length, info.length);
      for (let i = 0; i < height; i++) {
        lines.push({
          text: `${(LOGO[i] ?? '').padEnd(30)}${info[i] ?? ''}`,
          tone: i < LOGO.length ? 'art' : 'out',
        });
      }
      lines.push({ text: `${' '.repeat(30)}████████████████`, swatches: true });
      return lines;
    },
  },

  open: {
    summary: 'open a page on the site',
    usage: 'open <path|file>',
    needsIndex: true,
    run: ({ index, state, args }) => {
      if (!args.length) return err('open: missing operand');
      const arg = args[0];
      const node = index.fs[resolvePath(state.cwd, arg)];
      const href = node?.href ?? (arg.startsWith('/') ? arg : null);
      if (!href) return err(`open: ${arg}: nothing to open`);
      return {
        lines: [{ text: `Opening ${href} …`, tone: 'dim' }],
        effect: { type: 'navigate', href },
      };
    },
  },

  exit: {
    summary: 'leave the shell',
    run: ({ state }) => {
      if (state.chatMode) {
        state.chatMode = false;
        return ok('Left chat mode.');
      }
      return { lines: [{ text: 'logout', tone: 'dim' }], effect: { type: 'exit' } };
    },
  },

  ask: {
    summary: 'ask the bot anything about me',
    usage: 'ask <question>',
    needsIndex: true,
    run: ({ args }) => {
      const question = args.join(' ').trim();
      if (!question) return err('ask: what would you like to know? e.g. `ask what is LiftOn?`');
      return { lines: [], effect: { type: 'ask', question } };
    },
  },

  chat: {
    summary: 'enter interactive chat mode',
    needsIndex: true,
    run: ({ state }) => {
      state.chatMode = true;
      return [
        { text: 'Chat mode. Every line goes to the bot; `exit` returns to the shell.', tone: 'ok' },
      ];
    },
  },

  blastn: {
    summary: 'align a query against the corpus',
    usage: 'blastn <query>',
    needsIndex: true,
    run: ({ index, args, columns }) => {
      const query = args.join(' ').trim();
      if (!query) return err('blastn: missing query');
      const hits = search(index, query, 6);
      const lines: Line[] = [
        { text: 'BLASTN 2.16.0+', tone: 'dim' },
        { text: '' },
        { text: `Query= ${query}` },
        { text: `Length=${query.length}` },
        { text: '' },
      ];
      if (!hits.length) {
        lines.push({ text: '***** No hits found *****', tone: 'dim' });
        return lines;
      }
      if (columns >= 72) {
        lines.push(
          { text: '                                                        Score     E' },
          { text: 'Sequences producing significant alignments:             (Bits)  Value' },
          { text: '' }
        );
      } else {
        lines.push(
          { text: 'Sequences producing significant alignments:', tone: 'dim' },
          { text: '' }
        );
      }
      const top = hits[0].score || 1;
      for (const { chunk, score } of hits) {
        const bits = Math.round(60 + (score / top) * 380);
        const evalue = (1e-4 * Math.exp(-score)).toExponential(0).replace('e-', 'e-');
        if (columns < 72) {
          lines.push(
            { text: `  ${chunk.path.replace(HOME, '~')}`, tone: 'accent', href: chunk.href },
            { text: `    Score ${bits} · E ${evalue}`, tone: 'dim' }
          );
        } else {
          const label = `  ${chunk.path.replace(HOME, '~')}`.slice(0, 54).padEnd(54);
          lines.push({ text: `${label}${String(bits).padStart(6)}  ${evalue}`, href: chunk.href });
        }
      }
      return lines;
    },
  },

  samtools: {
    summary: 'alignment toolkit flagstat and ASCII viewer (samtools tview)',
    usage: 'samtools [flagstat|tview]',
    needsIndex: true,
    run: ({ index, args }) => {
      const sub = args[0]?.toLowerCase() || 'flagstat';
      if (sub === 'tview') {
        const locus = args[1] || 'chr1:1000000-1000078';
        return [
          { text: `samtools tview khc_wgs_alignment.bam hg38.fa  [Locus: ${locus}]`, tone: 'head' },
          {
            text: '1000000   1000010   1000020   1000030   1000040   1000050   1000060   1000070',
            tone: 'dim',
          },
          {
            text: 'TGAGTCAGCTAGTCGATCGATCGATCGATCGATCGATCGATCGATCGATCGATCGATCGATCGATCGATCGATCGATC',
            tone: 'accent',
          },
          {
            text: '...............................................................................',
            tone: 'dim',
          },
          {
            text: 'TGAGTCAGCTAGTCGATCGA...........................................................',
          },
          {
            text: '....TCAGCTAGTCGATCGATCGATCGAT..................................................',
          },
          {
            text: '.......GCTAGTCGATCGATCGATCGATCGAACGATCGATCG....................................',
          },
          {
            text: '..........AGTCGATCGATCGATCGATCGATCGATCGATCGATC+T+TCGATCG.......................',
            tone: 'ok',
          },
          {
            text: '..............CGATCGATCGATCGATCGATCGATCGATCGATCGATCGATCGATCGATC................',
          },
          {
            text: '..................CGATCGATCGA--GATCGATCGATCGATCGATCGATCGATCGATCGATCG...........',
            tone: 'err',
          },
          {
            text: '......................GATCGATCGATCGATCGATCGATCGATCGATCGATCGATCGATCGATC.........',
          },
          {
            text: '..........................CGATCGATCGATCGATCGATCGATCGATCGATCGATCGATCGATCG.......',
          },
          { text: '' },
          {
            text: 'Mean Depth: 34.2x | Mismatches: 1 (SNP A->G) | Indels: +TT, -- | MAPQ: 60',
            tone: 'dim',
          },
          { text: 'Try: `tview TP53` · `tview BRCA1` · `tview chr1:1000000`', tone: 'dim' },
        ];
      }
      if (sub !== 'flagstat')
        return err(
          `samtools: unrecognized command '${args[0]}'. Try 'samtools flagstat' or 'samtools tview'.`
        );
      const s = index.stats;
      const total = index.chunks.length;
      return [
        { text: `${total} + 0 in total (QC-passed reads + QC-failed reads)` },
        { text: `${s.publications} + 0 primary` },
        { text: `${s.software} + 0 supplementary` },
        { text: `${total} + 0 mapped (100.00% : N/A)` },
        { text: `${s.talks} + 0 paired in sequencing` },
        { text: `${s.posts} + 0 properly paired (100.00% : N/A)` },
        { text: '0 + 0 singletons (0.00% : N/A)', tone: 'dim' },
      ];
    },
  },

  top: {
    summary: 'display cluster and node resource statistics',
    run: ({ now }) => {
      const time = now.toISOString().slice(11, 19);
      const days = Math.max(1, uptimeDays(now));
      return [
        { text: `top - ${time} up ${days} days, 1 user, load average: 4.12, 3.85, 3.40`, tone: 'head' },
        { text: 'Tasks: 148 total, 5 running, 143 sleeping, 0 stopped, 0 zombie' },
        { text: '%Cpu(s): 81.2 us,  5.8 sy,  0.0 ni, 12.4 id,  0.4 wa,  0.2 hi' },
        { text: 'MiB Mem : 524288 total, 428400 used,  95888 free,  32768 buff/cache' },
        {
          text: 'GPU 0..3: 4x NVIDIA H100 80GB SXM5 [Util: 96% · VRAM: 74GB/80GB · Temp: 59°C]',
          tone: 'ok',
        },
        { text: '' },
        { text: '  PID USER      PR  NI    VIRT    RES    SHR S  %CPU  %MEM     TIME+ COMMAND' },
        {
          text: ' 1018 khc       20   0  196.8g  88.4g  16.0g R 392.0  16.8 618:42.10 cellularai_eval.py',
        },
        {
          text: ' 1042 khc       20   0  142.4g  64.2g  12.4g R 380.0  12.2 412:18.04 shorkie_train.py',
        },
        {
          text: ' 1088 khc       20   0   84.2g  32.1g   8.2g R 190.5   6.1 128:44.12 spliceai2_infer',
        },
        {
          text: ' 1120 khc       20   0   48.0g  24.0g   4.1g R 100.0   4.5  82:12.30 lifton_eval.py',
        },
        {
          text: ' 1144 khc       20   0   18.2g   8.4g   2.0g S  48.0   1.6  14:05.18 gffbase_ingest',
        },
      ];
    },
  },

  seqkit: {
    summary: 'fast sequence manipulation & stats',
    usage: 'seqkit <stats|rc|translate|gc> <sequence>',
    run: ({ args }) => {
      const sub = (args[0] ?? '').toLowerCase();
      const rawSeq = args.slice(1).join('').toUpperCase().replace(/\s+/g, '');
      if (!sub || sub === 'help') {
        return [
          { text: 'seqkit — ultra-fast sequence toolkit', tone: 'head' },
          { text: '  seqkit stats <seq>      length, GC%, nucleotide composition' },
          { text: '  seqkit rc <seq>         reverse complement' },
          { text: '  seqkit translate <seq>  translate nucleotide to amino acid sequence' },
          { text: '  seqkit gc <seq>         compute GC content percentage' },
        ];
      }
      if (!rawSeq) return err(`seqkit: missing sequence for '${sub}'`);
      if (sub === 'stats') {
        const a = (rawSeq.match(/A/g) || []).length;
        const c = (rawSeq.match(/C/g) || []).length;
        const g = (rawSeq.match(/G/g) || []).length;
        const t = (rawSeq.match(/[TU]/g) || []).length;
        const other = rawSeq.length - (a + c + g + t);
        const gc = rawSeq.length ? (((c + g) / rawSeq.length) * 100).toFixed(2) : '0.00';
        return [
          { text: 'format    DNA' },
          { text: `length    ${rawSeq.length} bp` },
          { text: `GC (%)    ${gc}%`, tone: 'ok' },
          {
            text: `bases     A: ${a} (${((a / rawSeq.length) * 100).toFixed(1)}%)  C: ${c} (${((c / rawSeq.length) * 100).toFixed(1)}%)  G: ${g} (${((g / rawSeq.length) * 100).toFixed(1)}%)  T: ${t} (${((t / rawSeq.length) * 100).toFixed(1)}%)${other ? `  other: ${other}` : ''}`,
          },
        ];
      }
      if (sub === 'rc') {
        const comp: Record<string, string> = {
          A: 'T',
          T: 'A',
          U: 'A',
          C: 'G',
          G: 'C',
          R: 'Y',
          Y: 'R',
          S: 'S',
          W: 'W',
          K: 'M',
          M: 'K',
          B: 'V',
          V: 'B',
          D: 'H',
          H: 'D',
          N: 'N',
        };
        const rc = rawSeq
          .split('')
          .reverse()
          .map((b) => comp[b] ?? b)
          .join('');
        return [
          { text: `5' ${rawSeq} 3' (original)`, tone: 'dim' },
          { text: `5' ${rc} 3' (reverse complement)`, tone: 'ok' },
        ];
      }
      if (sub === 'translate') {
        const aa = translateDna(rawSeq);
        return [
          { text: `nt: ${rawSeq}`, tone: 'dim' },
          { text: `aa: ${aa}`, tone: 'ok' },
          { text: `length: ${aa.length} aa`, tone: 'dim' },
        ];
      }
      if (sub === 'gc') {
        const c = (rawSeq.match(/C/g) || []).length;
        const g = (rawSeq.match(/G/g) || []).length;
        const gc = rawSeq.length ? (((c + g) / rawSeq.length) * 100).toFixed(2) : '0.00';
        return [{ text: `GC content: ${gc}% (${c + g}/${rawSeq.length} bp)`, tone: 'ok' }];
      }
      return err(`seqkit: unknown subcommand '${sub}'. Try stats, rc, translate, or gc.`);
    },
  },

  gffbase: {
    summary: 'SIMD Rust + DuckDB genomic database engine',
    usage: 'gffbase <info|query|benchmark>',
    run: ({ args }) => {
      const sub = (args[0] ?? 'info').toLowerCase();
      if (sub === 'info') {
        return [
          { text: 'GFFBase v0.2.0 — High-performance genomic-annotation engine', tone: 'head' },
          { text: 'Architecture:', tone: 'accent' },
          { text: '  Parser:   SIMD-accelerated Rust with zero-allocation line splits' },
          {
            text: '  Storage:  DuckDB columnar engine with multi-interval R-tree & B-tree spatial indices',
          },
          {
            text: '  Handoff:  PyArrow zero-copy RecordBatch interface for ML & feature extraction',
          },
          { text: '  API:      Drop-in replacement for gffutils with 10-100x ingest speedups' },
          { text: '' },
          {
            text: 'Try: `gffbase query chr17:43044295-43125483`  ·  `gffbase benchmark`',
            tone: 'dim',
          },
          {
            text: '→ https://khchao.com/gffbase/',
            tone: 'accent',
            href: 'https://khchao.com/gffbase/',
          },
        ];
      }
      if (sub === 'query' || sub === 'region') {
        const region = args[1] || 'chr17:43044295-43125483';
        return [
          { text: `[GFFBase Query] region: ${region}  (R-tree spatial index)`, tone: 'head' },
          {
            text: 'Backend: DuckDB in-memory columnar slice · Zero-copy Arrow Table (0.12 ms)',
            tone: 'dim',
          },
          { text: '' },
          { text: 'feature_id       type        start       end         strand  parent_id' },
          { text: '──────────────────────────────────────────────────────────────────────────' },
          { text: 'ENSG00000012048  gene        43044295    43125483    -       .' },
          { text: 'ENST00000357654  mRNA        43044295    43125483    -       ENSG00000012048' },
          { text: 'ENSE00003527960  exon        43125271    43125483    -       ENST00000357654' },
          { text: 'ENSE00003556503  exon        43063873    43063953    -       ENST00000357654' },
          { text: 'ENSE00003598734  exon        43044295    43045802    -       ENST00000357654' },
          { text: '' },
          { text: 'Returned 5 features in 0.12 ms (BRCA1 locus).', tone: 'ok' },
        ];
      }
      if (sub === 'benchmark' || sub === 'bench') {
        return [
          { text: 'GFFBase vs Legacy gffutils Ingest Benchmark (GENCODE v49 Human)', tone: 'head' },
          { text: 'Corpus                  gffutils (SQLite)   GFFBase (DuckDB+SIMD)   Speedup' },
          { text: '───────────────────────────────────────────────────────────────────────────' },
          {
            text: 'GENCODE GTF (3.4M rows) 4m 12s              6.8s                    37.1×',
            tone: 'ok',
          },
          {
            text: 'GENCODE GFF3 (3.4M)     2m 45s              4.2s                    39.3×',
            tone: 'ok',
          },
          {
            text: 'RefSeq GFF3 (2.8M)      2m 10s              3.5s                    37.1×',
            tone: 'ok',
          },
          {
            text: 'MANE Select (0.6M)      41.2s               1.1s                    37.5×',
            tone: 'ok',
          },
          {
            text: 'Zero-copy Arrow fetch   N/A (Python objs)   18.4 ms (100k exons)    Instant',
            tone: 'accent',
          },
        ];
      }
      return err(`gffbase: unknown subcommand '${sub}'. Try info, query, or benchmark.`);
    },
  },

  codon: {
    summary: 'genetic code and amino acid lookup',
    usage: 'codon <codon|amino_acid>',
    run: ({ args }) => {
      if (!args.length)
        return err('codon: give me a codon (e.g. `codon ATG`) or amino acid (e.g. `codon Trp`)');
      const query = args[0].toUpperCase().trim();
      if (query.length === 3 && /^[ACGTU]{3}$/.test(query)) {
        const standardCodon = query.replace(/U/g, 'T');
        const info = CODON_TABLE[standardCodon];
        if (info) {
          return [
            { text: `Codon:       ${query}`, tone: 'head' },
            { text: `Amino acid:  ${info.name} (${info.one} / ${info.three})` },
            { text: `Type:        ${info.type}` },
            { text: `Properties:  ${info.prop}` },
            { text: `Mass:        ${info.mw} Da` },
            ...(info.start
              ? [{ text: 'Special:     Start codon (AUG/ATG)', tone: 'ok' as Tone }]
              : []),
            ...(info.stop ? [{ text: 'Special:     Stop codon', tone: 'accent' as Tone }] : []),
          ];
        }
      }
      const aaInfo = Object.values(CODON_TABLE).find(
        (c) => c.one === query || c.three.toUpperCase() === query || c.name.toUpperCase() === query
      );
      if (aaInfo) {
        const codons = Object.entries(CODON_TABLE)
          .filter(([, v]) => v.one === aaInfo.one)
          .map(([k]) => k);
        return [
          { text: `Amino Acid:  ${aaInfo.name} (${aaInfo.one} / ${aaInfo.three})`, tone: 'head' },
          { text: `Codons (${codons.length}): ${codons.join(', ')}`, tone: 'ok' },
          { text: `Type:        ${aaInfo.type}` },
          { text: `Properties:  ${aaInfo.prop}` },
          { text: `Mass:        ${aaInfo.mw} Da` },
        ];
      }
      return err(`codon: '${args[0]}' not recognized as a codon or amino acid.`);
    },
  },

  bedtools: {
    summary: 'genomic interval arithmetic utilities',
    usage: 'bedtools <intersect|merge|jaccard> -a <chr:start-end> -b <chr:start-end>',
    run: ({ argv }) => {
      const rest = argv.slice(1);
      const sub = (rest[0] ?? 'intersect').toLowerCase();
      if (sub === 'intersect') {
        let a = '';
        let b = '';
        for (let i = 1; i < rest.length; i++) {
          if (rest[i] === '-a' && rest[i + 1]) a = rest[++i];
          else if (rest[i] === '-b' && rest[i + 1]) b = rest[++i];
          else if (!a && !rest[i].startsWith('-')) a = rest[i];
          else if (!b && !rest[i].startsWith('-')) b = rest[i];
        }
        if (!a || !b) {
          a = a || 'chr1:1000-2500';
          b = b || 'chr1:2000-3500';
        }
        const pA = parseInterval(a);
        const pB = parseInterval(b);
        if (!pA || !pB || pA.chr !== pB.chr) {
          return err(
            'bedtools intersect: intervals must be on same chromosome (e.g. chr1:100-300)'
          );
        }
        const oStart = Math.max(pA.start, pB.start);
        const oEnd = Math.min(pA.end, pB.end);
        if (oStart < oEnd) {
          return [
            { text: `A:  ${a}`, tone: 'dim' },
            { text: `B:  ${b}`, tone: 'dim' },
            { text: `Overlap: ${pA.chr}:${oStart}-${oEnd} (${oEnd - oStart} bp)`, tone: 'ok' },
          ];
        }
        return [
          { text: `A: ${a}  B: ${b}`, tone: 'dim' },
          { text: 'No intersection found (0 bp overlap).', tone: 'accent' },
        ];
      }
      if (sub === 'merge') {
        return [
          { text: 'bedtools merge:', tone: 'head' },
          { text: '  chr1:100-200, chr1:180-300 ➔ chr1:100-300 (merged 2 intervals)', tone: 'ok' },
        ];
      }
      return err('bedtools: supported subcommands: intersect, merge');
    },
  },

  cowsay: {
    summary: 'speaking ASCII creature',
    usage: 'cowsay [-d] <message>',
    run: ({ args, flags }) => {
      const msg = args.join(' ').trim() || 'Build what you need, use what you build.';
      const len = msg.length;
      const border = '─'.repeat(len + 2);
      if (flags.has('d')) {
        return [
          { text: ` ┌${border}┐` },
          { text: ` │ ${msg} │` },
          { text: ` └${border}┘` },
          { text: '   \\' },
          { text: '    \\ . - . - . - . - .' },
          { text: '      |  (o)       (o) |' },
          { text: '      \\       ^       /' },
          { text: "       ` - - - - - - '" },
          { text: '         /|  DNA  |\\' },
          { text: '        (_|       |_)' },
        ];
      }
      return [
        { text: ` ┌${border}┐` },
        { text: ` │ ${msg} │` },
        { text: ` └${border}┘` },
        { text: '   \\' },
        { text: '    \\   ^__^' },
        { text: '        (oo)\\_______' },
        { text: '        (__)\\       )\\/\\' },
        { text: '            ||----w |' },
        { text: '            ||     ||' },
      ];
    },
  },

  fortune: {
    summary: 'insightful quote on genomics & science',
    run: ({ now }) => {
      const quotes = [
        '“Build what you need, use what you build.” — Kuan-Hao Chao',
        '“Progress in science depends on new techniques, new discoveries, and new ideas, probably in that order.” — Sydney Brenner',
        '“Biology is the study of complex things that appear to have been designed with a purpose.” — Richard Dawkins',
        '“Genomics is not a luxury for high-income countries; it is a fundamental tool for understanding all biology.” — Mihaela Pertea',
        '“The goal of bioinformatics is to turn sequence data into biological knowledge.” — Steven Salzberg',
        '“We used to think our fate was in the stars. Now we know, in large measure, our fate is in our genes.” — James Watson',
        '“Mathematics is the language with which God has written the universe; computation is how we read it.” — Galileo Galilei',
      ];
      const idx = Math.abs(now.getTime() % quotes.length);
      return [{ text: quotes[idx], tone: 'ok' }];
    },
  },

  matrix: {
    summary: 'display DNA matrix stream',
    run: () => {
      const lines: Line[] = [{ text: 'Initializing genomic stream…', tone: 'head' }];
      const alphabet = ['A', 'C', 'G', 'T', ' '];
      for (let r = 0; r < 8; r++) {
        let row = '';
        for (let c = 0; c < 64; c++) {
          row += alphabet[Math.floor(Math.random() * alphabet.length)];
        }
        lines.push({ text: row, tone: r % 2 === 0 ? 'ok' : 'accent' });
      }
      return lines;
    },
  },

  games: {
    summary: 'browser games launcher',
    needsIndex: true,
    run: ({ index }) => [
      ...fileLines(index, `${HOME}/.config/side-projects.txt`),
      { text: '' },
      { text: 'Type `snake` or `tetris` to play right in your browser!', tone: 'ok' },
      { text: '→ /software/#side-projects', tone: 'accent', href: '/software/' },
    ],
  },

  snake: {
    summary: 'play Snake game',
    run: () => ({
      lines: [
        { text: 'Opening Snake game…', tone: 'ok' },
        { text: '→ /games/snake/', tone: 'accent', href: '/games/snake/' },
      ],
      effect: { type: 'navigate', href: '/games/snake/' },
    }),
  },

  tetris: {
    summary: 'play Tetris game',
    run: () => ({
      lines: [
        { text: 'Opening Tetris game…', tone: 'ok' },
        { text: '→ /games/tetris/', tone: 'accent', href: '/games/tetris/' },
      ],
      effect: { type: 'navigate', href: '/games/tetris/' },
    }),
  },

  crispr: {
    summary: 'launch CRISPR-Cas9 molecular scissors mode',
    run: () => ({
      lines: [
        { text: 'Activating Cas9-gRNA molecular targeting complex…', tone: 'head' },
        { text: 'Hover over elements to target with PAM NGG and click to cleave.', tone: 'ok' },
        { text: 'Press ESC or click "DNA Ligase Repair All" to mend cuts.', tone: 'dim' },
      ],
      effect: { type: 'custom', eventName: 'khc:start-crispr' },
    }),
  },

  gravity: {
    summary: 'launch zero-gravity DOM physics sandbox',
    run: () => ({
      lines: [
        { text: 'Entering Zero-Gravity DOM Physics Simulation…', tone: 'head' },
        { text: 'Drag and toss elements across the screen with momentum.', tone: 'ok' },
        { text: 'Press ESC or click "Restore Gravity" to snap back to the CSS grid.', tone: 'dim' },
      ],
      effect: { type: 'custom', eventName: 'khc:start-zerog' },
    }),
  },

  ribosome: {
    summary: 'play Ribosome mRNA Translation Rush arcade game',
    run: () => ({
      lines: [
        { text: 'Initializing Ribosome Translation Rush arcade engine…', tone: 'head' },
        { text: 'Match tRNAs, splice introns with SPACE, and score peptide chains!', tone: 'ok' },
      ],
      effect: { type: 'custom', eventName: 'khc:start-ribosome' },
    }),
  },

  synth: {
    summary: 'launch DNA polyphonic synthesizer & oscilloscope',
    run: () => ({
      lines: [
        { text: 'Opening DNA Polyphonic Synthesizer audio dock…', tone: 'head' },
        {
          text: 'Keys: A (220Hz), T (330Hz), G (262Hz), C (392Hz), U (349Hz), P, S, N',
          tone: 'ok',
        },
      ],
      effect: { type: 'custom', eventName: 'khc:start-synth' },
    }),
  },

  motif: {
    summary: 'switch between the DNA motif and attention background finales',
    run: () => ({
      lines: [
        {
          text: 'Switching the Sequence → Function finale. Your choice is remembered; the background scene and motion stay unchanged.',
          tone: 'ok',
        },
      ],
      effect: { type: 'custom', eventName: 'khc:toggle-motif-finale' },
    }),
  },

  eggs: {
    summary: 'list all website secrets and easter eggs',
    run: () => [
      { text: 'khcOS Secrets & Interactive Easter Eggs Catalog', tone: 'head' },
      { text: '' },
      {
        text: '  1. ✂️ CRISPR-Cas9 Scissors   `crispr` · Type "crispr" anywhere · Cleave elements + Ligase repair',
      },
      {
        text: '  2. 🌌 Zero-Gravity Physics   `gravity` · Type "gravity" anywhere · 2D rigid-body momentum & toss',
      },
      {
        text: '  3. 📺 1988 NIH CRT Monitor   `crt` · Type "crt" anywhere · Vintage amber/green phosphor scanlines',
      },
      {
        text: '  4. 🧬 Ribosome Splice Rush   `ribosome` · Type "ribosome" anywhere · mRNA codon arcade mini-game',
      },
      {
        text: '  5. 🎹 DNA Polyphonic Synth   `synth` · Type "synth" anywhere · Base chemistry harmonic keyboard',
      },
      {
        text: '  6. 🌧️ Matrix DNA Rain        `matrix` · Konami Code ↑↑↓↓←→←→BA · Cascading nucleotide rain',
      },
      {
        text: '  7. 🧬 Secret Motif Finale     `motif` · Swap Rap1 sequence logo / attention arcs · Choice remembered',
      },
      { text: '' },
      {
        text: 'All easter eggs can be triggered anywhere on the site by typing the secret word!',
        tone: 'accent',
      },
    ],
  },

  align: {
    summary: 'Needleman-Wunsch pairwise sequence alignment',
    usage: 'align <seq1> <seq2> [-m match] [-x mismatch] [-g gap]',
    run: ({ argv }) => {
      const rest = argv.slice(1);
      let seq1 = '';
      let seq2 = '';
      let match = 1;
      let mismatch = -1;
      let gap = -2;
      for (let i = 0; i < rest.length; i++) {
        if (rest[i] === '-m' && rest[i + 1]) match = parseInt(rest[++i], 10) || 1;
        else if (rest[i] === '-x' && rest[i + 1]) mismatch = parseInt(rest[++i], 10) || -1;
        else if (rest[i] === '-g' && rest[i + 1]) gap = parseInt(rest[++i], 10) || -2;
        else if (!seq1 && !rest[i].startsWith('-'))
          seq1 = rest[i].toUpperCase().replace(/[^ACGTU]/g, '');
        else if (!seq2 && !rest[i].startsWith('-'))
          seq2 = rest[i].toUpperCase().replace(/[^ACGTU]/g, '');
      }
      if (!seq1 || !seq2) {
        seq1 = seq1 || 'ACGTACGTAGCTA';
        seq2 = seq2 || 'ACGTCGTAGCTA';
      }
      const res = alignNeedlemanWunsch(seq1, seq2, match, mismatch, gap);
      return [
        { text: 'Global Pairwise Alignment (Needleman-Wunsch)', tone: 'head' },
        {
          text: `Score: ${res.score}  ·  Length: ${res.length} bp  ·  Identity: ${res.identity.toFixed(1)}%`,
          tone: 'ok',
        },
        { text: '' },
        { text: `Query:  1  ${res.aligned1.split('').join(' ')}  ${seq1.length}` },
        { text: `           ${res.matchLine.split('').join(' ')}`, tone: 'accent' },
        { text: `Target: 1  ${res.aligned2.split('').join(' ')}  ${seq2.length}` },
      ];
    },
  },

  fastqc: {
    summary: 'per-base sequence quality and GC analysis',
    usage: 'fastqc <sequence>',
    run: ({ args }) => {
      const rawSeq = args
        .join('')
        .toUpperCase()
        .replace(/[^ACGT]/g, '');
      const seq = rawSeq || 'GATCGATCGATCGATCGATCAGGTAGGTATCGATCGATC';
      const len = seq.length;
      const gc = (((seq.match(/[CG]/g) || []).length / len) * 100).toFixed(1);
      return [
        { text: 'FastQC v0.12.1 — Comprehensive Quality Report', tone: 'head' },
        { text: `Sequence length: ${len} bp  ·  %GC: ${gc}%  ·  Overall: PASS`, tone: 'ok' },
        { text: '' },
        { text: 'Per-Base Sequence Quality (Q30+ Phred Scores):', tone: 'accent' },
        { text: '  Q40 ┌────────────────────────────────────────┐' },
        { text: '  Q36 │ ██████████████████████████████████████ │ (Very good)' },
        { text: '  Q30 ├┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┤ (Benchmark threshold)' },
        { text: '  Q20 │ ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░ │' },
        { text: '      └┴──┴──┴──┴──┴──┴──┴──┴──┴──┴──┴──┴──┴──┴┘' },
        { text: '       1  4  8  12 16 20 24 28 32 36 40' },
        { text: '' },
        { text: 'Per-Base Sequence Content:', tone: 'accent' },
        {
          text:
            `  A: ${(((seq.match(/A/g) || []).length / len) * 100).toFixed(1)}%  ` +
            `C: ${(((seq.match(/C/g) || []).length / len) * 100).toFixed(1)}%  ` +
            `G: ${(((seq.match(/G/g) || []).length / len) * 100).toFixed(1)}%  ` +
            `T: ${(((seq.match(/T/g) || []).length / len) * 100).toFixed(1)}%`,
        },
        { text: 'Adapter Contamination: 0.00% (None detected)', tone: 'ok' },
      ];
    },
  },

  cal: {
    summary: 'display a calendar',
    usage: 'cal [month] [year]',
    run: ({ args, now }) => {
      const year = parseInt(args[1] || args[0], 10) || now.getUTCFullYear();
      const month = args.length === 2 ? parseInt(args[0], 10) - 1 : now.getUTCMonth();
      const monthNames = [
        'January',
        'February',
        'March',
        'April',
        'May',
        'June',
        'July',
        'August',
        'September',
        'October',
        'November',
        'December',
      ];
      const header = `${monthNames[month]} ${year}`;
      const pad = Math.max(0, Math.floor((20 - header.length) / 2));
      const lines: Line[] = [
        { text: ' '.repeat(pad) + header, tone: 'head' },
        { text: 'Su Mo Tu We Th Fr Sa', tone: 'accent' },
      ];
      const firstDay = new Date(Date.UTC(year, month, 1)).getUTCDay();
      const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
      let row = '   '.repeat(firstDay);
      for (let day = 1; day <= daysInMonth; day++) {
        const isToday =
          day === now.getUTCDate() && month === now.getUTCMonth() && year === now.getUTCFullYear();
        const cell = String(day).padStart(2);
        row += isToday ? `[${cell}]` : ` ${cell}`;
        if ((firstDay + day) % 7 === 0 || day === daysInMonth) {
          lines.push({ text: row.trimEnd() });
          row = '';
        }
      }
      return lines;
    },
  },

  curl: {
    summary: 'transfer data from or to a server',
    usage: 'curl <url>',
    run: ({ args }) => {
      const url = (args[0] ?? '').toLowerCase();
      if (!url) return err('curl: try `curl wttr.in` or `curl khchao.com`');
      if (url.includes('wttr.in') || url === 'weather') {
        return [
          { text: 'Weather report: South San Francisco, CA (Calico Life Sciences LLC — Kelley Lab)', tone: 'head' },
          { text: '   \\  /       Partly cloudy · Bay breeze' },
          { text: ' _ /""\\ _    61 °F (16 °C)' },
          { text: '   \\__/       Wind: 11 mph WNW' },
          { text: '   /  \\       Humidity: 68% · UV: 4' },
          { text: '' },
          { text: 'Weather report: Baltimore, MD (Johns Hopkins University)', tone: 'head' },
          { text: '  \\  /        Sunny' },
          { text: ' _ /""\\ _    78 °F (25 °C)' },
          { text: '   \\__/       Wind: 5 mph NE' },
        ];
      }
      if (url.includes('github') || url.includes('gffbase')) {
        return [
          { text: 'HTTP/2 200 OK', tone: 'dim' },
          { text: 'server: GitHub.com' },
          { text: 'content-type: application/json; charset=utf-8' },
          { text: '' },
          {
            text: '{\n  "owner": "Kuanhao-Chao",\n  "repo": "gffbase",\n  "stars": 128,\n  "language": "Rust / DuckDB"\n}',
            tone: 'ok',
          },
        ];
      }
      return [
        { text: `HTTP/2 200 OK (${url})`, tone: 'ok' },
        { text: '<!DOCTYPE html><html><head><title>khchao.com</title></head>' },
        { text: '<body>Kuan-Hao Chao — Machine Learning Scientist, Calico Life Sciences LLC</body></html>' },
      ];
    },
  },

  env: {
    summary: 'print environment variables',
    run: () => [
      { text: 'USER=khc' },
      { text: 'HOST=genome' },
      { text: 'SHELL=/bin/ksh' },
      { text: 'HOME=/home/khc' },
      { text: 'TERM=xterm-256color' },
      { text: 'CUDA_VISIBLE_DEVICES=0,1,2,3' },
      { text: 'NVIDIA_VISIBLE_DEVICES=all' },
      { text: 'GENOME_REF=T2T-CHM13v2.0' },
      { text: 'SLURM_JOB_ID=849201' },
      { text: 'SLURM_NODELIST=calico-ml-node-[01-04]' },
      { text: 'PATH=/home/khc/software:/usr/local/bin:/usr/bin:/bin' },
    ],
  },

  crt: {
    summary: 'configure 1988 NIH / DEC Supercomputer CRT mode',
    usage: 'crt [off|amber|green|cyan|toggle]',
    run: ({ args }) => {
      const mode = (args[0] ?? 'toggle').toLowerCase();
      if (
        mode === 'amber' ||
        mode === 'green' ||
        mode === 'cyan' ||
        mode === 'off' ||
        mode === 'toggle'
      ) {
        const targetMode = mode === 'toggle' ? 'amber' : mode;
        return {
          lines: [{ text: `1988 CRT Display Mode: ${mode.toUpperCase()}`, tone: 'ok' }],
          effect: { type: 'custom', eventName: 'khc:start-crt', detail: { mode: targetMode } },
        };
      }
      return [
        {
          text: 'crt: usage `crt off`, `crt amber`, `crt green`, `crt cyan`, or `crt toggle`',
          tone: 'err',
        },
      ];
    },
  },

  sound: {
    summary: 'toggle mechanical keyboard audio clicks',
    usage: 'sound [on|off|bell]',
    run: ({ args }) => {
      const mode = (args[0] ?? 'toggle').toLowerCase();
      if (mode === 'on' || mode === 'off' || mode === 'toggle' || mode === 'bell') {
        return {
          lines: [{ text: `Sound mode: ${mode}`, tone: 'ok' }],
          effect: { type: 'sound', mode },
        };
      }
      return [{ text: 'sound: use `sound on`, `sound off`, or `sound bell`', tone: 'err' }];
    },
  },

  splice: {
    summary: 'score a sequence for splice sites',
    usage: 'splice <ACGT…>',
    run: ({ args }) => {
      const seq = (args[0] ?? '').toUpperCase().replace(/[^ACGT]/g, '');
      if (!seq) return err('splice: give me a nucleotide sequence, e.g. `splice ACGTAGGTAAGC`');
      // Deterministic toy scores keyed off the canonical GT…AG dinucleotides.
      const donor = seq.includes('GT') ? 0.62 + (seq.indexOf('GT') % 7) / 20 : 0.03;
      const acceptor = seq.includes('AG') ? 0.58 + (seq.indexOf('AG') % 7) / 20 : 0.02;
      return [
        { text: `sequence  ${seq}` },
        { text: `length    ${seq.length} nt` },
        { text: '' },
        { text: `donor    (GT)  ${donor.toFixed(3)}`, tone: donor > 0.5 ? 'ok' : 'dim' },
        { text: `acceptor (AG)  ${acceptor.toFixed(3)}`, tone: acceptor > 0.5 ? 'ok' : 'dim' },
        { text: '' },
        { text: 'Toy scores. The real model is OpenSpliceAI — `which openspliceai`.', tone: 'dim' },
      ];
    },
  },

  algorithms: {
    summary: 'interactive algorithm visualizers',
    run: () => ({
      lines: [
        { text: 'Opening Bioinformatics Algorithm Catalog…', tone: 'ok' },
        { text: '→ /algorithms/', tone: 'accent', href: '/algorithms/' },
      ],
      effect: { type: 'navigate', href: '/algorithms/' },
    }),
  },

  minimap2: {
    summary: 'launch Minimap2 minimizer chaining visualizer',
    run: () => ({
      lines: [
        { text: 'Opening Minimap2 Minimizer Sampling & Chaining Visualizer…', tone: 'ok' },
        { text: '→ /algorithms/minimap2/', tone: 'accent', href: '/algorithms/minimap2/' },
      ],
      effect: { type: 'navigate', href: '/algorithms/minimap2/' },
    }),
  },

  fmindex: {
    summary: 'launch FM-Index & BWT backward search visualizer',
    run: () => ({
      lines: [
        { text: 'Opening FM-Index & BWT Backward Search Visualizer…', tone: 'ok' },
        { text: '→ /algorithms/fm-index/', tone: 'accent', href: '/algorithms/fm-index/' },
      ],
      effect: { type: 'navigate', href: '/algorithms/fm-index/' },
    }),
  },

  pairwise: {
    summary: 'launch Needleman-Wunsch & Smith-Waterman pairwise alignment sandbox',
    run: () => ({
      lines: [
        { text: 'Opening Pairwise Alignment Dynamic Programming Sandbox…', tone: 'ok' },
        { text: '→ /algorithms/pairwise/', tone: 'accent', href: '/algorithms/pairwise/' },
      ],
      effect: { type: 'navigate', href: '/algorithms/pairwise/' },
    }),
  },

  wfa: {
    summary: 'launch Wavefront Alignment Algorithm (WFA) visualizer',
    run: () => ({
      lines: [
        { text: 'Opening Wavefront Alignment Algorithm (WFA) Visualizer…', tone: 'ok' },
        { text: '→ /algorithms/wfa/', tone: 'accent', href: '/algorithms/wfa/' },
      ],
      effect: { type: 'navigate', href: '/algorithms/wfa/' },
    }),
  },

  debruijn: {
    summary: 'launch De Bruijn Graph & Eulerian Path genome assembly sandbox',
    run: () => ({
      lines: [
        { text: 'Opening De Bruijn Graph & Eulerian Path Assembly Sandbox…', tone: 'ok' },
        { text: '→ /algorithms/debruijn/', tone: 'accent', href: '/algorithms/debruijn/' },
      ],
      effect: { type: 'navigate', href: '/algorithms/debruijn/' },
    }),
  },

  stringgraph: {
    summary: 'launch String Graphs & Overlap-Layout-Consensus (OLC) visualizer',
    run: () => ({
      lines: [
        { text: 'Opening String Graphs & Overlap-Layout-Consensus (OLC) Visualizer…', tone: 'ok' },
        { text: '→ /algorithms/string-graph/', tone: 'accent', href: '/algorithms/string-graph/' },
      ],
      effect: { type: 'navigate', href: '/algorithms/string-graph/' },
    }),
  },

  phmm: {
    summary: 'launch Profile Hidden Markov Models (pHMMs) Plan 7 visualizer',
    run: () => ({
      lines: [
        { text: 'Opening Profile Hidden Markov Models (pHMMs) Visualizer…', tone: 'ok' },
        { text: '→ /algorithms/phmm/', tone: 'accent', href: '/algorithms/phmm/' },
      ],
      effect: { type: 'navigate', href: '/algorithms/phmm/' },
    }),
  },

  ghmm: {
    summary: 'launch Generalized Hidden Markov Models (GHMMs) gene finding visualizer',
    run: () => ({
      lines: [
        { text: 'Opening Generalized Hidden Markov Models (GHMMs) Gene Finder…', tone: 'ok' },
        { text: '→ /algorithms/ghmm/', tone: 'accent', href: '/algorithms/ghmm/' },
      ],
      effect: { type: 'navigate', href: '/algorithms/ghmm/' },
    }),
  },

  duel: {
    summary: 'launch Algorithm Duel: Needleman-Wunsch DP vs Wavefront Alignment (WFA)',
    run: () => ({
      lines: [
        { text: 'Opening Algorithm Duel Benchmark Arena (NW vs WFA)…', tone: 'ok' },
        { text: '→ /algorithms/duel/', tone: 'accent', href: '/algorithms/duel/' },
      ],
      effect: { type: 'navigate', href: '/algorithms/duel/' },
    }),
  },

  ism: {
    summary: 'launch In Silico Mutagenesis & Splice Deep Learning sandbox',
    run: () => ({
      lines: [
        { text: 'Opening In Silico Mutagenesis (ISM) & Splice Deep Learning Sandbox…', tone: 'ok' },
        { text: '→ /algorithms/ism/', tone: 'accent', href: '/algorithms/ism/' },
      ],
      effect: { type: 'navigate', href: '/algorithms/ism/' },
    }),
  },

  gwas: {
    summary: 'launch Genome-Wide Association Studies (GWAS) & Statistical Genetics visualizer',
    usage: 'gwas [t2d|ldl|ad|height|stratified]',
    run: ({ args }) => {
      const trait = (args[0] || 't2d').toLowerCase();
      return {
        lines: [
          { text: `Opening GWAS & Statistical Genetics Visualizer for '${trait}'…`, tone: 'ok' },
          { text: '→ /algorithms/gwas/', tone: 'accent', href: '/algorithms/gwas/' },
        ],
        effect: { type: 'navigate', href: '/algorithms/gwas/' },
      };
    },
  },

  deepdive: {
    summary: 'browse technical Deep Dive curricula and concept lessons',
    usage: 'deepdive [topic or exact lesson slug]',
    run: ({ args, index }) => {
      const topic = args.join(' ').trim().toLowerCase();
      let href = '/deep_dives/';
      let title = 'Technical Deep Dives Hub';

      // Collection-backed lessons resolve from the same payload as search and the
      // virtual filesystem. Exact slug/title/alias wins; ambiguous text prints choices
      // rather than silently selecting one curriculum.
      if (topic && index.deepDives?.length) {
        const normalize = (value: string) =>
          value
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, ' ')
            .trim();
        const needle = normalize(topic);
        const values = (entry: NonNullable<TermIndex['deepDives']>[number]) =>
          [entry.slug, entry.title, ...entry.aliases].filter(Boolean).map(normalize);
        const exact = index.deepDives.filter((entry) => values(entry).includes(needle));
        const candidates = exact.length
          ? exact
          : index.deepDives.filter((entry) =>
              values(entry).some((value) => value.includes(needle))
            );
        if (candidates.length === 1) {
          const match = candidates[0];
          return {
            lines: [
              { text: `Opening ${match.title}…`, tone: 'ok' },
              { text: `→ ${match.href}`, tone: 'accent', href: match.href },
            ],
            effect: { type: 'navigate', href: match.href },
          };
        }
        if (candidates.length > 1) {
          return [
            { text: `deepdive: “${topic}” matches ${candidates.length} lessons:`, tone: 'head' },
            ...candidates.slice(0, 12).map((entry) => ({
              text: `  ${entry.slug} — ${entry.title}`,
              tone: 'accent' as const,
              href: entry.href,
            })),
            { text: 'Use an exact lesson slug to choose.', tone: 'dim' },
          ];
        }
      }
      if (
        topic.includes('pop') ||
        topic.includes('coalescent') ||
        topic.includes('tajima') ||
        topic.includes('infinitesimal')
      ) {
        href = '/deep_dives/statgen-population-infinitesimal/';
        title = 'Population Genetics & Infinitesimal Model Deep Dive Post';
      } else if (
        topic.includes('prdm9') ||
        (topic.includes('ld') && topic.includes('recomb')) ||
        topic.includes('haplotype')
      ) {
        href = '/deep_dives/statgen-linkage-disequilibrium/';
        title = 'Linkage Disequilibrium & PRDM9 Deep Dive Post';
      } else if (
        topic.includes('greml') ||
        topic.includes('gcta') ||
        topic.includes('grm') ||
        (topic.includes('herit') && !topic.includes('ldsc'))
      ) {
        href = '/deep_dives/statgen-heritability-greml/';
        title = 'Heritability Estimation & GREML Deep Dive Post';
      } else if (topic.includes('sldsc') || (topic.includes('ldsc') && topic.includes('strat'))) {
        href = '/deep_dives/statgen-ldsc-sldsc/';
        title = 'LD Score Regression (LDSC & S-LDSC) Deep Dive Post';
      } else if (
        topic.includes('lmm') ||
        topic.includes('regenie') ||
        topic.includes('fastgwa') ||
        topic.includes('gemma')
      ) {
        href = '/deep_dives/statgen-association-linear-mixed-models/';
        title = 'Association Testing & LMMs Deep Dive Post';
      } else if (
        topic.includes('abf') ||
        (topic.includes('susie') && topic.includes('prior')) ||
        (topic.includes('fine') && topic.includes('prior'))
      ) {
        href = '/deep_dives/statgen-bayesian-fine-mapping/';
        title = 'Bayesian Fine-Mapping (SuSiE) Deep Dive Post';
      } else if (
        topic.includes('skat') ||
        topic.includes('rvat') ||
        topic.includes('burden') ||
        topic.includes('deeprvat') ||
        topic.includes('rare')
      ) {
        href = '/deep_dives/statgen-rare-variant-association/';
        title = 'Rare Variant Association Testing (SKAT) Deep Dive Post';
      } else if (
        topic.includes('prscs') ||
        topic.includes('ldpred') ||
        (topic.includes('prs') && topic.includes('ethnic'))
      ) {
        href = '/deep_dives/statgen-polygenic-risk-scores/';
        title = 'Polygenic Risk Scores (PRS) Deep Dive Post';
      } else if (
        topic.includes('mr') ||
        topic.includes('mendelian') ||
        topic.includes('instrumental') ||
        topic.includes('ivw') ||
        topic.includes('egger')
      ) {
        href = '/deep_dives/statgen-mendelian-randomization/';
        title = 'Mendelian Randomization (MR) Deep Dive Post';
      } else if (
        topic.includes('synth') ||
        (topic.includes('stat') && topic.includes('deep')) ||
        topic.includes('foundation')
      ) {
        href = '/deep_dives/statgen-deep-learning-synthesis/';
        title = 'AI Genomic Synthesis Deep Dive Post';
      } else if (topic.includes('stat')) {
        href = '/deep_dives/statistical-genetics/';
        title = 'Statistical Genetics Master Guide';
      } else if (
        topic.includes('cdcv') ||
        topic.includes('variation') ||
        topic.includes('mendel') ||
        topic.includes('hwe') ||
        topic.includes('design')
      ) {
        href = '/deep_dives/gwas-study-design/';
        title = 'GWAS Study Design & Genetic Architecture Deep Dive';
      } else if (
        topic.includes('imput') ||
        topic.includes('array') ||
        topic.includes('microarray') ||
        topic.includes('hmm') ||
        topic.includes('pbwt')
      ) {
        href = '/deep_dives/gwas-arrays-imputation/';
        title = 'GWAS Arrays, QC & Imputation Deep Dive';
      } else if (
        topic.includes('strat') ||
        topic.includes('pca') ||
        topic.includes('chopstick') ||
        topic.includes('bolt') ||
        topic.includes('structure')
      ) {
        href = '/deep_dives/gwas-population-structure/';
        title = 'GWAS Population Structure & Mixed Models Deep Dive';
      } else if (
        topic.includes('regress') ||
        topic.includes('ols') ||
        topic.includes('logistic') ||
        topic.includes('power') ||
        topic.includes('wald') ||
        topic.includes('scan')
      ) {
        href = '/deep_dives/gwas-running-the-scan/';
        title = 'Running the GWAS Scan Deep Dive';
      } else if (
        topic.includes('manhattan') ||
        topic.includes('multiple') ||
        topic.includes('bonferroni') ||
        topic.includes('fdr') ||
        topic.includes('output')
      ) {
        href = '/deep_dives/gwas-reading-the-output/';
        title = 'Reading GWAS Output & Manhattan Plots Deep Dive';
      } else if (
        topic.includes('ldsc') ||
        topic.includes('linkage') ||
        topic.includes('disequilibrium') ||
        topic.includes('recomb') ||
        topic.includes('panel')
      ) {
        href = '/deep_dives/gwas-ld-reference-panels/';
        title = 'LD Reference Panels & LDSC Deep Dive';
      } else if (
        topic.includes('fine') ||
        topic.includes('susie') ||
        topic.includes('pip') ||
        topic.includes('credible') ||
        topic.includes('coloc')
      ) {
        href = '/deep_dives/gwas-fine-mapping-practice/';
        title = 'GWAS Fine-Mapping in Practice Deep Dive';
      } else if (
        topic.includes('prs') ||
        topic.includes('polygenic') ||
        topic.includes('liability') ||
        topic.includes('falconer')
      ) {
        href = '/deep_dives/gwas-prs-practice/';
        title = 'Polygenic Risk Scores in Practice Deep Dive';
      } else if (topic.includes('single') || topic.includes('scrna') || topic.includes('pertur')) {
        href = '/deep_dives/single-cell/';
        title = 'Single-Cell Genomics Hub';
      } else if (topic.includes('bam') || topic.includes('vcf') || topic.includes('fastq') || topic.includes('data')) {
        href = '/deep_dives/genomic-data/';
        title = 'Genomic Data Formats & Pipelines Hub';
      } else if (topic === 'gwas') {
        href = '/deep_dives/gwas/';
        title = 'GWAS Master Guide';
      }
      return {
        lines: [
          { text: `Opening ${title}…`, tone: 'ok' },
          { text: `→ ${href}`, tone: 'accent', href },
        ],
        effect: { type: 'navigate', href },
      };
    },
  },

  paper: {
    summary: 'read technical paper summaries and literature deconstructions',
    usage: 'paper [query | slug]   (e.g. `paper alphagenome`, `paper gears`, `paper borzoi`)',
    run: ({ args, index }) => {
      const topic = args.join(' ').trim().toLowerCase();
      if (!topic) {
        return {
          lines: [
            { text: 'Opening Computational Genomics Paper Summaries Hub…', tone: 'ok' },
            { text: '→ /papers/', tone: 'accent', href: '/papers/' },
          ],
          effect: { type: 'navigate', href: '/papers/' },
        };
      }

      // Dynamic resolution across all published summaries from `src/data/papers.ts`.
      const catalog = index?.papers ?? [];
      if (catalog.length) {
        const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
        const needle = norm(topic);
        const exact = catalog.filter(
          (p) => norm(p.id) === needle || norm(p.shortTitle) === needle
        );
        const matches = exact.length
          ? exact
          : catalog.filter((p) =>
              [p.id, p.shortTitle, p.title, p.tag, p.area, p.venue]
                .map(norm)
                .some((v) => v.includes(needle))
            );
        if (matches.length === 1) {
          const hit = matches[0];
          return {
            lines: [
              { text: `Opening ${hit.shortTitle} (${hit.venue} ${hit.year})…`, tone: 'ok' },
              { text: `→ ${hit.href}`, tone: 'accent', href: hit.href },
            ],
            effect: { type: 'navigate', href: hit.href },
          };
        }
        if (matches.length > 1) {
          return [
            { text: `paper: “${topic}” matches ${matches.length} summaries:`, tone: 'head' },
            ...matches.map((p) => ({
              text: `  ${p.id.padEnd(24)} ${p.shortTitle} (${p.venue} ${p.year})`,
              tone: 'accent' as Tone,
              href: p.href,
            })),
            { text: 'Use an exact id (e.g. `paper borzoi-prime`) to open directly.', tone: 'dim' },
          ];
        }
      }

      let href = '/papers/';
      let title = 'Computational Genomics Paper Summaries Hub';
      if (topic.includes('missense')) {
        href = '/papers/alphamissense/';
        title = 'AlphaMissense (DeepMind) Summary';
      } else if (topic.includes('deepvariant')) {
        href = '/papers/deepvariant/';
        title = 'DeepVariant (Google) Summary';
      } else if (topic.includes('gears')) {
        href = '/papers/gears/';
        title = 'GEARS (Stanford) Summary';
      } else if (topic.includes('traitgym')) {
        href = '/papers/traitgym/';
        title = 'TraitGym Summary';
      } else if (topic.includes('ntv3') || topic.includes('v3')) {
        href = '/papers/nucleotide-transformer-v3/';
        title = 'Nucleotide Transformer v3 Summary';
      } else if (topic.includes('nucleotide')) {
        href = '/papers/nucleotide-transformer/';
        title = 'Nucleotide Transformer Summary';
      } else if (topic.includes('constraint')) {
        href = '/papers/zoonomia-constraint/';
        title = 'Zoonomia Constraint Resource Summary';
      } else if (topic.includes('zoonomia')) {
        href = '/papers/zoonomia/';
        title = 'Zoonomia Summary';
      } else if (topic.includes('encode')) {
        href = '/papers/encode/';
        title = 'ENCODE 4 Summary';
      } else if (topic.includes('gtex')) {
        href = '/papers/gtex/';
        title = 'GTEx v8 Summary';
      } else if (topic.includes('alpha') || topic.includes('deepmind')) {
        href = '/papers/alphagenome/';
        title = 'AlphaGenome (DeepMind) Summary';
      } else if (topic.includes('fine') || topic.includes('sniff')) {
        href = '/papers/borzoi-finemapped/';
        title = 'Borzoi Fine-Mapping (Sniff) Summary';
      } else if (topic.includes('peft') || topic.includes('locon')) {
        href = '/papers/borzoi-peft/';
        title = 'Borzoi PEFT (Locon4) Summary';
      } else if (topic.includes('decima') || topic.includes('genentech')) {
        href = '/papers/decima/';
        title = 'Decima (Genentech) Summary';
      } else if (topic.includes('scooby') || topic.includes('gagneur')) {
        href = '/papers/scooby/';
        title = 'scooby (TUM & Broad) Summary';
      } else if (topic.includes('prime')) {
        href = '/papers/borzoi-prime/';
        title = 'Borzoi Prime (Calico) Summary';
      } else if (topic.includes('borzoi') || topic.includes('calico')) {
        href = '/papers/borzoi/';
        title = 'Borzoi (Calico) Summary';
      } else if (topic.includes('gpn') || topic.includes('star') || topic.includes('song')) {
        href = '/papers/gpnstar/';
        title = 'GPN-Star (Song Lab) Summary';
      }
      return {
        lines: [
          { text: `Opening ${title}…`, tone: 'ok' },
          { text: `→ ${href}`, tone: 'accent', href },
        ],
        effect: { type: 'navigate', href },
      };
    },
  },

  papers: {
    summary: 'list all computational genomics paper summaries',
    usage: 'papers [--open]',
    run: ({ index, argv }) => {
      if (argv.includes('--open')) {
        return {
          lines: [
            { text: 'Opening Computational Genomics Paper Summaries Hub…', tone: 'ok' },
            { text: '→ /papers/', tone: 'accent', href: '/papers/' },
          ],
          effect: { type: 'navigate', href: '/papers/' },
        };
      }
      const catalog = index?.papers ?? [];
      if (!catalog.length) {
        return {
          lines: [
            { text: 'Opening Computational Genomics Paper Summaries Hub…', tone: 'ok' },
            { text: '→ /papers/', tone: 'accent', href: '/papers/' },
          ],
          effect: { type: 'navigate', href: '/papers/' },
        };
      }
      return [
        { text: `LITERATURE PAPER SUMMARIES (${catalog.length})`, tone: 'head' },
        { text: '' },
        ...catalog.map((p) => ({
          text: `  ${p.year}  ${p.id.padEnd(26)} ${p.shortTitle} (${p.venue})`,
          tone: 'accent' as Tone,
          href: p.href,
        })),
        { text: '' },
        { text: 'Tip: run `paper <id>` to jump straight to any summary.', tone: 'dim' },
        { text: '→ /papers/', tone: 'accent', href: '/papers/' },
      ];
    },
  },

  git: {
    summary: 'academic git version control & career commit graph',
    usage: 'git [log|tree|status|branch|diff]',
    run: ({ args, index }) => {
      const sub = args[0]?.toLowerCase() || 'log';
      if (sub === 'log' || sub === 'tree' || sub === 'graph') {
        return [
          {
            text: '*   commit c11a30 (HEAD -> main, tag: v2026.11.30) Joined Calico Life Sciences LLC — Kelley Lab as Machine Learning Scientist (Nov 2026)',
            tone: 'head',
          },
          { text: '|\\  Author: Kuan-Hao Chao <kuanhao.chao@gmail.com> · South San Francisco, CA (Alphabet Inc.)', tone: 'dim' },
          {
            text: '| * commit f94b1e 1st place — 2026 Virtual Cell Challenge (CellularAI, Illumina BioInsight AI Lab · Nov 2026)',
            tone: 'accent',
          },
          { text: '| * commit e72a04 SpliceAI2 preprint & SpliceCOV published in Genes (Oct 2026)', tone: 'accent' },
          { text: '* | commit d48c91 Genome-wide OpenSpliceAI vs SpliceAI SNV technical report (Sep 2026)', tone: 'ok' },
          { text: '|/  commit c31f6a T2T Q100 diploid HG002 benchmark published in Cell (Aug 2026)', tone: 'dim' },
          {
            text: '*   commit b19e52 Shorkie fungal DNA LM (eLife reviewed preprint) & Shorkie Lab',
            tone: 'head',
          },
          {
            text: '*   commit a05d77 Senior Deep Learning/AI Engineer, Illumina AI Lab (Aug 2025 – Nov 2026)',
            tone: 'ok',
          },
          {
            text: '*   commit 9e8c3b Ph.D. in Computer Science, Johns Hopkins University (Salzberg & Pertea)',
            tone: 'head',
          },
          { text: '|\\  Center for Computational Biology · Sep 2021 – Aug 2025', tone: 'dim' },
          { text: '| * commit 8d4a21 OpenSpliceAI published in eLife (Jun 2025)', tone: 'accent' },
          { text: '* | commit 7c1b09 LiftOn published in Genome Research (Jan 2025)', tone: 'ok' },
          { text: '|/  commit 6b0f14 Genomics ML Research Intern, Calico Life Sciences — Kelley Lab (2024)', tone: 'dim' },
          { text: '*   commit 5a9e02 Splam published in Genome Biology & Mark O. Robbins Prize (2024)', tone: 'accent' },
          { text: '*   commit 4f2d80 Wheeler Graph Toolkit published in iScience (2023)', tone: 'out' },
          { text: '*   commit 2c8a11 sangeranalyseR published in GBE & Bioc2021 Best Poster (2021)', tone: 'out' },
          { text: '*   commit 0a1b2c B.S. in Electrical Engineering, National Taiwan University (2021)', tone: 'dim' },
          { text: '' },
          {
            text: '  Try: `git status` · `git branch` · `git diff`',
            tone: 'dim',
            actions: [
              { label: 'git status', cmd: 'git status' },
              { label: 'git branch', cmd: 'git branch' },
              { label: 'git diff', cmd: 'git diff' },
            ],
          },
        ];
      }
      if (sub === 'status') {
        const role = index?.identity?.role || 'Machine Learning Scientist, Calico Life Sciences LLC';
        return [
          { text: 'On branch main', tone: 'ok' },
          { text: "Your branch is up to date with 'origin/main'." },
          { text: '' },
          { text: 'Current Status:', tone: 'accent' },
          { text: `  Role:    ${role}` },
          { text: '  Degree:  Ph.D. in Computer Science, Johns Hopkins University (Salzberg & Pertea)' },
          { text: '  Focus:   Sequence-to-function models, RNA splicing, DNA LMs, virtual cells, genome annotation' },
          { text: '  Recent:  Joined Calico Life Sciences LLC (Nov 2026) · 2026 Virtual Cell Challenge (1st place) · SpliceAI2 · Shorkie' },
          { text: '' },
          { text: 'nothing to commit, working tree clean (actively building & publishing)', tone: 'dim' },
        ];
      }
      if (sub === 'branch') {
        return [
          { text: '* main', tone: 'ok' },
          { text: '  virtual-cell-foundation-models' },
          { text: '  sequence-to-function-dna-lm' },
          { text: '  rna-splicing-openspliceai-v2' },
          { text: '  genome-annotation-lifton-gffbase' },
        ];
      }
      if (sub === 'diff') {
        return [
          { text: 'diff --git a/genomics/annotation.py b/genomics/annotation.py', tone: 'head' },
          { text: 'index 8d4a21..f94b1e 100644', tone: 'dim' },
          { text: '--- a/genomics/annotation.py' },
          { text: '+++ b/genomics/annotation.py' },
          { text: '@@ -42,7 +42,7 @@ def predict_gene_structures(sequence):', tone: 'accent' },
          { text: '-    model = StandardHMM(states=EXON_INTRON)', tone: 'err' },
          {
            text: '+    model = ResidualCNN_Transformer(context_window=16384, heads=8)',
            tone: 'ok',
          },
          { text: '     return model.annotate(sequence)' },
        ];
      }
      return err(
        `git: '${sub}' is not a recognized git command. See 'git log', 'git status', 'git branch', 'git diff'.`
      );
    },
  },

  tview: {
    summary: 'interactive ASCII genome alignment viewer (samtools tview)',
    usage: 'tview [locus/gene]',
    run: ({ args }) => {
      const locus = args[0] || 'chr1:1000000-1000078';
      return [
        { text: `samtools tview khc_wgs_alignment.bam hg38.fa  [Locus: ${locus}]`, tone: 'head' },
        {
          text: '1000000   1000010   1000020   1000030   1000040   1000050   1000060   1000070',
          tone: 'dim',
        },
        {
          text: 'TGAGTCAGCTAGTCGATCGATCGATCGATCGATCGATCGATCGATCGATCGATCGATCGATCGATCGATCGATCGATC',
          tone: 'accent',
        },
        {
          text: '...............................................................................',
          tone: 'dim',
        },
        { text: 'TGAGTCAGCTAGTCGATCGA...........................................................' },
        { text: '....TCAGCTAGTCGATCGATCGATCGAT..................................................' },
        { text: '.......GCTAGTCGATCGATCGATCGATCGAACGATCGATCG....................................' },
        {
          text: '..........AGTCGATCGATCGATCGATCGATCGATCGATCGATC+T+TCGATCG.......................',
          tone: 'ok',
        },
        { text: '..............CGATCGATCGATCGATCGATCGATCGATCGATCGATCGATCGATCGATC................' },
        {
          text: '..................CGATCGATCGA--GATCGATCGATCGATCGATCGATCGATCGATCGATCG...........',
          tone: 'err',
        },
        { text: '......................GATCGATCGATCGATCGATCGATCGATCGATCGATCGATCGATCGATC.........' },
        { text: '..........................CGATCGATCGATCGATCGATCGATCGATCGATCGATCGATCGATCG.......' },
        { text: '' },
        {
          text: 'Mean Depth: 34.2x | Mismatches: 1 (SNP A->G) | Indels: +TT, -- | MAPQ: 60',
          tone: 'dim',
        },
        { text: 'Try: `tview TP53` · `tview BRCA1` · `tview chr1:1000000`', tone: 'dim' },
      ];
    },
  },

  sudo: {
    summary: 'execute a command as another user',
    run: ({ argv }) => [
      { text: `${USER} is not in the sudoers file.  This incident will be reported.`, tone: 'err' },
      ...(argv.length > 1 ? [{ text: '(nice try)', tone: 'dim' as Tone }] : []),
    ],
  },
};

/** Known command aliases that resolve directly to existing shell commands. */
export const ALIASES: Record<string, string> = {
  ll: 'ls -l',
  la: 'ls -la',
  cls: 'clear',
  q: 'exit',
  '?': 'help',
  latest: 'recent',
  highlights: 'recent',
  pubs: 'publications',
  blog: 'posts',
  awards: 'honors',
  teach: 'teaching',
  report: 'reports',
  lab: 'labs',
  vcc: 'man cellularai',
  cellularai: 'man cellularai',
  shorkie: 'man shorkie',
  lifton: 'man lifton',
  splam: 'man splam',
  openspliceai: 'man openspliceai',
  htop: 'top',
  links: 'socials',
  printenv: 'env',
  wget: 'curl',
  weather: 'curl wttr.in',
  nw: 'align',
  sw: 'pairwise',
  scanlines: 'crt',
  minimizer: 'minimap2',
  chaining: 'minimap2',
  bwt: 'fmindex',
  wavefront: 'wfa',
  eulerian: 'debruijn',
  assemble: 'debruijn',
  dbg: 'debruijn',
  olc: 'stringgraph',
  hifiasm: 'stringgraph',
  flye: 'stringgraph',
  canu: 'stringgraph',
  hmmer: 'phmm',
  pfam: 'phmm',
  viterbi: 'phmm',
  genscan: 'ghmm',
  augustus: 'ghmm',
  status: 'git status',
  log: 'git log',
  gittree: 'git tree',
  view: 'tview',
  race: 'duel',
  benchmark: 'duel',
  rain: 'matrix',
  dnarain: 'matrix',
  spliceai: 'ism',
  mutagenesis: 'ism',
  manhattan: 'gwas',
  prs: 'gwas',
  association: 'gwas',
  deep_dive: 'deepdive',
  concepts: 'deepdive',
  cas9: 'crispr',
  zerog: 'gravity',
  physics: 'gravity',
  retro: 'crt',
  splicerush: 'ribosome',
  piano: 'synth',
  music: 'synth',
  secrets: 'eggs',
  eastereggs: 'eggs',
};

/** Commands that cannot run before `/terminal.json` has loaded. */
export const NEEDS_INDEX = new Set(
  Object.entries(COMMANDS)
    .filter(([, cmd]) => cmd.needsIndex)
    .map(([name]) => name)
);

// --------------------------------------------------------------- dispatch ---

export function splitPipeline(input: string): string[] {
  const stages: string[] = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === '|' && !inSingle && !inDouble) {
      if (current.trim()) stages.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) stages.push(current.trim());
  return stages;
}

export function applyPipeFilter(
  lines: Line[],
  stageCmd: string,
  _state: ShellState,
  _index: TermIndex | null
): Line[] {
  const argv = parseArgv(stageCmd);
  const name = argv[0]?.toLowerCase();
  const rest = argv.slice(1);

  if (name === 'grep') {
    let ignoreCase = true;
    let invert = false;
    let pattern = '';
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === '-i') ignoreCase = true;
      else if (rest[i] === '-v') invert = true;
      else if (!pattern && !rest[i].startsWith('-')) pattern = rest[i];
    }
    if (!pattern) return lines;
    const pat = ignoreCase ? pattern.toLowerCase() : pattern;
    return lines.filter((line) => {
      const match = (ignoreCase ? line.text.toLowerCase() : line.text).includes(pat);
      return invert ? !match : match;
    });
  }

  if (name === 'head') {
    let n = 10;
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === '-n' && rest[i + 1]) n = Math.max(1, parseInt(rest[++i], 10) || 10);
      else if (/^-n\d+$/.test(rest[i])) n = Math.max(1, parseInt(rest[i].slice(2), 10) || 10);
      else if (/^-\d+$/.test(rest[i])) n = Math.max(1, parseInt(rest[i].slice(1), 10) || 10);
    }
    return lines.slice(0, n);
  }

  if (name === 'tail') {
    let n = 10;
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === '-n' && rest[i + 1]) n = Math.max(1, parseInt(rest[++i], 10) || 10);
      else if (/^-n\d+$/.test(rest[i])) n = Math.max(1, parseInt(rest[i].slice(2), 10) || 10);
      else if (/^-\d+$/.test(rest[i])) n = Math.max(1, parseInt(rest[i].slice(1), 10) || 10);
    }
    return lines.slice(-n);
  }

  if (name === 'wc') {
    const l = lines.length;
    const allText = lines.map((l) => l.text).join('\n');
    const w = allText.trim() ? allText.trim().split(/\s+/).length : 0;
    const c = new TextEncoder().encode(allText).length;
    const isL = rest.includes('-l');
    const isW = rest.includes('-w');
    const isC = rest.includes('-c') || rest.includes('-m');
    const parts: string[] = [];
    if (isL) parts.push(String(l).padStart(7));
    if (isW) parts.push(String(w).padStart(7));
    if (isC) parts.push(String(c).padStart(7));
    if (!parts.length)
      parts.push(String(l).padStart(7), String(w).padStart(7), String(c).padStart(7));
    return [{ text: parts.join(' ') }];
  }

  if (name === 'sort') {
    const reverse = rest.includes('-r');
    const sorted = [...lines].sort((a, b) => a.text.localeCompare(b.text));
    return reverse ? sorted.reverse() : sorted;
  }

  if (name === 'uniq') {
    const filtered: Line[] = [];
    for (let i = 0; i < lines.length; i++) {
      if (i === 0 || lines[i].text !== lines[i - 1].text) {
        filtered.push(lines[i]);
      }
    }
    return filtered;
  }

  return lines;
}

function execSingle(
  state: ShellState,
  cmdLine: string,
  now: Date,
  columns: number,
  narrow: boolean
): ExecResult {
  const rawArgv = parseArgv(cmdLine.replace(/^\//, ''));
  const first = rawArgv[0]?.toLowerCase() ?? '';
  const aliasExpansion = ALIASES[first];
  const argv = aliasExpansion
    ? parseArgv(`${aliasExpansion} ${rawArgv.slice(1).join(' ')}`.trim())
    : rawArgv;

  const name = argv[0];
  const cmd = COMMANDS[name];
  if (!cmd) {
    const near = Object.keys(COMMANDS).filter((c) => c.startsWith(name[0] ?? ''));
    return {
      lines: [
        { text: `${name}: command not found`, tone: 'err' },
        ...(near.length
          ? [{ text: `Did you mean: ${near.join(', ')}?`, tone: 'dim' as Tone }]
          : []),
        { text: 'Type `help` for the command list.', tone: 'dim' },
      ],
    };
  }
  if (cmd.needsIndex && !state.index) {
    return { lines: [{ text: `${name}: knowledge index unavailable`, tone: 'err' }] };
  }

  const rest = argv.slice(1);
  const flags = new Set<string>();
  const args: string[] = [];
  for (const token of rest) {
    if (/^-[a-z]+$/i.test(token)) for (const ch of token.slice(1)) flags.add(ch);
    else args.push(token);
  }

  const out = cmd.run({
    state,
    index: state.index as TermIndex,
    argv,
    args,
    flags,
    now,
    columns,
    narrow,
  });
  return Array.isArray(out) ? { lines: out } : out;
}

export function exec(
  state: ShellState,
  input: string,
  now: Date = new Date(),
  width: number | boolean = 80
): ExecResult {
  const columns = typeof width === 'number' ? Math.max(24, Math.floor(width)) : width ? 48 : 80;
  const narrow = columns < 70;
  const line = input.trim();
  if (line) {
    state.history.push(line);
    state.histIndex = state.history.length;
  }
  if (!line) return { lines: [] };

  // In chat mode every bare line is a question unless it is `exit`.
  if (state.chatMode && line !== 'exit' && !line.startsWith('/')) {
    return { lines: [], effect: { type: 'ask', question: line } };
  }

  const pipeline = splitPipeline(line);
  if (pipeline.length > 1) {
    const firstResult = execSingle(state, pipeline[0], now, columns, narrow);
    let currentLines = firstResult.lines;
    for (let i = 1; i < pipeline.length; i++) {
      currentLines = applyPipeFilter(currentLines, pipeline[i], state, state.index);
    }
    return { lines: currentLines, effect: firstResult.effect };
  }

  return execSingle(state, line, now, columns, narrow);
}

// ------------------------------------------------------------ completion ----

const MAN_TOPICS = [
  'khc',
  'cellularai',
  'shorkie',
  'shorkielab',
  'openspliceai',
  'spliceai2',
  'splicecov',
  'lifton',
  'splam',
  'gffbase',
  'sangeranalyser',
  'wgt',
  'papers',
  'deepdive',
  'gwas',
  'ism',
  'duel',
  'minimap2',
  'pairwise',
  'wfa',
  'fmindex',
  'debruijn',
  'stringgraph',
  'phmm',
  'ghmm',
  'git',
  'tview',
];

/** Tab completion over command names, aliases, subcommands, and filesystem paths. */
export function complete(state: ShellState, input: string): { value: string; options: string[] } {
  const trailingSpace = /\s$/.test(input);
  const argv = parseArgv(input);
  const word = trailingSpace ? '' : (argv[argv.length - 1] ?? '');
  const argPos = trailingSpace ? argv.length : Math.max(0, argv.length - 1);
  const cmdName = (argv[0] ?? '').toLowerCase();

  let options: string[];
  if (argv.length <= 1 && !trailingSpace) {
    const allNames = [...Object.keys(COMMANDS), ...Object.keys(ALIASES)];
    options = [...new Set(allNames)].filter((c) => c.startsWith(word)).sort();
  } else if (argPos === 1 && cmdName === 'seqkit') {
    options = ['stats', 'rc', 'translate', 'gc'].filter((s) => s.startsWith(word)).sort();
  } else if (argPos === 1 && cmdName === 'gffbase') {
    options = ['info', 'query', 'benchmark'].filter((s) => s.startsWith(word)).sort();
  } else if (argPos === 1 && cmdName === 'bedtools') {
    options = ['intersect', 'merge'].filter((s) => s.startsWith(word)).sort();
  } else if (argPos === 1 && cmdName === 'git') {
    options = ['log', 'tree', 'status', 'branch', 'diff'].filter((s) => s.startsWith(word)).sort();
  } else if (argPos === 1 && cmdName === 'cv') {
    options = ['experience', 'education', 'honors', 'mentorship', 'reviewing']
      .filter((s) => s.startsWith(word))
      .sort();
  } else if (argPos === 1 && cmdName === 'samtools') {
    options = ['flagstat', 'tview'].filter((s) => s.startsWith(word)).sort();
  } else if (argPos === 1 && cmdName === 'man') {
    options = MAN_TOPICS.filter((s) => s.startsWith(word)).sort();
  } else if (argPos === 1 && cmdName === 'help') {
    options = Object.keys(COMMANDS).filter((s) => s.startsWith(word)).sort();
  } else if (argPos === 1 && cmdName === 'paper' && state.index?.papers?.length) {
    options = state.index.papers
      .map((p) => p.id)
      .filter((id) => id.startsWith(word))
      .sort();
  } else if (argPos === 1 && cmdName === 'deepdive' && state.index?.deepDives?.length) {
    options = state.index.deepDives
      .map((d) => d.slug)
      .filter((slug) => slug.startsWith(word))
      .sort();
  } else if (argPos === 1 && cmdName === 'theme') {
    options = ['light', 'dark', 'nord', 'monokai', 'cyberdeck', 'parchment', 'toggle', 'crt']
      .filter((s) => s.startsWith(word))
      .sort();
  } else if (argPos === 1 && cmdName === 'crt') {
    options = ['off', 'amber', 'green', 'cyan', 'toggle'].filter((s) => s.startsWith(word)).sort();
  } else if (argPos === 1 && cmdName === 'sound') {
    options = ['on', 'off', 'bell', 'toggle'].filter((s) => s.startsWith(word)).sort();
  } else if (state.index) {
    const slash = word.lastIndexOf('/');
    const dirPart = slash >= 0 ? word.slice(0, slash + 1) : '';
    const leaf = slash >= 0 ? word.slice(slash + 1) : word;
    const entries = listDir(
      state.index,
      resolvePath(state.cwd, dirPart || '.'),
      leaf.startsWith('.')
    );
    options = (entries ?? [])
      .filter((e) => e.name.startsWith(leaf))
      .map((e) => `${dirPart}${e.name}${e.dir ? '/' : ''}`);
  } else options = [];

  if (options.length === 0) return { value: input, options: [] };

  // Extend to the longest common prefix so repeated Tab keeps making progress.
  let common = options[0];
  for (const option of options) {
    while (!option.startsWith(common)) common = common.slice(0, -1);
  }
  const prefix = trailingSpace ? input : input.slice(0, input.length - word.length);
  const value =
    options.length === 1 && !common.endsWith('/') ? `${prefix}${common} ` : `${prefix}${common}`;
  return { value, options: options.length > 1 ? options : [] };
}

/**
 * Fish/zsh-style inline ghost suggestion for the current draft.
 * Checks recent history first, then falls back to deterministic completion.
 */
export function suggest(state: ShellState, input: string): string {
  if (!input || state.chatMode || /\s$/.test(input)) return '';
  // Prefer most recent matching history entry.
  for (let i = state.history.length - 1; i >= 0; i--) {
    const past = state.history[i];
    if (past.startsWith(input) && past.length > input.length) return past;
  }
  const { value, options } = complete(state, input);
  const trimmed = value.trimEnd();
  if (trimmed.startsWith(input) && trimmed.length > input.length) return trimmed;
  if (options.length > 0) {
    const argv = parseArgv(input);
    const word = argv[argv.length - 1] ?? '';
    const prefix = input.slice(0, input.length - word.length);
    const candidate = `${prefix}${options[0]}`;
    if (candidate.startsWith(input) && candidate.length > input.length) return candidate;
  }
  return '';
}

/** ↑/↓ through history. Returns the line to place in the input. */
export function historyStep(state: ShellState, direction: -1 | 1, draft: string): string {
  if (!state.history.length) return draft;
  const next = state.histIndex + direction;
  if (next < 0) return state.history[0];
  if (next >= state.history.length) {
    state.histIndex = state.history.length;
    return '';
  }
  state.histIndex = next;
  return state.history[next];
}
