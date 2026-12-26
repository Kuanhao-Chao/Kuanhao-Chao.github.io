/**
 * The view through your eyes, as numbers. Every pixel gets a material, how much haze lies over it, and
 * whether it is on a shaded side. `paint` turns those into colours, so one drawing serves every theme, and the tests can read the picture without a browser.
 */
import { TUNING, aimedAt, castRay, exposed, fits, objective, phaseOf, solid, wrapAngle, type Enemy, type GameState } from './proofreaderClassic';
import { BRIDGE, CRACKED, GAP, GATE, LANDMARK, PAIR, PILLAR, WALL as OUTER, type Place } from './proofreaderClassicMaps';
import {
  BASE_MATERIAL, CORAL, FLOOR_A, FLOOR_LINE, GOLD, HOLE, HOLE_LINE, INK, INNER_LINE, INNER_WALL, LANE, MATERIALS, METAL, PLANK, PLANK_LINE, PLUM, POST, POST_LINE,
  ROOF, ROOF_LINE, STEEL, TEAL, WALL, WALL_LINE, WHITE, BASE_A, BASE_C, BASE_G, BASE_T, RUST, enemySprite, itemSprite, sheet, toolSprite, type Sprite,
} from './proofreaderClassicSprites';

export const WIDTH = 320;
export const HEIGHT = 240;
const HORIZON = HEIGHT / 2;
const TAN = Math.tan(TUNING.fov / 2);
const PROJECT = WIDTH / 2 / TAN;
const HAZE = 16;
const TILE = 32;

export interface ViewOptions {
  /** Reduced motion: nothing sways, floats, flashes or runs. */
  reduced: boolean;
  tool: boolean;
  radar: boolean;
}

// --- Walls -----------------------------------------------------------------------------------------

const tiles = new Map<string, Uint8Array>();
function tile(key: string, make: (pen: ReturnType<typeof sheet>) => void): Uint8Array {
  let data = tiles.get(key);
  if (!data) { const pen = sheet(TILE, TILE); make(pen); tiles.set(key, (data = pen.data)); }
  return data;
}
/** One picture for each mission, so a place can be recognised. */
function emblem(pen: ReturnType<typeof sheet>, stage: number) {
  pen.box(0, 0, 32, 32, INNER_WALL);
  pen.box(3, 4, 26, 22, INK);
  pen.box(4, 5, 24, 20, WHITE);
  if (stage === 1) { pen.line(15, 23, 15, 15, TEAL, 2); pen.line(15, 15, 8, 7, TEAL, 2); pen.line(15, 15, 22, 7, TEAL, 2); }
  else if (stage === 2) { pen.box(8, 8, 4, 14, CORAL); pen.box(14, 11, 4, 11, CORAL); pen.box(20, 8, 4, 14, CORAL); }
  else if (stage === 3) { pen.box(6, 13, 7, 4, PLUM); pen.box(19, 13, 7, 4, PLUM); for (const x of [14, 17]) pen.box(x, 14, 1, 2, INK); }
  else if (stage === 4) { [BASE_A, BASE_C, BASE_G, BASE_T].forEach((base, i) => pen.box(6 + (i % 2) * 11, 7 + Math.floor(i / 2) * 9, 9, 7, base)); }
  else if (stage === 5) { pen.disc(16, 13, 6, GOLD); pen.box(13, 19, 6, 4, STEEL); }
  else { pen.disc(16, 15, 9, TEAL); pen.disc(16, 15, 5.5, WHITE); pen.disc(16, 15, 3, CORAL); }
}
function wallTile(state: GameState, cell: number): Uint8Array {
  if (cell >= GATE) {
    const by = cell % 10, base = by < 3 ? state.consoles[by]?.base : undefined;
    return tile(`gate/${by}/${base ?? ''}`, (pen) => {
      pen.box(0, 0, 32, 32, STEEL);
      pen.box(2, 1, 28, 31, METAL);
      for (let y = 4; y < 32; y += 5) pen.box(2, y, 28, 1, STEEL);
      pen.box(8, 7, 16, 18, INK);
      pen.box(9, 8, 14, 16, base ? BASE_MATERIAL[PAIR[base]] : by === 3 ? TEAL : WHITE);
      if (by === 3) { pen.box(14, 13, 4, 9, WHITE); pen.poly([[10, 16], [16, 9], [22, 16]], WHITE); }
      else pen.text(base ? PAIR[base] : String(by + 1), 11, 9, 2, base ? WHITE : INK);
    });
  }
  if (cell === LANDMARK) return tile(`mark/${state.run.stage}`, (pen) => emblem(pen, state.run.stage));
  if (cell === PILLAR) return tile('post', (pen) => { pen.box(0, 0, 32, 32, POST); for (const x of [7, 24]) pen.box(x, 3, 1, 26, POST_LINE); pen.box(0, 2, 32, 1, POST_LINE); pen.box(0, 29, 32, 1, POST_LINE); });
  const [face, line] = cell === OUTER ? [WALL, WALL_LINE] : [INNER_WALL, INNER_LINE];
  return tile(`wall/${cell}`, (pen) => {
    pen.box(0, 0, 32, 32, face);
    pen.box(0, 27, 32, 1, line);
    if (cell === CRACKED) {
      for (const [x0, y0, x1, y1] of [[15, 0, 12, 8], [12, 8, 18, 14], [18, 14, 13, 22], [13, 22, 17, 31], [18, 14, 27, 18], [12, 8, 4, 12], [13, 22, 5, 26]]) pen.line(x0, y0, x1, y1, INK, 2);
    }
  });
}

/** Bits that fly apart where somebody fell or a wall broke. */
const bursts = new Map<string, Sprite>();
function burst(kind: string, step: number): Sprite {
  const key = `${kind}/${step}`;
  let sprite = bursts.get(key);
  if (!sprite) {
    const pen = sheet(48, 48), colour = ({ substitution: BASE_A, insertion: CORAL, deletion: PLUM, repeat: GOLD, guardian: TEAL } as Record<string, number>)[kind] ?? INNER_LINE;
    for (let i = 0; i < 11; i++) {
      const a = i * 2.4, r = 4 + step * (2.2 + (i % 3) * 0.7), size = Math.max(1, 5 - Math.floor(step / 2));
      pen.box(24 + Math.cos(a) * r - size / 2, 24 + Math.sin(a) * r * 0.8 + step * step * 0.2 - size / 2, size, size, i % 4 === 0 ? WHITE : i % 4 === 2 && kind === 'substitution' ? BASE_C : colour);
    }
    bursts.set(key, (sprite = pen.done()));
  }
  return sprite;
}

// --- The way ---------------------------------------------------------------------------------------

/** The direction to walk in to get there, round corners. Straight at it if there is no way yet. */
export function wayTo(state: GameState, to: Place | null): number | null {
  if (!to) return null;
  const { map, player } = state, key = (x: number, y: number) => y * state.cols + x;
  const goal: [number, number] = [Math.floor(to.x), Math.floor(to.y)], from: [number, number] = [Math.floor(player.x), Math.floor(player.y)];
  const next = new Map<number, [number, number]>([[key(...goal), goal]]), queue = [goal];
  for (const [x, y] of queue) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const [nx, ny] = [x + dx, y + dy];
    if (map[ny]?.[nx] !== 0 || next.has(key(nx, ny))) continue;
    next.set(key(nx, ny), [x, y]);
    queue.push([nx, ny]);
  }
  let aim = to;
  if (next.has(key(...from))) {
    // The last square on the way that can be walked to in a straight line.
    let at = next.get(key(...from))!;
    aim = { x: at[0] + 0.5, y: at[1] + 0.5 };
    for (let i = 0; i < 24; i++) {
      const step = { x: at[0] + 0.5, y: at[1] + 0.5 };
      if (i && !fits(map, player, step, TUNING.playerRadius)) break;
      aim = step;
      if (at[0] === goal[0] && at[1] === goal[1]) { aim = to; break; }
      at = next.get(key(...at))!;
    }
  }
  return Math.atan2(aim.y - player.y, aim.x - player.x);
}

// --- The picture -----------------------------------------------------------------------------------

interface Lane { x: number; y: number; dx: number; dy: number; half: number; long: number }
interface Billboard { sprite: Sprite; x: number; y: number; size: number; lift: number; glow: number; white?: boolean }

export function createView() {
  const material = new Uint8Array(WIDTH * HEIGHT), haze = new Uint8Array(WIDTH * HEIGHT), side = new Uint8Array(WIDTH * HEIGHT);
  const depth = new Float64Array(WIDTH), gateDepth = new Float64Array(WIDTH), gateFoot = new Int16Array(WIDTH);
  const dot = (x: number, y: number, m: number, fog = 0) => {
    if (x < 0 || y < 0 || x >= WIDTH || y >= HEIGHT) return;
    const i = Math.floor(y) * WIDTH + Math.floor(x);
    material[i] = m; haze[i] = fog; side[i] = 0;
  };
  const box = (x: number, y: number, w: number, h: number, m: number) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) dot(x + i, y + j, m); };

  function draw(state: GameState, options: ViewOptions): void {
    const { player, map } = state, { reduced } = options, time = reduced ? 0 : state.time;
    const cos = Math.cos(player.angle), sin = Math.sin(player.angle);
    const reach = 2.4 + 11 * state.light;
    const fogAt = (distance: number) => {
      const air = Math.min(8, distance * 0.55);
      return state.light >= 1 ? air : Math.min(15, Math.max(air, ((distance - reach * 0.35) / (reach * 0.65)) * 15 * (1 - state.light * 0.5)));
    };

    // Lanes that somebody is about to run down.
    const lanes: Lane[] = [];
    for (const enemy of state.enemies) if ((enemy.kind === 'insertion' || (enemy.kind === 'guardian' && phaseOf(enemy) === 2)) && (enemy.mode === 'windup' || enemy.mode === 'act'))
      lanes.push({ x: enemy.x, y: enemy.y, dx: Math.cos(enemy.heading), dy: Math.sin(enemy.heading), half: 0.34, long: castRay(map, enemy.x, enemy.y, enemy.heading, 20).distance });

    // Floor and ceiling, row by row.
    for (let y = 0; y < HEIGHT; y++) {
      const below = y >= HORIZON, from = below ? y - HORIZON + 0.5 : HORIZON - y - 0.5;
      const distance = (PROJECT * 0.5) / from, fog = Math.round(fogAt(Math.min(distance, 30)));
      const stepX = (-sin * TAN * 2 * distance) / WIDTH, stepY = (cos * TAN * 2 * distance) / WIDTH;
      let wx = player.x + cos * distance + sin * TAN * distance + stepX / 2, wy = player.y + sin * distance - cos * TAN * distance + stepY / 2;
      const fine = distance < 7;
      for (let x = 0, i = y * WIDTH; x < WIDTH; x++, i++, wx += stepX, wy += stepY) {
        const cx = Math.floor(wx), cy = Math.floor(wy), fx = wx - cx, fy = wy - cy;
        haze[i] = fog; side[i] = 0;
        if (!below) { material[i] = fine && (cx + cy * 2) % 5 === 0 && fx > 0.25 && fx < 0.75 && fy > 0.25 && fy < 0.75 ? ROOF_LINE : ROOF; continue; }
        const cell = map[cy]?.[cx] ?? 1;
        let m = fine && (fx < 0.035 || fy < 0.035) ? FLOOR_LINE : FLOOR_A;
        if (cell === GAP || cell >= BRIDGE) {
          m = (((wx + wy) * 3) % 1 + 1) % 1 < 0.16 && fine ? HOLE_LINE : HOLE;
          if (cell >= BRIDGE) {
            const open = state.gates.find((gate) => gate.x === cx && gate.y === cy)?.open ?? 0;
            const edge = Math.max(Math.abs(fx - 0.5), Math.abs(fy - 0.5));
            if (edge < open / 2) m = ((fx * 4) % 1 < 0.14) ? PLANK_LINE : PLANK;
            else if (edge > 0.42 && Math.floor((fx + fy) * 8) % 2 === 0) m = PLANK_LINE;
          }
        }
        for (const lane of lanes) {
          const ox = wx - lane.x, oy = wy - lane.y, along = ox * lane.dx + oy * lane.dy, off = Math.abs(ox * lane.dy - oy * lane.dx);
          if (along > 0.3 && along < lane.long && off < lane.half && (off > lane.half - 0.06 || ((((along - off - time * 3) * 1.6) % 1) + 1) % 1 < 0.45)) m = LANE;
        }
        material[i] = m;
      }
    }

    // Walls, column by column. An opening gate hangs from above, so the ray goes on below it.
    let lastX = -1, lastY = -1, lastSide = -1;
    for (let x = 0; x < WIDTH; x++) {
      const across = ((x + 0.5) / WIDTH) * 2 - 1, turn = Math.atan(across * TAN), angle = player.angle + turn, flat = Math.cos(turn);
      const lifted = (cell: number, mx: number, my: number) => (cell >= GATE && cell < BRIDGE ? (state.gates.find((gate) => gate.x === mx && gate.y === my)?.open ?? 0) : 0);
      let hit = castRay(map, player.x, player.y, angle), first: { hit: typeof hit; open: number } | null = null;
      const open = lifted(hit.cell, hit.mapX, hit.mapY);
      if (open > 0) {
        first = { hit, open };
        hit = castRay(map, player.x, player.y, angle, 40, (cell) => solid(cell) && cell !== first!.hit.cell);
      }
      depth[x] = hit.distance * flat;
      gateDepth[x] = first ? first.hit.distance * flat : Infinity;
      gateFoot[x] = 0;
      const edge = x > 0 && (hit.side !== lastSide || (hit.side === 0 ? hit.mapX !== lastX : hit.mapY !== lastY));
      strip(x, hit, depth[x], 1, edge);
      if (first) gateFoot[x] = strip(x, first.hit, gateDepth[x], 1 - first.open, false);
      lastX = hit.mapX; lastY = hit.mapY; lastSide = hit.side;
    }
    function strip(x: number, hit: ReturnType<typeof castRay>, distance: number, part: number, edge: boolean): number {
      const tall = PROJECT / Math.max(0.05, distance), top = HORIZON - tall / 2, foot = top + tall * part;
      const texture = wallTile(state, hit.cell), tx = Math.min(TILE - 1, Math.floor(hit.u * TILE)), fog = Math.round(fogAt(distance));
      const y0 = Math.max(0, Math.round(top)), y1 = Math.min(HEIGHT, Math.round(foot));
      for (let y = y0, i = y0 * WIDTH + x; y < y1; y++, i += WIDTH) {
        const ty = Math.min(TILE - 1, Math.max(0, Math.floor(((y + 0.5 - top) / tall + 1 - part) * TILE)));
        material[i] = edge || y === Math.round(top) || y === Math.round(foot) - 1 ? INK : texture[ty * TILE + tx];
        haze[i] = fog; side[i] = hit.side;
      }
      return y1;
    }

    // Everything that stands up, far to near.
    const boards: Billboard[] = [];
    const float = (id: number) => 0.1 + (reduced ? 0 : Math.sin(time * 3 + id) * 0.03);
    for (const one of state.consoles) boards.push({ sprite: itemSprite(`${one.base ? 'packet' : 'console'}${one.on ? '-on' : ''}` as 'packet', one.base), x: one.x, y: one.y, size: 0.021, lift: 0, glow: 0.45 });
    for (const one of state.supplies) if (!one.back) boards.push({ sprite: itemSprite(one.kind, one.base), x: one.x, y: one.y, size: 0.015, lift: float(one.id), glow: 0.6 });
    if (state.exit) boards.push({ sprite: itemSprite(state.exitOpen ? 'exit-open' : 'exit'), x: state.exit.x, y: state.exit.y, size: 0.026, lift: 0, glow: 0.4 });
    for (const shell of state.shells) boards.push({ sprite: itemSprite('shell'), x: shell.x, y: shell.y, size: 0.02, lift: 0.35, glow: 0.2 });
    for (const mark of state.marks) boards.push({ sprite: burst(mark.kind, reduced ? 3 : Math.floor(mark.t * 15)), x: mark.x, y: mark.y, size: mark.small ? 0.012 : 0.018, lift: 0, glow: 0.7 });
    for (const enemy of state.enemies) boards.push({ sprite: enemySprite(lookOf(enemy, state, reduced)), x: enemy.x, y: enemy.y, size: enemy.kind === 'guardian' ? 0.019 : 0.021, lift: 0, glow: 0.7, white: enemy.struck < 0.08 && !reduced });
    const placed = boards.map((board) => ({ board, ahead: (board.x - player.x) * cos + (board.y - player.y) * sin, across: -(board.x - player.x) * sin + (board.y - player.y) * cos }));
    for (const { board, ahead, across } of placed.filter((one) => one.ahead > 0.15).sort((a, b) => b.ahead - a.ahead)) {
      const { sprite, size } = board, scale = (PROJECT / ahead) * size, wide = sprite.width * scale, tall = sprite.height * scale;
      const left = WIDTH / 2 + (PROJECT * across) / ahead - wide / 2, foot = HORIZON + (PROJECT * (0.5 - board.lift)) / ahead, top = foot - tall;
      const fog = Math.round(fogAt(ahead) * board.glow);
      for (let x = Math.max(0, Math.round(left)); x < Math.min(WIDTH, left + wide); x++) {
        if (ahead > depth[x]) continue;
        const sx = Math.min(sprite.width - 1, Math.floor((x + 0.5 - left) / scale));
        if (sx < 0) continue;
        const behindGate = ahead > gateDepth[x];
        for (let y = Math.max(behindGate ? gateFoot[x] : 0, Math.round(top)); y < Math.min(HEIGHT, foot); y++) {
          const sy = Math.floor((y + 0.5 - top) / scale), m = sy >= 0 && sy < sprite.height ? sprite.data[sy * sprite.width + sx] : 0;
          if (!m) continue;
          const i = y * WIDTH + x;
          material[i] = board.white && m !== INK ? WHITE : m; haze[i] = fog; side[i] = 0;
        }
      }
    }

    if (options.tool) hand(state, reduced);
    if (options.radar) { radar(state); arrow(state); }
  }

  function lookOf(enemy: Enemy, state: GameState, reduced: boolean) {
    const moves = enemy.mode !== 'asleep' && !reduced, quick = enemy.mode === 'act' ? 14 : enemy.mode === 'windup' ? 6 : 7;
    return { kind: enemy.kind, mode: enemy.mode, small: enemy.small, beat: moves ? Math.floor(state.time * quick + enemy.id) : 0, health: enemy.hp / TUNING.hp[enemy.kind], phase: enemy.kind === 'guardian' ? phaseOf(enemy) : 1 };
  }

  /** The tool, the cross and the edges that say where a hit came from. */
  function hand(state: GameState, reduced: boolean) {
    const closed = state.cooldown > 0 ? Math.max(0, (state.cooldown / TUNING.cooldown) * 1.4 - 0.4) : 0;
    const sprite = toolSprite(Math.min(1, closed), state.player.ammo / TUNING.maxAmmo);
    const sway = reduced ? 0 : Math.sin((state.player.x + state.player.y) * 2.6) * 3, left = Math.round(WIDTH / 2 - sprite.width / 2 + sway), top = Math.round(HEIGHT - 54 + Math.abs(sway) * 0.6 + (reduced ? 0 : closed * 6));
    if (state.flash > 0 && !reduced) {
      const pulse = state.pulseCooldown > TUNING.pulseCooldown - 0.2, half = pulse ? 5 : 1;
      for (let y = HORIZON + 5; y < top + 20; y++) { const w = Math.max(1, Math.round(half * ((y - HORIZON) / 60))); box(WIDTH / 2 - w, y, w * 2, 1, pulse ? TEAL : GOLD); if (pulse) box(WIDTH / 2 - Math.max(1, w - 2), y, Math.max(1, w - 2) * 2, 1, WHITE); }
    }
    for (let y = 0; y < sprite.height; y++) for (let x = 0; x < sprite.width; x++) { const m = sprite.data[y * sprite.width + x]; if (m) dot(left + x, top + y, m); }

    const target = aimedAt(state), open = target && exposed(target), cx = WIDTH / 2, cy = HORIZON;
    const ink = open ? CORAL : INK, reach = open ? 3 : 5;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (let i = reach; i < reach + 5; i++) {
      for (const o of [-1, 1]) dot(cx + dx * i + (dy ? o : 0), cy + dy * i + (dx ? o : 0), WHITE);
      dot(cx + dx * i, cy + dy * i, ink);
    }
    // Shut: the cross gets a lid, so a shot that would be wasted says so first.
    if (target && !open) { box(cx - 9, cy - 9, 19, 2, STEEL); box(cx - 9, cy + 8, 19, 2, STEEL); }

    if (state.knock > 0) {
      const from = wrapAngle(state.hurtFrom - state.player.angle), deep = Math.ceil(state.knock * 16);
      const on = Math.abs(from) < Math.PI / 4 ? 'top' : Math.abs(from) > (3 * Math.PI) / 4 ? 'foot' : from > 0 ? 'right' : 'left';
      for (let d = 0; d < deep; d++) for (let i = d * 3; i < (on === 'top' || on === 'foot' ? WIDTH : HEIGHT) - d * 3; i++) {
        if (d > 2 && (i + d) % 2) continue;
        if (on === 'top') dot(i, d, CORAL); else if (on === 'foot') dot(i, HEIGHT - 1 - d, CORAL); else if (on === 'left') dot(d, i, CORAL); else dot(WIDTH - 1 - d, i, CORAL);
      }
    }
  }

  /** The squares round you, north at the top. */
  function radar(state: GameState) {
    const cell = 4, reach = 6, size = cell * (reach * 2 + 1), left = WIDTH - size - 6, top = 6, { player } = state;
    box(left - 1, top - 1, size + 2, size + 2, INK);
    const at = (place: Place): [number, number] => [Math.floor(left + size / 2 + (place.x - player.x) * cell), Math.floor(top + size / 2 + (place.y - player.y) * cell)];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const mx = Math.floor(player.x + (x + 0.5 - size / 2) / cell), my = Math.floor(player.y + (y + 0.5 - size / 2) / cell), value = state.map[my]?.[mx];
      dot(left + x, top + y, value === undefined ? ROOF : value === CRACKED ? RUST : solid(value) ? (value >= GATE ? METAL : STEEL) : value === GAP || value >= BRIDGE ? HOLE : WHITE);
    }
    const mark = (place: Place, m: number, r: number) => { const [x, y] = at(place); for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (x + i >= left && x + i < left + size && y + j >= top && y + j < top + size) dot(x + i, y + j, m); };
    for (const one of state.supplies) if (!one.back) mark(one, one.kind === 'charge' ? GOLD : CORAL, 0);
    for (const one of state.consoles) if (!one.on) mark(one, TEAL, 1);
    if (state.exit) mark(state.exit, state.exitOpen ? TEAL : STEEL, state.exitOpen ? 2 : 1);
    for (const enemy of state.enemies) if (enemy.mode !== 'asleep' && (!state.dark || Math.hypot(enemy.x - player.x, enemy.y - player.y) < 3 + 9 * state.light)) mark(enemy, CORAL, 1);
    const cx = left + size / 2, cy = top + size / 2;
    for (let i = 0; i < 6; i++) dot(cx + Math.cos(player.angle) * i, cy + Math.sin(player.angle) * i, INK);
    box(cx - 1.5, cy - 1.5, 3, 3, INK);
  }

  /** A small arrow at the top that turns toward the next thing to do. */
  function arrow(state: GameState) {
    const way = wayTo(state, objective(state).at);
    if (way === null) return;
    const turn = wrapAngle(way - state.player.angle), cx = WIDTH / 2, cy = 15, c = Math.cos(turn), s = Math.sin(turn);
    const inside = (px: number, py: number, grow: number) => {
      // Pointing up when the way is straight ahead.
      const along = px * s - py * c, off = Math.abs(px * c + py * s);
      return (along > -1 - grow && along < 8 + grow && off < (8 + grow - along) * 0.8) || (along <= 0 && along > -8 - grow && off < 2.4 + grow);
    };
    for (let y = -12; y <= 12; y++) for (let x = -12; x <= 12; x++) if (inside(x, y, 1.6)) dot(cx + x, cy + y, inside(x, y, 0) ? TEAL : WHITE);
  }

  /** Colours for the numbers. `table` comes from `colourTable`. */
  function paint(out: Uint32Array, table: Uint32Array): void {
    for (let i = 0; i < out.length; i++) out[i] = table[(material[i] * HAZE + haze[i]) * 2 + side[i]];
  }
  /** Four tones only, with a fixed pattern of dots in between. */
  return { material, haze, side, draw, paint };
}

export type Rgb = readonly [number, number, number];
export interface Colours {
  /** One colour for each material. */
  of: readonly Rgb[];
  /** What far things fade into, and how much at the most. */
  haze: Rgb;
  strength: number;
  /** How much darker a wall is that faces north or south. */
  shade: number;
}
const mixed = (colours: Colours, m: number, fog: number, shaded: number): Rgb => {
  const t = (fog / (HAZE - 1)) * colours.strength, k = 1 - shaded * colours.shade, from = colours.of[m] ?? [255, 0, 255];
  return [0, 1, 2].map((i) => from[i] * k + (colours.haze[i] - from[i] * k) * t) as unknown as Rgb;
};
const packed = ([r, g, b]: Rgb): number => ((255 << 24) | (Math.round(b) << 16) | (Math.round(g) << 8) | Math.round(r)) >>> 0;
export function colourTable(colours: Colours): Uint32Array {
  return Uint32Array.from({ length: MATERIALS * HAZE * 2 }, (_, i) => packed(mixed(colours, Math.floor(i / 2 / HAZE), Math.floor(i / 2) % HAZE, i % 2)));
}
