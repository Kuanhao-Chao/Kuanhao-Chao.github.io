/** Original code-native pixel art. Cosmetic drawing never consumes gameplay RNG. */
import { isDarkTheme } from '../lib/theme';
import type { GameState as SnakeState, Point } from '../lib/snake';

interface Palette {
  bg: string;
  floor: string;
  wall: string;
  shade: string;
  ink: string;
  muted: string;
  accent: string;
  light: string;
  danger: string;
  gold: string;
  bases: string[];
}
export function pixelPalette(skin = 0): Palette {
  const accents = ['#63d5ad', '#73c9f0', '#efc36d', '#c4a2f0'];
  const dark = isDarkTheme();
  return dark
    ? {
        bg: '#101b26',
        floor: '#1d2c37',
        wall: '#385768',
        shade: '#243d4c',
        ink: '#ecf4e7',
        muted: '#a6c0c7',
        accent: accents[Math.floor(skin)] ?? accents[0],
        light: '#d8f3e4',
        danger: '#fa9b87',
        gold: '#efc36d',
        bases: ['#72d6ad', '#89c7f0', '#efc36d', '#c4a2f0'],
      }
    : {
        bg: '#edf1e6',
        floor: '#d6e1d6',
        wall: '#7e9f9b',
        shade: '#5d807f',
        ink: '#17383e',
        muted: '#446366',
        accent: ['#236e59', '#215d89', '#7a541a', '#69478c'][Math.floor(skin)] ?? '#236e59',
        light: '#f8f9e9',
        danger: '#a74336',
        gold: '#9c681d',
        bases: ['#6fcca0', '#82b6df', '#e5bc68', '#bb98d9'],
      };
}

type SpriteName = 'flyer';
const SPRITES: Record<SpriteName, string[]> = {
  flyer: [
    '.....222222.....',
    '....23333332....',
    '...2344444432...',
    '...23444111432..',
    '...23444111432..',
    '...2333333332...',
    '.22223333332....',
    '233222222222....',
    '2342233333332...',
    '23422334334332..',
    '23422333333332..',
    '2342233333332...',
    '.22223322332....',
    '....233223332...',
    '...2332..23332..',
    '...222....222...',
  ],
};
const atlas = new Map<string, HTMLCanvasElement>();
function sprite(name: SpriteName, p: Palette, tint = p.accent, frame = 0) {
  const key = `${name}:${p.ink}:${p.light}:${tint}:${frame}`;
  let image = atlas.get(key);
  if (image) return image;
  image = document.createElement('canvas');
  image.width = image.height = 16;
  const ctx = image.getContext('2d')!;
  const colors: Record<string, string> = {
    '1': p.light,
    '2': p.ink,
    '3': tint,
    '4': p.wall,
    '5': p.gold,
  };
  SPRITES[name].forEach((row, y) =>
    [...row].forEach((pixel, x) => {
      if (pixel === '.') return;
      ctx.fillStyle = colors[pixel];
      ctx.fillRect(x, y + (frame && y > 12 ? -1 : 0), 1, 1);
    })
  );
  if (atlas.size >= 192) atlas.clear();
  atlas.set(key, image);
  return image;
}
function text(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  color: string,
  size = 8
) {
  ctx.fillStyle = color;
  ctx.font = `bold ${size}px monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(value, Math.round(x), Math.round(y));
}
function star(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, scale = 1) {
  ctx.fillStyle = color;
  ctx.fillRect(x - scale, y - 5 * scale, 2 * scale, 10 * scale);
  ctx.fillRect(x - 5 * scale, y - scale, 10 * scale, 2 * scale);
  ctx.fillRect(x - 3 * scale, y - 3 * scale, 6 * scale, 6 * scale);
}

export function drawSnake(
  ctx: CanvasRenderingContext2D,
  state: SnakeState,
  skin: number,
  reduced: boolean,
  previous: Point[],
  sinceMove: number
) {
  const p = pixelPalette(skin);
  const cell = 16;
  const size = 272;
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = p.floor;
  for (let y = 0; y < 17; y++)
    for (let x = 0; x < 17; x++) if ((x + y) % 2 === 0) ctx.fillRect(x * 16, y * 16, 16, 16);
  ctx.fillStyle = p.muted;
  ctx.globalAlpha = 0.2;
  for (let y = 8; y < size; y += cell)
    for (let x = 8; x < size; x += cell) ctx.fillRect(x, y, 1, 1);
  ctx.globalAlpha = 1;
  for (const point of state.obstacles) {
    const x = point.x * cell;
    const y = point.y * cell;
    ctx.fillStyle = p.ink;
    ctx.fillRect(x + 1, y + 1, 14, 14);
    ctx.fillStyle = p.wall;
    ctx.fillRect(x + 2, y + 2, 12, 10);
    ctx.fillStyle = p.light;
    ctx.fillRect(x + 3, y + 3, 3, 1);
    ctx.fillStyle = p.shade;
    ctx.fillRect(x + 3, y + 10, 10, 2);
  }
  if (state.wrap) {
    for (const pos of [40, 136, 232]) {
      text(ctx, '‹', 3, pos, p.accent, 9);
      text(ctx, '›', 269, pos, p.accent, 9);
      text(ctx, '⌃', pos, 4, p.accent, 8);
      text(ctx, '⌄', pos, 268, p.accent, 8);
    }
  } else {
    ctx.strokeStyle = p.wall;
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, size - 2, size - 2);
  }
  if (state.bonus) star(ctx, state.bonus.x * cell + 8, state.bonus.y * cell + 8, p.gold);
  for (const food of [state.food, ...state.alternatives]) {
    if (state.status === 'won') continue;
    const index = ['A', 'C', 'G', 'T'].indexOf(food.base);
    const x = food.x * cell;
    const y = food.y * cell;
    ctx.fillStyle = p.ink;
    ctx.fillRect(x + 2, y + 3, 12, 11);
    ctx.fillRect(x + 3, y + 2, 10, 13);
    ctx.fillStyle = p.bases[index];
    ctx.fillRect(x + 3, y + 3, 10, 10);
    text(ctx, food.base, x + 8, y + 8, '#172e35', 12);
  }
  const t = reduced || state.status !== 'playing' ? 1 : Math.min(1, sinceMove / 40);
  for (let i = state.snake.length - 1; i >= 0; i--) {
    const point = state.snake[i];
    const prev = previous[i] ?? point;
    const legal = Math.abs(prev.x - point.x) + Math.abs(prev.y - point.y) <= 1;
    const x = Math.round((legal ? prev.x + (point.x - prev.x) * t : point.x) * cell);
    const y = Math.round((legal ? prev.y + (point.y - prev.y) * t : point.y) * cell);
    const base =
      state.sequence[Math.max(0, state.sequence.length - i)] ?? ['A', 'C', 'G', 'T'][i % 4];
    ctx.fillStyle = p.ink;
    ctx.fillRect(x + 1, y + 2, 14, 12);
    ctx.fillRect(x + 2, y + 1, 12, 14);
    ctx.fillStyle = i === 0 ? p.accent : p.bases[['A', 'C', 'G', 'T'].indexOf(base)];
    ctx.fillRect(x + 2, y + 2, 12, 12);
    ctx.fillStyle = p.light;
    ctx.globalAlpha = 0.45;
    ctx.fillRect(x + 3, y + 3, 9, 1);
    ctx.globalAlpha = 1;
    if (i === 0) {
      const dx = state.dir === 'left' ? -3 : state.dir === 'right' ? 3 : 0;
      const dy = state.dir === 'up' ? -3 : state.dir === 'down' ? 3 : 0;
      ctx.fillStyle = p.ink;
      if (dx) {
        ctx.fillRect(x + 7 + dx, y + 4, 2, 3);
        ctx.fillRect(x + 7 + dx, y + 10, 2, 3);
      } else {
        ctx.fillRect(x + 4, y + 7 + dy, 3, 2);
        ctx.fillRect(x + 10, y + 7 + dy, 3, 2);
      }
    } else text(ctx, base, x + 8, y + 8, '#172e35', 8);
  }
  if (state.collision) {
    const x = Math.max(0, Math.min(16, state.collision.x)) * cell;
    const y = Math.max(0, Math.min(16, state.collision.y)) * cell;
    ctx.strokeStyle = p.danger;
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, y + 1, 14, 14);
    text(ctx, '×', x + 8, y + 8, p.danger, 15);
  }
}

