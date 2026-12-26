/** Career data sourced from the CV. Rendered on the home and teaching pages. */

export type Position = {
  role: string;
  org: string;
  unit?: string;
  location?: string;
  advisor?: string;
  details?: string[];
  period: string;
  url?: string;
  /** Included on the full /cv/ record while keeping the homepage overview compact. */
  cvOnly?: boolean;
};

export const experience: Position[] = [
  {
    role: 'Machine Learning Scientist',
    org: 'Calico Life Sciences LLC',
    unit: 'Kelley Lab',
    location: 'South San Francisco, CA',
    advisor: 'Supervisor: David R. Kelley, Ph.D.',
    period: 'Nov 2026 – Present',
    url: 'https://www.calicolabs.com/',
  },
  {
    role: 'Senior Deep Learning/AI Engineer',
    org: 'Illumina',
    unit: 'AI Lab',
    location: 'Foster City, CA',
    advisor: 'Supervisors: Kishore Jaganathan, Ph.D.; Kyle Kai-How Farh, Ph.D.',
    period: 'Aug 2025 – Nov 2026',
    url: 'https://www.illumina.com/informatics/ai-in-genomics.html',
  },
  {
    role: 'Genomics ML Research Intern',
    org: 'Calico Life Sciences',
    unit: 'Kelley Lab',
    location: 'South San Francisco, CA',
    advisor: 'Advisor: David R. Kelley, Ph.D.',
    period: 'May 2024 – Aug 2024',
    url: 'https://www.calicolabs.com/',
  },
  {
    role: 'Research Assistant',
    org: 'Academia Sinica',
    unit: 'Institute of Information Science',
    location: 'Taipei, Taiwan',
    advisor: 'HK Tsai Lab · Advisor: Huai-Kuang Tsai, Ph.D.',
    period: 'Jul 2020 – Feb 2021',
    url: 'https://www.iis.sinica.edu.tw/en/index.html',
  },
  {
    role: 'Research Student',
    org: 'Australian National University',
    unit: 'Research School of Biology',
    location: 'Canberra, Australia',
    advisor: 'Lanfear Lab · Advisor: Robert Lanfear, Ph.D.',
    period: 'Oct 2019 – Aug 2020',
    url: 'https://biology.anu.edu.au/',
  },
  {
    role: 'Research Student',
    org: 'National Taiwan University',
    unit: 'Centers of Genomic and Precision Medicine',
    location: 'Taipei, Taiwan',
    advisor: 'Bioinformatics Core Lab · Advisors: Eric Y. Chuang, Ph.D.; Tzu-Pin Lu, Ph.D.',
    period: 'Aug 2018 – Jul 2019',
    url: 'https://www.ntu.edu.tw/english/',
  },
  {
    role: 'Software Engineer Intern',
    org: 'Institute for Information Industry',
    unit: 'Cybersecurity Technology Institute',
    location: 'Taipei, Taiwan',
    advisor: 'Advisor: Ching-Hao Mao, Ph.D.',
    period: 'Dec 2017 – Jan 2018',
    cvOnly: true,
  },
];

export const education: Position[] = [
  {
    role: 'Ph.D., Computer Science',
    org: 'Johns Hopkins University',
    unit: 'Center for Computational Biology',
    location: 'Baltimore, MD',
    advisor: 'Advisors: Steven Salzberg, Ph.D. & Mihaela Pertea, Ph.D.',
    details: [
      'Dissertation: Decoding the Language of Genomes: Bridging Sequences and Function through Deep Learning',
      'Committee: Steven Salzberg, Mihaela Pertea, Ben Langmead, David R. Kelley, Anqi Liu',
    ],
    period: 'Aug 2021 – Aug 2025',
    url: 'https://ccb.jhu.edu/',
  },
  {
    role: 'M.S.E., Computer Science',
    org: 'Johns Hopkins University',
    location: 'Baltimore, MD',
    advisor: 'Advisors: Steven Salzberg, Ph.D. & Mihaela Pertea, Ph.D.',
    period: 'Aug 2021 – May 2023',
    url: 'https://www.cs.jhu.edu/',
  },
  {
    role: 'B.S., Electrical Engineering',
    org: 'National Taiwan University',
    location: 'Taipei, Taiwan',
    period: 'Sep 2016 – Jan 2021',
    url: 'https://www.ntu.edu.tw/english/',
  },
  {
    role: 'Exchange Student',
    org: 'Australian National University',
    location: 'Canberra, Australia',
    period: 'Jul 2019 – Jul 2020',
    url: 'https://www.anu.edu.au/',
    cvOnly: true,
  },
];

export type Honor = { title: string; year: string; url?: string };

export const honors: Honor[] = [
  {
    title: 'Research highlight, JHU Department of Computer Science',
    year: '2025',
    url: 'https://www.cs.jhu.edu/news/solving-the-bottleneck-in-genome-biology/',
  },
  {
    title: 'Research highlight (Splam), JHU HUB & Whiting School of Engineering',
    year: '2024',
    url: 'https://hub.jhu.edu/2024/12/11/splam-pinpoints-gene-splicing/',
  },
  {
    title: 'Mark O. Robbins Prize, Advanced Research Computing at Hopkins',
    year: '2024',
    url: 'https://www.cs.jhu.edu/news/phd-student-kuan-hao-chao-wins-mark-o-robbins-prize-in-high-performance-computing/',
  },
  {
    title: 'Taiwan Government Scholarship to Study Abroad (GSSA)',
    year: '2024',
    url: 'https://twgps.moe.edu.tw/',
  },
  {
    title: 'Research highlight (WGT), JHU Whiting School of Engineering & Department of Computer Science',
    year: '2024',
  },
  {
    title: 'Best Poster Award, Bioconductor Conference (Bioc2021)',
    year: '2021',
    url: 'https://bioc2021.bioconductor.org/',
  },
  {
    title: 'College Student Research Fellowship, Taiwan Ministry of Science and Technology',
    year: '2019',
  },
  {
    title: 'Outstanding Research Prize (1st prize), NTU Centers of Genomic and Precision Medicine Research Contest',
    year: '2018',
  },
  { title: 'Elite Prize (1st place), HackNTU hackathon', year: '2017' },
];

export type Mentee = {
  name: string;
  detail: string;
  url?: string;
  links?: { label: string; url: string }[];
};

export const mentorship: Mentee[] = [
  {
    name: 'Alan Mao',
    detail:
      'JHU Computer Science & Biomedical Engineering undergrad (2023–2025); now a Ph.D. candidate in Biomedical Data Science at Stanford.',
    url: 'https://dbds.stanford.edu/',
  },
  {
    name: 'JHU Deep Learning + Genomics Study Group',
    detail:
      'Co-founder and organizer (with Mahler Revsine) of a biweekly deep-learning and genomics seminar at Johns Hopkins (Oct 2024 to Aug 2025), hosting speakers and open discussion across both fields.',
    links: [
      {
        label: 'Slides',
        url: 'https://drive.google.com/file/d/1E6Is-48GBmqK98Qh7FeQc8OEtGn4oN-A/view?usp=sharing',
      },
      {
        label: 'Repository',
        url: 'https://drive.google.com/drive/folders/15yCXZd5sCuCwPULc3b7p8X5OK8XqbdNp?usp=drive_link',
      },
      {
        label: 'Schedule',
        url: 'https://docs.google.com/spreadsheets/d/1mRFnzRyX5ThY69i_ne4oGkJJjmoyl4N0d_7tl2tC1Ts/edit?usp=sharing',
      },
    ],
  },
];

export const reviewing: string[] = [
  'Cell Reports Methods',
  'Journal of Translational Medicine',
  'PLOS ONE',
  'Computational and Structural Biotechnology Journal',
  'Human Genetics and Genomics Advances',
  'BMC Bioinformatics',
  'BMC Genomics',
  'Scientific Reports',
  'Genome Research',
  'G3: Genes, Genomes, Genetics',
  'Nature Machine Intelligence',
  'International Society for Computational Biology (ISCB)',
  'Chromatographia',
];

export type SoftwareTool = {
  name: string;
  /** Release/publication date (ISO YYYY-MM-DD); /software sorts newest-first by this. */
  date: string;
  blurb: string;
  license: { name: string; url: string };
  code: string;
  docs?: string;
  paper?: string;
  poster?: string;
  /** URL to in-browser interactive lab (e.g. /shorkie-lab/). */
  lab?: string;
  /** Slug(s) of related /posts/ deep-dives (see src/content/posts). */
  posts?: string[];
  /** Logo basename in src/assets/logos/software/<logo>.png (resolved on /software). */
  logo?: string;
};

const LICENSE = {
  apache: { name: 'Apache 2.0', url: 'https://opensource.org/license/apache-2-0' },
  gpl3: { name: 'GPLv3', url: 'https://www.gnu.org/licenses/gpl-3.0.en.html' },
  mit: { name: 'MIT', url: 'https://opensource.org/licenses/MIT' },
} as const;

/** Open-source research software. Rendered on the /software/ page. */
export const software: SoftwareTool[] = [
  {
    name: 'Shorkie',
    date: '2025-09-19',
    logo: 'shorkie',
    blurb: 'Yeast RNA-Seq coverage predictor powered by a fungal DNA language model.',
    license: LICENSE.apache,
    code: 'https://github.com/calico/shorkie-paper',
    docs: 'https://khchao.com/shorkie/',
    lab: '/shorkie-lab/',
    paper: 'https://doi.org/10.7554/eLife.112217.1',
    posts: ['shorkie'],
  },
  {
    name: 'OpenSpliceAI',
    date: '2025-06-01',
    logo: 'openspliceai',
    blurb:
      'Modular PyTorch splice-site prediction framework built for straightforward retraining across species.',
    license: LICENSE.gpl3,
    code: 'https://github.com/Kuanhao-Chao/openspliceai',
    docs: 'https://khchao.com/OpenSpliceAI/',
    paper: 'https://doi.org/10.7554/eLife.107454.3',
    poster: 'https://storage.googleapis.com/storage.khchao.com/poster/BDS_OpenSpliceAI.pdf',
    posts: ['openspliceai'],
  },
  {
    name: 'LiftOn',
    date: '2025-02-01',
    logo: 'lifton',
    blurb: 'Genome-annotation lift-over tool that combines DNA and protein alignments.',
    license: LICENSE.gpl3,
    code: 'https://github.com/Kuanhao-Chao/LiftOn',
    docs: 'https://khchao.com/LiftOn/',
    paper: 'https://doi.org/10.1101/gr.279620.124',
    poster: 'https://storage.googleapis.com/storage.khchao.com/poster/RECOMB_LiftOn.pdf',
    posts: ['lifton'],
  },
  {
    name: 'gffbase',
    date: '2024-11-01',
    logo: 'gffbase',
    blurb:
      'High-performance genomic-annotation engine combining a SIMD Rust parser, DuckDB columnar backend, and zero-copy PyArrow interface.',
    license: LICENSE.apache,
    code: 'https://github.com/Kuanhao-Chao/gffbase',
    docs: 'https://khchao.com/gffbase/',
  },
  {
    name: 'Splam',
    date: '2024-08-15',
    logo: 'splam',
    blurb: 'Deep-learning splice-site predictor that improves spliced alignments.',
    license: LICENSE.mit,
    code: 'https://github.com/Kuanhao-Chao/splam',
    docs: 'https://khchao.com/splam/',
    posts: ['splam'],
    paper: 'https://doi.org/10.1186/s13059-024-03379-4',
    poster: 'https://storage.googleapis.com/storage.khchao.com/poster/ISMB_splam.pdf',
  },
  {
    name: 'sangeranalyseR',
    date: '2021-03-01',
    blurb: 'R/Bioconductor package for simple, interactive Sanger-sequencing analysis.',
    license: LICENSE.mit,
    code: 'https://github.com/roblanf/sangeranalyseR',
    docs: 'https://sangeranalyser.readthedocs.io/en/latest/',
    posts: ['sangeranalyser'],
    paper: 'https://doi.org/10.1093/gbe/evab028',
    poster: 'https://storage.googleapis.com/storage.khchao.com/poster/Bioc_sangeranalyseR.pdf',
  },
  {
    name: 'Wheeler Graph Toolkit',
    date: '2023-07-14',
    logo: 'wgt',
    blurb: 'Tools and algorithms for recognizing, visualizing, and generating Wheeler graphs.',
    license: LICENSE.mit,
    code: 'https://github.com/Kuanhao-Chao/Wheeler_Graph_Toolkit',
    paper: 'https://doi.org/10.1016/j.isci.2023.107402',
    posts: ['wgt'],
    poster: 'https://storage.googleapis.com/storage.khchao.com/poster/RECOMB_WGT.pdf',
  },
];

export type SideProject = { name: string; detail: string; url: string };

export const sideProjects: SideProject[] = [
  {
    name: 'Biobaby',
    detail:
      'A superhero action platformer where a caped molecular baby clears cellular obstacle courses using projectile blasts.',
    url: 'https://storage.googleapis.com/storage.khchao.com/biobaby/index.html',
  },
  {
    name: 'Tank Fire',
    detail:
      'Real-time armored combat across cratered battlefields: maneuver stylized tanks, lead your cannon shots, and knock out enemy divisions.',
    url: 'https://storage.googleapis.com/storage.khchao.com/tanks_fire/index.html',
  },
  {
    name: 'Genome Jumper',
    detail:
      'Climb a gene as a small RNA polymerase, through four chapters that each bring their own footing, hazards and goal, on replayable seeds.',
    url: '/games/genome-jumper/',
  },
  {
    name: '100-Floor Descent',
    detail:
      'Cave-descent arcade across five illustrated regions with Classic, 100-floor Trial, Remix, and Practice modes, English/繁體中文 text, touch controls, and shared seeded runs.',
    url: '/games/100-floor-descent/',
  },
  {
    name: 'Little Light Below',
    detail:
      'Painted cave adventure in development for iOS and Android, featuring four travelers across eight worlds, distinct abilities, local practice, and personal-best lantern echoes.',
    url: '/games/little-light-below/',
  },
  {
    name: 'Flappy Penguin',
    detail:
      'Arctic side-scroller built around tight timing as you fly past glacial columns, icebergs, and shifting blizzard drafts.',
    url: 'https://storage.googleapis.com/storage.khchao.com/flappy_penguin/index.html',
  },
  {
    name: 'Proofreader',
    detail:
      'First-person 3D shooter through six buildings, each with its own floor plan and its own trick, with three weapons, enemies that announce every attack, a three-shield guardian, and keyboard, mouse or touch controls.',
    url: '/games/proofreader/',
  },
  {
    name: 'Proofreader Classic',
    detail:
      'Pixel-art shooter through six small buildings, each with its own trick, where every kind of DNA copying error attacks in its own way, plus an endless run, for keyboard, mouse or touch.',
    url: '/games/proofreader-classic/',
  },
  {
    name: 'Dino Run',
    detail:
      'Runner along a gene, from promoter to poly-A tail: five places that each add an obstacle, three small goals a run, an unranked Practice mode, and shareable courses.',
    url: '/games/dino-run/',
  },
  {
    name: 'Snake',
    detail:
      'Snake that eats DNA bases: six gardens that each add a new idea, three small goals a garden, an endless run, and a hunt for real DNA motifs, for keyboard or touch.',
    url: '/games/snake/',
  },
  {
    name: 'Tetris',
    detail:
      'Falling-block puzzle with a 100-line marathon, a race to 40 lines, two minutes for points, and twelve small puzzles that each have a solution, for keyboard or touch.',
    url: '/games/tetris/',
  },
  {
    name: 'Chinese Chess',
    detail:
      'Interactive Xiangqi (象棋) board with lacquer pieces, keyboard navigation, four rule-study positions, a cancellable Worker AI, and local two-player matches.',
    url: '/games/chinese-chess/',
  },
  {
    name: '2048',
    detail:
      'Sliding-tile number puzzle offering three board sizes, saved-game resume, a 20-step undo history, and reproducible random tile spawns.',
    url: '/games/2048/',
  },
  {
    name: 'Minesweeper',
    detail:
      'Classic logic board with guaranteed safe first clicks, visible-clue practice hints, chord previews, keyboard navigation, adjustable tiles, and scrollable Expert grids.',
    url: '/games/minesweeper/',
  },
  {
    name: 'CRISPR Commander',
    detail:
      'Cutting game about how bacteria tell phage DNA from their own: read the PAM, pick Cas9 or Cas12a, and cut, through eight short missions and an endless run.',
    url: '/games/crispr-commander/',
  },
  {
    name: 'Phage Defense',
    detail:
      'Tower defense about how bacteria stop phages: each phage is made differently, so EcoRI, Cas9, Cas13a and GmrSD each stop only some of them, across five missions and a 15-wave outbreak.',
    url: '/games/phage-defense/',
  },
  {
    name: 'Jetpack Joyride',
    detail:
      'One-button flying game through a cell, from the membrane to the nucleus: six flights that each bring one new danger, an endless run, and a computer check that every stretch can be flown.',
    url: '/games/jetpack-joyride/',
  },
  {
    name: 'BayRoute',
    detail:
      'Twelve small road maps: draw the quickest route, watch a search algorithm look for it, then play the search yourself. A city explorer compares six searches on a selection of real roads.',
    url: '/games/bay-route/',
  },
];
