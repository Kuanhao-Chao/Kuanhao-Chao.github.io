/**
 * Everything Jetpack Joyride draws. It reads the rules' state and never changes it.
 *
 * The world is `H` units high on every screen, and a wider board shows more of what is coming. All of it
 * is drawn with one small set of shapes, like paper cut-outs.
 */
import { H, FLIGHTS, PLACE, PUSH, R, barAt, isOn, missileX, speedAt, type Bar, type Beam, type GameState, type Missile } from '../lib/jetpackJoyride';
import { AMBER, BASE_COLORS, CORAL, PLUM, WHITE, blendPalettes, createPen, css, lerp, mix, paletteOf, readTheme, smooth, speck, type Palette, type Point, type RGB } from './paperArt';

export interface Spark { x: number; y: number; vx: number; vy: number; color: RGB; size: number; life: number; max: number }
export interface Note { text: string; x: number; y: number; life: number; max: number; bad: boolean }
export interface Frame {
  state: GameState;
  still: boolean;
  clock: number;
  /** World units per CSS pixel, so words stay readable on a small phone. */
  unit: number;
  view: { w: number; h: number };
  sparks: readonly Spark[];
  notes: readonly Note[];
  /** Seconds since a lost flight ended, or 0. */
  fallen: number;
}

/** The strip of floor and ceiling that is drawn beyond the corridor. */
export const EDGE = 16;
export const VIEW_H = H + EDGE * 2;
/** Where the flyer stands: far enough left that a phone shows as much of the way as the rules were tested with. */
export const flyerX = (w: number): number => Math.max(84, Math.min(230, w - 560));

const rgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as unknown as RGB;
const LETTER: Record<string, RGB> = Object.fromEntries(Object.entries(BASE_COLORS).map(([base, hex]) => [base, rgb(hex)]));
const GOLD: RGB = [226, 166, 40];
const SHIELD: RGB = [58, 150, 176];
/** One quiet hue for each place. */
const HUES: readonly RGB[] = [[88, 140, 176], [108, 150, 84], [190, 126, 80], [150, 112, 176], [84, 128, 150], [70, 150, 124]];

/** The shapes everything is made of. */
interface Shapes {
  disc(x: number, y: number, r: number, c: RGB, a?: number): void;
  ring(x: number, y: number, r: number, w: number, c: RGB, a?: number): void;
  seg(x1: number, y1: number, x2: number, y2: number, w: number, c: RGB, a?: number): void;
  box(x: number, y: number, w: number, h: number, r: number, c: RGB, a?: number): void;
  poly(points: readonly Point[], c: RGB, a?: number): void;
  path(points: readonly Point[], w: number, c: RGB, a?: number): void;
  text(words: string, x: number, y: number, size: number, c: RGB): void;
}

export function createJetpackArt(ctx: CanvasRenderingContext2D) {
  let theme = readTheme(ctx);
  let palettes = HUES.map((hue) => paletteOf(hue, theme));
  const pen = createPen(ctx);
  const refresh = () => { theme = readTheme(ctx); palettes = HUES.map((hue) => paletteOf(hue, theme)); };

  const d: Shapes = {
    disc: (x, y, r, c, a) => { pen.disc(x, y, r); pen.fill(c, a); },
    ring: (x, y, r, w, c, a) => { pen.disc(x, y, r); pen.stroke(c, w, a); },
    seg: (x1, y1, x2, y2, w, c, a) => { ctx.lineCap = 'round'; pen.line([x1, y1], [x2, y2]); pen.stroke(c, w, a); },
    box: (x, y, w, h, r, c, a) => { pen.box(x, y, w, h, r); pen.fill(c, a); },
    poly: (points, c, a) => { pen.line(...points); ctx.closePath(); pen.fill(c, a); },
    path: (points, w, c, a) => { ctx.lineCap = ctx.lineJoin = 'round'; pen.blob(points, false); pen.stroke(c, w, a); },
    text: (words, x, y, size, c) => {
      ctx.font = `700 ${size}px ${theme.mono}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = css(c); ctx.fillText(words, x, y + size * 0.06);
    },
  };

  // ----------------------------------------------------------------- places

  /** Repeats a piece of scenery that slides past at its own speed. */
  function along(w: number, moved: number, every: number, reach: number, draw: (x: number, n: number) => void) {
    const first = Math.floor((moved - reach) / every);
    for (let n = first; n * every - moved < w + reach; n++) draw(n * every - moved, n);
  }
  type Scene = (w: number, d1: number, d2: number, p: Palette, a: number, clock: number) => void;
  const SCENES: readonly Scene[] = [
    // Membrane: two rows of lipids, and vesicles far behind.
    (w, d1, d2, p, a, clock) => {
      along(w, d1, 330, 150, (x, n) => { const r = 62 + speck(n) * 62; const y = 150 + speck(n + 9) * 260 + Math.sin(clock * 0.4 + n) * 6; d.disc(x, y, r, p.far, a * 0.75); d.disc(x, y, r - 17, p.sky, a); });
      along(w, d2, 27, 30, (x) => { for (const [y, way] of [[13, 1], [H - 13, -1]]) { d.seg(x - 5, y, x - 6, y + way * 38, 3.5, p.mid, a * 0.7); d.seg(x + 5, y, x + 6, y + way * 38, 3.5, p.mid, a * 0.7); d.disc(x, y, 11, p.near, a * 0.85); } });
    },
    // Microtubules: long tubes, and a motor protein carrying its load along one of them.
    (w, d1, d2, p, a, clock) => {
      along(w, d1, 420, 420, (x, n) => { const lean = 150 + speck(n) * 120; d.seg(x, H + 40, x + lean, -40, 36, p.far, a * 0.8); for (let i = 0; i < 17; i++) { const t = i / 16; const [cx, cy] = [x + lean * t, H + 40 - (H + 80) * t]; d.seg(cx - 14, cy - 5, cx + 14, cy + 3, 3, p.sky, a); } });
      along(w, d2, 780, 780, (x, n) => {
        const y = 120 + speck(n + 4) * 300; d.seg(x - 60, y, x + 640, y + 46, 20, p.mid, a * 0.65);
        const t = (clock * 0.02 + speck(n)) % 1; const [cx, cy] = [x + 560 * t, y + 40 * t]; const pace = Math.sin(clock * 3) * 7;
        d.seg(cx - 8 - pace, cy - 12, cx, cy - 34, 4, p.near, a); d.seg(cx + 8 + pace, cy - 12, cx, cy - 34, 4, p.near, a); d.seg(cx, cy - 34, cx + 4, cy - 52, 4, p.near, a); d.disc(cx + 6, cy - 78, 28, p.near, a * 0.8);
      });
    },
    // Mitochondrion: folds of the inner membrane from both sides.
    (w, d1, d2, p, a) => {
      along(w, d1, 190, 110, (x, n) => { const long = 150 + speck(n) * 170; const top = n % 2 === 0; d.box(x, top ? -40 : H + 40 - long, 74, long, 37, p.far, a * 0.85); d.box(x + 17, top ? -40 : H + 57 - long, 40, long - 17, 20, p.sky, a); });
      along(w, d2, 236, 80, (x, n) => { const long = 70 + speck(n + 7) * 70; const top = n % 2 !== 0; d.box(x, top ? -30 : H + 30 - long, 46, long, 23, p.mid, a * 0.62); });
    },
    // Golgi: stacks of curved sacs with small vesicles leaving them.
    (w, d1, d2, p, a, clock) => {
      along(w, d1, 560, 330, (x, n) => { const y = 170 + speck(n) * 190; for (let i = 0; i < 4; i++) { const reach = 170 - i * 22; d.path([[x - reach, y - 46 + i * 42], [x - reach * 0.4, y + i * 42 - 6], [x + reach * 0.4, y + i * 42 - 6], [x + reach, y - 46 + i * 42]], 24, p.far, a * 0.85); } });
      along(w, d2, 150, 40, (x, n) => { const y = 70 + speck(n + 3) * 420 + Math.sin(clock * 0.7 + n * 2) * 9; d.disc(x, y, 9 + speck(n) * 15, p.mid, a * 0.55); });
    },
    // Nuclear pore: rings of eight.
    (w, d1, d2, p, a, clock) => {
      along(w, d1, 380, 190, (x, n) => { const y = 160 + speck(n) * 240; const r = 74 + speck(n + 2) * 44; d.ring(x, y, r, 12, p.far, a * 0.75); for (let i = 0; i < 8; i++) { const turn = (i / 8) * Math.PI * 2 + clock * 0.05 + n; d.disc(x + Math.cos(turn) * r, y + Math.sin(turn) * r, r * 0.24, p.far, a); } d.disc(x, y, r * 0.3, p.far, a * 0.6); });
      along(w, d2, 210, 60, (x, n) => { const top = n % 2 === 0; const long = 60 + speck(n + 5) * 60; for (const i of [-1, 0, 1]) d.seg(x + i * 26, top ? -20 : H + 20, x + i * 9, top ? long : H - long, 5, p.mid, a * 0.6); d.disc(x, top ? long : H - long, 11, p.mid, a * 0.7); });
    },
    // Nucleus: DNA wound on beads.
    (w, d1, d2, p, a, clock) => {
      for (const [shift, base, r, moved, c] of [[0, 170, 21, d1, p.far], [1.9, 400, 15, d2, p.mid]] as const) {
        const at = (x: number) => base + Math.sin((x + moved) / 150 + shift) * 74 + Math.sin((x + moved) / 61) * 15 + Math.sin(clock * 0.35 + shift) * 5;
        const points: Point[] = []; for (let x = -40; x <= w + 40; x += 20) points.push([x, at(x)]);
        d.path(points, 4, c, a * 0.8);
        along(w, moved, r * 5.2, 30, (x) => { d.disc(x, at(x), r, c, a * 0.85); d.ring(x, at(x), r * 0.62, 3, p.sky, a); });
      }
    },
  ];

  /** Which place, and how far into the change from the last one. */
  function placeOf(state: GameState): { now: number; before: number; t: number } {
    if (state.flight !== 'endless') return { now: state.place, before: state.place, t: 1 };
    return { now: state.place, before: (state.place + HUES.length - 1) % HUES.length, t: state.d < PLACE ? 1 : smooth((state.d % PLACE) / 420) };
  }
  function drawPlace(frame: Frame): Palette {
    const { state, view: { w }, still, clock } = frame;
    const { now, before, t } = placeOf(state);
    const p = t < 1 ? blendPalettes(palettes[before], palettes[now], t) : palettes[now];
    const air = ctx.createLinearGradient(0, 0, 0, H); air.addColorStop(0, css(p.sky)); air.addColorStop(1, css(p.low)); ctx.fillStyle = air; ctx.fillRect(0, -EDGE, w, VIEW_H);
    const [d1, d2] = still ? [0, 0] : [state.d * 0.16, state.d * 0.4];
    for (const [place, a] of t < 1 ? [[before, 1 - t], [now, t]] : [[now, 1]]) if (a > 0.02) SCENES[place](w, d1, d2, p, a, still ? 1 : clock);
    // Floor and ceiling, with marks that pass at the flyer's own speed.
    for (const y of [-EDGE, H]) { ctx.fillStyle = css(mix(p.near, theme.bg, 0.15)); ctx.fillRect(0, y, w, EDGE); }
    along(w, state.d, 96, 40, (x) => { for (const y of [-EDGE / 2, H + EDGE / 2]) d.seg(x, y, x + 34, y, 4, mix(p.rail, p.near, 0.3), 0.7); });
    return p;
  }

  // ---------------------------------------------------------------- dangers

  function drawBar(bar: Bar, at: number, sx: (x: number) => number, clock: number, p: Palette) {
    const { x1, y1, x2, y2 } = barAt(bar, at);
    const [a, b, c, e] = [sx(x1), y1, sx(x2), y2];
    if (bar.look === 'gate') {
      // A door: a plate that comes out of the wall, with a lip at the opening.
      const color = mix(AMBER, theme.ink, theme.dark ? 0 : 0.12);
      d.seg(a, b, c, e, 16, color);
      for (let y = Math.max(-10, Math.min(b, e)); y < Math.min(H + 10, Math.max(b, e)); y += 34) d.seg(a - 5, y + 5, a + 5, y - 5, 3, theme.surface, 0.8);
      const lip = Math.abs(b - H / 2) < Math.abs(e - H / 2) ? b : e;
      d.box(a - 19, lip - 7, 38, 14, 7, color);
      return;
    }
    const color = bar.look === 'rotor' ? PLUM : CORAL;
    d.seg(a, b, c, e, 14, color);
    d.seg(lerp(a, c, 0.06), lerp(b, e, 0.06), lerp(a, c, 0.94), lerp(b, e, 0.94), 4, mix(color, WHITE, 0.62 + 0.18 * Math.sin(clock * 14)));
    for (const [x, y] of [[a, b], [c, e]]) { d.disc(x, y, 12, mix(color, theme.ink, 0.3)); d.disc(x, y, 5, mix(color, WHITE, 0.7)); }
    if (bar.look === 'rotor') { d.disc((a + c) / 2, (b + e) / 2, 15, mix(color, theme.ink, 0.35)); d.disc((a + c) / 2, (b + e) / 2, 6, p.sky); }
  }
  function drawBeam(beam: Beam, at: number, w: number, clock: number) {
    if (at < beam.warnAt || at > beam.offAt + 14) return;
    const on = isOn(beam, at);
    const ready = Math.max(0, Math.min(1, (at - beam.warnAt) / (beam.onAt - beam.warnAt)));
    if (on) {
      d.seg(-20, beam.y, w + 20, beam.y, 24, CORAL, 0.9);
      d.seg(-20, beam.y, w + 20, beam.y, 8, mix(CORAL, WHITE, 0.72 + 0.12 * Math.sin(clock * 30)));
    } else if (ready < 1) {
      // Longer and longer dashes: how soon it turns solid can be read off the line itself.
      const [every, long] = [40, 7 + 27 * ready];
      for (let x = 6; x < w; x += every) d.seg(x, beam.y, x + long, beam.y, 4, CORAL, 0.55 + 0.4 * ready);
    }
    for (const x of [6, w - 6]) { d.box(x - 13, beam.y - 17, 26, 34, 8, mix(CORAL, theme.ink, 0.3)); d.disc(x, beam.y, 6, on ? WHITE : mix(CORAL, WHITE, 0.4)); }
  }
  function drawMissile(missile: Missile, at: number, sx: (x: number) => number, w: number, clock: number) {
    if (at < missile.warnAt) return;
    const color = mix(CORAL, PLUM, 0.35);
    const y = missile.y;
    if (at < missile.goAt) {
      const locked = at >= missile.lockAt;
      const x = w - 34;
      if (locked) { d.disc(x, y, 23, color); if (Math.floor(clock * 9) % 2 === 0) d.ring(x, y, 31, 4, color); } else d.ring(x, y, 21, 4, color, 0.85);
      const mark = locked ? WHITE : color;
      d.seg(x, y - 10, x, y + 2, 5, mark); d.disc(x, y + 10, 3.2, mark);
      for (let i = 0; i < 6; i++) d.seg(x - 46 - i * 34, y, x - 58 - i * 34, y, 3, color, (locked ? 0.75 : 0.4) * (1 - i / 7));
      return;
    }
    const x = sx(missileX(missile, at));
    if (x < -70) return;
    if (x > w - 20) d.disc(w - 34, y, 23, color, 0.9);
    const lick = 8 + 6 * Math.sin(clock * 40);
    d.poly([[x + 24, y - 8], [x + 46 + lick, y], [x + 24, y + 8]], AMBER, 0.95);
    d.poly([[x + 12, y - 9], [x + 30, y - 19], [x + 26, y], [x + 30, y + 19], [x + 12, y + 9]], mix(color, theme.ink, 0.35));
    d.seg(x - 6, y, x + 20, y, 20, color);
    d.poly([[x - 26, y], [x - 10, y - 10], [x - 10, y + 10]], mix(color, WHITE, 0.35));
  }

  // ------------------------------------------------------------- everything

  function drawBases(frame: Frame, sx: (x: number) => number, w: number) {
    const { state, still, clock, unit } = frame;
    const size = Math.max(16, Math.min(21, 11.5 * unit));
    for (const base of state.bases) {
      const x = sx(base.x);
      if (base.gone || x < -30 || x > w + 30) continue;
      const y = base.y + (still ? 0 : Math.sin(clock * 3 + base.x * 0.02) * 2.5);
      if (base.gold) {
        // Worth going out of the way for: a diamond, never told apart by its colour alone.
        const r = 21;
        d.poly([[x, y - r - 5], [x + r + 5, y], [x, y + r + 5], [x - r - 5, y]], GOLD, 0.35);
        d.poly([[x, y - r], [x + r, y], [x, y + r], [x - r, y]], GOLD);
        d.text(base.letter, x, y, size, [60, 38, 4]);
      } else { d.disc(x, y, 14.5, LETTER[base.letter]); d.text(base.letter, x, y, size, WHITE); }
    }
    for (const power of state.powers) {
      const x = sx(power.x);
      if (x < -40 || x > w + 40) continue;
      const y = power.y + (still ? 0 : Math.sin(clock * 2.4) * 4);
      const color = power.kind === 'shield' ? SHIELD : PLUM;
      d.disc(x, y, 25, theme.surface); d.ring(x, y, 25, 4, color);
      if (power.kind === 'shield') d.poly([[x, y - 13], [x + 12, y - 8], [x + 10, y + 5], [x, y + 14], [x - 10, y + 5], [x - 12, y - 8]], color);
      else {
        // A horseshoe magnet, open end down: the other way up it reads as a face.
        const arch: Point[] = Array.from({ length: 9 }, (_, i) => [x - Math.cos((i / 8) * Math.PI) * 9, y - 2 - Math.sin((i / 8) * Math.PI) * 9]);
        d.path([[x - 9, y + 7], ...arch, [x + 9, y + 7]], 7, color);
        for (const side of [-1, 1]) d.box(x + side * 9 - 4, y + 6, 8, 7, 0, theme.ink);
      }
    }
  }
  function drawFlows(state: GameState, sx: (x: number) => number, w: number, clock: number, still: boolean, p: Palette) {
    for (const flow of state.flows) {
      const [a, b] = [Math.max(0, sx(flow.x)), Math.min(w, sx(flow.end))];
      if (b <= a) continue;
      ctx.fillStyle = css(p.rail, 0.1); ctx.fillRect(a, 0, b - a, H);
      const way = Math.sign(flow.push / PUSH);
      const drift = still ? 0 : (clock * 90 * way) % 70;
      for (let x = Math.ceil((state.d - flyerX(w) + a) / 62) * 62; x < state.d - flyerX(w) + b; x += 62) for (let y = -70; y < H + 70; y += 70) {
        const [cx, cy] = [x - state.d + flyerX(w), y + drift + ((x / 62) % 2 ? 35 : 0)];
        if (cy < 12 || cy > H - 12 || cx < a + 8 || cx > b - 8) continue;
        d.seg(cx - 9, cy - 5 * way, cx, cy + 5 * way, 4, p.rail, 0.5); d.seg(cx, cy + 5 * way, cx + 9, cy - 5 * way, 4, p.rail, 0.5);
      }
    }
  }
  function drawFlyer(frame: Frame, x: number) {
    const { state, clock, still, fallen } = frame;
    if (state.safe > 0 && !fallen && Math.floor(state.safe * 9) % 2 === 1) return;
    const y = Math.min(H - R + 4, state.y + (still ? 0 : fallen * fallen * 620));
    const lean = Math.max(-0.32, Math.min(0.38, state.vy / 1500)) + (still ? 0 : fallen * 5);
    const suit = theme.accent;
    const dark = mix(suit, theme.ink, theme.dark ? 0.15 : 0.62);
    const turn = (dx: number, dy: number): Point => [x + dx * Math.cos(lean) - dy * Math.sin(lean), y + dx * Math.sin(lean) + dy * Math.cos(lean)];
    const part = (dx: number, dy: number, ex: number, ey: number, w: number, c: RGB) => d.seg(...turn(dx, dy), ...turn(ex, ey), w, c);
    if (state.hold && !fallen) {
      const lick = still ? 12 : 12 + 6 * Math.sin(clock * 37);
      d.poly([turn(-20, 10), turn(-8, 10), turn(-14, 24 + lick)], AMBER); d.poly([turn(-17, 10), turn(-11, 10), turn(-14, 18 + lick * 0.6)], mix(AMBER, WHITE, 0.6));
    }
    part(-14, -9, -14, 6, 13, mix(AMBER, theme.ink, 0.2)); // the tank
    part(-3, 10, -8, 19, 7, dark); part(4, 10, 1, 20, 7, dark); // legs
    part(-1, -2, 1, 8, 19, suit); // body
    part(3, 1, 13, 4, 6, dark); // arm
    d.disc(...turn(4, -13), 13, mix(theme.surface, suit, theme.dark ? 0.75 : 0.12)); d.ring(...turn(4, -13), 13, 2.6, dark);
    part(7, -14, 13, -13, 9, dark); d.disc(...turn(12, -16), 2.1, WHITE); // visor
    if (state.shield) d.ring(x, y - 1, 32, 4, SHIELD, 0.85);
    if (state.magnet > 0) for (let i = 0; i < 3; i++) { const at = clock * 3 + (i / 3) * Math.PI * 2; d.disc(x + Math.cos(at) * 41, y + Math.sin(at) * 41, 5, PLUM, state.magnet < 1.5 && Math.floor(state.magnet * 6) % 2 ? 0.3 : 0.9); }
  }
  function drawExit(state: GameState, sx: (x: number) => number, w: number) {
    const x = sx(state.finish);
    if (x > w + 60) return;
    for (let i = 0; i * 28 < H; i++) for (const j of [0, 1]) if ((i + j) % 2 === 0) d.box(x + j * 14, i * 28, 14, 28, 0, theme.accent, 0.85);
    pen.label('Exit', x + 14, 34, w, 20, theme);
  }
  function drawProgress(state: GameState, w: number) {
    if (state.flight === 'endless') return;
    const total = state.finish === Infinity ? (state.d + 1700) * Math.max(1.02, FLIGHTS[state.flight - 1].stretches / Math.max(1, state.stretches)) : state.finish;
    const part = Math.min(1, state.d / total);
    pen.box(0, H + EDGE - 5, w, 5, 0); pen.fill(theme.bg, 0.55); pen.box(0, H + EDGE - 5, w * part, 5, 0); pen.fill(theme.accent);
  }

  function draw(frame: Frame) {
    const { state, view: { w, h }, clock, still, unit } = frame;
    ctx.save();
    ctx.clearRect(0, 0, w, h);
    ctx.translate(0, EDGE);
    const p = drawPlace(frame);
    const fx = flyerX(w);
    const at = state.d;
    const sx = (x: number) => x - at + fx;
    drawFlows(state, sx, w, clock, still, p);
    if (state.practice) for (let i = 1; i < state.way.length; i++) { const [[xa, ya], [xb, yb]] = [state.way[i - 1], state.way[i]]; const far = xb - xa; for (let x = Math.ceil(xa / 26) * 26; x < xb; x += 26) if (sx(x) > -10 && sx(x) < w + 10) d.disc(sx(x), lerp(ya, yb, (x - xa) / (far || 1)), 3.4, theme.accent, 0.75); }
    drawExit(state, sx, w);
    drawBases(frame, sx, w);
    for (const h0 of state.hazards) if (h0.kind === 'beam') drawBeam(h0, at, w, still ? 0 : clock);
    for (const h0 of state.hazards) if (h0.kind === 'bar' && sx(h0.x + h0.half) > -30 && sx(h0.x - h0.half) < w + 30) drawBar(h0, at, sx, still ? 0 : clock, p);
    for (const spark of frame.sparks) d.disc(spark.x, spark.y, spark.size * Math.max(0.2, spark.life / spark.max), spark.color, Math.min(1, (spark.life / spark.max) * 1.4));
    drawFlyer(frame, fx);
    // The next one to come goes on top, so its locked marker is never hidden by one that still follows.
    const missiles = state.hazards.filter((one): one is Missile => one.kind === 'missile').sort((a, b) => b.goAt - a.goAt);
    for (const missile of missiles) drawMissile(missile, at, sx, w, still ? 0 : clock);
    drawProgress(state, w);
    for (const note of frame.notes) { ctx.globalAlpha = Math.min(1, note.life * 3); pen.label(note.text, note.x, note.y - (still ? 0 : (note.max - note.life) * 22), w, Math.max(17, 13 * unit), theme); ctx.globalAlpha = 1; }
    ctx.restore();
  }
  return { draw, refresh, colors: { base: (letter: string) => LETTER[letter], gold: GOLD, danger: CORAL, shield: SHIELD, flame: AMBER } };
}
/** How long a screen of `w` units lasts at this speed, for the notes. */
export const secondsAhead = (state: GameState, w: number): number => (w - flyerX(w)) / speedAt(state.flight, state.d);
