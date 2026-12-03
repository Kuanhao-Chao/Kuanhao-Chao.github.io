import { parse } from 'parse5';

export function inspectHtml(html) {
  const meta = new Map();
  const properties = new Map();
  const canonicals = [];
  const hrefs = [];
  const anchors = [];
  let hasAbstract = false;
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
      if (tag === 'meta' && attrs.property) {
        const prop = attrs.property.toLowerCase();
        if (!properties.has(prop)) properties.set(prop, []);
        properties.get(prop).push(attrs.content ?? '');
      }
      if (tag === 'meta' && attrs['http-equiv']?.toLowerCase() === 'refresh') {
        refresh = attrs.content ?? '';
      }
      if (tag === 'link' && attrs.rel?.toLowerCase() === 'canonical') canonicals.push(attrs.href);
      if (tag === 'title') title = node.childNodes.map((text) => text.value).join('').trim();
    }
    if (tag === 'a' && attrs.href) {
      hrefs.push(attrs.href);
      anchors.push({ href: attrs.href, rel: attrs.rel ?? '' });
    }
    if (tag === 'h1' && !nextHidden) headings++;
    if (attrs.id === 'abstract' || attrs['aria-labelledby'] === 'abstract' ||
        (/^h[1-6]$/.test(tag) && node.childNodes.some((child) => /^abstract$/i.test(child.value?.trim())))) {
      hasAbstract = true;
    }
    for (const child of node.childNodes ?? []) visit(child, inHead || tag === 'head', nextHidden);
  }

  visit(parse(html));
  const robotDirectives = ['robots', 'googlebot', 'bingbot'].flatMap((name) => meta.get(name) ?? []);
  return {
    meta,
    properties,
    canonicals,
    hrefs,
    anchors,
    hasAbstract,
    headings,
    title,
    refresh,
    noindex: robotDirectives.some((value) => /\b(?:noindex|none)\b/i.test(value)),
  };
}

// The site emits one robots group and uses RFC 9309 prefix, wildcard (*), and exact ($) matches.
export function robotsRules(text) {
  return [...text.matchAll(/^(Allow|Disallow):\s*(\S+)/gim)]
    .map(([, directive, pattern]) => ({ allow: directive.toLowerCase() === 'allow', pattern }));
}

function robotsPatternMatches(path, pattern) {
  const anchoredEnd = pattern.endsWith('$');
  const body = anchoredEnd ? pattern.slice(0, -1) : pattern;
  const escaped = body.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*');
  return new RegExp(`^${escaped}${anchoredEnd ? '$' : ''}`).test(path);
}

export function allowsCrawl(path, rules) {
  const matching = rules.filter(({ pattern }) => robotsPatternMatches(path, pattern));
  matching.sort((a, b) => b.pattern.length - a.pattern.length || Number(b.allow) - Number(a.allow));
  return matching[0]?.allow ?? true;
}
