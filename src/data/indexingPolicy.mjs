export const publicReportSlugs = new Set(['full-snv-scoring-technical-report']);
export const publicReportPaths = [...publicReportSlugs].map((slug) => `/reports/${slug}/`);

/**
 * Pages kept out of search by their own `noindex`. They must stay crawlable so that the tag can be
 * read, and must not be named in robots.txt, which is public.
 */
export const noindexPaths = [
  '/photos/',
  '/logo-options/',
  '/housewarming/',
  '/thesis-defense/',
  '/wedding/',
];

const excludedSections = [...noindexPaths.map((path) => path.split('/')[1]), 'search'];

/** @param {string} pathname */
export function isSitemapPath(pathname) {
  if (pathname.startsWith('/reports/')) return publicReportPaths.includes(pathname);
  const section = pathname.split('/')[1];
  return !excludedSections.includes(section);
}
