/**
 * Central site configuration: identity, navigation, and links.
 * Most components read from here, so this is the place to update
 * the bio, role, social handles, or menu.
 */

import { ALGORITHMS } from './algorithms';

const educationParagraph =
  'I earned my Ph.D. in Computer Science from Johns Hopkins University in August 2025, advised by Steven Salzberg and Mihaela Pertea at the Center for Computational Biology. I also hold a B.S. in Electrical Engineering from National Taiwan University.';

const bioParagraphs = [
  "I'm a Machine Learning Scientist at Calico Life Sciences LLC (Alphabet Inc.). I build sequence-to-function models and DNA language models to study gene regulation, RNA splicing, and the effects of genetic variants. My open-source work includes tools for genome annotation and pangenome analysis.",
  educationParagraph,
] as const;

const terminalBio = [
  "I'm a Machine Learning Scientist in the Kelley Lab at Calico Life Sciences LLC, a subsidiary of Alphabet Inc. I develop machine-learning models and open-source software to understand gene regulation, RNA splicing, and the effects of genetic variation. My work spans sequence-to-function modeling and DNA language models, alongside methods for genome annotation and pangenome analysis.",
  educationParagraph,
].join(' ');

export const site = {
  name: 'Kuan-Hao Chao',
  nameZh: '趙冠豪',
  role: 'Machine Learning Scientist, Calico Life Sciences LLC',
  shortRole: 'Computational biologist',
  // Shared headline for the homepage and terminal profile.
  tagline: 'I build models and tools to understand how genomes work.',
  bioParagraphs,
  // Preserve the plain-text contract used by both terminal experiences.
  bio: terminalBio,
  philosophy: 'Build what you need, use what you build.',
  url: 'https://khchao.com',
  email: 'kuanhao.chao@gmail.com',
  description:
    'Kuan-Hao Chao (趙冠豪) — Machine Learning Scientist at Calico (Ph.D., Johns Hopkins). AI for genomics: Shorkie, OpenSpliceAI, LiftOn & DNA language models.',
};

/**
 * Structured-identity facts for JSON-LD (schema.org Person). Kept here so the
 * Knowledge-Graph signal stays in sync with the rendered bio/CV.
 */
export const identity = {
  givenName: 'Kuan-Hao',
  familyName: 'Chao',
  username: 'khchao',
  orcidId: '0000-0003-0099-0692',
  orcidUrl: 'https://orcid.org/0000-0003-0099-0692',
  jobTitle: 'Machine Learning Scientist',
  worksFor: {
    name: 'Calico Life Sciences LLC',
    url: 'https://www.calicolabs.com/',
    parentOrganization: { name: 'Alphabet Inc.', url: 'https://abc.xyz/' },
  },
  alumniOf: [
    { name: 'Johns Hopkins University', url: 'https://www.jhu.edu' },
    { name: 'National Taiwan University', url: 'https://www.ntu.edu.tw/english/' },
    { name: 'Australian National University', url: 'https://www.anu.edu.au/' },
  ],
  hasCredential: [
    {
      '@type': 'EducationalOccupationalCredential',
      credentialCategory: 'degree',
      name: 'Ph.D. in Computer Science',
      recognizedBy: { '@type': 'CollegeOrUniversity', name: 'Johns Hopkins University' },
    },
    {
      '@type': 'EducationalOccupationalCredential',
      credentialCategory: 'degree',
      name: 'M.S.E. in Computer Science',
      recognizedBy: { '@type': 'CollegeOrUniversity', name: 'Johns Hopkins University' },
    },
    {
      '@type': 'EducationalOccupationalCredential',
      credentialCategory: 'degree',
      name: 'B.S. in Electrical Engineering',
      recognizedBy: { '@type': 'CollegeOrUniversity', name: 'National Taiwan University' },
    },
  ],
  knowsAbout: [
    'Computational biology',
    'Genomics',
    'Bioinformatics',
    'Deep learning',
    'Machine learning',
    'DNA language models',
    'Sequence-to-function models',
    'Genome annotation',
    'RNA splicing',
    'Genome assembly',
    'In silico mutagenesis',
    'Variant effect prediction',
    'Wavefront Alignment Algorithm',
    'Minimap2',
    'Burrows-Wheeler Transform',
    'Pangenome indexing',
    'Single-cell genomics',
    'Statistical genetics',
    'Genome-wide association studies (GWAS)',
  ],
  // Every spelling, initial, citation order, and script variant of the name
  // (romanization spacing/hyphen/case, PubMed/author-index initials, Traditional &
  // Simplified Chinese, and domain handles) so Person JSON-LD ties each query to
  // this canonical identity.
  alternateNames: [
    '趙冠豪',
    '赵冠豪',
    '冠豪趙',
    '趙 冠豪',
    'Kuan Hao Chao',
    'Kuan-hao Chao',
    'Kuan hao Chao',
    'kuan-hao chao',
    'kuan hao chao',
    'Kuanhao Chao',
    'KuanHao Chao',
    'kuanhao chao',
    'KH Chao',
    'K-H Chao',
    'K.-H. Chao',
    'K. H. Chao',
    'K.H. Chao',
    'K H Chao',
    'kh chao',
    'k-h chao',
    'Chao Kuan-Hao',
    'Chao Kuan Hao',
    'Chao Kuanhao',
    'Chao, Kuan-Hao',
    'Chao, Kuan Hao',
    'Chao, Kuanhao',
    'Chao, K.-H.',
    'Chao, K-H',
    'Chao, K. H.',
    'Chao, K.H.',
    'Chao, KH',
    'Chao KH',
    'Chao K-H',
    'khchao',
    'khc',
  ],
  websiteAlternateNames: [
    'Kuan-Hao Chao',
    'Kuan Hao Chao',
    'Kuanhao Chao',
    'KuanHao Chao',
    'KH Chao',
    'K-H Chao',
    'K.-H. Chao',
    'Chao Kuan-Hao',
    '趙冠豪',
    '赵冠豪',
    'khchao',
    'khchao.com',
  ],
  twitter: '@KuanHaoChao',
  sameAs: [
    'https://scholar.google.com/citations?user=n2AvFg0AAAAJ&hl=en',
    'https://orcid.org/0000-0003-0099-0692',
    'https://github.com/Kuanhao-Chao',
    'https://www.linkedin.com/in/kuanhao-chao/',
    'https://x.com/KuanHaoChao',
    'https://bsky.app/profile/kuanhaochao.bsky.social',
    'https://www.semanticscholar.org/author/Kuan-Hao-Chao/148720875',
    'https://dblp.org/pid/283/4611.html',
  ],
};

/**
 * Cloudflare Worker backing `ask` in the /terminal/ shell (see `worker/`). Runs an
 * open model on Workers AI at no cost.
 *
 * Empty string disables the LLM path entirely — the shell then answers from its own
 * in-browser index, which is also the automatic fallback whenever the endpoint is
 * unreachable. Setting this also requires adding the origin to `connect-src` in
 * `src/components/BaseHead.astro`, or the browser's CSP will block the request.
 */
export const askEndpoint = 'https://khchao-ask.khchao.workers.dev';

/**
 * Cloudflare Web Analytics token for khchao.com. It is public: every visitor's browser sends it.
 *
 * Empty string means nobody is counted and nothing is loaded. `BaseHead.astro` holds the rules for
 * who is counted, `npm run audit:analytics` tests them, and the weekly live watch checks that the
 * published homepage still carries this value.
 */
export const cloudflareAnalyticsToken = '5a0bfec539b148b781759fb6e735b992';

export type NavGroup = 'pages' | 'labs';

export type NavItem = {
  label: string;
  href: string;
  footerOnly?: boolean;
  /** Hide only in the shared footer; keep the page in the navigation registry. */
  footerHidden?: boolean;
  group?: NavGroup;
};

export const nav: NavItem[] = [
  // Pages & Academic Work
  { label: 'Research', href: '/research/', group: 'pages' },
  { label: 'Publications', href: '/publications/', group: 'pages' },
  { label: 'Projects', href: '/projects/', footerOnly: true, footerHidden: true, group: 'pages' },
  { label: 'Software', href: '/software/', group: 'pages' },
  { label: 'Talks', href: '/talks/', group: 'pages' },
  { label: 'Teaching', href: '/teaching/', group: 'pages' },
  { label: 'CV', href: '/cv/', footerOnly: true, footerHidden: true, group: 'pages' },
  { label: 'Photos', href: '/photos/', footerOnly: true, footerHidden: true, group: 'pages' },
  { label: 'Posts', href: '/posts/', group: 'pages' },
  { label: 'News', href: '/news/', group: 'pages' },

  // Interactive Labs & Explorations
  { label: 'Algorithms', href: '/algorithms/', footerOnly: true, footerHidden: true, group: 'labs' },
  { label: 'Deep Dives', href: '/deep_dives/', footerOnly: true, footerHidden: true, group: 'labs' },
  { label: 'Papers', href: '/papers/', footerOnly: true, footerHidden: true, group: 'labs' },
  { label: 'Cell Lab', href: '/lab', footerOnly: true, footerHidden: true, group: 'labs' },
  { label: 'Shorkie Lab', href: '/shorkie-lab/', footerOnly: true, group: 'labs' },
  { label: 'NN Lab', href: '/nn-lab/', footerOnly: true, footerHidden: true, group: 'labs' },
  { label: 'Fun Lab', href: '/fun-lab/', footerOnly: true, footerHidden: true, group: 'labs' },
  { label: 'Terminal', href: '/terminal/', footerOnly: true, group: 'labs' },
  { label: 'Search', href: '/search/', footerOnly: true, group: 'labs' },
];

export const navPages = nav.filter((item) => item.group === 'pages');
export const navLabs = nav.filter((item) => item.group === 'labs');
export const footerPages = navPages.filter((item) => !item.footerHidden);
export const footerLabs = navLabs.filter((item) => !item.footerHidden);

export interface LabNavItem {
  id: string;
  title: string;
  href: string;
  sub: string;
  icon: string;
  badge?: string;
}

export const labNavItems: LabNavItem[] = [
  {
    id: 'genome-browser',
    title: 'Genome Browser',
    href: '/shorkie-lab/genome/',
    sub: 'Yeast genome & Shorkie_LM',
    icon: '🧬',
    badge: 'Live',
  },
  {
    id: 'shorkie-lab',
    title: 'Shorkie Lab',
    href: '/shorkie-lab/',
    sub: 'In-browser DNA LM & ISM',
    icon: '🧠',
  },
  {
    id: 'algorithms',
    title: 'Algorithms',
    href: '/algorithms/',
    sub: `${ALGORITHMS.length} genomics & ML visuals`,
    icon: '⚡',
  },
  {
    id: 'terminal',
    title: 'Terminal',
    href: '/terminal/',
    sub: 'Unix shell & AI assistant',
    icon: '💻',
    badge: '$ shell',
  },
];

export type SocialKey =
  'email' | 'scholar' | 'github' | 'linkedin' | 'orcid' | 'twitter' | 'bluesky' | 'calendly';

export const socials: { key: SocialKey; label: string; href: string }[] = [
  { key: 'email', label: 'Email', href: 'mailto:kuanhao.chao@gmail.com' },
  {
    key: 'scholar',
    label: 'Google Scholar',
    href: 'https://scholar.google.com/citations?user=n2AvFg0AAAAJ&hl=en',
  },
  { key: 'github', label: 'GitHub', href: 'https://github.com/Kuanhao-Chao' },
  { key: 'linkedin', label: 'LinkedIn', href: 'https://www.linkedin.com/in/kuanhao-chao/' },
  { key: 'orcid', label: 'ORCID', href: 'https://orcid.org/0000-0003-0099-0692' },
  { key: 'twitter', label: 'X', href: 'https://x.com/KuanHaoChao' },
  { key: 'bluesky', label: 'Bluesky', href: 'https://bsky.app/profile/kuanhaochao.bsky.social' },
  { key: 'calendly', label: 'Coffee chat', href: 'https://calendly.com/kuanhao-chao/30min' },
];

export const socialByKey = Object.fromEntries(socials.map((s) => [s.key, s]));
