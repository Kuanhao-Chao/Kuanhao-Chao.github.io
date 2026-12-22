/**
 * KaTeX writes a named operator as two siblings: `<mi>max</mi><mo>&#x2061;</mo>` (the second is the
 * invisible "function application" character). That is fine in a row, but inside a subscript such as
 * `D_{\max}` it gives `<msub>` three children where MathML allows two. Firefox logs "Invalid markup"
 * and drops the element, so assistive technology loses the formula. The visible KaTeX HTML is a
 * separate copy and never looked wrong, which is how 44 formulas shipped like this.
 *
 * Wrapping the pair in an `<mrow>` makes it one child and changes no meaning. Two entry points,
 * because the site renders math two ways: `rehypeMathmlArity` runs after rehype-katex on Markdown
 * and MDX, and `fixMathmlArity` post-processes the string `Katex.astro` gets from KaTeX.
 */
const APPLY = '\u2061';

/** How many children each fixed-arity MathML element must have. */
export const MATHML_ARITY = {
  msub: 2,
  msup: 2,
  msubsup: 3,
  munder: 2,
  mover: 2,
  munderover: 3,
  mfrac: 2,
  mroot: 2,
};

/** @param {any} node */
const isApply = (node) =>
  node?.type === 'element' &&
  node.tagName === 'mo' &&
  node.children?.length === 1 &&
  node.children[0].value === APPLY;

/** @param {any} node */
function fixNode(node) {
  if (!node?.children) return;
  for (const child of node.children) fixNode(child);
  if (!Object.hasOwn(MATHML_ARITY, node.tagName ?? '')) return;
  const out = [];
  for (const child of node.children) {
    const previous = out.at(-1);
    if (isApply(child) && previous?.type === 'element')
      out[out.length - 1] = {
        type: 'element',
        tagName: 'mrow',
        properties: {},
        children: [previous, child],
      };
    else out.push(child);
  }
  node.children = out;
}

export function rehypeMathmlArity() {
  return fixNode;
}

/** Index of the opening tag that matches the closing tag ending at `end`, or -1. */
function openingOf(/** @type {string} */ html, /** @type {number} */ end) {
  const name = /<\/([a-z]+)>$/.exec(html.slice(Math.max(0, end - 24), end))?.[1];
  if (!name) return -1;
  let depth = 0;
  for (let at = end; at > 0; ) {
    const close = html.lastIndexOf(`</${name}>`, at - 1);
    let open = html.lastIndexOf(`<${name}`, at - 1);
    while (open >= 0 && !/[\s>]/.test(html[open + name.length + 1]))
      open = html.lastIndexOf(`<${name}`, open - 1);
    if (open < 0) return -1;
    if (close > open) {
      depth++;
      at = close;
    } else {
      depth--;
      at = open;
      if (depth === 0) return open;
    }
  }
  return -1;
}

/** @param {string} html KaTeX output @returns {string} */
export function fixMathmlArity(html) {
  const apply = `<mo>${APPLY}</mo>`;
  let out = html;
  for (let at = out.indexOf(apply); at >= 0; at = out.indexOf(apply, at)) {
    const end = at + apply.length;
    const start = openingOf(out, at);
    if (start < 0) {
      at = end;
      continue;
    }
    out = `${out.slice(0, start)}<mrow>${out.slice(start, end)}</mrow>${out.slice(end)}`;
    at = end + '<mrow></mrow>'.length;
  }
  return out;
}

/**
 * Elements with the wrong number of children in a page of HTML, for the build audit and the tests.
 * @param {string} html
 * @returns {string[]}
 */
export function mathmlArityErrors(html) {
  /** @type {string[]} */
  const errors = [];
  for (const [math] of html.matchAll(/<math[\s>].*?<\/math>/gs)) {
    /** @type {{ name: string, children: number }[]} */
    const stack = [];
    for (const [, slash, name, selfClosing] of math.matchAll(/<(\/?)([a-z]+)[^>]*?(\/?)>/g)) {
      if (slash) {
        const closed = stack.pop();
        const want = MATHML_ARITY[/** @type {keyof typeof MATHML_ARITY} */ (closed?.name)];
        if (closed && want !== undefined && closed.children !== want)
          errors.push(`<${closed.name}> has ${closed.children} children, expected ${want}`);
        continue;
      }
      const parent = stack.at(-1);
      if (parent) parent.children++;
      if (!selfClosing) stack.push({ name, children: 0 });
    }
  }
  return errors;
}
