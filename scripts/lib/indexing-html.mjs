import { parse } from 'parse5';

export function inspectHtml(html) {
  const meta = new Map();
  const canonicals = [];
  const hrefs = [];
  const abstracts = [];
  let headings = 0;
  let title = '';
  let refresh;

  function visit(node, inHead = false, hidden = false) {
    const attrs = Object.fromEntries((node.attrs ?? []).map(({ name, value }) => [name, value]));
    const tag = node.tagName;
    const nextHidden = hidden || 'hidden' in attrs || attrs['aria-hidden'] === 'true';
    if (inHead) {
      if (tag === 'meta' && attrs.name) {
        const name = attrs.name.toLowerCase();
        if (!meta.has(name)) meta.set(name, []);
        meta.get(name).push(attrs.content ?? '');
      }
      if (tag === 'meta' && attrs['http-equiv']?.toLowerCase() === 'refresh') {
        refresh = attrs.content ?? '';
      }
      if (tag === 'link' && attrs.rel?.toLowerCase() === 'canonical') canonicals.push(attrs.href);
      if (tag === 'title') title = node.childNodes.map((text) => text.value).join('').trim();
    }
    if (tag === 'a' && attrs.href) hrefs.push(attrs.href);
    if (tag === 'h1' && !nextHidden) headings++;
    if (tag === 'section' && attrs['aria-labelledby'] === 'abstract' && !nextHidden) {
      const prose = node.childNodes.find((child) =>
        child.attrs?.some(({ name, value }) => name === 'class' && value.split(' ').includes('prose'))
      );
      if (prose) {
        abstracts.push(prose.childNodes.filter((child) => child.tagName === 'p')
          .map((paragraph) => paragraph.childNodes.map((text) => text.value ?? '').join(''))
          .join('\n\n'));
      }
    }
    for (const child of node.childNodes ?? []) visit(child, inHead || tag === 'head', nextHidden);
  }

  visit(parse(html));
  const robotDirectives = ['robots', 'googlebot', 'bingbot'].flatMap((name) => meta.get(name) ?? []);
  return {
    meta,
    canonicals,
    hrefs,
    abstracts,
    headings,
    title,
    refresh,
    noindex: robotDirectives.some((value) => /\b(?:noindex|none)\b/i.test(value)),
  };
}

// The site emits one robots group and uses literal prefixes with optional exact matches.
export function robotsRules(text) {
  return [...text.matchAll(/^(Allow|Disallow):\s*(\S+)/gim)]
    .map(([, directive, pattern]) => ({ allow: directive.toLowerCase() === 'allow', pattern }));
}

export function allowsCrawl(path, rules) {
  const matching = rules.filter(({ pattern }) =>
    pattern.endsWith('$') ? path === pattern.slice(0, -1) : path.startsWith(pattern)
  );
  matching.sort((a, b) => b.pattern.length - a.pattern.length || Number(b.allow) - Number(a.allow));
  return matching[0]?.allow ?? true;
}
