/** The dust's colours, its signal track, and chance that is the same on every visit. */

/** Shares of the three greens and the copper. */
export const SHADES = [0.44, 0.32, 0.21, 0.03] as const;
/** Three greens and the copper, in SHADES order: ink for light pages, light for dark ones. */
const INK = ['#1f7a45', '#4a9470', '#79ad97', '#b67a49'];
const GLOW = ['#8fd8b3', '#62b897', '#4b938a', '#e3a977'];
const PHOSPHOR: Record<string, string> = { amber: '#ffb000', green: '#33ff33' };

/** The four colours for the page's theme, and how much larger grains are drawn on it. */
export function palette(): { colours: Float32Array; scale: number } {
  const { theme = 'light', crtMode = 'off' } = document.documentElement.dataset;
  const phosphor = crtMode === 'off' ? null : (PHOSPHOR[crtMode] ?? '#38fdf8');
  const light = !phosphor && ['light', 'parchment'].includes(theme);
  const colours = new Float32Array(SHADES.length * 4);
  (light ? INK : GLOW).forEach((ink, i) => {
    const v = parseInt((phosphor ?? ink).slice(1), 16);
    colours.set([(v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255, 0.72], i * 4);
  });
  return { colours, scale: light ? 1.45 : 1.5 };
}

/** Chance that is the same on every visit. */
export function random(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Peak {
  x: number;
  tall: number;
  wide: number;
}
/** Height of a signal track at x, from 0 to about 1. Each peak has a small shoulder, as real ones do. */
export function coverage(peaks: readonly Peak[], pose: 0 | 1, x: number): number {
  return peaks.reduce((h, { x: at, tall, wide }, i) => {
    const swing = 1 + (pose ? -1 : 1) * (i % 2 ? -0.16 : 0.16);
    const side = i % 2 ? 1 : -1;
    const bell = (c: number, s: number) => Math.exp(-((x - at - c * wide) ** 2) / (2 * (s * wide) ** 2));
    return Math.max(h, tall * swing * Math.max(bell(0, 1), 0.34 * bell(side * 2.5, 0.9)));
  }, 0);
}
