import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Since compiler 0.5 Astro reads a quoted attribute of a component as a JavaScript string, so
 * `<Katex tex="\text{a} \to b" />` hands KaTeX a tab, `ext{a}`, another tab and `o b`. The page
 * still builds, and it reads "ext{a} o b" where the formula was. Write tex={String.raw`…`}.
 */
const files = readdirSync('src', { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.astro'))
  .map((file) => join('src', file));

/** Quoted attributes with a backslash on component tags, outside frontmatter, scripts and styles. */
function escapedAttributes(source: string): string[] {
  const markup = source
    .replace(/^---\n[\s\S]*?\n---\n/, '')
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '');
  return [...markup.matchAll(/<[A-Z][\w.]*\s(?:[^<>"'{]|"[^"]*"|'[^']*'|\{[^{}]*\})*/g)].flatMap(([tag]) =>
    [...tag.matchAll(/[\w:-]+=(?:"[^"]*\\[^"]*"|'[^']*\\[^']*')/g)].map(([attribute]) => attribute)
  );
}

describe('quoted component attributes', () => {
  it('finds the form that breaks, and leaves the safe ones alone', () => {
    expect(escapedAttributes('<Katex tex="\\text{a}" />')).toHaveLength(1);
    expect(escapedAttributes('<Katex display class="b" tex="x > \\frac12" />')).toHaveLength(1);
    expect(escapedAttributes('<Katex tex={String.raw`\\text{a}`} />')).toEqual([]);
    expect(escapedAttributes('<textarea placeholder="a\\nb"></textarea>')).toEqual([]);
  });

  it('never contain a backslash', () => {
    const found = files.flatMap((file) =>
      escapedAttributes(readFileSync(file, 'utf8')).map((attribute) => `${file}: ${attribute}`)
    );
    expect(files.length).toBeGreaterThan(100);
    expect(found).toEqual([]);
  });
});
