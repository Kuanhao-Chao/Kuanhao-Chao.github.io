import { afterEach, describe, expect, it, vi } from 'vitest';
import { restartsRun } from '../lib/gameInput';
import { createResultClock, showGoals, type CardGoal } from './gameCard';

/** A page whose next frame arrives when the test says so. */
function slowPage() {
  let now = 0;
  let frame: (() => void) | null = null;
  vi.stubGlobal('performance', { now: () => now });
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => ((frame = run), 1));
  vi.stubGlobal('cancelAnimationFrame', () => (frame = null));
  return { at: (ms: number) => (now = ms), draw: () => frame?.() };
}
const space = { key: ' ', repeat: false };

describe('how long a result has been up', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('counts from the frame that shows it, not from the moment the run ended', () => {
    const page = slowPage();
    const result = createResultClock();
    result.start();
    page.at(1_216);
    expect(restartsRun(space, result.age())).toBe(false);
    page.draw();
    page.at(1_800);
    expect(restartsRun(space, result.age())).toBe(false);
    page.at(1_816);
    expect(restartsRun(space, result.age())).toBe(true);
  });

  it('judges a key by when it was pressed, not by when the page got to it', () => {
    const page = slowPage();
    const result = createResultClock();
    result.start();
    page.at(100);
    page.draw();
    page.at(5_000);
    expect(restartsRun(space, result.age(300))).toBe(false);
  });

  it('starts over for the next result', () => {
    const page = slowPage();
    const result = createResultClock();
    result.start();
    page.draw();
    page.at(10_000);
    result.start();
    expect(restartsRun(space, result.age())).toBe(false);
  });
});

describe('the goals on a card', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('says a goal in its own words until it is met, and counts the rest', () => {
    const element = () => ({ dataset: {} as Record<string, string>, textContent: '', children: [] as unknown[], append(...all: unknown[]) { this.children = all; }, replaceChildren(...all: unknown[]) { this.children = all; } });
    vi.stubGlobal('document', { createElement: element });
    const list = element();
    const goals: CardGoal[] = [
      { label: 'End with the cell at 80%', note: 'Now 65%', met: false },
      { label: 'Clean cuts', done: 2, target: 4, met: false },
      { label: 'At most 1 wasted', note: 'None yet', met: true },
    ];
    showGoals(list as unknown as HTMLElement, goals);
    expect(list.children.map((row) => (row as typeof list).children.map((part) => (part as typeof list).textContent))).toEqual([
      ['End with the cell at 80%', 'Now 65%'],
      ['Clean cuts', '2 / 4'],
      ['At most 1 wasted', 'Done'],
    ]);
  });
});
