import { site } from '../data/site';

export type BreadcrumbItem = {
  name: string;
  path: string;
};

const SECTION_BREADCRUMBS: Record<string, BreadcrumbItem> = {
  'shorkie-lab': { name: 'Shorkie Lab', path: '/shorkie-lab/' },
  'nn-lab': { name: 'NN Lab', path: '/nn-lab/' },
  'fun-lab': { name: 'Lab for Fun', path: '/fun-lab/' },
  algorithms: { name: 'Algorithms', path: '/algorithms/' },
  papers: { name: 'Papers', path: '/papers/' },
  deep_dives: { name: 'Deep Dives', path: '/deep_dives/' },
  games: { name: 'Software', path: '/software/' },
  posts: { name: 'Posts', path: '/posts/' },
  publications: { name: 'Publications', path: '/publications/' },
  research: { name: 'Research', path: '/research/' },
  news: { name: 'News', path: '/news/' },
  reports: { name: 'Reports', path: '/reports/' },
};

const NESTED_BREADCRUMBS: Record<string, BreadcrumbItem> = {
  'games/little-light-below': { name: 'Little Light Below', path: '/games/little-light-below/' },
};

function labelFromSlug(slug: string): string {
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function inferBreadcrumbs(pathname: string, pageTitle?: string): BreadcrumbItem[] {
  const normalized = pathname.endsWith('/') ? pathname : `${pathname}/`;
  const segments = normalized.split('/').filter(Boolean);
  if (segments.length === 0) return [];

  const items: BreadcrumbItem[] = [];
  if (segments.length >= 2) {
    const rootKey = segments[0];
    const rootCrumb = SECTION_BREADCRUMBS[rootKey];
    if (rootCrumb) {
      items.push(rootCrumb);
    } else {
      items.push({ name: labelFromSlug(rootKey), path: `/${rootKey}/` });
    }
  }
  if (segments.length >= 3) {
    const nestedKey = `${segments[0]}/${segments[1]}`;
    const nestedCrumb = NESTED_BREADCRUMBS[nestedKey];
    if (nestedCrumb) {
      items.push(nestedCrumb);
    } else {
      items.push({ name: labelFromSlug(segments[1]), path: `/${nestedKey}/` });
    }
  }

  const leafName = pageTitle?.trim() || labelFromSlug(segments[segments.length - 1]);
  items.push({ name: leafName, path: normalized });
  return items;
}

export function buildBreadcrumbLd(items: BreadcrumbItem[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: 'Home',
        item: `${site.url}/`,
      },
      ...items.map((item, idx) => ({
        '@type': 'ListItem',
        position: idx + 2,
        name: item.name,
        item: new URL(item.path, site.url).href,
      })),
    ],
  };
}
