import { describe, expect, it } from 'vitest';
import { buildBreadcrumbLd, inferBreadcrumbs } from './breadcrumbs';
import { site } from '../data/site';

describe('buildBreadcrumbLd', () => {
  it('constructs standard root breadcrumb when given empty items', () => {
    const ld = buildBreadcrumbLd([]);
    expect(ld['@context']).toBe('https://schema.org');
    expect(ld['@type']).toBe('BreadcrumbList');
    expect(ld.itemListElement).toEqual([
      {
        '@type': 'ListItem',
        position: 1,
        name: 'Home',
        item: `${site.url}/`,
      },
    ]);
  });

  it('constructs nested breadcrumb list with correct position and absolute URLs', () => {
    const ld = buildBreadcrumbLd([
      { name: 'Publications', path: '/publications/' },
      { name: 'LiftOn', path: '/publications/lifton/' },
    ]);

    expect(ld.itemListElement).toHaveLength(3);
    expect(ld.itemListElement[0]).toEqual({
      '@type': 'ListItem',
      position: 1,
      name: 'Home',
      item: 'https://khchao.com/',
    });
    expect(ld.itemListElement[1]).toEqual({
      '@type': 'ListItem',
      position: 2,
      name: 'Publications',
      item: 'https://khchao.com/publications/',
    });
    expect(ld.itemListElement[2]).toEqual({
      '@type': 'ListItem',
      position: 3,
      name: 'LiftOn',
      item: 'https://khchao.com/publications/lifton/',
    });
  });
});

describe('inferBreadcrumbs', () => {
  it('returns a single leaf for top-level pages', () => {
    expect(inferBreadcrumbs('/cv/', 'CV')).toEqual([{ name: 'CV', path: '/cv/' }]);
  });

  it('adds hub ancestors for nested lab and game routes', () => {
    expect(inferBreadcrumbs('/shorkie-lab/genome/', 'Yeast genome browser')).toEqual([
      { name: 'Shorkie Lab', path: '/shorkie-lab/' },
      { name: 'Yeast genome browser', path: '/shorkie-lab/genome/' },
    ]);
    expect(inferBreadcrumbs('/nn-lab/transformer/', 'Transformer Studio')).toEqual([
      { name: 'NN Lab', path: '/nn-lab/' },
      { name: 'Transformer Studio', path: '/nn-lab/transformer/' },
    ]);
    expect(inferBreadcrumbs('/games/tetris/', 'Tetris')).toEqual([
      { name: 'Software', path: '/software/' },
      { name: 'Tetris', path: '/games/tetris/' },
    ]);
    expect(inferBreadcrumbs('/games/little-light-below/privacy/', 'Little Light Below — Privacy')).toEqual([
      { name: 'Software', path: '/software/' },
      { name: 'Little Light Below', path: '/games/little-light-below/' },
      { name: 'Little Light Below — Privacy', path: '/games/little-light-below/privacy/' },
    ]);
  });
});
