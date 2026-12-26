/** Puts the numbers of `proofreaderClassicView` on the canvas, in the page's theme. */
import type { GameState } from '../lib/proofreaderClassic';
import { MATERIALS } from '../lib/proofreaderClassicSprites';
import { HEIGHT, WIDTH, colourTable, createView, type Colours, type Rgb } from '../lib/proofreaderClassicView';
import { mix, readTheme, WHITE, type Theme } from './paperArt';

const hex = (value: string): Rgb => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)) as unknown as Rgb;
const HUES = ['#2f8f7c', '#2f78b0', '#b9812c', '#8a5fb8'].map(hex);

/** The colours of everybody and everything you meet. They stay the same in every theme, like the bases do. */
const CAST = ['#1d2b33', '#fffdf6', '#c9d2d0', '#84989b', '#1f9d6b', '#2f86c9', '#d8892b', '#9a5fc4', '#d8583f', '#9c3b2a', '#a83a76', '#6f2450', '#e8b03c', '#a8741d', '#2a8f86', '#1c5f5b'].map(hex);

/** Flat colours laid thinly over the page, with one dark line. */
function paper(theme: Theme, hue: Rgb, night: boolean): Colours {
  const { bg, ink, dark } = theme, lit = dark ? mix(hue, WHITE, 0.18) : hue, over = (t: number) => mix(bg, lit, Math.min(1, t * (dark ? 1.35 : 1)));
  const line = dark ? mix(bg, WHITE, 0.72) : mix(ink, hue, 0.12), cream = dark ? mix(bg, WHITE, 0.09) : mix(bg, WHITE, 0.55);
  const cast = CAST.map((colour, i) => (i === 0 ? (dark ? hex('#0d1418') : line) : colour));
  const rooms: Rgb[] = [
    over(0.3), over(0.5), over(0.17), over(0.36), over(0.42), over(0.62), over(0.07), over(0.16), cream, over(0.12),
    mix(bg, hex('#2b5f8f'), dark ? 0.5 : 0.62), mix(bg, hex('#2b5f8f'), dark ? 0.75 : 0.85), mix(bg, hex('#d8a24a'), 0.6), mix(bg, hex('#8a5a1c'), 0.7), mix(bg, hex('#d8583f'), 0.6), line,
  ];
  return { of: [[0, 0, 0], ...cast, ...rooms], haze: night ? hex(dark ? '#05090c' : '#16283a') : bg, strength: night ? 1 : 0.75, shade: dark ? 0.2 : 0.1 };
}
export function createClassicArt(ctx: CanvasRenderingContext2D) {
  const view = createView(), image = ctx.createImageData(WIDTH, HEIGHT), out = new Uint32Array(image.data.buffer);
  let key = '', table: Uint32Array = new Uint32Array(MATERIALS * 32);
  return {
    draw(state: GameState, palette: number, reduced: boolean) {
      const theme = readTheme(ctx), isNight = state.light < 1;
      const now = [theme.bg, theme.ink, palette, isNight].join('/');
      if (now !== key) {
        key = now;
        table = colourTable(paper(theme, HUES[Math.floor(palette)] ?? HUES[0], isNight));
      }
      view.draw(state, { reduced, tool: true, radar: true });
      view.paint(out, table);
      ctx.putImageData(image, 0, 0);
    },
  };
}
