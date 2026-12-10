import { getCollection } from 'astro:content';
import { site, identity, socials } from '../data/site';
import { education, experience, honors, software } from '../data/cv';
import { ALGORITHMS } from '../data/algorithms';
import { PAPERS } from '../data/papers';
import { publicationHref } from '../lib/publicationMetadata';

/**
 * Build-time `/llms.txt` summary endpoint for AI search engines and LLM assistants.
 * Enforces strict privacy gates: excludes draft posts/news/deepDives and unlisted reports.
 */
export async function GET() {
  const [publications, research, posts, reports, deepDives, talks, teaching] = await Promise.all([
    getCollection('publications'),
    getCollection('research'),
    getCollection('posts'),
    getCollection('reports'),
    getCollection('deepDives'),
    getCollection('presentations'),
    getCollection('teaching'),
  ]);

  const livePosts = posts
    .filter((entry) => !entry.data.draft)
    .sort((a, b) => b.data.date.getTime() - a.data.date.getTime());
  const publicReports = reports
    .filter((entry) => entry.data.unlisted === false)
    .sort((a, b) => b.data.date.getTime() - a.data.date.getTime());
  const liveDeepDives = deepDives
    .filter((entry) => !entry.data.draft)
    .sort((a, b) => a.data.hub.localeCompare(b.data.hub) || a.data.order - b.data.order);
  const deepDiveHubs = liveDeepDives.filter((entry) => entry.data.isHub);
  const sortedPubs = [...publications].sort((a, b) => b.data.date.getTime() - a.data.date.getTime());
  const sortedResearch = [...research].sort((a, b) => a.data.order - b.data.order);
  const publishedPapers = PAPERS.filter((p) => p.status === 'published');
  const standaloneAlgos = ALGORITHMS.filter((a) => a.href.startsWith('/algorithms/'));

  const abs = (path: string) => (path.startsWith('http') ? path : `${site.url}${path}`);

  const lines: string[] = [
    `# ${site.name} (${site.nameZh} / 赵冠豪)`,
    '',
    `> ${site.description}`,
    '',
    '## Identity & Name Variants',
    `- Canonical name: ${site.name} (${site.nameZh})`,
    `- Given name: ${identity.givenName} | Family name: ${identity.familyName}`,
    `- Also known as / Citation forms: ${identity.alternateNames.join(', ')}`,
    `- Role: ${identity.jobTitle}, Kelley Lab, ${identity.worksFor.name} (${identity.worksFor.parentOrganization.name})`,
    `- Education: ${education.map((e) => `${e.role}, ${e.org} (${e.period})`).join('; ')}`,
    `- Research topics: ${identity.knowsAbout.join(', ')}`,
    `- ORCID: ${identity.orcidUrl}`,
    `- Website: ${site.url}/`,
    `- Email: ${site.email}`,
    '',
    '## Profiles',
    ...socials
      .filter((s) => s.key !== 'email')
      .map((s) => `- [${s.label}](${s.href})`),
    '',
    '## Core Pages',
    `- [Homepage & Profile](${site.url}/): Overview, bio, selected publications, featured tools, and interactive yeast genome browser.`,
    `- [Curriculum Vitae (Web CV & PDF)](${site.url}/cv/): Complete academic CV, career history, degrees, publications, honors, and PDF downloads.`,
    `- [Research](${site.url}/research/): Five core computational genomics & ML research directions.`,
    `- [Publications](${site.url}/publications/): ${sortedPubs.length} peer-reviewed papers, preprints, and Johns Hopkins CS Ph.D. dissertation.`,
    `- [Software](${site.url}/software/): ${software.length} open-source genomics packages and interactive browser projects.`,
    `- [Posts](${site.url}/posts/): ${livePosts.length} scholarly technical explainers with downloadable PDFs.`,
    `- [Talks & Posters](${site.url}/talks/): ${talks.length} conference talks, invited lectures, and posters.`,
    `- [Teaching & Mentorship](${site.url}/teaching/): ${teaching.length} courses taught, student mentorship, and peer-review service.`,
    `- [News](${site.url}/news/): Research milestones, awards, and software releases.`,
    `- [Projects Map](${site.url}/projects/): Project-level index connecting papers, code, docs, posts, and talks.`,
    `- [Interactive UNIX Terminal](${site.url}/terminal/): Browser shell and AI assistant over khchao.com.`,
    '',
    '## Career & Honors',
    ...experience.map(
      (e) => `- ${e.period}: ${e.role}, ${e.org}${e.unit ? ` (${e.unit})` : ''}`
    ),
    ...honors.map((h) => `- ${h.year}: ${h.title}`),
    '',
    '## Research Areas',
    ...sortedResearch.map(
      (r) => `- [${r.data.title}](${site.url}/research/${r.id}/): ${r.data.summary}`
    ),
    '',
    '## Open-Source Genomics Software',
    ...software.map(
      (t) => `- [${t.name}](${abs(t.docs ?? t.code)}) (${t.license.name}): ${t.blurb} [Code](${t.code})`
    ),
    '',
    '## Publications & Dissertation',
    ...sortedPubs.map((p) => {
      const year = p.data.date.getUTCFullYear();
      const href = abs(publicationHref(p));
      return `- [${p.data.title}](${href}) — *${p.data.venue}* (${year}). ${p.data.summary ?? ''}`.trim();
    }),
    '',
    '## Scholarly Technical Posts',
    ...livePosts.map(
      (p) => `- [${p.data.title}](${site.url}/posts/${p.id}/): ${p.data.description}`
    ),
    '',
    ...(publicReports.length
      ? [
          '## Public Technical Reports',
          ...publicReports.map(
            (r) => `- [${r.data.title}](${site.url}/reports/${r.id}/): ${r.data.description}`
          ),
          '',
        ]
      : []),
    '## Interactive Genomics & Deep Learning Labs',
    `- [Shorkie Lab](${site.url}/shorkie-lab/): In-browser ONNX interpretability for Shorkie and Shorkie_LM.`,
    `- [Shorkie Live Variant Playground](${site.url}/shorkie-lab/shorkie/): Edit yeast DNA and inspect conv-stem activations and RNA-seq predictions.`,
    `- [Yeast Genome Browser](${site.url}/shorkie-lab/genome/): Browse S. cerevisiae with Shorkie expression and Shorkie_LM constraint tracks.`,
    `- [Shorkie_LM Base Constraint](${site.url}/shorkie-lab/shorkie_lm/): Four-way nucleotide probability distributions across 16,384-bp windows.`,
    `- [DNA Attention & Receptive Field Studio](${site.url}/shorkie-lab/attention/): Multi-head attention and receptive-field visualizer.`,
    `- [NN Lab (CNN, Transformer & Mamba Studios)](${site.url}/nn-lab/): Interactive deep-learning architecture labs with live PyTorch generation.`,
    `- [Fun Lab (Chromatin 3D, Sonic Genome & Cell Lab)](${site.url}/fun-lab/): Interactive 3D chromosome folding, DNA audio synthesis, and cellular automata.`,
    '',
    '## Bioinformatics Algorithm Visualizers',
    `- [Algorithms Catalog](${site.url}/algorithms/): ${standaloneAlgos.length} interactive computational biology algorithm lessons.`,
    ...standaloneAlgos.map((a) => `- [${a.title}](${site.url}${a.href}): ${a.summary}`),
    '',
    '## Genomics & AI Paper Summaries',
    `- [Paper Summaries Catalog](${site.url}/papers/): ${publishedPapers.length} mathematical deconstructions of landmark papers.`,
    ...publishedPapers.map(
      (p) => `- [${p.shortTitle ?? p.title}](${site.url}${p.href}) (${p.venue} ${p.year})`
    ),
    '',
    '## Technical Deep Dives',
    `- [Deep Dives Catalog](${site.url}/deep_dives/): ${liveDeepDives.length} first-principles lessons across ${deepDiveHubs.length} curriculum tracks.`,
    ...deepDiveHubs.map(
      (h) => `- [${h.data.title}](${site.url}/deep_dives/${h.id}/): ${h.data.description}`
    ),
    '',
  ];

  return new Response(lines.join('\n'), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
