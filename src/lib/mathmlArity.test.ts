import katex from 'katex';
import { describe, expect, it } from 'vitest';
import { fixMathmlArity, mathmlArityErrors, rehypeMathmlArity } from './mathmlArity.mjs';

const FORMULAS = [
  String.raw`D' = \frac{D}{D_{\max}}`,
  String.raw`x_{\max}^{2} + x_{\min}^{\max}`,
  String.raw`\mathrm{contrast} = \dfrac{d_{\max} - d_{\min}}{d_{\min}}`,
  String.raw`a_{b_{\max}}`,
  String.raw`\sqrt[\log]{x_{\operatorname{arg\,max}}}`,
];
const render = (tex: string) => katex.renderToString(tex, { throwOnError: true });

describe('MathML child counts', () => {
  it('KaTeX still needs this: if it ever fixes the markup itself, delete the helper', () => {
    expect(mathmlArityErrors(render(FORMULAS[0]))).toEqual([
      '<msub> has 3 children, expected 2',
    ]);
  });

  it.each(FORMULAS)('repairs %s', (tex) => {
    const before = render(tex);
    expect(mathmlArityErrors(before).length).toBeGreaterThan(0);
    const after = fixMathmlArity(before);
    expect(mathmlArityErrors(after)).toEqual([]);
    // Only wrappers are added: no text, attribute or visible markup changes.
    expect(after.replace(/<\/?mrow>/g, '')).toBe(before.replace(/<\/?mrow>/g, ''));
  });

  it('leaves a formula with no named operator byte for byte alone', () => {
    const html = render(String.raw`\frac{a_1}{b^2}`);
    expect(fixMathmlArity(html)).toBe(html);
  });

  it('repairs the same structure in a syntax tree', () => {
    const el = (tagName: string, ...children: unknown[]) => ({
      type: 'element',
      tagName,
      properties: {},
      children,
    });
    const text = (value: string) => ({ type: 'text', value });
    const sub = el(
      'msub',
      el('mi', text('D')),
      el('mi', text('max')),
      el('mo', text('\u2061'))
    ) as { children: { tagName: string }[] };
    rehypeMathmlArity()(el('math', el('mrow', sub)));
    expect(sub.children.map((c) => c.tagName)).toEqual(['mi', 'mrow']);
  });
});
