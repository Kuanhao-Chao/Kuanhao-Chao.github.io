import { describe, expect, it } from 'vitest';
import { setButtonLabel, setLabel } from './domLabel';

// The unit suite has no DOM, so these are structural stand-ins for the three things setLabel
// reads and writes. What matters is which of them it touches: the browser audit (`slowPress`)
// is what proves the behaviour in a real engine.
function textNode(data: string) {
  return { nodeType: 3, data };
}
function host(children: unknown[], text: string) {
  const writes: string[] = [];
  const element = {
    childNodes: { length: children.length },
    firstChild: (children[0] ?? null) as unknown,
    get textContent() {
      return text;
    },
    set textContent(value: string) {
      writes.push(value);
      text = value;
    },
  };
  return { element: element as unknown as Element, writes };
}

describe('setLabel', () => {
  it('writes nothing when the label already says the same thing', () => {
    const node = textNode('Play');
    const { element, writes } = host([node], 'Play');
    setLabel(element, 'Play');
    expect(writes).toEqual([]);
    expect(element.firstChild).toBe(node);
    expect(node.data).toBe('Play');
  });

  it('updates the existing text node in place when the label changes', () => {
    const node = textNode('Play');
    const { element, writes } = host([node], 'Play');
    setLabel(element, 'Pause');
    expect(node.data).toBe('Pause');
    expect(element.firstChild).toBe(node);
    // Assigning textContent would replace the node and lose a click in WebKit.
    expect(writes).toEqual([]);
  });

  it('falls back to textContent for an empty element, but only when the text differs', () => {
    const empty = host([], '');
    setLabel(empty.element, 'Play');
    expect(empty.writes).toEqual(['Play']);
    setLabel(empty.element, 'Play');
    expect(empty.writes).toEqual(['Play']);
  });

  it('falls back to textContent when the child is not a lone text node', () => {
    const child = { nodeType: 1 };
    const wrapped = host([child], 'Play');
    setLabel(wrapped.element, 'Play');
    expect(wrapped.writes).toEqual([]);
    setLabel(wrapped.element, 'Pause');
    expect(wrapped.writes).toEqual(['Pause']);

    const mixed = host([textNode('Play '), { nodeType: 1 }], 'Play x');
    setLabel(mixed.element, 'Play');
    expect(mixed.writes).toEqual(['Play']);
  });

  it('accepts a missing element', () => {
    expect(() => setLabel(null, 'x')).not.toThrow();
    expect(() => setLabel(undefined, 'x')).not.toThrow();
  });
});

describe('setButtonLabel', () => {
  function iconButton(text: string) {
    const label = host([textNode(text)], text);
    const attributes: Record<string, string> = {};
    const writes: string[] = [];
    const button = {
      querySelector: (selector: string) =>
        selector === '[data-button-label]' ? label.element : null,
      getAttribute: (name: string) => attributes[name] ?? null,
      setAttribute: (name: string, value: string) => void (attributes[name] = value),
      set textContent(value: string) {
        writes.push(value);
      },
    } as unknown as Element;
    return { button, label, attributes, writes };
  }

  it('changes the word and the accessible name, and leaves the icon alone', () => {
    const { button, label, attributes, writes } = iconButton('Pause');
    setButtonLabel(button, 'Resume');
    expect((label.element.firstChild as unknown as { data: string }).data).toBe('Resume');
    expect(attributes['aria-label']).toBe('Resume');
    expect(writes).toEqual([]);
  });

  it('labels a plain text button the ordinary way', () => {
    const node = textNode('Pause');
    const { element } = host([node], 'Pause');
    setButtonLabel(Object.assign(element, { querySelector: () => null }), 'Resume');
    expect(node.data).toBe('Resume');
  });
});
