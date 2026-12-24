/**
 * The paper look shared by Dino Run and Genome Jumper: flat shapes in one hue per place, laid thinly
 * over the page's own background, so all six themes follow. A strong colour is kept for what can end a
 * run.
 */
export type RGB = readonly [number, number, number];
export type Point = readonly [number, number];

export const BASE_COLORS: Record<string, string> = { A: '#1f9d6b', C: '#2f86c9', G: '#d8892b', T: '#9a5fc4', U: '#9a5fc4' };
export const CORAL: RGB = [216, 88, 63];
export const AMBER: RGB = [226, 156, 46];
export const PLUM: RGB = [168, 58, 118];
export const WHITE: RGB = [255, 255, 255];

export const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const css = (c: RGB, alpha = 1): string => `rgba(${c.map(Math.round).join(',')},${alpha})`;
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k); };
/** A repeatable random number for a piece of scenery. */
export const speck = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

export interface Theme { bg: RGB; surface: RGB; ink: RGB; muted: RGB; accent: RGB; dark: boolean; font: string; mono: string }

export function readTheme(probe: CanvasRenderingContext2D): Theme {
  const style = getComputedStyle(document.documentElement);
  const rgb = (name: string, fallback: string): RGB => {
    probe.fillStyle = fallback;
    probe.fillStyle = style.getPropertyValue(name).trim() || fallback;
    const value = String(probe.fillStyle);
    if (value.startsWith('#')) return [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)) as unknown as RGB;
    return (value.match(/[\d.]+/g) ?? ['0', '0', '0']).slice(0, 3).map(Number) as unknown as RGB;
  };
  const bg = rgb('--color-bg', '#fafaf7');
  return {
    bg, surface: rgb('--color-surface', '#ffffff'), ink: rgb('--color-ink', '#141414'), muted: rgb('--color-muted', '#6b6b6b'),
    accent: rgb('--color-accent', '#1a753f'), dark: bg[0] * 0.3 + bg[1] * 0.59 + bg[2] * 0.11 < 110,
    font: style.getPropertyValue('--font-body').trim() || 'sans-serif', mono: style.getPropertyValue('--font-mono').trim() || 'monospace',
  };
}

/** The colours of one place: its own hue, laid thinly over the page. */
export interface Palette { sky: RGB; low: RGB; cloud: RGB; far: RGB; mid: RGB; near: RGB; earth: RGB; rail: RGB; sun: RGB }

export function paletteOf(hue: RGB, theme: Theme, depth = 1): Palette {
  const { bg, ink, dark } = theme;
  const k = (dark ? 0.85 : 1) * depth;
  return {
    sky: mix(bg, hue, 0.13 * k), low: mix(bg, hue, 0.04 * depth), cloud: mix(bg, dark ? WHITE : theme.surface, dark ? 0.1 : 0.75), far: mix(bg, hue, 0.2 * k), mid: mix(bg, hue, 0.34 * k), near: mix(bg, hue, 0.52 * k),
    earth: mix(bg, hue, 0.2 * k), rail: mix(hue, ink, dark ? 0.1 : 0.35), sun: mix(bg, [240, 178, 92], dark ? 0.6 : 0.62),
  };
}
export const blendPalettes = (a: Palette, b: Palette, t: number): Palette =>
  Object.fromEntries((Object.keys(a) as (keyof Palette)[]).map((key) => [key, mix(a[key], b[key], t)])) as unknown as Palette;

export function createPen(ctx: CanvasRenderingContext2D) {
  /** A smooth outline through the points. */
  function blob(points: readonly Point[], closed = true) {
    const n = points.length;
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const at = (j: number) => points[closed ? (j + n) % n : Math.min(n - 1, Math.max(0, j))];
      const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      ctx.bezierCurveTo(p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]);
    }
    if (closed) ctx.closePath();
  }
  function box(x: number, y: number, w: number, h: number, r: number) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2)));
  }
  const disc = (x: number, y: number, r: number) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); };
  const line = (...points: Point[]) => { ctx.beginPath(); points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); };
  const fill = (c: RGB, alpha = 1) => { ctx.fillStyle = css(c, alpha); ctx.fill(); };
  const stroke = (c: RGB, width: number, alpha = 1) => { ctx.strokeStyle = css(c, alpha); ctx.lineWidth = width; ctx.stroke(); };
  /** Words on a plate, kept inside the picture. */
  function label(text: string, x: number, y: number, width: number, size: number, theme: Theme) {
    ctx.font = `700 ${size}px ${theme.font}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + size * 1.34;
    const at = Math.min(width - w / 2 - 8, Math.max(w / 2 + 8, x));
    box(at - w / 2, y - size * 0.93, w, size * 1.87, size * 0.93);
    fill(theme.surface); stroke(theme.ink, 1.5, 0.35);
    ctx.fillStyle = css(theme.ink); ctx.fillText(text, at, y + 1);
  }
  return { blob, box, disc, line, fill, stroke, label };
}
