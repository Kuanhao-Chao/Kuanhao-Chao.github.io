import { publicReportPaths } from '../data/indexingPolicy.mjs';

/** @type {import('astro').APIRoute} */
export function GET({ site }) {
  return new Response(
    [
      'User-agent: *',
      'Allow: /reports/$',
      ...publicReportPaths.map((path) => `Allow: ${path}`),
      'Disallow: /reports/',
      'Disallow: /photos/',
      'Disallow: /logo-options/',
      '',
      `Sitemap: ${new URL('/sitemap-index.xml', site)}`,
      '',
    ].join('\n'),
    { headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
  );
}
