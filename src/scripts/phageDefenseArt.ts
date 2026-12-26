/**
 * Everything Phage Defense draws. It reads the rules' state and never changes it.
 *
 * Colour belongs to the phages and nothing else: a defense is drawn in the page's own ink, and shows
 * what it works on by carrying those colours. Every kind also has its own shape, taken from what the
 * real one looks like, so nothing rests on colour alone.
 */
import {
  COLS, MISSIONS, PHAGES, ROWS, WORKS,
  buildable, place, reachOf, routeCells,
  type Cell, type GameState, type Phage, type PhageId, type Tower, type TowerId,
} from '../lib/phageDefense';
import { CORAL, WHITE, createPen, css, mix, paletteOf, readTheme, type Palette, type Point, type RGB } from './paperArt';

export interface Shot { tower: Tower; to: { x: number; y: number }; age: number }
export interface Puff { kind: PhageId; x: number; y: number; age: number }
export interface Note { text: string; x: number; y: number; life: number; max: number; bad: boolean }
export const SHOT_SECONDS = 0.22;
export const PUFF_SECONDS = 0.45;

export interface Frame {
  game: GameState;
  width: number;
  height: number;
  upright: boolean;
  still: boolean;
  clock: number;
  /** The chosen square, and the defense being considered for it. */
  spot: Cell | null;
  plan: TowerId | null;
  shots: readonly Shot[];
  puffs: readonly Puff[];
  notes: readonly Note[];
  sinceBreach: number;
}

export const PHAGE_COLORS: Record<PhageId, RGB> = {
  lambda: [47, 124, 196], t7: [214, 140, 30], ms2: [146, 88, 188], t4: [212, 84, 62], phikz: [18, 138, 128],
};
/** One quiet hue per mission. */
const HUES: readonly RGB[] = [[104, 150, 90], [74, 140, 168], [128, 112, 184], [188, 128, 78], [58, 150, 140], [110, 126, 150]];
const CELL: RGB = [62, 148, 100];
/** Half the size of each phage, in cells. */
const SIZE: Record<PhageId, number> = { lambda: 0.27, t7: 0.23, ms2: 0.18, t4: 0.32, phikz: 0.46 };
const TAU = Math.PI * 2;

export function createDefenseArt(ctx: CanvasRenderingContext2D) {
  let theme = readTheme(ctx);
  let palettes = HUES.map((hue) => paletteOf(hue, theme));
  const { blob, box, disc, line, fill, stroke, label } = createPen(ctx);
  const refresh = () => { theme = readTheme(ctx); palettes = HUES.map((hue) => paletteOf(hue, theme)); };
  const deep = (c: RGB) => mix(c, theme.ink, theme.dark ? 0 : 0.25);

  let u = 1;
  let upright = false;
  const at = (x: number, y: number): Point => { const p = place(x, y, upright); return [p.x * u, p.y * u]; };

  // ------------------------------------------------------------------ phages

  const hexagon = (x: number, y: number, rx: number, ry: number) => {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + Math.PI / 6; ctx.lineTo(x + Math.cos(a) * rx, y + Math.sin(a) * ry); }
    ctx.closePath();
  };

  /** The whole particle, each with its real build: head, and long, short, or no tail. */
  function drawPhage(kind: PhageId, x: number, y: number, half: number, clock: number) {
    const s = half * 1.16;
    const sway = Math.sin(clock * 5) * 0.16;
    const c = PHAGE_COLORS[kind];
    const edge = deep(c);
    const w = Math.max(1.4, s * 0.16);
    ctx.lineCap = ctx.lineJoin = 'round';
    if (kind === 'ms2') { hexagon(x, y, s, s); fill(c); stroke(edge, w); disc(x, y, s * 0.3); fill(WHITE, 0.75); return; }
    const tall = kind === 't4' ? 0.72 : kind === 'phikz' ? 0.74 : 0.56;
    const wide = kind === 't4' ? 0.5 : kind === 'phikz' ? 0.7 : 0.56;
    const hy = y - s * (kind === 't7' ? 0.12 : 0.38);
    const foot = hy + s * tall;
    if (kind === 'lambda') { ctx.beginPath(); ctx.moveTo(x, foot); ctx.bezierCurveTo(x + s * 0.3, foot + s * 0.3, x - s * 0.35 + sway * s, foot + s * 0.5, x + sway * s, foot + s * 0.92); stroke(edge, w * 1.15); }
    else if (kind === 't7') { line([x - s * 0.22, foot + s * 0.2], [x, foot], [x + s * 0.22, foot + s * 0.2]); stroke(edge, w); line([x, foot - s * 0.1], [x, foot + s * 0.36]); stroke(edge, w * 1.9); }
    else {
      const leg = s * (kind === 't4' ? 0.68 : 0.5);
      const plate = foot + s * 0.52;
      line([x, foot], [x, plate]); stroke(edge, w * (kind === 't4' ? 2.1 : 1.7));
      for (const side of [-1, 1]) for (const k of [0.55, 1]) { line([x, plate], [x + side * leg * k * 0.75, plate - s * 0.2 + sway * s * 0.3], [x + side * leg * k, plate + s * 0.24]); stroke(edge, w * 0.85); }
    }
    hexagon(x, hy, s * wide, s * tall); fill(c); stroke(edge, w);
    line([x - s * wide * 0.5, hy - s * tall * 0.42], [x, hy - s * tall * 0.12], [x + s * wide * 0.5, hy - s * tall * 0.42]); stroke(WHITE, w * 0.8, 0.6);
    // A sugar coat, or a shell inside.
    if (kind === 't4') for (const dy of [-0.05, 0.28]) for (const dx of [-0.2, 0.2]) { disc(x + dx * s, hy + dy * s, s * 0.09); fill(WHITE, 0.9); }
    if (kind === 'phikz') { disc(x, hy + s * 0.12, s * 0.32); fill(WHITE, 0.28); stroke(WHITE, w * 0.8, 0.9); }
  }

  // ---------------------------------------------------------------- defenses

  /** A defense on its tile: ink on paper, with the shape of what it is or does. */
  function drawTower(kind: TowerId, x: number, y: number, s: number, level: number, press: number, faint = 1) {
    const ink = theme.ink;
    const body = mix(theme.surface, ink, theme.dark ? 0.42 : 0.24);
    const w = Math.max(1.2, s * 0.042);
    ctx.save();
    ctx.globalAlpha *= faint;
    box(x - s * 0.5, y - s * 0.5, s, s, s * 0.24); fill(theme.surface); stroke(ink, Math.max(1, s * 0.02), 0.4);
    ctx.lineCap = ctx.lineJoin = 'round';
    const k = s * (0.31 + press * 0.05);
    const cy = y - s * 0.06;
    if (kind === 'ecori') {
      // Two copies of one protein, either side of a gap.
      for (const side of [-1, 1]) { blob([[x + side * k * 0.16, cy - k * 0.85], [x + side * k * 0.98, cy - k * 0.55], [x + side * k * 0.98, cy + k * 0.6], [x + side * k * 0.16, cy + k * 0.85], [x + side * k * 0.42, cy]]); fill(body); stroke(ink, w); }
    } else if (kind === 'cas9') {
      // Two lobes, with the guide between them.
      blob([[x - k, cy - k * 0.1], [x - k * 0.35, cy - k * 0.95], [x + k * 0.55, cy - k * 0.8], [x + k * 0.5, cy - k * 0.1], [x + k, cy + k * 0.35], [x + k * 0.4, cy + k * 0.95], [x - k * 0.6, cy + k * 0.75]]); fill(body); stroke(ink, w);
      line([x - k * 0.75, cy + k * 0.25], [x + k * 0.1, cy + k * 0.05], [x + k * 0.62, cy + k * 0.42]); stroke(ink, w * 1.5);
      disc(x - k * 0.08, cy - k * 0.45, k * 0.16); fill(ink);
    } else if (kind === 'cas13') {
      // One lump, cutting all around it.
      disc(x, cy, k * 0.48); fill(body); stroke(ink, w);
      for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + press; line([x + Math.cos(a) * k * 0.72, cy + Math.sin(a) * k * 0.72], [x + Math.cos(a) * k * 1.05, cy + Math.sin(a) * k * 1.05]); stroke(ink, w * 1.7); }
    } else if (kind === 'gmrsd') {
      // A mouth around a sugar.
      ctx.beginPath(); ctx.arc(x - k * 0.08, cy, k * 0.95, 0.6, TAU - 0.6); ctx.lineTo(x - k * 0.05, cy); ctx.closePath(); fill(body); stroke(ink, w);
      hexagon(x + k * 0.72, cy, k * 0.27, k * 0.27); fill(theme.surface); stroke(ink, w);
    } else {
      // A clamp closed around the DNA it seals.
      line([x - k * 1.05, cy + k * 0.05], [x + k * 1.05, cy + k * 0.05]); stroke(ink, w, 0.6);
      ctx.beginPath(); ctx.arc(x, cy, k * 0.68, -0.95, Math.PI + 0.95); stroke(ink, s * 0.17); ctx.beginPath(); ctx.arc(x, cy, k * 0.68, -0.95, Math.PI + 0.95); stroke(body, s * 0.17 - w * 2);
    }
    for (let i = 0; i < level; i++) { disc(x + (i - (level - 1) / 2) * s * 0.15, y + s * 0.375, s * 0.042); fill(ink); }
    ctx.restore();
  }

  // --------------------------------------------------------------- the board

  function outward([c, r]: Cell): Point {
    if (c === 0) return [-0.7, r + 0.5];
    if (r === 0) return [c + 0.5, -0.7];
    if (c === COLS - 1) return [COLS + 0.7, r + 0.5];
    return [c + 0.5, ROWS + 0.7];
  }
  const ALONG = new Map(MISSIONS.flatMap(({ routes, core }) => routes.map((route) => {
    const last = route[route.length - 1];
    const door: Point = [Math.max(core.c + 0.4, Math.min(core.c + core.w - 0.4, last[0] + 0.5)), Math.max(core.r + 0.4, Math.min(core.r + core.h - 0.4, last[1] + 0.5))];
    return [route, [outward(route[0]), ...route.map(([c, r]): Point => [c + 0.5, r + 0.5]), door]] as const;
  })));

  function drawRoutes(frame: Frame, p: Palette) {
    const { routes } = MISSIONS[frame.game.mission - 1];
    ctx.lineCap = ctx.lineJoin = 'round';
    const seen = new Set<string>();
    for (const route of routes) for (const [c, r] of routeCells(route)) {
      if (seen.has(`${c},${r}`)) continue;
      seen.add(`${c},${r}`);
      const [x, y] = at(c + 0.5, r + 0.5);
      box(x - u * 0.47, y - u * 0.47, u * 0.94, u * 0.94, u * 0.14); fill(p.mid, theme.dark ? 0.8 : 0.62);
    }
    // Which way they go.
    for (const route of routes) {
      const cells = routeCells(route);
      for (let i = 1; i < cells.length; i += 3) {
        const [ax, ay] = at(cells[i - 1][0] + 0.5, cells[i - 1][1] + 0.5);
        const [bx, by] = at(cells[i][0] + 0.5, cells[i][1] + 0.5);
        const [dx, dy] = [(bx - ax) / u, (by - ay) / u];
        const [mx, my] = [(ax + bx) / 2, (ay + by) / 2];
        const k = u * 0.1;
        line([mx - dx * k - dy * k, my - dy * k + dx * k], [mx + dx * k, my + dy * k], [mx - dx * k + dy * k, my - dy * k - dx * k]);
        stroke(p.rail, Math.max(1.3, u * 0.04), 0.45);
      }
    }
  }

  /** With two routes, each door has the letter the wave list uses. */
  function drawDoors(frame: Frame) {
    const { routes } = MISSIONS[frame.game.mission - 1];
    if (routes.length < 2) return;
    const s = Math.max(9, u * 0.27);
    routes.forEach((route, i) => {
      const [x, y] = at(route[0][0] + 0.5, route[0][1] + 0.5);
      disc(x, y, s); fill(theme.surface); stroke(theme.ink, 1.6, 0.7);
      ctx.font = `700 ${Math.round(s * 1.25)}px ${theme.font}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = css(theme.ink); ctx.fillText('AB'[i], x, y + s * 0.08);
    });
  }

  function drawCore(frame: Frame) {
    const { game, clock, still, sinceBreach } = frame;
    const { core } = MISSIONS[game.mission - 1];
    const [ax, ay] = at(core.c, core.r);
    const [bx, by] = at(core.c + core.w, core.r + core.h);
    const [w, h] = [bx - ax, by - ay];
    const alive = mix(mix(theme.bg, theme.muted, 0.4), CELL, 0.2 + 0.8 * (game.health / 100));
    const pad = u * 0.08;
    box(ax + pad, ay + pad, w - pad * 2, h - pad * 2, u * 0.42); fill(mix(theme.surface, alive, 0.2)); stroke(alive, Math.max(2, u * 0.06));
    // Loop after loop, the way a chromosome is folded.
    ctx.save(); ctx.translate(ax + w / 2, ay + h / 2);
    const loops: Point[] = [];
    const turns = 7;
    for (let i = 0; i <= turns * 8; i++) {
      const t = (i / 8 / turns) * 2 - 1;
      const a = (i / 8) * TAU;
      const swing = still ? 0 : Math.sin(clock * 0.6 + i * 0.12) * 0.03;
      const [long, short] = [Math.max(w, h) / 2 - u * 0.4, Math.min(w, h) / 2 - u * 0.38];
      const point: Point = [t * long + Math.sin(a) * u * 0.2, Math.cos(a) * short * (0.8 + 0.2 * Math.cos(t * 2)) * (1 + swing)];
      loops.push(w >= h ? point : [point[1], point[0]]);
    }
    ctx.lineCap = ctx.lineJoin = 'round';
    blob(loops, false); stroke(alive, Math.max(1.8, u * 0.06), 0.9);
    ctx.restore();
    if (sinceBreach < 0.6) { box(ax + pad, ay + pad, w - pad * 2, h - pad * 2, u * 0.42); fill(CORAL, 0.45 * (1 - sinceBreach / 0.6)); stroke(CORAL, 3, 1 - sinceBreach / 0.6); }
  }

  function drawGround(frame: Frame, p: Palette) {
    const { game, width, height } = frame;
    ctx.fillStyle = css(p.low); ctx.fillRect(0, 0, width, height);
    // Where something can be built.
    if (game.status !== 'playing' && game.status !== 'ready') return;
    for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) {
      if (!buildable(game, c, r)) continue;
      const [x, y] = at(c + 0.5, r + 0.5);
      box(x - u * 0.46, y - u * 0.46, u * 0.92, u * 0.92, u * 0.14); stroke(p.mid, 1.2, 0.55);
    }
  }

  function drawReach(frame: Frame, c: number, r: number, reach: number, kind: TowerId) {
    const [x, y] = at(c + 0.5, r + 0.5);
    disc(x, y, reach * u); fill(theme.accent, theme.dark ? 0.16 : 0.1); ctx.setLineDash([6, 5]); stroke(theme.accent, 1.8, 0.8); ctx.setLineDash([]);
    if (kind === 'ligase') {
      for (const tower of frame.game.towers) if (tower.kind !== 'ligase' && Math.hypot(tower.c - c, tower.r - r) <= reach) { const [tx, ty] = at(tower.c + 0.5, tower.r + 0.5); box(tx - u * 0.48, ty - u * 0.48, u * 0.96, u * 0.96, u * 0.22); stroke(theme.accent, 2.5); }
      return;
    }
    // The part of the route it covers.
    ctx.save(); disc(x, y, reach * u); ctx.clip(); ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
    for (const route of MISSIONS[frame.game.mission - 1].routes) { line(...ALONG.get(route)!.map(([px, py]) => at(px, py))); stroke(theme.accent, u * 0.2, 0.42); }
    ctx.restore();
  }

  function drawWalker(frame: Frame, phage: Phage) {
    const [x, y] = at(phage.x, phage.y);
    const s = SIZE[phage.kind] * u;
    const share = Math.max(0, phage.health / PHAGES[phage.kind].health);
    const seed = phage.id * 1.7;
    if (frame.game.powers.hold > 0) { disc(x, y, s * 1.45); fill([120, 170, 215], 0.3); stroke([90, 145, 200], 1.6, 0.8); }
    else if (phage.slowed) { ctx.setLineDash([3, 4]); disc(x, y, s * 1.4); stroke(theme.ink, 1, 0.28); ctx.setLineDash([]); }
    drawPhage(phage.kind, x, y, s, frame.still ? seed : frame.clock + seed);
    if (share < 1) {
      const w = Math.max(16, s * 2);
      const top = y - s * 1.3 - Math.max(4, u * 0.09);
      box(x - w / 2, top, w, Math.max(3.5, u * 0.07), 2); fill(theme.surface); stroke(theme.ink, 1, 0.4);
      box(x - w / 2, top, w * share, Math.max(3.5, u * 0.07), 2); fill(PHAGE_COLORS[phage.kind]);
    }
  }

  function drawShot(frame: Frame, { tower, to, age }: Shot) {
    const left = 1 - age / SHOT_SECONDS;
    const [fx, fy] = at(tower.c + 0.5, tower.r + 0.5);
    if (tower.kind === 'cas13') { disc(fx, fy, reachOf('cas13', tower.level) * u * (0.35 + 0.65 * (1 - left))); stroke(PHAGE_COLORS.ms2, 2.4, left * 0.7); return; }
    const [tx, ty] = at(to.x, to.y);
    ctx.lineCap = 'round';
    line([fx, fy], [tx, ty]); stroke(theme.ink, Math.max(1.5, u * (tower.kind === 'cas9' ? 0.06 : 0.04)), left * 0.6);
    const k = u * 0.16;
    line([tx - k, ty - k], [tx + k, ty + k]); stroke(theme.ink, Math.max(1.8, u * 0.05), left); line([tx + k, ty - k], [tx - k, ty + k]); stroke(theme.ink, Math.max(1.8, u * 0.05), left);
  }

  function draw(frame: Frame) {
    const { game, spot, plan, still, clock } = frame;
    upright = frame.upright;
    u = frame.width / (upright ? ROWS : COLS);
    const p = palettes[(game.mission - 1) % palettes.length];
    ctx.globalAlpha = 1;
    drawGround(frame, p);
    drawRoutes(frame, p);
    const chosen = spot && game.towers.find((tower) => tower.c === spot[0] && tower.r === spot[1]);
    if (spot && (chosen || plan)) drawReach(frame, spot[0], spot[1], chosen ? reachOf(chosen.kind, chosen.level) : reachOf(plan!), chosen?.kind ?? plan!);
    drawCore(frame);
    drawDoors(frame);
    for (const tower of game.towers) {
      const [x, y] = at(tower.c + 0.5, tower.r + 0.5);
      const shot = frame.shots.find((one) => one.tower === tower);
      drawTower(tower.kind, x, y, u * 0.84, tower.level, shot && !still ? 1 - shot.age / SHOT_SECONDS : 0);
      if (game.powers.rush > 0) { box(x - u * 0.46, y - u * 0.46, u * 0.92, u * 0.92, u * 0.22); stroke(theme.accent, 2.2, still ? 0.8 : 0.55 + 0.35 * Math.sin(clock * 9)); }
    }
    if (spot) {
      const [x, y] = at(spot[0] + 0.5, spot[1] + 0.5);
      if (!chosen && plan) drawTower(plan, x, y, u * 0.84, 1, 0, 0.6);
      box(x - u * 0.49, y - u * 0.49, u * 0.98, u * 0.98, u * 0.24); stroke(theme.accent, 3);
    }
    for (const phage of [...game.phages].sort((a, b) => SIZE[b.kind] - SIZE[a.kind])) drawWalker(frame, phage);
    for (const shot of frame.shots) drawShot(frame, shot);
    for (const { kind, x, y, age } of frame.puffs) {
      const t = age / PUFF_SECONDS;
      const [px, py] = at(x, y);
      for (let i = 0; i < 7; i++) { const a = (i / 7) * TAU; disc(px + Math.cos(a) * u * (0.15 + t * 0.45), py + Math.sin(a) * u * (0.15 + t * 0.45), u * 0.07 * (1 - t)); fill(PHAGE_COLORS[kind]); }
    }
    const size = Math.max(13, Math.min(17, u * 0.32));
    for (const note of frame.notes) {
      const t = note.life / note.max;
      const [x, y] = at(note.x, note.y);
      ctx.globalAlpha = Math.min(1, t * 3);
      label(note.text, x, Math.max(size * 1.4, y - u * 0.6 - (still ? 0 : (1 - t) * 14)), frame.width, size, theme);
      ctx.globalAlpha = 1;
    }
  }

  /** The same picture, small, for a button or a list. */
  function icon(canvas: HTMLCanvasElement, name: PhageId | TowerId) {
    const small = canvas.getContext('2d');
    const bounds = canvas.getBoundingClientRect();
    if (!small || !bounds.width) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(bounds.width * dpr); canvas.height = Math.round(bounds.height * dpr);
    small.setTransform(dpr, 0, 0, dpr, 0, 0);
    const art = createDefenseArt(small);
    art.paint(name, bounds.width / 2, bounds.height / 2, Math.min(bounds.width, bounds.height));
  }
  function paint(name: PhageId | TowerId, x: number, y: number, size: number) {
    u = size;
    if (name in WORKS) drawTower(name as TowerId, x, y, size * 0.92, 0, 0);
    else drawPhage(name as PhageId, x, y - (name !== 'ms2' && name !== 't7' ? size * 0.02 : 0), size * (name === 'ms2' ? 0.3 : name === 'phikz' ? 0.44 : 0.38), 0.6);
  }

  return { draw, refresh, icon, paint };
}
