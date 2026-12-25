import { describe, expect, it } from 'vitest';
import { createLevel } from '../lib/proofreaderLevels';
import type { RGB, Theme } from './paperArt';
import { contrast, lookOf, type Look } from './proofreaderLook';

const theme = (bg: RGB, ink: RGB, dark: boolean): Theme => ({
  bg, ink, dark, surface: dark ? [30, 32, 38] : [255, 255, 255], muted: [120, 120, 120], accent: [26, 117, 63], font: 'sans-serif', mono: 'monospace',
});
const themes = [theme([250, 250, 247], [20, 20, 20], false), theme([18, 19, 24], [236, 236, 230], true), theme([244, 236, 216], [60, 44, 30], false)];
const every = (check: (look: Look, name: string) => void) => {
  for (const t of themes)
    for (let stage = 1; stage <= 6; stage++) check(lookOf(createLevel(stage).color, t), `stage ${stage}, page ${t.bg.join()}`);
};

describe('Proofreader colours', () => {
  it('an enemy stands out from everything it can stand in front of', () => {
    every((look, name) => {
      for (const behind of ['floor', 'deck', 'wall', 'ramp', 'sky', 'low'] as const)
        expect(contrast(look.foe, look[behind]), `${name}: enemy on ${behind}`).toBeGreaterThan(3);
    });
  });
  it('a warning is easy to see on the floor and on the enemy that gives it', () => {
    every((look, name) => {
      for (const behind of ['floor', 'deck', 'foe'] as const) expect(contrast(look.danger, look[behind]), `${name}: danger on ${behind}`).toBeGreaterThan(1.9);
    });
  });
  it('a block of cover does not melt into the floor or the wall', () => {
    every((look, name) => {
      expect(contrast(look.cover, look.floor), `${name}: cover on floor`).toBeGreaterThan(1.35);
      expect(contrast(look.wall, look.floor), `${name}: wall on floor`).toBeGreaterThan(1.12);
    });
  });
  it('in the dark, walls still part from the floor and the floor from the page', () => {
    for (let stage = 1; stage <= 6; stage++) {
      const look = lookOf(createLevel(stage).color, themes[1]);
      expect(contrast(look.wall, look.floor), `wall on floor, stage ${stage}`).toBeGreaterThan(1.45);
      expect(contrast(look.floor, themes[1].bg), `floor on page, stage ${stage}`).toBeGreaterThan(1.12);
    }
  });
  it('words on a plate over the picture stay readable', () => {
    every((look, name) => expect(contrast(look.plateInk, look.plate), name).toBeGreaterThan(7));
  });
  it('the look follows the page and gives each mission its own hue', () => {
    const [day, dark] = themes.map((t) => lookOf(createLevel(1).color, t));
    expect(day.floor[0]).toBeGreaterThan(200);
    expect(dark.floor[0]).toBeLessThan(60);
    const walls = [1, 2, 3, 4, 5, 6].map((stage) => lookOf(createLevel(stage).color, themes[0]).wall.map(Math.round).join());
    expect(new Set(walls).size).toBe(6);
  });
});
