/** The colours of the 3D game. One flat scheme for each mission: no textures, no shine. */
import { AMBER, CORAL, mix, type RGB, type Theme } from './paperArt';

export interface Look {
  /** Overhead, and down at the horizon. Distance fades to `low`. */
  sky: RGB;
  low: RGB;
  far: RGB;
  near: RGB;
  floor: RGB;
  deck: RGB;
  ramp: RGB;
  wall: RGB;
  cover: RGB;
  glass: RGB;
  /** The drawn edge of every block. */
  line: RGB;
  accent: RGB;
  danger: RGB;
  amber: RGB;
  good: RGB;
  foe: RGB;
  /** Horns, plates and wings: a step away from the body so an outline has parts. */
  foeTrim: RGB;
  shade: RGB;
  plate: RGB;
  plateInk: RGB;
}

const luminance = (c: RGB) => {
  const [r, g, b] = c.map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export function contrast(a: RGB, b: RGB): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
const hex = (n: number): RGB => [n >> 16, (n >> 8) & 255, n & 255];
const GOOD: RGB = [63, 158, 96];

/** `color` is the mission's own hue, laid over the page's background. */
export function lookOf(color: number, theme: Theme): Look {
  const { bg, ink, dark, surface } = theme,
    hue = hex(color);
  // A dark page is lifted a little first, or walls, floor and sky all sink into it.
  const base = dark ? mix(bg, ink, 0.09) : bg,
    lay = (t: number) => mix(base, hue, t);
  return {
    sky: lay(dark ? 0.2 : 0.24), low: lay(dark ? 0.08 : 0.06), far: lay(dark ? 0.14 : 0.16), near: lay(dark ? 0.22 : 0.28),
    floor: lay(dark ? 0.08 : 0.03), deck: lay(dark ? 0.18 : 0.12), ramp: lay(dark ? 0.26 : 0.22), wall: lay(dark ? 0.45 : 0.26), cover: lay(dark ? 0.62 : 0.5), glass: lay(0.45),
    line: mix(hue, ink, dark ? 0.15 : 0.35), accent: mix(hue, ink, dark ? 0.12 : 0), danger: dark ? [236, 104, 78] : CORAL, amber: AMBER, good: GOOD,
    foe: mix(ink, hue, 0.12), foeTrim: mix(ink, hue, 0.42), shade: mix(bg, hue, 0.6), plate: surface, plateInk: ink,
  };
}
