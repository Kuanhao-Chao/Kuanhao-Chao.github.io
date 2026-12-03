export const publicReportSlugs = new Set(['full-snv-scoring-technical-report']);
export const publicReportPaths = [...publicReportSlugs].map((slug) => `/reports/${slug}/`);

const excludedSections = ['papers', 'algorithms', 'deep_dives', 'photos', 'logo-options', 'search'];

/** @param {string} pathname */
export function isSitemapPath(pathname) {
  if (pathname.startsWith('/reports/')) return publicReportPaths.includes(pathname);
  const section = pathname.split('/')[1];
  return !excludedSections.includes(section);
}
