import { readdirSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';

/** @param {string} collection */
export function readCollectionFrontmatter(collection) {
  const dir = new URL(`../../src/content/${collection}/`, import.meta.url);
  return readdirSync(dir, { withFileTypes: true })
    .filter((file) => file.isFile() && /\.mdx?$/.test(file.name))
    .map(({ name }) => {
      const slug = name.replace(/\.mdx?$/, '');
      const text = readFileSync(new URL(name, dir), 'utf8');
      const frontmatter = text.match(/^---\r?\n([\s\S]+?)\r?\n---(?:\r?\n|$)/)?.[1];
      if (!frontmatter) throw new Error(`Missing frontmatter for ${collection}/${name}`);
      return { slug, data: parse(frontmatter) };
    });
}
