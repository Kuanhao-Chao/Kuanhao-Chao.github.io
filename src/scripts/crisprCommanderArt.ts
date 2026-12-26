/**
 * Everything CRISPR Commander draws. It reads the rules' state and never changes it.
 *
 * The picture is measured in board units (a strand is always 184 wide), so a phone shows fewer
 * strands side by side, not smaller ones. Each enzyme wears the colour of the letter it looks for:
 * Cas9 the colour of G, Cas12a the colour of T.
 */
import {
  GIANT_CUTS,
  LINE_Y,
  MEND_SECONDS,
  STRAND,
  chosenTarget,
  enzymesFor,
  isBlocked,
  markX,
  widthOf,
  type CasType,
  type GameState,
  type Target,
} from '../lib/crisprCommander';
import { BASE_COLORS, CORAL, WHITE, createPen, css, lerp, mix, paletteOf, readTheme, smooth, speck, type Palette, type Point, type RGB } from './paperArt';

/** A strand that has just been cut: both halves, drifting apart. */
export interface Piece { target: Target; x: number; enzyme: CasType; age: number }
export interface Spark { x: number; y: number; vx: number; vy: number; color: string; size: number; life: number; max: number }
export interface Note { text: string; x: number; y: number; life: number; max: number; bad: boolean }
export interface TrailPoint { x: number; y: number; age: number }

export interface Frame {
  state: GameState;
  still: boolean;
  clock: number;
  /** Board units per CSS pixel, so words stay readable on a small phone. */
  unit: number;
  /** Outline the letters each enzyme can use. */
  marks: boolean;
  /** Show which strand the keys are on. */
  keys: boolean;
  trail: readonly TrailPoint[];
  pieces: readonly Piece[];
  sparks: readonly Spark[];
  notes: readonly Note[];
  sinceBreach: number;
}

const rgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as unknown as RGB;
const LETTER: Record<string, RGB> = Object.fromEntries(Object.entries(BASE_COLORS).map(([base, hex]) => [base, rgb(hex)]));
export const ENZYME_COLORS: Record<CasType, RGB> = { SpCas9: LETTER.G, AsCas12a: LETTER.T };
const CELL: RGB = [62, 148, 100];
/** One quiet hue per mission; endless walks through them. */
const HUES: readonly RGB[] = [[74, 140, 168], [128, 112, 184], [58, 150, 128], [104, 150, 78], [188, 128, 78], [176, 100, 128], [92, 116, 176], [168, 92, 84]];
export const PIECE_SECONDS = 0.55;
const PAPER = 34;

export function createCommanderArt(ctx: CanvasRenderingContext2D) {
  let theme = readTheme(ctx);
  let palettes = HUES.map((hue) => paletteOf(hue, theme));
  const { blob, box, disc, line, fill, stroke, label } = createPen(ctx);
  const refresh = () => { theme = readTheme(ctx); palettes = HUES.map((hue) => paletteOf(hue, theme)); };

  /** A colour dark (or, on a dark theme, light) enough to read as a letter. */
  const legible = (color: RGB) => mix(color, theme.ink, theme.dark ? 0.3 : 0.38);

  // ------------------------------------------------------------------ places

  function drawCell(frame: Frame, p: Palette) {
    const { state, clock, still, sinceBreach } = frame;
    const { w, h } = state.view;
    const air = ctx.createLinearGradient(0, 0, 0, h);
    air.addColorStop(0, css(p.sky)); air.addColorStop(1, css(p.low));
    ctx.fillStyle = air; ctx.fillRect(0, 0, w, h);
    // Soft shapes far behind: the crowd inside a cell, kept pale so the strands can be read.
    for (let i = 0; i < 9; i++) {
      const drift = still ? 0 : Math.sin(clock * 0.16 + i * 1.7) * 9;
      const x = ((i * 0.618 + 0.1) % 1) * w;
      const y = (0.12 + 0.72 * speck(i + 5)) * h + drift;
      const r = 16 + speck(i + 31) * 30;
      ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.78, i, 0, Math.PI * 2); fill(p.cloud, theme.dark ? 0.5 : 0.62);
    }
    // The cell's own chromosome, under the line that has to hold.
    const top = LINE_Y * h;
    const health = Math.max(0, state.health) / 100;
    const alive = mix(mix(theme.bg, theme.muted, 0.35), CELL, 0.25 + 0.75 * health);
    const sway = (x: number) => Math.sin(x / 74 + (still ? 0 : clock * 0.5)) * 2.5;
    ctx.beginPath(); ctx.moveTo(-4, h + 4);
    for (let x = -4; x <= w + 12; x += 12) ctx.lineTo(x, top + 8 + sway(x));
    ctx.lineTo(w + 12, h + 4); ctx.closePath(); fill(mix(theme.bg, alive, theme.dark ? 0.3 : 0.26));
    // Loop after loop, the way a chromosome is folded.
    const loops: Point[] = [];
    const reach = (h - top) * 0.3;
    for (let t = -1; t < w / 30 + 2; t += 0.125) {
      const turn = t * Math.PI * 2;
      loops.push([t * 30 + Math.sin(turn) * 16, top + (h - top) * 0.55 + Math.cos(turn) * reach * (0.75 + 0.25 * Math.sin(t * 1.3)) + sway(t * 40)]);
    }
    ctx.lineCap = ctx.lineJoin = 'round';
    blob(loops, false); stroke(alive, 4.5, 0.85);
    ctx.setLineDash([9, 9]); line([0, top], [w, top]); stroke(alive, 2, 0.75); ctx.setLineDash([]);
    if (sinceBreach < 0.5) {
      const flash = 1 - sinceBreach / 0.5;
      ctx.fillStyle = css(CORAL, 0.3 * flash); ctx.fillRect(0, top, w, h - top);
      line([0, top], [w, top]); stroke(CORAL, 4, flash);
    }
  }

  /** The cell's wall, which the strands come in through. */
  function drawWall(frame: Frame, p: Palette) {
    const { w } = frame.state.view;
    ctx.fillStyle = css(p.mid); ctx.fillRect(0, 0, w, 5);
    ctx.fillStyle = css(mix(p.mid, theme.bg, 0.55)); ctx.fillRect(0, 5, w, 3);
    ctx.fillStyle = css(p.mid); ctx.fillRect(0, 8, w, 4);
  }

  // ----------------------------------------------------------------- strands

  const hueOf = (target: Target, p: Palette): RGB => (target.kind === 'cell' ? CELL : target.kind === 'giant' ? mix(p.rail, CORAL, 0.35) : p.rail);

  function drawLetters(text: string, x: number, y: number, pitch: number, changed: number) {
    ctx.font = `700 23px ${theme.mono}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    [...text].forEach((letter, i) => {
      const at = x + (i + 0.5) * pitch;
      ctx.fillStyle = css(legible(LETTER[letter])); ctx.fillText(letter, at, y + 1);
      if (i === changed) { ctx.beginPath(); ctx.moveTo(at - 6, y + 13); ctx.lineTo(at, y + 10); ctx.lineTo(at + 6, y + 13); stroke(CORAL, 2.4); }
    });
  }
  /** Which letter of an escape mutant was changed: the one that spoils the PAM. */
  function changedAt(text: string, side: 'left' | 'right'): number {
    const fits = (letter: string, i: number) => (side === 'left' ? (i < 3 ? letter === 'T' : letter !== 'T') : i === 0 || letter === 'G');
    return [...text].findIndex((letter, i) => !fits(letter, i));
  }

  function outline(enzyme: CasType, x: number, y: number, w: number) {
    box(x, y - PAPER / 2 + 2.5, w, PAPER - 5, 7);
    fill(ENZYME_COLORS[enzyme], theme.dark ? 0.24 : 0.17); stroke(ENZYME_COLORS[enzyme], 2.2);
  }

  /** The middle of a strand, where the guide matches: each kind has its own pattern, never colour alone. */
  function drawMiddle(frame: Frame, target: Target, x: number, y: number, w: number, c: RGB) {
    const { clock, still } = frame;
    // The protein it makes sits where an enzyme would.
    const blocker = () => target.blocks && drawBlocker(target.blocks, x + w * (target.kind === 'giant' ? 0.3 : 0.4), y, (target.kind === 'giant' ? 1.25 : 1.1) * (still ? 1 : 1 + Math.sin(clock * 3) * 0.05));
    if (target.kind === 'blocker') { blocker(); return; }
    if (target.kind === 'mender') {
      // Stitches.
      for (let i = 0; i < 5; i++) { const sx = x + 9 + (i * (w - 18)) / 4; line([sx - 4, y - 6], [sx + 4, y + 6]); stroke(c, 3); line([sx + 4, y - 6], [sx - 4, y + 6]); stroke(c, 3); }
    } else if (target.kind === 'cell') {
      // The repeats beside a spacer.
      for (const dx of [0.2, 0.8]) { const cx = x + w * dx; ctx.beginPath(); ctx.moveTo(cx - 9, y); ctx.lineTo(cx, y - 9); ctx.lineTo(cx + 9, y); ctx.lineTo(cx, y + 9); ctx.closePath(); fill(c); }
      box(x + w * 0.38, y - 7, w * 0.24, 14, 3); fill(c, 0.45);
    } else {
      // Base pairs, as plain bars.
      const bars = Math.round(w / 9.5);
      for (let i = 0; i < bars; i++) {
        const bx = x + ((i + 0.5) / bars) * w;
        const tall = 7 + speck(target.id * 7 + i) * 5;
        line([bx, y - tall], [bx, y + tall]); stroke(c, 3.6, i % 2 ? 0.45 : 0.85);
      }
    }
    blocker();
  }

  /** A blocker: a lump that sits where an enzyme would, in that enzyme's colour, barred. */
  function drawBlocker(enzyme: CasType, x: number, y: number, s: number) {
    const c = ENZYME_COLORS[enzyme];
    blob([[x - 13 * s, y + 1], [x - 7 * s, y - 11 * s], [x + 6 * s, y - 12 * s], [x + 13 * s, y - 2], [x + 8 * s, y + 10 * s], [x - 6 * s, y + 11 * s]]);
    fill(c); stroke(theme.surface, 2.4);
    line([x - 7 * s, y + 6 * s], [x + 7 * s, y - 6 * s]); stroke(WHITE, 3.4 * s);
  }

  /** A little phage holding its strand up. */
  function drawPhage(frame: Frame, target: Target, y: number, c: RGB) {
    const { clock, still } = frame;
    const big = target.kind === 'giant' ? 1.7 : 1;
    const x = target.x * frame.state.view.w - STRAND.w * 0.02;
    const bob = still ? 0 : Math.sin(clock * 2.4 + target.id) * 1.2;
    const r = 13 * big;
    const cy = y - PAPER / 2 - r * 0.62 + bob;
    ctx.lineCap = ctx.lineJoin = 'round';
    for (const side of [-1, 1]) { line([x + side * 4 * big, cy + r * 0.7], [x + side * 15 * big, cy + r * 0.35], [x + side * 19 * big, y - PAPER / 2 + 3]); stroke(c, 2.6); }
    ctx.beginPath();
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + Math.PI / 6; ctx.lineTo(x + Math.cos(a) * r, cy + Math.sin(a) * r); }
    ctx.closePath(); fill(mix(c, theme.surface, 0.12)); stroke(theme.surface, 1.6);
    const blink = !still && (clock * 0.7 + target.id * 0.37) % 3 < 0.1;
    for (const side of [-1, 1]) { disc(x + side * r * 0.36, cy - r * 0.05, blink ? 0.6 : 2.5 * big); fill(WHITE); if (!blink) { disc(x + side * r * 0.36, cy + r * 0.05, 1.2 * big); fill([30, 30, 34]); } }
  }

  function drawStrand(frame: Frame, target: Target, x: number, y: number, p: Palette) {
    const w = widthOf(target);
    const left = x - w / 2;
    const middle = left + STRAND.left;
    const match = w - STRAND.left - STRAND.right;
    const c = hueOf(target, p);
    const open = enzymesFor(target);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (!theme.dark) { box(left + 1.5, y - PAPER / 2 + 3, w, PAPER, 9); fill(theme.ink, 0.07); }
    box(left, y - PAPER / 2, w, PAPER, target.kind === 'cell' ? PAPER / 2 : 9); fill(theme.surface); stroke(c, 1.8, 0.75);
    ctx.save(); box(left, y - PAPER / 2, w, PAPER, 9); ctx.clip();
    ctx.fillStyle = css(mix(theme.surface, c, theme.dark ? 0.2 : 0.14)); ctx.fillRect(middle, y - PAPER / 2 + 1, match, PAPER - 2);
    ctx.restore();
    if (frame.marks) {
      if (open.includes('AsCas12a') && !target.cuts.includes('AsCas12a')) outline('AsCas12a', left + 3, y, STRAND.left - 6);
      if (open.includes('SpCas9') && !target.cuts.includes('SpCas9')) outline('SpCas9', middle + match + 2, y, STRAND.right - 5);
    }
    drawMiddle(frame, target, middle + 3, y, match - 6, c);
    drawLetters(target.left, left + 4, y, (STRAND.left - 8) / 4, target.kind === 'escape' && !open.includes('AsCas12a') ? changedAt(target.left, 'left') : -1);
    drawLetters(target.right, middle + match + 2, y, (STRAND.right - 6) / 3, target.kind === 'escape' && !open.includes('SpCas9') ? changedAt(target.right, 'right') : -1);
  }

  /** The spot where both enzymes cut, or near enough: three letters from an NGG. */
  function drawMark(x: number, y: number, c: RGB) {
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(x - 5, y + side * (PAPER / 2 + 7)); ctx.lineTo(x + 5, y + side * (PAPER / 2 + 7)); ctx.lineTo(x, y + side * (PAPER / 2 + 0.5)); ctx.closePath(); fill(c);
    }
  }

  function drawTarget(frame: Frame, target: Target, p: Palette) {
    const { state, clock, still } = frame;
    const { view } = state;
    const x = target.x * view.w;
    const y = target.y * view.h;
    const c = hueOf(target, p);
    const w = widthOf(target);
    if (target.kind !== 'cell') drawPhage(frame, target, y, c);
    drawStrand(frame, target, x, y, p);
    const at = markX(target, 'SpCas9', view);
    if (target.kind !== 'cell') drawMark(at, y, target.guard > 0 ? theme.muted : theme.ink);

    if (target.mendsIn > 0) {
      // Half cut: a gap, and the time left before it closes.
      const part = target.mendsIn / MEND_SECONDS;
      const gap = 4 + 8 * part;
      ctx.fillStyle = css(p.low); ctx.fillRect(at - gap / 2, y - PAPER / 2 - 2, gap, PAPER + 4);
      box(x - w / 2, y + PAPER / 2 + 3, w, 6, 3); fill(theme.ink, 0.14);
      box(x - w / 2, y + PAPER / 2 + 3, w * part, 6, 3); fill(part < 0.35 ? CORAL : ENZYME_COLORS[target.cuts[0] === 'SpCas9' ? 'AsCas12a' : 'SpCas9']);
    }
    if (target.kind === 'giant') {
      for (let i = 0; i < GIANT_CUTS; i++) { disc(x + (i - (GIANT_CUTS - 1) / 2) * 15, y + PAPER / 2 + 10, 4); if (i < target.needs) fill(c); else stroke(c, 1.6, 0.6); }
    }
    if (frame.keys && chosenTarget(state)?.id === target.id) {
      const [l, r, t, b] = [x - w / 2 - 7, x + w / 2 + 7, y - PAPER / 2 - 8, y + PAPER / 2 + 8];
      for (const [cx, cy, sx, sy] of [[l, t, 1, 1], [r, t, -1, 1], [l, b, 1, -1], [r, b, -1, -1]] as const) { line([cx + sx * 13, cy], [cx, cy], [cx, cy + sy * 11]); stroke(theme.ink, 3); }
    }
  }

  /** Both halves drift apart. Cas9 cuts straight across; Cas12a leaves two ends of different length. */
  function drawPiece(frame: Frame, piece: Piece, p: Palette) {
    const { view } = frame.state;
    const { target, enzyme } = piece;
    const t = Math.min(1, piece.age / PIECE_SECONDS);
    const x = target.x * view.w;
    const y = target.y * view.h;
    const lean = enzyme === 'AsCas12a' ? 9 : 0;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.globalAlpha = 1 - smooth(t);
      if (!frame.still) { ctx.translate(piece.x + side * t * 34, y + t * t * 46); ctx.rotate(side * t * 0.32); ctx.translate(-piece.x, -y); }
      else ctx.translate(side * 5, 0);
      ctx.beginPath();
      ctx.moveTo(piece.x + side * 600, y - 90); ctx.lineTo(piece.x - lean, y - 90); ctx.lineTo(piece.x - lean, y); ctx.lineTo(piece.x + lean, y); ctx.lineTo(piece.x + lean, y + 90); ctx.lineTo(piece.x + side * 600, y + 90);
      ctx.closePath(); ctx.clip();
      drawStrand(frame, target, x, y, p);
      ctx.restore();
    }
  }

  // ------------------------------------------------------------------ player

  /** The swipe, in the enzyme's own colour, with the enzyme at its tip. */
  function drawTrail(frame: Frame) {
    const { trail, state } = frame;
    if (!trail.length) return;
    const c = state.busy[state.enzyme] > 0 || isBlocked(state, state.enzyme) ? theme.muted : ENZYME_COLORS[state.enzyme];
    const wide = state.powers.wide ? 2.1 : 1;
    ctx.lineCap = 'round';
    for (let i = 1; i < trail.length; i++) {
      const k = 1 - trail[i].age / 0.22;
      if (k <= 0) continue;
      line([trail[i - 1].x, trail[i - 1].y], [trail[i].x, trail[i].y]); stroke(c, 11 * k * wide, 0.75 * k);
    }
    const tip = trail[trail.length - 1];
    drawEnzyme(state.enzyme, tip.x, tip.y, 1, c);
  }
  /** Two lobes with a groove for Cas9; one open claw for Cas12a. */
  function drawEnzyme(enzyme: CasType, x: number, y: number, s: number, c: RGB) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    if (enzyme === 'SpCas9') {
      ctx.beginPath(); ctx.ellipse(-8, 0, 11, 15, 0.2, 0, Math.PI * 2); fill(c); stroke(theme.surface, 2);
      ctx.beginPath(); ctx.ellipse(8, 1, 10, 13, -0.2, 0, Math.PI * 2); fill(mix(c, WHITE, 0.18)); stroke(theme.surface, 2);
    } else {
      ctx.beginPath(); ctx.arc(0, 0, 15, 0.45, Math.PI * 2 - 0.45); ctx.lineTo(3, 0); ctx.closePath(); fill(c); stroke(theme.surface, 2);
    }
    ctx.restore();
  }

  function draw(frame: Frame) {
    const { state, sparks, notes, unit } = frame;
    const { w, h } = state.view;
    const place = state.mission === 'endless' ? state.level - 1 : state.mission - 1;
    const p = palettes[place % palettes.length];
    ctx.globalAlpha = 1;
    drawCell(frame, p);
    if (state.powers.slow) { ctx.fillStyle = css(theme.accent, 0.07); ctx.fillRect(0, 0, w, LINE_Y * h); }
    const falling = [...state.targets].sort((a, b) => a.y - b.y);
    for (const target of falling) drawTarget(frame, target, p);
    for (const piece of frame.pieces) drawPiece(frame, piece, p);
    drawWall(frame, p);
    for (const spark of sparks) { ctx.globalAlpha = Math.max(0, spark.life / spark.max); ctx.fillStyle = spark.color; disc(spark.x, spark.y, spark.size); ctx.fill(); }
    ctx.globalAlpha = 1;
    drawTrail(frame);
    for (const note of notes) {
      ctx.globalAlpha = Math.min(1, note.life / 0.25);
      const rise = frame.still ? 0 : lerp(0, 16, 1 - note.life / note.max);
      label(note.text, note.x, Math.max(24 * unit, note.y - rise), w, 13.5 * unit, theme);
    }
    ctx.globalAlpha = 1;
  }

  return { draw, refresh };
}
