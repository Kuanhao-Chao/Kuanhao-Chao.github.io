/** How Tetris is drawn. The rules are in `src/lib/tetris.ts`; this only looks at a game. */
import { COLS, HIDDEN, PIECES, ROWS, ghostY, type Cell, type GameState, type Piece } from '../lib/tetris';
import { CORAL, WHITE, createPen, css, mix, readTheme, smooth, type RGB } from './paperArt';

/** Lines that just went: what was in them, and for how many seconds they have been going. */
export interface Cleared { rows: number[]; cut: Cell[][]; age: number }
/** A piece that just landed, and how far it was dropped. */
export interface Landed { piece: Piece; fell: number; age: number }
export interface View {
  game: GameState;
  width: number;
  height: number;
  /** Reduced motion: things change place at once. */
  still: boolean;
  cleared: Cleared | null;
  landed: Landed | null;
  /** 0 while the run is on, up to 1 once it is lost. */
  gray: number;
}

export const LANDED_SECONDS = 0.2;
/** A full row goes, and then what was above it falls. */
const GOING = 0.12;
const FALLING = 0.15;
export const CLEAR_SECONDS = GOING + FALLING;

// I O T S Z J L, and the blocks a puzzle starts with.
const HUES: readonly RGB[] = [[58, 156, 176], [216, 168, 62], [142, 106, 180], [98, 160, 92], [206, 98, 82], [80, 122, 186], [218, 134, 70]];
const STONE = 8;

/** A block and which neighbors belong to the same piece: 1 above, 2 right, 4 below, 8 left. */
type Block = readonly [x: number, y: number, sides: number];
const SHAPES: readonly Block[][][] = PIECES.map(({ cells }) =>
  cells.map((turn) =>
    turn.map(([x, y]) => {
      const has = (cx: number, cy: number) => turn.some(([a, b]) => a === cx && b === cy);
      return [x, y, (has(x, y - 1) ? 1 : 0) + (has(x + 1, y) ? 2 : 0) + (has(x, y + 1) ? 4 : 0) + (has(x - 1, y) ? 8 : 0)] as const;
    })
  )
);

export function createTetrisArt(ctx: CanvasRenderingContext2D) {
  let theme = readTheme(ctx);
  const pen = createPen(ctx);

  /** One outline around every block given, open where two of them belong together. */
  function trace(on: CanvasRenderingContext2D, blocks: readonly Block[], u: number, dx = 0, dy = 0) {
    const gap = u * 0.045;
    const r = u * 0.2;
    on.beginPath();
    for (const [x, y, sides] of blocks) {
      const [up, right, down, left] = [sides & 1, sides & 2, sides & 4, sides & 8];
      const x0 = x * u + dx + (left ? -1 : gap);
      const y0 = y * u + dy + (up ? -1 : gap);
      const x1 = (x + 1) * u + dx - (right ? -1 : gap);
      const y1 = (y + 1) * u + dy - (down ? -1 : gap);
      on.roundRect(x0, y0, x1 - x0, y1 - y0, [up || left ? 0 : r, up || right ? 0 : r, down || right ? 0 : r, down || left ? 0 : r]);
    }
  }

  function hueOf(value: number): RGB {
    if (value === STONE) return mix(theme.bg, theme.ink, theme.dark ? 0.42 : 0.34);
    return theme.dark ? mix(HUES[value - 1], WHITE, 0.14) : HUES[value - 1];
  }

  /** Cut paper. The sheet has a little thickness, seen from slightly above. */
  function paint(on: CanvasRenderingContext2D, blocks: readonly Block[], u: number, hue: RGB, dx = 0, dy = 0) {
    trace(on, blocks, u, dx, dy + u * 0.07);
    on.fillStyle = css(mix(hue, theme.dark ? theme.bg : theme.ink, 0.38));
    on.fill();
    trace(on, blocks, u, dx, dy);
    on.fillStyle = css(hue);
    on.fill();
    // Folds, so that single blocks can still be counted.
    on.beginPath();
    for (const [x, y, sides] of blocks) {
      if (sides & 2) { on.moveTo((x + 1) * u + dx, (y + 0.2) * u + dy); on.lineTo((x + 1) * u + dx, (y + 0.8) * u + dy); }
      if (sides & 4) { on.moveTo((x + 0.2) * u + dx, (y + 1) * u + dy); on.lineTo((x + 0.8) * u + dx, (y + 1) * u + dy); }
    }
    on.strokeStyle = css(theme.dark ? theme.bg : WHITE, 0.3);
    on.lineWidth = Math.max(1, u * 0.04);
    on.lineCap = 'round';
    on.stroke();
  }

  const at = ({ type, rotation, x, y }: Piece, top = y): Block[] =>
    SHAPES[type][rotation].map(([cx, cy, sides]) => [x + cx, top + cy - HIDDEN, sides]);

  /** Where the current piece would land. */
  function ghost(piece: Piece, y: number, u: number, hue: RGB) {
    const blocks = at(piece, y);
    trace(ctx, blocks, u);
    ctx.fillStyle = css(hue, 0.16);
    ctx.fill();
    const gap = u * 0.09;
    ctx.beginPath();
    for (const [x, top, sides] of blocks) {
      const [x0, y0, x1, y1] = [x * u + (sides & 8 ? 0 : gap), top * u + (sides & 1 ? 0 : gap), (x + 1) * u - (sides & 2 ? 0 : gap), (top + 1) * u - (sides & 4 ? 0 : gap)];
      if (!(sides & 1)) { ctx.moveTo(x0, y0); ctx.lineTo(x1, y0); }
      if (!(sides & 2)) { ctx.moveTo(x1, y0); ctx.lineTo(x1, y1); }
      if (!(sides & 4)) { ctx.moveTo(x0, y1); ctx.lineTo(x1, y1); }
      if (!(sides & 8)) { ctx.moveTo(x0, y0); ctx.lineTo(x0, y1); }
    }
    ctx.lineCap = 'round';
    ctx.strokeStyle = css(mix(hue, theme.ink, 0.15), 0.75);
    ctx.lineWidth = Math.max(1.25, u * 0.055);
    ctx.stroke();
  }

  /** How many rows each row still has to fall, once the ones below it are gone. */
  function heights(rows: readonly number[]): number[] {
    const above = new Array<number>(ROWS).fill(0);
    let gone = 0;
    for (let y = ROWS - 1; y >= 0; y--) {
      if (rows.includes(y)) gone++;
      else above[y + gone] = gone;
    }
    return above;
  }

  function draw({ game, width, height, still, cleared, landed, gray }: View) {
    const u = width / COLS;
    const { ink, bg, surface, dark } = theme;
    ctx.clearRect(0, 0, width, height);
    pen.box(0, 0, width, height, 0);
    pen.fill(mix(mix(bg, surface, 0.5), HUES[(game.level - 1) % HUES.length], 0.08));
    // Every other column, so the eye can follow one down.
    for (let x = 1; x < COLS; x += 2) { pen.box(x * u, 0, u, height, 0); pen.fill(ink, dark ? 0.045 : 0.03); }

    const age = cleared?.age ?? Infinity;
    const above = cleared && !still && age < CLEAR_SECONDS ? heights(cleared.rows) : null;
    const lift = above ? 1 - smooth((age - GOING) / FALLING) : 0;
    const tone = (value: number) => mix(hueOf(value), mix(bg, ink, 0.4), gray * 0.75);

    const stack: Block[][] = Array.from({ length: STONE + 1 }, () => []);
    for (let y = HIDDEN; y < ROWS; y++)
      for (let x = 0; x < COLS; x++) {
        const value = game.board[y][x];
        if (value) stack[value].push([x, y - HIDDEN - (above ? above[y] * lift : 0), game.joins[y][x]]);
      }
    stack.forEach((blocks, value) => { if (blocks.length) paint(ctx, blocks, u, tone(value)); });

    if (cleared && age < GOING) {
      const t = age / GOING;
      cleared.rows.forEach((row, i) =>
        cleared.cut[i].forEach((value, x) => {
          // From the middle outward.
          const k = still ? 1 - t : smooth(1 - t * 1.6 + Math.abs(x - 4.5) / 7.5);
          if (k <= 0) return;
          ctx.globalAlpha = k;
          paint(ctx, [[x, row - HIDDEN, 0]], u, mix(tone(value), surface, 0.35 + t * 0.4));
          ctx.globalAlpha = 1;
        })
      );
    }

    if (landed && !still && landed.age < LANDED_SECONDS) {
      const k = 1 - landed.age / LANDED_SECONDS;
      const blocks = at(landed.piece);
      if (landed.fell > 1) {
        for (const x of new Set(blocks.map(([c]) => c))) {
          const top = Math.min(...blocks.filter(([c]) => c === x).map(([, y]) => y));
          const from = Math.max(0, top - landed.fell);
          const fade = ctx.createLinearGradient(0, from * u, 0, top * u);
          fade.addColorStop(0, css(tone(landed.piece.type + 1), 0));
          fade.addColorStop(1, css(tone(landed.piece.type + 1), 0.26 * k));
          ctx.fillStyle = fade;
          ctx.fillRect(x * u + u * 0.05, from * u, u * 0.9, (top - from) * u);
        }
      }
      if (!cleared || cleared.age > landed.age) { trace(ctx, blocks, u); pen.fill(WHITE, (dark ? 0.35 : 0.5) * k); }
    }

    if (game.status !== 'won' && gray === 0) {
      const { current } = game;
      const hue = hueOf(current.type + 1);
      const y = ghostY(game);
      if (y > current.y) ghost(current, y, u, hue);
      paint(ctx, at(current), u, hue);
    }
    // The stack is near the top.
    if (game.board.slice(HIDDEN, HIDDEN + 4).some((row) => row.some(Boolean))) { pen.box(0, 0, width, Math.max(2, u * 0.1), 0); pen.fill(CORAL, 0.8); }
  }

  /** Pieces one under another on a canvas of their own: the next ones, or the one on hold. */
  function pieces(canvas: HTMLCanvasElement, types: readonly number[], slots: number, faint = false) {
    const on = canvas.getContext('2d');
    const { width, height } = canvas.getBoundingClientRect();
    if (!on || !width || !height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const [w, h] = [Math.round(width * dpr), Math.round(height * dpr)];
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    on.setTransform(dpr, 0, 0, dpr, 0, 0);
    on.clearRect(0, 0, width, height);
    const u = Math.min(width / 4.6, height / slots / (slots > 1 ? 2.75 : 2.3), 26);
    on.globalAlpha = faint ? 0.4 : 1;
    types.slice(0, slots).forEach((type, i) => {
      const blocks = SHAPES[type][0];
      const xs = blocks.map(([x]) => x);
      const ys = blocks.map(([, y]) => y);
      const middle = (list: number[]) => ((Math.min(...list) + Math.max(...list) + 1) / 2) * u;
      const slot = slots > 1 ? u * 2.75 : height;
      paint(on, blocks, u, hueOf(type + 1), width / 2 - middle(xs), slot * (i + 0.5) - middle(ys));
    });
    on.globalAlpha = 1;
  }

  return { draw, pieces, refresh: () => { theme = readTheme(ctx); } };
}
