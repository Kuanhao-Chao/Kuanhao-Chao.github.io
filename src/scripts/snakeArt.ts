/**
 * Everything Snake draws. It reads the rules' state and never changes it.
 *
 * A square is `CELL` units wide on every screen. The snake is drawn along one smooth line through the
 * squares it is on, so it glides although the rules move a whole square at a time.
 */
import { BASES, CHIP_LIFE, COLS, CUTTER_REST, DELTA, GATE_EVERY, MOTIFS, ROWS, trackCells, type Base, type GameState, type Point as Square } from '../lib/snake';
import { AMBER, BASE_COLORS, CORAL, PLUM, WHITE, blendPalettes, createPen, css, lerp, mix, paletteOf, readTheme, smooth, speck, type Palette, type RGB } from './paperArt';

export const CELL = 20;
/** The hedge round the board, or the open edge. */
export const EDGE = 9;
export const VIEW = COLS * CELL + EDGE * 2;

export interface Spark { x: number; y: number; vx: number; vy: number; color: RGB; size: number; life: number; max: number }
export interface Note { text: string; x: number; y: number; life: number; max: number }
export interface Frame {
  state: GameState;
  still: boolean;
  clock: number;
  /** How far the present step has come, 0 to 1. */
  t: number;
  /** Units per CSS pixel, so words stay readable on a small phone. */
  unit: number;
  sparks: readonly Spark[];
  notes: readonly Note[];
  /** Seconds since a lost run ended, or 0. */
  fallen: number;
}

const rgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as unknown as RGB;
const LETTER = Object.fromEntries(BASES.map((base) => [base, rgb(BASE_COLORS[base])])) as Record<Base, RGB>;
const GOLD: RGB = [226, 166, 40];
/** One quiet hue for each garden. */
const HUES: readonly RGB[] = [[112, 150, 84], [190, 126, 80], [84, 138, 178], [150, 112, 176], [176, 140, 70], [66, 148, 124]];
const W = COLS * CELL;
const at = (square: number) => square * CELL + CELL / 2;

export function createSnakeArt(ctx: CanvasRenderingContext2D) {
  let theme = readTheme(ctx);
  let palettes = HUES.map((hue) => paletteOf(hue, theme));
  const refresh = () => { theme = readTheme(ctx); palettes = HUES.map((hue) => paletteOf(hue, theme)); };
  const g = ctx;
  const pen = createPen(g);
  /** The garden's colors in the picture being drawn. */
  let p0 = palettes[0];

  function paletteFor(state: GameState): Palette {
    if (typeof state.garden === 'number') return palettes[state.garden - 1];
    // Without an end, the garden changes instead: every 15 bases, or with every motif.
    const [now, into] = state.garden === 'endless' ? [Math.floor(state.eaten / 15), (state.eaten % 15) / 2] : [state.motifs, state.matched || state.eaten ? 1 : 0];
    return now ? blendPalettes(palettes[(now - 1) % 6], palettes[now % 6], smooth(into)) : palettes[0];
  }
  const letter = (text: string, x: number, y: number, size: number, c: RGB) => {
    g.font = `700 ${size}px ${theme.mono}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = css(c); g.fillText(text, x, y + size * 0.06);
  };

  // ---------------------------------------------------------------- garden

  function drawGround(state: GameState, p: Palette) {
    g.fillStyle = css(p.sky); g.fillRect(0, 0, W, W);
    g.fillStyle = css(mix(p.sky, p.far, 0.38));
    for (let y = 0; y < ROWS; y++) for (let x = y % 2; x < COLS; x += 2) g.fillRect(x * CELL, y * CELL, CELL, CELL);
    // A few blades of grass, always in the same places.
    for (let i = 0; i < 26; i++) {
      const [x, y] = [speck(i + state.walls.length) * W, speck(i + 40) * W];
      for (const lean of [-3, 0, 3]) { pen.line([x, y], [x + lean, y - 5 + Math.abs(lean) * 0.4]); g.lineCap = 'round'; pen.stroke(p.mid, 1.4, 0.55); }
    }
  }
  /** Squares side by side join into one hedge, rounded only at its real corners. */
  function drawHedge(cells: readonly Square[], fill: RGB, top: RGB) {
    const has = new Set(cells.map((c) => `${c.x},${c.y}`));
    const is = (x: number, y: number) => has.has(`${x},${y}`) || (x < 0 || y < 0 || x >= COLS || y >= ROWS);
    for (const [grow, c] of [[0, fill], [-3.4, top]] as const) {
      g.beginPath();
      for (const { x, y } of cells) {
        const [l, r, u, d] = [is(x - 1, y), is(x + 1, y), is(x, y - 1), is(x, y + 1)];
        const [x0, y0, x1, y1] = [x * CELL - (l ? 0.2 : grow), y * CELL - (u ? 0.2 : grow), (x + 1) * CELL + (r ? 0.2 : grow), (y + 1) * CELL + (d ? 0.2 : grow)];
        const round = 7 + grow * 0.6;
        g.roundRect(x0, y0, x1 - x0, y1 - y0, [l || u ? 0 : round, r || u ? 0 : round, r || d ? 0 : round, l || d ? 0 : round]);
      }
      g.fillStyle = css(c); g.fill();
    }
  }
  function drawEdge(state: GameState, p: Palette) {
    g.save();
    g.beginPath(); g.rect(-EDGE, -EDGE, VIEW, VIEW); g.rect(0, 0, W, W); g.clip('evenodd');
    if (state.wrap) {
      g.fillStyle = css(mix(theme.bg, p.sky, 0.6)); g.fillRect(-EDGE, -EDGE, VIEW, VIEW);
      // Open: small arrows lead out on every side.
      for (let i = 0; i < COLS; i++) {
        if (i === 8 || i % 2) continue;
        for (const [x, y, turn] of [[at(i), -EDGE / 2, 0], [at(i), W + EDGE / 2, Math.PI], [-EDGE / 2, at(i), -Math.PI / 2], [W + EDGE / 2, at(i), Math.PI / 2]] as const) {
          g.save(); g.translate(x, y); g.rotate(turn); pen.line([-3.6, 1.8], [0, -1.8], [3.6, 1.8]); g.lineCap = g.lineJoin = 'round'; pen.stroke(p.rail, 2, 0.75); g.restore();
        }
      }
    } else {
      g.fillStyle = css(p.near); g.fillRect(-EDGE, -EDGE, VIEW, VIEW);
      pen.box(-EDGE + 2.6, -EDGE + 2.6, VIEW - 5.2, VIEW - 5.2, 5); pen.stroke(mix(p.near, theme.surface, theme.dark ? 0.12 : 0.3), 2.4);
    }
    g.restore();
  }
  function drawGates(state: GameState, p: Palette) {
    const soon = GATE_EVERY - (state.steps % GATE_EVERY);
    const now = Math.floor(state.steps / GATE_EVERY) % 2;
    for (const gate of state.gates) {
      const [x, y] = [gate.x * CELL, gate.y * CELL];
      // The bars reach further in as the change comes closer.
      const reach = gate.open ? (gate.set === now && soon <= 6 ? 0.16 + 0.05 * (6 - soon) : gate.set === now ? 0.1 : 0.42) : 1;
      const c = mix(AMBER, theme.ink, theme.dark ? 0 : 0.14);
      g.fillStyle = css(p.mid, 0.5); g.fillRect(x, y, CELL, CELL);
      const long = Math.max(3, (CELL / 2) * reach);
      for (const up of [y + 0.5, y + CELL - 0.5 - long]) { pen.box(x + 4.5, up, CELL - 9, long, 2.5); pen.fill(c, gate.open ? 0.75 : 1); }
      if (!gate.open) { pen.box(x + 4.5, y + 1, CELL - 9, CELL - 2, 3); pen.fill(c); for (const k of [0.3, 0.7]) { pen.line([x + 6.5, y + CELL * k + 2], [x + CELL - 6.5, y + CELL * k - 2]); pen.stroke(theme.surface, 1.8, 0.75); } }
    }
  }
  function drawArrows(state: GameState, p: Palette, clock: number) {
    for (const arrow of state.arrows) {
      const [x, y] = [at(arrow.x), at(arrow.y)];
      g.fillStyle = css(p.mid, 0.6); g.fillRect(arrow.x * CELL, arrow.y * CELL, CELL, CELL);
      g.save(); g.translate(x, y); g.rotate(Math.atan2(DELTA[arrow.dir].y, DELTA[arrow.dir].x));
      g.lineCap = g.lineJoin = 'round';
      const drift = (clock * 6) % 7;
      for (const k of [-7, 0]) { const a = k + drift; pen.line([a - 2.5, -4.5], [a + 2, 0], [a - 2.5, 4.5]); pen.stroke(p.rail, 2.6, 0.9 * Math.min(1, (a + 7) / 3, (7.5 - a) / 3)); }
      g.restore();
    }
  }
  function drawTracks(state: GameState, p: Palette) {
    for (const block of state.blocks) {
      const cells = trackCells(block);
      const [xs, ys] = [cells.map((c) => c.x), cells.map((c) => c.y)];
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs) + 1, Math.min(...ys), Math.max(...ys) + 1].map((v) => v * CELL);
      pen.box(x0 + 1.5, y0 + 1.5, x1 - x0 - 3, y1 - y0 - 3, 8); pen.fill(p.mid, 0.42);
      g.setLineDash([1, 9]); g.lineCap = 'round';
      for (const x of [x0 + 11, x1 - 11]) { pen.line([x, y0 + 9], [x, y1 - 8]); pen.stroke(p.rail, 2.6, 0.45); }
      g.setLineDash([]);
    }
  }
  function drawLogs(frame: Frame) {
    const { state, t, still } = frame;
    for (const block of state.blocks) {
      // Half way through its two steps a log is half way to the next square.
      const xs = block.cells.map((c) => c.x), ys = block.cells.map((c) => c.y);
      const slide = logs.get(block);
      const pos = slide && !still ? lerp(slide.from, slide.to, smooth(Math.min(1, (state.steps - slide.step + t) / 1.4))) : block.at;
      const [dx, dy] = [DELTA[block.axis].x * pos, DELTA[block.axis].y * pos];
      const [x, y] = [(Math.min(...xs) + dx) * CELL, (Math.min(...ys) + dy) * CELL];
      const [w, h] = [(Math.max(...xs) - Math.min(...xs) + 1) * CELL, (Math.max(...ys) - Math.min(...ys) + 1) * CELL];
      const bark = mix(AMBER, theme.ink, 0.38);
      pen.box(x + 1, y + 1.5, w - 2, h - 3, 8); pen.fill(bark);
      for (const [k, long] of [[0.32, 0.5], [0.66, 0.62]] as const) { pen.line([x + 14, y + h * k], [x + 14 + (w - 28) * long, y + h * k]); g.lineCap = 'round'; pen.stroke(mix(bark, AMBER, 0.55), 2, 0.8); }
      for (const cx of [x + 7, x + w - 7]) { pen.disc(cx, y + h / 2, 5.6); pen.fill(mix(AMBER, WHITE, 0.45)); pen.disc(cx, y + h / 2, 2.8); pen.stroke(bark, 1.4); }
    }
  }
  /** Where each log came from, so it rolls instead of jumping. */
  const logs = new Map<object, { from: number; to: number; step: number }>();
  function followLogs(state: GameState) {
    for (const block of state.blocks) {
      const last = logs.get(block);
      if (!last) logs.set(block, { from: block.at, to: block.at, step: state.steps });
      else if (last.to !== block.at) logs.set(block, { from: Math.abs(last.to - block.at) === 1 ? last.to : block.at, to: block.at, step: state.steps });
    }
    if (logs.size > state.blocks.length) for (const key of logs.keys()) if (!state.blocks.includes(key as never)) logs.delete(key);
  }
  /** An enzyme that eats a strand from its end: a disc with an open mouth. */
  function drawCutters(state: GameState, p: Palette, clock: number) {
    for (const cutter of state.cutters) {
      const [x, y] = [at(cutter.x), at(cutter.y)];
      const ready = cutter.rest === 0;
      const open = ready ? 0.5 + 0.28 * Math.sin(clock * 5) : 0.12;
      pen.disc(x, y, 12.5); pen.fill(theme.surface, ready ? 0.8 : 0.35);
      g.beginPath(); g.moveTo(x - 1, y); g.arc(x, y, 9, open, Math.PI * 2 - open); g.closePath(); pen.fill(ready ? PLUM : p.near, ready ? 1 : 0.8);
      pen.disc(x - 0.5, y - 5, 1.7); pen.fill(theme.surface);
      if (!ready) { g.beginPath(); g.arc(x, y, 11.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - cutter.rest / CUTTER_REST)); g.lineCap = 'round'; pen.stroke(PLUM, 2.2, 0.8); }
    }
  }

  // ------------------------------------------------------- what you can eat

  function drawFoods(frame: Frame) {
    const { state, clock, still, unit } = frame;
    const need = state.garden === 'motif' ? MOTIFS[state.motif].letters[state.matched] : null;
    const size = Math.max(12, Math.min(15, 10.5 * unit));
    for (const food of state.foods) {
      const bob = still ? 0 : Math.sin(clock * 3 + food.x) * 1.1;
      const [x, y] = [at(food.x), at(food.y) + bob];
      pen.disc(x, at(food.y) + 8.5, 5.5); g.save(); pen.fill(theme.ink, 0.07); g.restore();
      if (need === food.base) { pen.disc(x, y, 12.4 + (still ? 0 : Math.sin(clock * 5) * 0.6)); pen.stroke(LETTER[food.base], 2, 0.65); }
      pen.disc(x, y, 9.6); pen.fill(LETTER[food.base]);
      letter(food.base, x, y, size, WHITE);
    }
    const { chip } = state;
    if (!chip) return;
    const leaving = chip.age > CHIP_LIFE - 14 && !still && Math.floor(clock * 7) % 2 === 0;
    const [x, y] = [at(chip.x), at(chip.y)];
    const r = 9.5 + (still ? 0 : Math.sin(clock * 6) * 0.7);
    g.beginPath(); g.moveTo(x, y - r - 3); g.lineTo(x + r + 3, y); g.lineTo(x, y + r + 3); g.lineTo(x - r - 3, y); g.closePath(); pen.fill(GOLD, 0.3);
    g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath(); pen.fill(GOLD, leaving ? 0.45 : 1);
    pen.line([x - 3.5, y], [x, y - 3.5]); g.lineCap = 'round'; pen.stroke(WHITE, 2.2, 0.85);
  }

  // ----------------------------------------------------------------- snake

  interface Bead { x: number; y: number; nx: number; ny: number; /** Squares behind the head. */ s: number }
  /** Points along the snake, from its nose to the end of its tail, in unbroken coordinates. */
  function beadsOf(state: GameState, t: number, every: number): Bead[] {
    const fold = (d: number) => (d > 1 ? d - COLS : d < -1 ? d + COLS : d);
    const { snake, left, moved } = state;
    const k = moved ? t : 1;
    const cells = moved ? snake.slice(1) : snake.slice();
    const [head] = snake;
    const line: [number, number][] = [[at(cells[0]?.x ?? head.x), at(cells[0]?.y ?? head.y)]];
    if (moved && snake[1]) line.unshift([line[0][0] + fold(head.x - snake[1].x) * CELL * k, line[0][1] + fold(head.y - snake[1].y) * CELL * k]);
    for (let i = 1; i < cells.length; i++) { const last = line[line.length - 1]; line.push([last[0] + fold(cells[i].x - cells[i - 1].x) * CELL, last[1] + fold(cells[i].y - cells[i - 1].y) * CELL]); }
    if (moved && left) { const tail = snake[snake.length - 1]; const last = line[line.length - 1]; line.push([last[0] + fold(left.x - tail.x) * CELL * (1 - k), last[1] + fold(left.y - tail.y) * CELL * (1 - k)]); }
    // A smooth curve: straight to the middle between two squares, and round each corner.
    const beads: Bead[] = [];
    let s = 0; let rest = 0; let px = line[0][0]; let py = line[0][1];
    const visit = (x: number, y: number) => {
      const far = Math.hypot(x - px, y - py);
      if (far < 1e-6) return;
      const [tx, ty] = [(x - px) / far, (y - py) / far];
      let along = rest;
      while (along <= far) { beads.push({ x: px + tx * along, y: py + ty * along, nx: -ty, ny: tx, s: (s + along) / CELL }); along += every; }
      rest = along - far; s += far; px = x; py = y;
    };
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i], line[i + 1]];
      if (!b) { visit(a[0], a[1]); break; }
      const [x0, y0] = [px, py];
      const [mx, my] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      for (let j = 1; j <= 8; j++) { const u = j / 8; const v = 1 - u; visit(v * v * x0 + 2 * v * u * a[0] + u * u * mx, v * v * y0 + 2 * v * u * a[1] + u * u * my); }
    }
    return beads;
  }
  /** Draws at a place, and again on the far side when it crosses an open edge. */
  function around(state: GameState, x: number, y: number, r: number, draw: (x: number, y: number) => void) {
    if (!state.wrap) { draw(x, y); return; }
    const [bx, by] = [((x % W) + W) % W, ((y % W) + W) % W];
    for (const dx of bx < r ? [0, W] : bx > W - r ? [0, -W] : [0]) for (const dy of by < r ? [0, W] : by > W - r ? [0, -W] : [0]) draw(bx + dx, by + dy);
  }

  function drawSnake(frame: Frame) {
    const { state, t, still, clock, fallen } = frame;
    const beads = beadsOf(state, still ? 1 : t, 2.5);
    const end = beads[beads.length - 1]?.s ?? 0;
    const suit = theme.accent;
    const shake = fallen > 0 && fallen < 0.35 && !still ? Math.sin(fallen * 60) * 2.4 * (1 - fallen / 0.35) : 0;
    g.save(); g.translate(shake, 0);
    const thick = (s: number) => 7.6 * Math.min(1, 0.34 + (end - s) * 0.34);
    // The newest base is nearest the head, one to a square.
    const baseAt = (s: number): Base | null => state.sequence[state.sequence.length - 1 - Math.round(s - 1.5)] ?? null;
    for (let i = beads.length - 1; i >= 0; i--) { const { x: bx, y: by, s } = beads[i]; around(state, bx, by, 12, (x, y) => { pen.disc(x, y, thick(s) + 1.5); pen.fill(mix(p0.sky, theme.surface, 0.5)); }); }
    for (let i = beads.length - 1; i >= 0; i--) { const { x: bx, y: by, s } = beads[i]; around(state, bx, by, 12, (x, y) => { pen.disc(x, y, thick(s)); pen.fill(suit); }); }
    // What it has eaten shows along its back.
    let shown = 1;
    for (const { x: bx, y: by, s } of beads) {
      if (s < shown + 0.5 || s > end - 0.7) continue;
      shown += 1;
      const base = baseAt(s);
      around(state, bx, by, 12, (x, y) => { pen.disc(x, y, base ? 4.4 : 2.4); pen.fill(base ? LETTER[base] : mix(suit, WHITE, 0.35), base ? 1 : 0.7); if (base) { pen.disc(x, y, 4.4); pen.stroke(WHITE, 1.3, 0.85); } });
    }
    // The head: it looks where it is going, and its tongue comes out when food is close.
    const [front] = beads;
    if (front) {
      const facing = DELTA[state.dir];
      const [hx, hy] = [front.x, front.y];
      const near = state.foods.some((food) => Math.abs(food.x - state.snake[0].x) + Math.abs(food.y - state.snake[0].y) <= 3);
      const lost = state.status === 'lost';
      around(state, hx, hy, 16, (x, y) => {
        g.save(); g.translate(x, y); g.rotate(Math.atan2(facing.y, facing.x));
        if (near && !lost && !still) { const out = 4 + 3 * Math.sin(clock * 14); g.lineCap = 'round'; pen.line([8, 0], [10 + out, 0]); pen.stroke(CORAL, 1.8); for (const k of [-1, 1]) { pen.line([10 + out, 0], [12.5 + out, k * 2]); pen.stroke(CORAL, 1.6); } }
        pen.box(-10, -9.6, 21, 19.2, 9.4); pen.fill(mix(p0.sky, theme.surface, 0.5));
        pen.box(-8.6, -8.4, 18.4, 16.8, 8.2); pen.fill(suit);
        for (const k of [-1, 1]) {
          pen.disc(3.4, k * 4.7, 3.5); pen.fill(WHITE);
          if (lost) { g.lineCap = 'round'; pen.line([2, k * 4.7 - 1.4], [4.8, k * 4.7 + 1.4]); pen.stroke([24, 34, 31], 1.3); pen.line([2, k * 4.7 + 1.4], [4.8, k * 4.7 - 1.4]); pen.stroke([24, 34, 31], 1.3); }
          else { pen.disc(4.5, k * 4.7, 1.8); pen.fill([24, 34, 31]); }
        }
        g.restore();
      });
    }
    g.restore();
  }

  // ------------------------------------------------------------- everything

  function paint(frame: Frame) {
    const { state, still } = frame;
    const clock = still ? 0 : frame.clock;
    const p = (p0 = paletteFor(state));
    followLogs(state);
    g.save(); g.translate(EDGE, EDGE);
    g.save(); g.beginPath(); g.rect(0, 0, W, W); g.clip();
    drawGround(state, p);
    drawTracks(state, p);
    drawArrows(state, p, clock);
    drawHedge(state.walls, p.near, mix(p.near, theme.surface, theme.dark ? 0.1 : 0.24));
    drawGates(state, p);
    drawCutters(state, p, clock);
    drawFoods(frame);
    drawSnake(frame);
    drawLogs(frame);
    for (const spark of frame.sparks) { pen.disc(spark.x, spark.y, spark.size * Math.max(0.2, spark.life / spark.max)); pen.fill(spark.color, Math.min(1, (spark.life / spark.max) * 1.4)); }
    g.restore();
    drawEdge(state, p);
    drawNotes(frame);
    g.restore();
  }
  function drawNotes(frame: Frame) {
    for (const note of frame.notes) { ctx.globalAlpha = Math.min(1, note.life * 3); pen.label(note.text, note.x, Math.max(14, note.y - (frame.still ? 0 : (note.max - note.life) * 14)), W, Math.max(11, 13 * frame.unit), theme); ctx.globalAlpha = 1; }
  }

  function draw(frame: Frame) {
    ctx.clearRect(0, 0, VIEW, VIEW);
    paint(frame);
  }
  return { draw, refresh, colors: { base: (base: Base) => LETTER[base], gold: GOLD, danger: CORAL, cut: PLUM }, place: (p: Square) => ({ x: at(p.x), y: at(p.y) }) };
}
