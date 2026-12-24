import { describe, expect, it } from 'vitest';
import { RESTART_DELAY_MS, boardInView, isGameKey, restartsRun } from './gameInput';

describe('starting again after a run ends', () => {
  it('ignores every key while the result has only just appeared', () => {
    expect(restartsRun({ key: ' ', repeat: false }, RESTART_DELAY_MS - 1)).toBe(false);
    expect(restartsRun({ key: 'Enter', repeat: false }, 0)).toBe(false);
  });

  it('accepts Enter and Space once the result has been readable', () => {
    expect(restartsRun({ key: ' ', repeat: false }, RESTART_DELAY_MS)).toBe(true);
    expect(restartsRun({ key: 'Enter', repeat: false }, RESTART_DELAY_MS)).toBe(true);
  });

  it('never restarts from a movement key', () => {
    for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'w', 'a', 's', 'd', 'f'])
      expect(restartsRun({ key, repeat: false }, 60_000)).toBe(false);
  });

  it('does not restart from a key still held down from the run', () => {
    expect(restartsRun({ key: ' ', repeat: true }, 60_000)).toBe(false);
  });
});

describe('whether the board is what the visitor is looking at', () => {
  it('is in view when most of it is on screen', () => {
    expect(boardInView({ top: 300, bottom: 900 }, 900)).toBe(true);
    expect(boardInView({ top: 540, bottom: 1140 }, 900)).toBe(true);
  });

  it('is not in view when most of it is off screen', () => {
    expect(boardInView({ top: 541, bottom: 1141 }, 900)).toBe(false);
    expect(boardInView({ top: 900, bottom: 1500 }, 900)).toBe(false);
    expect(boardInView({ top: -500, bottom: 100 }, 900)).toBe(false);
  });

  it('counts a board taller than the window as in view when it fills the window', () => {
    expect(boardInView({ top: -200, bottom: 1200 }, 700)).toBe(true);
  });

  it('is not in view before the page has a size', () => {
    expect(boardInView({ top: 0, bottom: 0 }, 900)).toBe(false);
  });
});

describe('which keys a game may take from the page', () => {
  const plain = { ctrlKey: false, metaKey: false, altKey: false };
  it('takes movement, action and pause keys in either case', () => {
    for (const key of ['ArrowUp', ' ', 'Enter', 'w', 'W', 'f', 'p', 'e', 'm', '1', '3'])
      expect(isGameKey({ key, ...plain })).toBe(true);
  });
  it('never takes R, which throws away a saved 2048 or Minesweeper board', () => {
    expect(isGameKey({ key: 'r', ...plain })).toBe(false);
    expect(isGameKey({ key: 'R', ...plain })).toBe(false);
  });
  it('leaves browser shortcuts, Tab and search to the page', () => {
    expect(isGameKey({ key: 'r', ...plain, metaKey: true })).toBe(false);
    expect(isGameKey({ key: 'f', ...plain, ctrlKey: true })).toBe(false);
    expect(isGameKey({ key: 'ArrowLeft', ...plain, altKey: true })).toBe(false);
    for (const key of ['Tab', '/', 'Escape', 'PageDown', 'Home', 'F5'])
      expect(isGameKey({ key, ...plain })).toBe(false);
  });
});
