import { afterEach, describe, expect, it, vi } from 'vitest';
import { restartsRun } from '../lib/gameInput';
import { createResultClock } from './gameCard';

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
