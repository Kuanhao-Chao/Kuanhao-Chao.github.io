/**
 * Everything Dino Run draws. It reads the engine's state and never changes it.
 *
 * Coordinates: x is in track units from the left edge of the view, y is measured from the ground with
 * up negative. Colours are mixed from the site's own tokens, so all six themes follow.
 */
import { ARCH_CLEARANCE, PLACES, PLACE_LENGTH, placeAt, type DinoState, type Obstacle, type PlaceId } from '../lib/dino';

/** Three directions to choose from by eye; one of them stays. */
export type Look = 'paper' | 'notebook' | 'poster';

export interface View {
  /** Track units across and down, and how far down the ground is. */
  width: number;
  height: number;
  ground: number;
}

export interface Spark { x: number; y: number; vx: number; vy: number; color: string; size: number; life: number; max: number }
export interface Note { x: number; y: number; text: string; life: number; max: number }

export interface Frame {
  state: DinoState;
  view: View;
  still: boolean;
  /** 0 standing, 1 down. Eased by the controller. */
  crouch: number;
  /** Seconds since the last landing, and since the run ended. */
  sinceLanding: number;
  sinceEnd: number;
  sinceRepair: number;
  /** Obstacles to name, because this player has not met them before. */
  teach: ReadonlySet<Obstacle['kind']>;
  sparks: readonly Spark[];
  notes: readonly Note[];
  clock: number;
}

type RGB = readonly [number, number, number];
const HUES: Record<PlaceId, RGB> = {
  promoter: [58, 148, 102],
  exon: [214, 148, 52],
  intron: [48, 134, 160],
  'splice-site': [122, 104, 184],
  'poly-a': [204, 104, 88],
};
export const BASE_COLORS: Record<string, string> = { A: '#1f9d6b', C: '#2f86c9', G: '#d8892b', T: '#9a5fc4' };
export const TEACH: Record<Obstacle['kind'], string> = {
  'variant-block': '↑ Jump',
  'repeat-stack': '↑ Hold to jump higher',
  'splice-arch': '↓ Duck',
  'track-gap': '↑ Leap',
};

const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const css = (c: RGB, alpha = 1): string => `rgba(${c.map(Math.round).join(',')},${alpha})`;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k); };
/** A repeatable random number for a piece of scenery. */
const speck = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

interface Theme { bg: RGB; surface: RGB; ink: RGB; muted: RGB; accent: RGB; dark: boolean; font: string; mono: string }

function readTheme(probe: CanvasRenderingContext2D): Theme {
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

/** The colours of one place in one look. */
interface Palette { sky: RGB; low: RGB; far: RGB; mid: RGB; near: RGB; earth: RGB; rail: RGB; sun: RGB; text: RGB; line: RGB }

function paletteFor(place: PlaceId, theme: Theme, look: Look): Palette {
  const hue = HUES[place];
  const { bg, ink, dark } = theme;
  if (look === 'poster') {
    const deep = mix(hue, [14, 24, 32], dark ? 0.72 : 0.42);
    const glow = mix(hue, [255, 240, 214], 0.28);
    return {
      sky: mix(hue, dark ? [14, 24, 32] : [255, 246, 228], dark ? 0.55 : 0.3), low: mix(glow, [255, 244, 224], dark ? 0 : 0.45),
      far: mix(hue, deep, 0.28), mid: mix(hue, deep, 0.62), near: deep, earth: mix(deep, [8, 14, 20], 0.35),
      rail: [250, 240, 220], sun: [255, 236, 196], text: [255, 247, 232], line: deep,
    };
  }
  const k = dark ? 0.85 : 1;
  if (look === 'notebook') {
    return { sky: bg, low: bg, far: bg, mid: bg, near: bg, earth: bg, rail: mix(ink, bg, 0.15), sun: mix(bg, hue, 0.24), text: ink, line: mix(bg, hue, dark ? 0.62 : 0.72) };
  }
  return {
    sky: mix(bg, hue, 0.13 * k), low: mix(bg, hue, 0.04), far: mix(bg, hue, 0.2 * k), mid: mix(bg, hue, 0.34 * k), near: mix(bg, hue, 0.52 * k),
    earth: mix(bg, hue, 0.2 * k), rail: mix(hue, ink, dark ? 0.1 : 0.35), sun: mix(bg, [240, 178, 92], dark ? 0.6 : 0.62), text: ink, line: mix(bg, hue, 0.7),
  };
}
const blend = (a: Palette, b: Palette, t: number): Palette =>
  Object.fromEntries((Object.keys(a) as (keyof Palette)[]).map((key) => [key, mix(a[key], b[key], t)])) as unknown as Palette;

type Point = readonly [number, number];

export function createDinoArt(ctx: CanvasRenderingContext2D, look: Look) {
  let theme = readTheme(ctx);
  let palettes = PLACES.map((place) => paletteFor(place.id, theme, look));
  const outline = look === 'notebook';
  /** A phone draws the same units smaller, so its words are set larger. */
  let zoom = 1;

  function refresh() {
    theme = readTheme(ctx);
    palettes = PLACES.map((place) => paletteFor(place.id, theme, look));
  }

  /** The palette under the runner, crossing over at each boundary. */
  function paletteAt(distance: number): Palette {
    const { index, from } = placeAt(distance);
    const into = distance - from;
    const now = palettes[index];
    if (into > 700 || distance < PLACE_LENGTH) return now;
    return blend(palettes[(index + PLACES.length - 1) % PLACES.length], now, smooth(into / 700));
  }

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
  const fill = (c: RGB, alpha = 1) => { ctx.fillStyle = css(c, alpha); ctx.fill(); };
  const stroke = (c: RGB, width: number, alpha = 1) => { ctx.strokeStyle = css(c, alpha); ctx.lineWidth = width; ctx.stroke(); };
  /** A scenery shape: filled in two looks, drawn as a line in the third. */
  const shape = (c: RGB, p: Palette) => { if (outline) { fill(p.sky); stroke(p.line, 1.6, 0.6); } else fill(c); };

  // ---------------------------------------------------------------- scenery

  /** One landmark per place, standing on the horizon line at x with the given scale. */
  function landmark(id: PlaceId, x: number, base: number, s: number, seed: number, c: RGB, p: Palette) {
    ctx.save();
    ctx.translate(x, base);
    ctx.scale(s, s);
    if (id === 'promoter') {
      // Young sprouts: the place where a gene gets going.
      const h = 62 + speck(seed) * 34;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(6, -h * 0.5, 0, -h); stroke(outline ? p.line : c, 5, outline ? 0.6 : 1);
      for (const [side, up] of [[-1, 0.62], [1, 0.8], [-1, 1]] as const) {
        ctx.beginPath(); ctx.moveTo(1, -h * up);
        ctx.quadraticCurveTo(side * 26, -h * up - 24, side * 40, -h * up - 4);
        ctx.quadraticCurveTo(side * 20, -h * up + 8, 1, -h * up); shape(c, p);
      }
    } else if (id === 'exon') {
      // Blocks in threes, like codons.
      for (let i = 0; i < 3; i++) {
        const h = 44 + speck(seed + i) * 78;
        box(-51 + i * 35, -h, 32, h + 4, 5); shape(c, p);
        if (!outline) { box(-45 + i * 35, -h + 9, 20, 5, 2.5); fill(p.low, 0.55); }
      }
    } else if (id === 'intron') {
      // A loop of sequence held out of the way.
      const h = 92 + speck(seed) * 46;
      ctx.beginPath(); ctx.moveTo(-22, 4); ctx.bezierCurveTo(-14, -h * 0.45, -74, -h, 0, -h); ctx.bezierCurveTo(74, -h, 14, -h * 0.45, 22, 4);
      stroke(outline ? p.line : c, outline ? 2 : 13, outline ? 0.6 : 1);
    } else if (id === 'splice-site') {
      // Two piers of a bridge with its middle taken out.
      const h = 74 + speck(seed) * 34;
      for (const side of [-1, 1]) {
        box(side * 46 - 11, -h, 22, h + 4, 4); shape(c, p);
        ctx.beginPath(); ctx.moveTo(side * 46, -h + 8); ctx.lineTo(side * 16, -h + 8); stroke(outline ? p.line : c, outline ? 2 : 9, outline ? 0.6 : 1);
      }
    } else {
      // Trees in the shape of the letter this place is made of.
      const h = 70 + speck(seed) * 40;
      ctx.beginPath(); ctx.moveTo(-30, 4); ctx.lineTo(0, -h); ctx.lineTo(30, 4); ctx.moveTo(-18, -h * 0.34); ctx.lineTo(18, -h * 0.34);
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      stroke(outline ? p.line : c, outline ? 2 : 11, outline ? 0.6 : 1);
    }
    ctx.restore();
  }

  function drawLandmarks(frame: Frame, p: Palette, rate: number, every: number, base: number, size: number, color: RGB, salt: number) {
    const { state, view, still } = frame;
    const scroll = still ? 0 : state.distance * rate;
    const first = Math.floor((scroll - 160) / every);
    for (let i = first; i * every < scroll + view.width + 160; i++) {
      if (speck(i * 3 + salt) < 0.24) continue;
      const at = i * every + speck(i + salt) * every * 0.5;
      const x = at - scroll;
      // The place that will be underfoot when this passes the middle of the view.
      const place = still ? placeAt(state.distance).place : placeAt(Math.max(0, (at - view.width / 2) / rate)).place;
      landmark(place.id, x, base, size * (0.8 + speck(i * 7 + salt) * 0.45), i + salt, color, p);
    }
  }

  function hill(frame: Frame, p: Palette, rate: number, base: number, height: number, wave: number, color: RGB) {
    const { state, view, still } = frame;
    const scroll = still ? 0 : state.distance * rate;
    ctx.beginPath(); ctx.moveTo(-10, 6);
    for (let x = -10; x <= view.width + 30; x += 20) {
      const u = (x + scroll) / wave;
      ctx.lineTo(x, base - height * (0.5 + 0.32 * Math.sin(u) + 0.18 * Math.sin(u * 2.3 + 1.7)));
    }
    ctx.lineTo(view.width + 30, 6); ctx.closePath();
    if (outline) { fill(p.sky); stroke(p.line, 1.5, 0.45); } else fill(color);
  }

  function drawSky(frame: Frame, p: Palette) {
    const { view, state } = frame;
    const top = -view.ground;
    if (look === 'notebook') { ctx.fillStyle = css(p.sky); ctx.fillRect(0, top, view.width, view.height); }
    else {
      const sky = ctx.createLinearGradient(0, top, 0, 0);
      sky.addColorStop(0, css(p.sky)); sky.addColorStop(1, css(p.low));
      ctx.fillStyle = sky; ctx.fillRect(0, top, view.width, view.height);
    }
    // The sun crosses the sky once per gene.
    const day = (state.distance % (PLACE_LENGTH * PLACES.length)) / (PLACE_LENGTH * PLACES.length);
    const x = view.width * (0.86 - day * 0.36);
    const y = top + lerp(0.36, 0.62, Math.abs(day - 0.35) * 1.5) * view.ground;
    ctx.beginPath(); ctx.arc(x, y, look === 'poster' ? 74 : 34, 0, Math.PI * 2);
    if (outline) stroke(p.line, 1.6, 0.6); else fill(p.sun, look === 'poster' ? 0.95 : 0.9);
  }

  // ------------------------------------------------------------------ track

  function drawTrack(frame: Frame, p: Palette) {
    const { state, view, still } = frame;
    const depth = view.height - view.ground;
    const gaps = state.obstacles.filter((o) => o.kind === 'track-gap' && !o.mended).map((o) => [o.x - state.distance, o.x + o.width - state.distance] as const);
    const spans: [number, number][] = [];
    let from = -20;
    for (const [a, b] of [...gaps].sort((g, h) => g[0] - h[0])) { if (a > from) spans.push([from, a]); from = Math.max(from, b); }
    spans.push([from, view.width + 20]);
    ctx.fillStyle = css(look === 'poster' ? mix(p.earth, [0, 0, 0], 0.35) : outline ? p.sky : mix(p.earth, theme.bg, 0.55));
    ctx.fillRect(0, 0, view.width, depth);
    for (const [a, b] of spans) {
      if (b < -10 || a > view.width + 10) continue;
      ctx.save();
      // The track is a slab of double helix, and its cut ends are square.
      box(a, 0, b - a, depth + 20, a > -20 ? 7 : 0);
      if (!outline) fill(p.earth);
      ctx.clip();
      const pitch = 150;
      const roll = state.distance;
      for (const phase of [0, Math.PI]) {
        ctx.beginPath();
        for (let x = Math.max(-10, a); x <= Math.min(view.width + 10, b) + 6; x += 6) {
          const y = 26 + Math.sin(((x + roll) / pitch) * Math.PI * 2 + phase) * 11;
          if (x === Math.max(-10, a)) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        stroke(outline ? p.line : p.rail, 2.4, outline ? 0.55 : 0.4);
      }
      const every = pitch / 6;
      for (let i = Math.floor((Math.max(0, a) + roll) / every); i * every - roll < Math.min(view.width, b); i++) {
        const x = i * every - roll;
        const reach = Math.sin((i / 6) * Math.PI * 2) * 11;
        if (Math.abs(reach) < 3) continue;
        ctx.beginPath(); ctx.moveTo(x, 26 - reach); ctx.lineTo(x, 26 + reach); stroke(outline ? p.line : p.rail, 1.6, outline ? 0.4 : 0.28);
      }
      ctx.restore();
      ctx.beginPath(); ctx.moveTo(a + (a > -20 ? 3 : 0), 1); ctx.lineTo(b - (b < view.width + 20 ? 3 : 0), 1); ctx.lineCap = 'round'; stroke(p.rail, 4);
    }
    for (const [a, b] of gaps) for (const x of [a, b]) {
      if (x < -20 || x > view.width + 20) continue;
      box(x === a ? x - 9 : x, -3, 9, 22, 3); fill([216, 88, 63]);
    }
    if (still) return;
  }

  /** The gene drawn as a gene model, with the runner's position on it. */
  function drawMap(frame: Frame, p: Palette) {
    const { state, view } = frame;
    const wide = view.width > 700;
    const width = wide ? 330 : 250;
    const x0 = (view.width - width) / 2;
    const y = (view.height - view.ground) * (wide ? 0.74 : 0.62);
    const { index, from } = placeAt(state.distance);
    const step = width / PLACES.length;
    const color = look === 'poster' ? p.text : theme.ink;
    ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x0 + width, y); stroke(color, 2, 0.35);
    PLACES.forEach((place, i) => {
      const cx = x0 + step * (i + 0.5);
      const alpha = i <= index ? 0.95 : 0.35;
      if (place.id === 'promoter') {
        ctx.beginPath(); ctx.moveTo(cx - 6, y); ctx.lineTo(cx - 6, y - 12); ctx.lineTo(cx + 8, y - 12); ctx.moveTo(cx + 4, y - 16); ctx.lineTo(cx + 9, y - 12); ctx.lineTo(cx + 4, y - 8); stroke(color, 2, alpha);
      } else if (place.id === 'exon') { box(cx - 22, y - 7, 44, 14, 3); fill(color, alpha); }
      else if (place.id === 'intron') { ctx.beginPath(); ctx.moveTo(cx - 24, y); ctx.lineTo(cx, y - 11); ctx.lineTo(cx + 24, y); stroke(color, 2, alpha); }
      else if (place.id === 'splice-site') { ctx.beginPath(); ctx.moveTo(cx - 5, y - 8); ctx.lineTo(cx - 5, y + 8); ctx.moveTo(cx + 5, y - 8); ctx.lineTo(cx + 5, y + 8); stroke(color, 2.4, alpha); }
      else { ctx.fillStyle = css(color, alpha); ctx.font = `700 12px ${theme.mono}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('AAAA', cx, y - 13); }
    });
    const at = x0 + step * (index + (state.distance - from) / PLACE_LENGTH);
    ctx.beginPath(); ctx.arc(at, y, 5.5, 0, Math.PI * 2); fill(look === 'poster' ? [255, 206, 92] : theme.accent); stroke(look === 'poster' ? p.earth : theme.bg, 2);
  }

  // -------------------------------------------------------------- obstacles

  const CORAL: RGB = [216, 88, 63];
  const AMBER: RGB = [226, 156, 46];
  const PLUM: RGB = [168, 58, 118];

  function drawObstacle(frame: Frame, obstacle: Obstacle, p: Palette) {
    const { view, state } = frame;
    const x = obstacle.x - state.distance;
    const { width: w, height: h, kind } = obstacle;
    if (x > view.width + 60 || x + w < -60) return;
    ctx.save();
    if (obstacle.mended) ctx.globalAlpha = 0.25;
    const face = kind === 'variant-block' ? CORAL : kind === 'repeat-stack' ? AMBER : PLUM;
    const lit = theme.dark && look !== 'poster' ? mix(face, [255, 255, 255], 0.12) : face;
    const edge = mix(lit, [20, 20, 30], 0.35);
    if (kind === 'variant-block') {
      box(x, -h, w, h, 6); fill(lit); if (outline) stroke(edge, 2);
      ctx.beginPath(); ctx.moveTo(x + 5, -h + 6); ctx.lineTo(x + w - 5, -h + 6); ctx.lineCap = 'round'; stroke([255, 255, 255], 3, 0.55);
      ctx.fillStyle = '#fff'; ctx.font = `700 17px ${theme.mono}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('ACGT'[obstacle.id % 4], x + w / 2, -h / 2 + 3);
    } else if (kind === 'repeat-stack') {
      // The same unit over and over.
      const rows = 4; const each = h / rows;
      for (let i = 0; i < rows; i++) {
        const shift = i % 2 ? 3 : -1;
        box(x + 1 + shift, -(i + 1) * each + 1, w - 4, each - 2, 5); fill(i % 2 ? mix(lit, [255, 255, 255], 0.16) : lit); if (outline) stroke(edge, 1.6);
        for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.arc(x + shift + (w / 4) * (k + 1), -(i + 0.5) * each, 2.4, 0, Math.PI * 2); fill(edge, 0.7); }
      }
    } else if (kind === 'splice-arch') {
      // A loop let down from above the picture: nothing to jump over, only room underneath.
      const top = -view.ground - 40; const bottom = -ARCH_CLEARANCE; const r = w / 2; const band = 13;
      ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom - r); ctx.arc(x + r, bottom - r, r, Math.PI, 0, true); ctx.lineTo(x + w, top); ctx.closePath(); fill(lit, outline ? 0.1 : 0.22);
      ctx.beginPath(); ctx.moveTo(x + band / 2, top); ctx.lineTo(x + band / 2, bottom - r); ctx.arc(x + r, bottom - r, r - band / 2, Math.PI, 0, true); ctx.lineTo(x + w - band / 2, top); stroke(lit, band);
      const drift = frame.still ? 0 : (frame.clock * 26) % 26;
      for (let y = bottom - r - 8 + drift - 26; y > top; y -= 26) for (const bx of [x + 2.5, x + w - band + 2.5]) { box(bx, y, band - 5, 4, 2); fill([255, 255, 255], 0.5); }
    }
    ctx.restore();
    if (frame.teach.has(kind) && state.status !== 'over' && x < view.width - 20 && x > state.runner.x - 60 && !obstacle.mended) {
      const y = kind === 'splice-arch' ? -ARCH_CLEARANCE + 26 : -Math.max(h, 10) - 24;
      label(TEACH[kind], x + w / 2, y, p, view);
    }
  }

  function label(text: string, x: number, y: number, p: Palette, view: View) {
    ctx.font = `700 ${15 * zoom}px ${theme.font}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + 20 * zoom;
    const at = Math.min(view.width - w / 2 - 8, Math.max(w / 2 + 8, x));
    box(at - w / 2, y - 14 * zoom, w, 28 * zoom, 14 * zoom);
    fill(look === 'poster' ? p.earth : theme.surface); stroke(look === 'poster' ? p.rail : theme.ink, 1.5, 0.35);
    ctx.fillStyle = css(look === 'poster' ? p.text : theme.ink); ctx.fillText(text, at, y + 1);
  }

  function drawBases(frame: Frame) {
    const { state, still, clock, view } = frame;
    for (const base of state.bases) {
      const x = base.x - state.distance;
      if (x < -20 || x > view.width + 20) continue;
      const y = base.y - state.groundY + (still ? 0 : Math.sin(clock * 4 + base.id) * 2.5);
      const r = 12 * Math.sqrt(zoom);
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = BASE_COLORS[base.letter]; ctx.fill();
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); stroke([255, 255, 255], 2, 0.75);
      ctx.fillStyle = '#fff'; ctx.font = `700 ${r * 1.2}px ${theme.mono}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(base.letter, x, y + 1);
    }
  }

  // ----------------------------------------------------------------- runner

  /** Hip to ankle through a knee that bends forward. */
  function knee(hip: Point, ankle: Point, thigh: number, shin: number): Point {
    const dx = ankle[0] - hip[0]; const dy = ankle[1] - hip[1];
    const d = Math.min(thigh + shin - 0.1, Math.max(4, Math.hypot(dx, dy)));
    const a = Math.acos(Math.min(1, Math.max(-1, (thigh * thigh + d * d - shin * shin) / (2 * thigh * d))));
    const t = Math.atan2(dy, dx) - a;
    return [hip[0] + Math.cos(t) * thigh, hip[1] + Math.sin(t) * thigh];
  }

  /** One turn of a leg covers this much track, so a planted foot does not slide. */
  const STRIDE = 112;
  const PLANTED = 0.34;

  function drawLeg(frame: Frame, hip: Point, turn: number, lift: number, color: RGB, width: number) {
    const bone = 15 - frame.crouch * 5;
    const { state } = frame;
    const airborne = !state.runner.grounded;
    let toe: Point; let pitch: number;
    if (airborne) {
      const front = turn > 0.5;
      const rise = Math.min(1, Math.max(-1, state.runner.vy / 700));
      toe = [hip[0] + (front ? 15 : -12) + rise * 3, hip[1] + (front ? 17 : 22) + rise * 3];
      pitch = front ? 0.35 : 0.95;
    } else {
      const u = ((turn % 1) + 1) % 1;
      const reach = (STRIDE * PLANTED) / 2;
      if (u < PLANTED) { toe = [hip[0] + 4 + reach - (u / PLANTED) * reach * 2, -2]; pitch = smooth((u / PLANTED - 0.55) / 0.45) * 0.75; }
      else {
        const v = (u - PLANTED) / (1 - PLANTED);
        toe = [hip[0] + 4 - reach + smooth(v) * reach * 2, -2 - Math.sin(v * Math.PI) * 15 * lift];
        pitch = lerp(1.05, -0.12, smooth(v));
      }
    }
    const ankle: Point = [toe[0] - Math.cos(1.05 - pitch * 0.9) * 11, toe[1] - Math.sin(1.05 - pitch * 0.9) * 11];
    const bend = knee(hip, ankle, bone, bone);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(hip[0], hip[1]); ctx.lineTo(bend[0], bend[1]); stroke(color, width + 3.5);
    ctx.beginPath(); ctx.moveTo(bend[0], bend[1]); ctx.lineTo(ankle[0], ankle[1]); ctx.lineTo(toe[0], toe[1]); stroke(color, width);
    ctx.beginPath(); ctx.moveTo(toe[0], toe[1]); ctx.lineTo(toe[0] + 9 * Math.cos(pitch), toe[1] + 9 * Math.sin(pitch) * 0.8); stroke(color, width);
  }

  // Tail tip, back, neck, crown, snout, jaw, throat, chest, belly, rump: standing, then down.
  const UP: readonly Point[] = [[-40, -47], [-16, -45], [6, -47], [22, -50], [31, -58], [36, -71], [46, -76], [57, -72], [66, -64], [64, -59], [52, -57], [46, -50], [44, -38], [34, -25], [19, -22], [4, -29], [-16, -40]];
  const DOWN: readonly Point[] = [[-42, -31], [-18, -31], [4, -34], [20, -37], [34, -37], [44, -42], [54, -44], [64, -40], [73, -33], [71, -28], [59, -26], [49, -23], [42, -18], [32, -12], [18, -11], [3, -17], [-18, -26]];

  function feather(x: number, y: number, angle: number, length: number, width: number, color: RGB) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(length * 0.5, -width, length, 0); ctx.quadraticCurveTo(length * 0.5, width, 0, 0); fill(color);
    ctx.restore();
  }

  function drawRunner(frame: Frame, p: Palette) {
    const { state, still, crouch, clock } = frame;
    const { runner } = state;
    const over = state.status === 'over';
    const airborne = !runner.grounded;
    const coat = look === 'poster' ? ([250, 240, 220] as RGB) : theme.dark ? mix(theme.accent, [255, 255, 255], 0.04) : mix(theme.accent, [70, 170, 110], 0.22);
    const shade = look === 'poster' ? mix(coat, p.near, 0.32) : mix(coat, theme.dark ? [10, 30, 24] : theme.ink, 0.3);
    const belly = look === 'poster' ? mix(coat, [255, 206, 92], 0.4) : mix(coat, [250, 236, 206], theme.dark ? 0.45 : 0.62);
    const plume = look === 'poster' ? ([255, 176, 74] as RGB) : AMBER;
    const turn = state.distance / STRIDE;
    const running = state.status === 'playing' && !airborne && !still;
    const bob = running ? Math.sin(turn * Math.PI * 4) * 1.6 * (1 - crouch * 0.6) : 0;
    const settle = still ? 0 : Math.max(0, 1 - frame.sinceLanding / 0.16);
    const idle = state.status === 'ready' && !still ? Math.sin(clock * 2.4) * 1.2 : 0;

    ctx.save();
    ctx.translate(runner.x, runner.y - state.groundY);
    // A run that ended in a gap goes down it; any other ends with a tumble.
    if (over && !still) {
      const t = Math.min(1, frame.sinceEnd / 0.45);
      if (state.endedBy === 'track-gap') { ctx.translate(t * 14, t * t * 150); ctx.rotate(t * 0.7); }
      else { ctx.translate(-t * 12, -Math.sin(t * Math.PI) * 16); ctx.translate(20, -30); ctx.rotate(-t * 0.35); ctx.translate(-20, 30); }
    } else if (over && state.endedBy === 'track-gap') ctx.translate(8, 60);
    // Its shadow says how high it is.
    if (!over) {
      const high = Math.min(1, (state.groundY - runner.y) / 130);
      ctx.beginPath(); ctx.ellipse(22, state.groundY - runner.y + 1, 30 - high * 12, 4 - high * 2, 0, 0, Math.PI * 2); fill([0, 0, 0], 0.16 - high * 0.08);
    }
    const lean = airborne && !still ? Math.max(-0.2, Math.min(0.28, runner.vy / 3400)) : 0;
    ctx.translate(20, 0); ctx.rotate(lean); ctx.scale(1 + settle * 0.08, 1 - settle * 0.12); ctx.translate(-20, 0);

    const hipY = lerp(-31, -19, crouch) + bob;
    drawLeg(frame, [21, hipY + 1], turn + 0.5, 1 - crouch * 0.4, shade, 4.6);

    const sway = still ? 0 : Math.sin(turn * Math.PI * 2 + 0.6) * (running ? 3 : 1);
    const points = UP.map((up, i) => {
      const down = DOWN[i];
      const tail = i <= 1 || i === UP.length - 1 ? (i === 0 ? 1 : 0.4) : 0;
      const head = i >= 4 && i <= 11 ? 1 : 0;
      return [lerp(up[0], down[0], crouch), lerp(up[1], down[1], crouch) + bob + tail * sway - head * bob * 0.6 + (head ? idle : 0)] as Point;
    });
    // Tail fan and crest go behind the body.
    const tip = points[0];
    for (const [a, l] of [[2.72, 20], [3.05, 25], [3.4, 20]] as const) feather(tip[0] + 9, tip[1] + 1, a + sway * 0.02, l, 5, a === 3.05 ? plume : mix(plume, coat, 0.45));
    const crown = points[5];
    const wind = still ? 0 : Math.sin(clock * 11) * 0.06;
    for (const [a, l] of [[3.5, 16], [3.95, 19], [4.4, 14]] as const) feather(crown[0] + 5, crown[1] + 3, a - crouch * 0.35 + wind, l, 4, plume);

    blob(points); fill(coat); if (outline) stroke(shade, 2);
    blob([points[11], points[12], points[13], points[14], [lerp(14, 14, crouch), lerp(-29, -17, crouch) + bob], [lerp(31, 32, crouch), lerp(-36, -22, crouch) + bob]]); fill(belly);
    drawLeg(frame, [18, hipY], turn, 1 - crouch * 0.4, mix(coat, shade, 0.22), 5);

    // The wing opens in the air.
    const sx = lerp(35, 40, crouch); const sy = lerp(-43, -26, crouch) + bob;
    const open = airborne && !still ? 0.75 + Math.sin(clock * 26) * 0.35 : 0;
    for (const [a, l, w] of [[2.6, 23, 5.5], [2.25, 20, 5], [1.9, 15, 4.5]] as const) feather(sx, sy, a + open * 0.75, l + open * 6, w, a === 2.25 ? plume : shade);

    // Face.
    const ex = lerp(51, 60, crouch); const ey = lerp(-68, -37, crouch) + bob * 0.4 + idle;
    if (over) {
      ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(ex - 3, ey - 3); ctx.lineTo(ex + 3, ey + 3); ctx.moveTo(ex + 3, ey - 3); ctx.lineTo(ex - 3, ey + 3); stroke(look === 'poster' ? p.near : [255, 255, 255], 2.2);
    } else {
      const shut = !still && clock % 3.4 < 0.12;
      ctx.beginPath(); ctx.ellipse(ex, ey, 4.6, shut ? 0.8 : 4.8, 0, 0, Math.PI * 2); fill([255, 255, 255]);
      if (!shut) { ctx.beginPath(); ctx.arc(ex + 1.3, ey + 0.3, 2.4, 0, Math.PI * 2); fill([24, 34, 38]); }
    }
    ctx.beginPath(); ctx.moveTo(lerp(53, 61, crouch), lerp(-60, -29, crouch) + bob * 0.4 + idle); ctx.quadraticCurveTo(lerp(59, 67, crouch), lerp(-58.5, -27.5, crouch) + bob * 0.4 + idle, lerp(64, 71, crouch), lerp(-62.5, -31.5, crouch) + bob * 0.4 + idle); ctx.lineCap = 'round'; stroke(shade, 1.8);

    if (state.repairReady || frame.sinceRepair < 0.5) {
      // A held repair is a ring; spending it lets the ring go.
      const t = state.repairReady ? 0 : frame.sinceRepair / 0.5;
      ctx.beginPath(); ctx.ellipse(18, lerp(-38, -24, crouch), 52 + t * 40, lerp(46, 32, crouch) + t * 40, 0, 0, Math.PI * 2);
      ctx.setLineDash([14, 9]); ctx.lineDashOffset = still ? 0 : -clock * 30; stroke(look === 'poster' ? [255, 206, 92] : AMBER, 3, (1 - t) * 0.9); ctx.setLineDash([]);
    }
    ctx.restore();
  }

  // ------------------------------------------------------------------ frame

  function drawPlaceName(frame: Frame, p: Palette) {
    const { state, view } = frame;
    if (state.status === 'ready') return;
    const { place, from, lap } = placeAt(state.distance);
    const into = state.distance - from;
    const y = -view.ground + 26;
    const text = lap ? `${place.name} · gene ${lap + 1}` : place.name;
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = `700 ${17 * zoom}px ${theme.font}`;
    // An arch can come down right behind the name, so it stands on a plate.
    box(9, y - 14 * zoom, ctx.measureText(text).width + 18, 27 * zoom, 7); fill(p.sky, 0.82);
    ctx.fillStyle = css(look === 'poster' ? p.text : theme.ink); ctx.fillText(text, 18, y);
    if (into > 1000) return;
    // Entering: the name in full, once.
    ctx.globalAlpha = frame.still ? 1 : Math.min(1, into / 90, (1000 - into) / 200);
    ctx.textAlign = 'center'; ctx.font = `600 ${view.width > 700 ? 40 : 34}px ${theme.font}`;
    ctx.fillText(place.name, view.width / 2, -view.ground * 0.72 + (frame.still ? 0 : (1 - smooth(into / 160)) * 10)); ctx.globalAlpha = 1;
  }

  function draw(frame: Frame) {
    const { view, state } = frame;
    const p = paletteAt(state.distance);
    zoom = view.width > 700 ? 1 : 1.4;
    ctx.save();
    ctx.translate(0, view.ground);
    drawSky(frame, p);
    if (look === 'poster') {
      drawLandmarks(frame, p, 0.12, 330, -30, 1.7, p.far, 5);
      hill(frame, p, 0.2, 0, 60, 190, p.mid);
      drawLandmarks(frame, p, 0.42, 420, 2, 1.05, p.near, 40);
    } else if (outline) {
      hill(frame, p, 0.1, -6, 74, 210, p.far);
      drawLandmarks(frame, p, 0.3, 470, 0, 1.15, p.near, 40);
    } else {
      hill(frame, p, 0.06, -14, 110, 230, p.far);
      drawLandmarks(frame, p, 0.16, 300, -34, 0.85, p.mid, 5);
      hill(frame, p, 0.24, 0, 58, 170, p.mid);
      drawLandmarks(frame, p, 0.42, 430, 2, 1.05, p.near, 40);
    }
    drawTrack(frame, p);
    drawMap(frame, p);
    for (const obstacle of state.obstacles) if (obstacle.kind !== 'track-gap' || frame.teach.has('track-gap')) drawObstacle(frame, obstacle, p);
    drawBases(frame);
    drawRunner(frame, p);
    for (const s of frame.sparks) { ctx.globalAlpha = Math.max(0, s.life / s.max); ctx.beginPath(); ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2); ctx.fillStyle = s.color; ctx.fill(); }
    ctx.globalAlpha = 1;
    drawPlaceName(frame, p);
    for (const note of frame.notes) { ctx.globalAlpha = Math.min(1, (note.life / note.max) * 2.5); label(note.text, note.x, note.y, p, view); }
    ctx.restore();
  }

  return { draw, refresh };
}
