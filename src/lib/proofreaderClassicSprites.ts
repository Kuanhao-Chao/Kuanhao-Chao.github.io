/**
 * The pixel art of Proofreader Classic, as numbers. Each drawing is a small grid of materials; the renderer
 * looks up a colour for each. Everything is built from a few flat shapes, and gets a dark line round it.
 */
import type { Base, EnemyKind, Mode } from './proofreaderClassic';

/** Materials. The first groups are for drawings, the last for the building. */
export const [
  NONE, INK, WHITE, METAL, STEEL, BASE_A, BASE_C, BASE_G, BASE_T, CORAL, RUST, PLUM, GRAPE, GOLD, OCHRE, TEAL, PINE,
  WALL, WALL_LINE, INNER_WALL, INNER_LINE, POST, POST_LINE, FLOOR_A, FLOOR_LINE, ROOF, ROOF_LINE, HOLE, HOLE_LINE, PLANK, PLANK_LINE, LANE, SPARE,
] = Array.from({ length: 33 }, (_, i) => i);
export const MATERIALS = 33;
export const BASE_MATERIAL: Record<Base, number> = { A: BASE_A, C: BASE_C, G: BASE_G, T: BASE_T };

export interface Sprite { width: number; height: number; data: Uint8Array }

const GLYPHS: Record<string, string[]> = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  C: ['.####', '#....', '#....', '#....', '#....', '#....', '.####'],
  G: ['.####', '#....', '#....', '#..##', '#...#', '#...#', '.####'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  1: ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  2: ['.###.', '#...#', '....#', '..##.', '.#...', '#....', '#####'],
  3: ['.###.', '#...#', '....#', '..##.', '....#', '#...#', '.###.'],
};
export const glyph = (letter: string): string[] => GLYPHS[letter] ?? GLYPHS.A;

/** A grid to draw on, with whole pixels only. */
export function sheet(width: number, height: number) {
  const data = new Uint8Array(width * height);
  const put = (x: number, y: number, m: number) => { if (x >= 0 && y >= 0 && x < width && y < height) data[Math.floor(y) * width + Math.floor(x)] = m; };
  const each = (x0: number, y0: number, x1: number, y1: number, inside: (x: number, y: number) => boolean, m: number) => {
    for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) for (let x = Math.floor(x0); x <= Math.ceil(x1); x++) if (inside(x, y)) put(x, y, m);
  };
  const pen = {
    data, put,
    box: (x: number, y: number, w: number, h: number, m: number) => each(x, y, x + w - 1, y + h - 1, (px, py) => px >= x && py >= y && px < x + w && py < y + h, m),
    disc: (cx: number, cy: number, rx: number, m: number, ry = rx) => each(cx - rx, cy - ry, cx + rx, cy + ry, (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 < 0.97, m),
    /** The part of a disc on one side of a line down the middle. */
    half: (cx: number, cy: number, r: number, side: number, m: number, ry = r) => each(cx - r, cy - ry, cx + r, cy + ry, (x, y) => (x - cx) * side >= (side > 0 ? 0 : 0.5) && ((x - cx) / r) ** 2 + ((y - cy) / ry) ** 2 < 0.97, m),
    poly(points: [number, number][], m: number) {
      const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
      each(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), (x, y) => {
        let inside = false;
        for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
          const [ax, ay] = points[i], [bx, by] = points[j];
          if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
        }
        return inside;
      }, m);
    },
    line(x0: number, y0: number, x1: number, y1: number, m: number, thick = 1) {
      const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
      for (let i = 0; i <= n; i++) pen.box(Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n), thick, thick, m);
    },
    text(letter: string, x: number, y: number, scale: number, m: number) {
      glyph(letter).forEach((row, gy) => [...row].forEach((cell, gx) => { if (cell === '#') pen.box(x + gx * scale, y + gy * scale, scale, scale, m); }));
    },
    /** Puts a dark line just inside the outline, so the drawing never leaves its grid. */
    done(): Sprite {
      const out = data.slice();
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        if (!data[y * width + x]) continue;
        const open = (dx: number, dy: number) => { const nx = x + dx, ny = y + dy; return nx < 0 || ny < 0 || nx >= width || ny >= height || !data[ny * width + nx]; };
        if (open(1, 0) || open(-1, 0) || open(0, 1) || open(0, -1)) out[y * width + x] = INK;
      }
      return { width, height, data: out };
    },
  };
  return pen;
}
type Pen = ReturnType<typeof sheet>;

/** Two eyes that look straight at you. */
function eyes(pen: Pen, cx: number, cy: number, apart: number, mood: 'calm' | 'wide' | 'out') {
  for (const side of [-1, 1]) {
    const x = cx + side * apart;
    if (mood === 'out') { pen.line(x - 2, cy - 2, x + 1, cy + 1, INK); pen.line(x + 1, cy - 2, x - 2, cy + 1, INK); continue; }
    const tall = mood === 'wide' ? 6 : 4;
    pen.box(x - 2, cy - 2, 4, tall, WHITE);
    pen.box(x - 1, cy - 1 + (mood === 'wide' ? 1 : 0), 2, 2, INK);
  }
}

export interface EnemyLook { kind: EnemyKind; mode: Mode; small: boolean; beat: number; health: number; phase: number }

/** Two halves that belong to different bases and do not line up. It opens its jaws before it bites. */
function substitution({ mode, beat }: EnemyLook): Sprite {
  const pen = sheet(30, 30), bite = mode === 'windup', up = beat % 2;
  for (const [x, on] of [[9, beat === 0], [19, beat === 2]] as const) { pen.box(x, 23, 3, on ? 4 : 7, STEEL); pen.box(x - 2, on ? 26 : 28, 6, 2, STEEL); }
  pen.half(15, 13 - up, 12, -1, BASE_A);
  pen.half(15, 15 - up, 12, 1, BASE_C);
  pen.line(15, 2, 15, 27 - up, INK);
  eyes(pen, 15, 10 - up, 6, bite ? 'wide' : 'calm');
  if (bite) {
    pen.disc(15, 20, 9, INK, 5.5);
    for (let i = 0; i < 4; i++) { pen.box(8 + i * 4, 15, 2, 3, WHITE); pen.box(9 + i * 4, 23, 2, 3, WHITE); }
  } else for (let i = 0; i < 5; i++) pen.box(8 + i * 3, 18 - up + (i % 2), 3, 2, INK);
  return pen.done();
}

/** Low and wide with two horns. It rears up before it runs, and sees stars after it hits a wall. */
function insertion({ mode, beat }: EnemyLook): Sprite {
  const pen = sheet(38, 32), rears = mode === 'windup', runs = mode === 'act', out = mode === 'stunned';
  const top = rears ? 3 : runs ? 12 : 9, foot = beat % 2;
  for (const [x, on] of [[7, !foot], [13, foot], [21, !foot], [27, foot]] as const) pen.box(x, 25, 4, on && !rears && !out ? 5 : 7, RUST);
  pen.box(5, top + 5, 28, 21 - top, CORAL);
  pen.box(9, top + 1, 20, 6, CORAL);
  pen.poly([[1, top - (rears ? 2 : 0)], [5, top - 1], [10, top + 6], [6, top + 11], [1, top + 6]], WHITE);
  pen.poly([[37, top - (rears ? 2 : 0)], [33, top - 1], [28, top + 6], [32, top + 11], [37, top + 6]], WHITE);
  pen.box(5, 23, 28, 3, RUST);
  // The plus sign it wants to push in.
  pen.box(17, top + 11, 4, 9, WHITE);
  pen.box(14, top + 14, 10, 3, WHITE);
  eyes(pen, 19, top + 7, 6, out ? 'out' : rears ? 'wide' : 'calm');
  if (!out) { pen.line(9, top + 3, 15, top + 5, INK); pen.line(28, top + 3, 22, top + 5, INK); }
  else for (const [x, y] of [[8 + beat, 3], [18 - beat, 1], [28 + beat, 4]]) { pen.box(x, y - 1, 2, 4, GOLD); pen.box(x - 1, y, 4, 2, GOLD); }
  return pen.done();
}

/** A housing on three legs. The shutter carries a minus sign, and behind it is one eye. */
function deletion({ mode, beat }: EnemyLook): Sprite {
  const pen = sheet(30, 34), open = mode === 'windup' || mode === 'rest' || mode === 'panic';
  for (const [x0, x1] of [[12, 4], [15, 14], [17, 24]]) pen.line(x0, 22, x1, 31, GRAPE, 3);
  pen.poly([[8, 0], [22, 0], [29, 7], [29, 18], [22, 25], [8, 25], [1, 18], [1, 7]], PLUM);
  pen.box(6, 2, 18, 2, GRAPE);
  pen.disc(15, 13, 9, INK);
  if (!open) {
    for (let y = 6; y < 21; y += 3) pen.box(8, y, 14, 2, METAL);
    pen.box(9, 11, 12, 4, WHITE);
  } else {
    pen.disc(15, 13, 7.5, WHITE);
    const wide = mode === 'windup' ? 3 + beat * 0.7 : mode === 'panic' ? 2 : 3;
    pen.disc(15 + (mode === 'panic' ? (beat % 2 ? 2 : -2) : 0), 13, wide + 1, CORAL);
    pen.disc(15 + (mode === 'panic' ? (beat % 2 ? 2 : -2) : 0), 13, Math.max(1, wide - 1), INK);
    if (mode === 'rest') pen.box(7, 5, 16, 5, METAL);
  }
  return pen.done();
}

/** The same short stack twice, held together. Each half is a small one. */
function repeat({ mode, beat, small }: EnemyLook): Sprite {
  const pen = sheet(small ? 16 : 34, 30), bite = mode === 'windup';
  const stack = (x: number, turn: number) => {
    const sway = Math.round(Math.sin(((beat + turn) * Math.PI) / 2));
    pen.box(x - 5, 26, 4, 4 - ((beat + turn) % 2), OCHRE);
    pen.box(x + 1, 26, 4, 3 + ((beat + turn) % 2), OCHRE);
    pen.disc(x, 22, 7, GOLD, 6);
    pen.disc(x + sway, 9, 7, GOLD, 7.5);
    pen.box(x - 5, 21, 10, 2, OCHRE);
    eyes(pen, x + sway, 8, 3, bite ? 'wide' : 'calm');
    if (bite) pen.box(x - 3 + sway, 13, 6, 3, INK);
    else pen.box(x - 2 + sway, 13, 4, 1, INK);
  };
  if (!small) pen.box(11, 19, 12, 5, OCHRE);
  stack(8, 0);
  if (!small) stack(25, 0);
  return pen.done();
}

/** A clamp of six plates round a core. The core can only be hurt while the plates are apart. */
function guardian({ mode, beat, health, phase }: EnemyLook): Sprite {
  const pen = sheet(52, 52), open = mode === 'rest' || mode === 'stunned', c = 26, cy = 23;
  for (const [x, on] of [[14, beat % 2], [32, (beat + 1) % 2]]) pen.box(x, 40, 7, on ? 10 : 12, PINE);
  const lit = Math.ceil(health * 6);
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 - Math.PI / 2, reach = open ? 3 : 0;
    const at = (r: number, off: number): [number, number] => [c + Math.cos(a + off) * r + Math.cos(a) * reach, cy + Math.sin(a + off) * r + Math.sin(a) * reach];
    pen.poly([at(21, -0.47), at(21, 0.47), at(11, 0.42), at(11, -0.42)], i < lit ? TEAL : PINE);
    const [bx, by] = at(16, 0);
    pen.disc(bx, by, 2, i < lit ? WHITE : INK);
  }
  pen.disc(c, cy, 11, INK);
  if (open) {
    pen.disc(c, cy, 9.5, WHITE);
    pen.disc(c, cy, 6, mode === 'stunned' ? GOLD : CORAL);
    if (mode === 'stunned') eyes(pen, c, cy, 3, 'out'); else pen.disc(c, cy, 2.5, INK);
  } else {
    pen.disc(c, cy, 9.5, METAL);
    for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3 + 0.3; pen.line(c, cy, c + Math.cos(a) * 9, cy + Math.sin(a) * 9, INK); }
    if (mode === 'windup') pen.disc(c, cy, 3 + beat, phase === 2 ? GOLD : CORAL);
  }
  if (phase === 2) for (const side of [-1, 1]) pen.poly([[c + side * 14, 5], [c + side * 24, 0], [c + side * 21, 13]], WHITE);
  if (phase === 3) for (const side of [-1, 1]) pen.disc(c + side * 21, 38 - (beat % 2) * 2, 4, GOLD);
  return pen.done();
}

const cache = new Map<string, Sprite>();
const kept = (key: string, make: () => Sprite): Sprite => {
  let sprite = cache.get(key);
  if (!sprite) cache.set(key, (sprite = make()));
  return sprite;
};
/** `beat` counts steps; every drawing repeats after four. */
export function enemySprite(look: EnemyLook): Sprite {
  const beat = ((Math.floor(look.beat) % 4) + 4) % 4, health = look.kind === 'guardian' ? Math.ceil(look.health * 6) / 6 : 1;
  return kept(`${look.kind}/${look.mode}/${look.small}/${beat}/${health}/${look.phase}`, () =>
    ({ substitution, insertion, deletion, repeat, guardian })[look.kind]({ ...look, beat, health }));
}

export type Item = 'charge' | 'health' | 'console' | 'console-on' | 'packet' | 'packet-on' | 'exit' | 'exit-open' | 'shell';
export function itemSprite(item: Item, base: Base = 'A'): Sprite {
  return kept(`${item}/${base}`, () => {
    if (item === 'shell') { const pen = sheet(11, 11); pen.disc(5, 5, 5, CORAL); pen.disc(5, 5, 2.4, WHITE); return pen.done(); }
    if (item === 'charge') {
      // A base with its three phosphates.
      const pen = sheet(22, 18);
      for (let i = 0; i < 3; i++) pen.disc(3 + i * 4.4, 12 - i * 1.4, 2.8, GOLD);
      pen.box(11, 1, 11, 16, BASE_MATERIAL[base]);
      pen.text(base, 14, 6, 1, WHITE);
      return pen.done();
    }
    if (item === 'health') { const pen = sheet(18, 18); pen.box(0, 3, 18, 14, WHITE); pen.box(7, 5, 4, 10, CORAL); pen.box(4, 8, 10, 4, CORAL); return pen.done(); }
    if (item === 'exit' || item === 'exit-open') {
      const pen = sheet(30, 34), open = item === 'exit-open';
      pen.box(1, 0, 28, 34, STEEL);
      pen.box(5, 5, 20, 29, open ? WHITE : METAL);
      if (open) { pen.box(13, 9, 4, 14, TEAL); pen.poly([[6, 16], [15, 7], [24, 16]], TEAL); }
      else for (let y = 8; y < 33; y += 5) pen.box(5, y, 20, 2, STEEL);
      return pen.done();
    }
    const on = item.endsWith('-on'), pen = sheet(24, 32);
    pen.box(8, 18, 8, 12, STEEL);
    pen.box(4, 28, 16, 4, STEEL);
    if (item.startsWith('packet')) {
      pen.box(4, 2, 16, 18, on ? METAL : BASE_MATERIAL[base]);
      pen.text(base, 7, 4, 2, on ? STEEL : WHITE);
    } else {
      pen.box(1, 2, 22, 17, STEEL);
      pen.box(3, 4, 18, 13, on ? TEAL : METAL);
      if (on) { pen.line(7, 10, 10, 13, WHITE, 2); pen.line(10, 13, 16, 6, WHITE, 2); } else { pen.box(5, 6, 14, 9, GOLD); pen.box(11, 7, 2, 4, INK); pen.box(11, 12, 2, 2, INK); }
    }
    return pen.done();
  });
}

/** What you hold: a clamp with two jaws. `closed` runs from 0 to 1 on a shot; the window shows the charges left. */
export function toolSprite(closed: number, charges: number): Sprite {
  const step = Math.round(closed * 4), full = Math.round(charges * 8);
  return kept(`tool/${step}/${full}`, () => {
    const pen = sheet(92, 70), gap = 13 - step * 2;
    for (const side of [-1, 1]) {
      const x = (off: number) => 46 + side * off;
      pen.poly([[x(gap), 2], [x(gap + 9), 8], [x(gap + 13), 30], [x(18), 44], [x(8), 40], [x(gap + 3), 24]], METAL);
      pen.poly([[x(gap + 5), 8], [x(gap + 9), 10], [x(gap + 12), 28], [x(gap + 7), 26]], STEEL);
    }
    pen.poly([[24, 38], [68, 38], [78, 70], [14, 70]], METAL);
    pen.poly([[24, 38], [32, 38], [26, 70], [14, 70]], STEEL);
    pen.box(38, 22, 16, 18, STEEL);
    pen.disc(46, 22, 6, INK);
    pen.disc(46, 22, 3.5, step ? GOLD : TEAL);
    pen.box(33, 47, 27, 9, INK);
    for (let i = 0; i < 8; i++) pen.box(35 + i * 3, 49, 2, 5, i < full ? TEAL : STEEL);
    return pen.done();
  });
}
