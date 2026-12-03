import { publicReportPaths } from '../data/indexingPolicy.mjs';

/** @type {import('astro').APIRoute} */
export function GET({ site }) {
  return new Response(
    [
      'User-agent: *',
      'Allow: /posts/',
      'Allow: /reports/$',
      ...publicReportPaths.map((path) => `Allow: ${path}$`),
      'Disallow: /reports/',
      'Disallow: /downloads/*.pdf',
      'Disallow: /downloads/*.zip',
      'Disallow: /photos/',
      'Disallow: /logo-options/',
      'Disallow: /housewarming/',
      'Disallow: /thesis-defense/',
      'Disallow: /wedding/',
      '',
      `Sitemap: ${new URL('/sitemap-index.xml', site)}`,
      '',
    ].join('\n'),
    { headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
  );
}
