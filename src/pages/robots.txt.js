import { publicReportPaths } from '../data/indexingPolicy.mjs';

// The personal pages (see `noindexPaths` in indexingPolicy.mjs) are deliberately absent. Naming them
// here published a list of them to anyone who opens this file, and a crawler that may not fetch a
// page never sees its `noindex`, so a linked URL could still be listed without a description.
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
      '',
      `Sitemap: ${new URL('/sitemap-index.xml', site)}`,
      '',
    ].join('\n'),
    { headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
  );
}
