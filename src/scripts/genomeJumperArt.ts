/**
 * Everything Genome Jumper draws. It reads the engine's state and never changes it.
 *
 * World coordinates point up; `up(y)` turns a height into a place in the 420 by 600 picture. Colours
 * are mixed from the site's own tokens, so all six themes follow.
 */
import {
  CHAPTERS,
  CHAPTER_METRES,
  HAZARD_RADIUS,
  UNITS_PER_METRE,
  VIEW_HEIGHT,
  WORLD_WIDTH,
  bubbleOpenness,
  chapterAt,
  isBoosting,
  rungX,
  type ChapterId,
  type GameState,
  type Hazard,
  type HazardKind,
  type Rung,
  type RungKind,
} from '../lib/genomeJumper';
import { AMBER, BASE_COLORS, CORAL, PLUM, WHITE, blendPalettes, createPen, css, lerp, mix, paletteOf, readTheme, smooth, speck, type Palette, type Point, type RGB } from './paperArt';

export interface Spark { x: number; y: number; vx: number; vy: number; color: string; size: number; life: number; max: number }
export interface Note { text: string; life: number; max: number }
export type Lesson = Exclude<RungKind, 'solid'> | HazardKind | 'spring' | 'boost';

export interface Frame {
  state: GameState;
  still: boolean;
  /** Runs on while the game is ready or playing; stands still in a pause. */
  clock: number;
  /** World units per CSS pixel, so words stay readable on a small phone. */
  unit: number;
  sinceBounce: number;
  sinceEnd: number;
  sinceSave: number;
  sinceChapter: number;
  /** -1 or 1. */
  facing: number;
  /** Where each collected base hangs behind the climber, nearest first. */
  tail: readonly Point[];
  /** What this player has not met before, and so is told about. */
  teach: ReadonlySet<Lesson>;
  sparks: readonly Spark[];
  notes: readonly Note[];
}

const HUES: Record<ChapterId, RGB> = {
  initiation: [58, 148, 102],
  elongation: [48, 134, 160],
  chromatin: [122, 104, 184],
  runway: [204, 104, 88],
};
const LESSONS: Record<Lesson, string> = {
  'false-start': 'One bounce, then it goes',
  slider: 'It slides',
  bead: 'Round: it throws you aside',
  bubble: 'It opens and closes',
  spring: 'A spring',
  boost: 'Boost',
  lesion: 'Fire, or land on top',
  crosser: 'Let it pass, or fire',
  torpedo: 'Step aside!',
};
/** The scenery stands this far to each side, clear of the middle where the game is read. */
const NEAR_X = 34;
const FAR_X = 352;
const START = 60;

export function createJumperArt(ctx: CanvasRenderingContext2D) {
  let theme = readTheme(ctx);
  /** Each lap is a shade deeper than the last. */
  const chapterPalettes = () => [1, 1.35, 1.7].map((depth) => CHAPTERS.map((chapter) => paletteOf(HUES[chapter.id], theme, depth)));
  let palettes = chapterPalettes();
  const { blob, box, disc, line, fill, stroke, label } = createPen(ctx);

  let camera = 0;
  const up = (y: number) => VIEW_HEIGHT - (y - camera);

  function refresh() {
    theme = readTheme(ctx);
    palettes = chapterPalettes();
  }

  const paletteOfSection = (section: number) => palettes[Math.min(2, Math.floor(section / 4))][section % 4];
  /** The palette around the climber, crossing over at each boundary. */
  function paletteAt(metres: number): Palette {
    const { section, into } = chapterAt(metres);
    const now = paletteOfSection(section);
    return section === 0 || into > 60 ? now : blendPalettes(paletteOfSection(section - 1), now, smooth(into / 60));
  }

  // ---------------------------------------------------------------- scenery

  const PIECE = 150;
  /** One stretch of the tall thing each chapter grows at its sides, from y down to y + PIECE. */
  function piece(id: ChapterId, x: number, y: number, n: number, s: number, c: RGB, p: Palette) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, 1);
    ctx.lineCap = ctx.lineJoin = 'round';
    const wave = (t: number, phase: number, reach: number) => Math.sin(((n + t) * Math.PI * 2) / 2 + phase) * reach;
    const strand = (phase: number, reach: number, width: number, alpha = 1) => {
      ctx.beginPath();
      for (let i = 0; i <= 12; i++) { const px = wave(1 - i / 12, phase, reach); const py = (i / 12) * (PIECE + 2) - 1; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
      stroke(c, width, alpha);
    };
    if (id === 'initiation') {
      // A climbing stem: the place where a gene gets going.
      strand(0, 9, 9);
      for (const [t, side] of [[0.25, 1], [0.7, -1]] as const) {
        const bx = wave(1 - t, 0, 9); const by = t * PIECE; const reach = side * (40 + speck(n * 5 + side) * 14);
        ctx.beginPath(); ctx.moveTo(bx, by);
        ctx.quadraticCurveTo(bx + reach * 0.45, by - 34, bx + reach, by - 20);
        ctx.quadraticCurveTo(bx + reach * 0.6, by + 6, bx, by); fill(c);
      }
    } else if (id === 'elongation') {
      // The double helix, running straight up.
      strand(0, 30, 7); strand(Math.PI, 30, 7);
      for (let i = 0; i < 6; i++) {
        const t = (i + 0.5) / 6; const reach = wave(1 - t, 0, 30);
        if (Math.abs(reach) < 7) continue;
        line([-reach, t * PIECE], [reach, t * PIECE]); stroke(c, 4, 0.75);
      }
    } else if (id === 'chromatin') {
      // DNA wound on beads.
      strand(0, 20, 5);
      const by = PIECE / 2; const bx = wave(0.5, 0, 20);
      ctx.beginPath(); ctx.ellipse(bx, by, 44, 36, 0, 0, Math.PI * 2); fill(c);
      for (const dy of [-11, 9]) { ctx.beginPath(); ctx.ellipse(bx, by + dy, 45, 11, 0, 0.12, Math.PI - 0.12); stroke(p.low, 5, 0.75); }
    } else {
      // The tail that is written on at the end: one letter, over and over.
      strand(0, 14, 4, 0.8);
      const by = PIECE * 0.62; const bx = wave(0.38, 0, 14);
      line([bx - 24, by + 34], [bx, by - 34], [bx + 24, by + 34]); stroke(c, 10);
      line([bx - 14, by + 12], [bx + 14, by + 12]); stroke(c, 10);
    }
    ctx.restore();
  }

  function column(frame: Frame, x: number, rate: number, s: number, c: RGB, p: Palette) {
    const metres = Math.max(0, (camera + VIEW_HEIGHT / 2 - START) / UNITS_PER_METRE);
    const scroll = frame.still ? 0 : camera * rate;
    for (let n = Math.floor(scroll / PIECE) - 1; n * PIECE < scroll + VIEW_HEIGHT; n++) {
      // The chapter this piece passes through as it crosses the middle of the view.
      const y = n * PIECE;
      const at = frame.still ? metres : Math.max(0, ((y - VIEW_HEIGHT / 2) / rate + VIEW_HEIGHT / 2 - START) / UNITS_PER_METRE);
      piece(chapterAt(at).chapter.id, x, VIEW_HEIGHT - (y - scroll) - PIECE, n, s, c, p);
    }
  }

  function drawSky(frame: Frame, p: Palette) {
    const { still, clock } = frame;
    const sky = ctx.createLinearGradient(0, 0, 0, VIEW_HEIGHT);
    sky.addColorStop(0, css(p.sky)); sky.addColorStop(1, css(p.low));
    ctx.fillStyle = sky; ctx.fillRect(0, 0, WORLD_WIDTH, VIEW_HEIGHT);
    // The sun goes over once per lap.
    const lap = CHAPTER_METRES * CHAPTERS.length;
    const day = ((camera / UNITS_PER_METRE) % lap) / lap;
    disc(lerp(285, 150, day), 172 - Math.sin(day * Math.PI) * 84, 36); fill(p.sun, 0.9);
    const scroll = still ? 0 : camera * 0.12;
    const every = 210;
    for (let i = Math.floor(scroll / every) - 1; i * every < scroll + VIEW_HEIGHT + 60; i++) {
      const y = VIEW_HEIGHT - (i * every + speck(i + 71) * 110 - scroll);
      const drift = still ? 0 : (clock * (3 + speck(i) * 4)) % (WORLD_WIDTH + 160);
      const x = ((speck(i + 19) * WORLD_WIDTH + drift) % (WORLD_WIDTH + 160)) - 80;
      const s = 0.8 + speck(i + 43) * 0.6;
      ctx.beginPath();
      for (const [dx, dy, r] of [[-30, 0, 13], [-10, -9, 18], [14, -5, 15], [34, 1, 11]] as const) { ctx.moveTo(x + (dx + r) * s, y + dy * s); ctx.arc(x + dx * s, y + dy * s, r * s, 0, Math.PI * 2); }
      ctx.rect(x - 30 * s, y - s, 64 * s, 13 * s);
      fill(p.cloud, 0.75);
    }
  }

  /** The ground the first climb starts from. */
  function drawGround(p: Palette) {
    if (camera > 500) return;
    const hill = (base: number, height: number, wave: number, shift: number, color: RGB) => {
      ctx.beginPath(); ctx.moveTo(-5, VIEW_HEIGHT + 5);
      for (let x = -5; x <= WORLD_WIDTH + 15; x += 15) ctx.lineTo(x, base - height * (0.5 + 0.5 * Math.sin(x / wave + shift)));
      ctx.lineTo(WORLD_WIDTH + 15, VIEW_HEIGHT + 5); ctx.closePath(); fill(color);
    };
    hill(VIEW_HEIGHT - 34 + camera * 0.4, 62, 92, 1.1, p.far);
    hill(VIEW_HEIGHT - 6 + camera * 0.75, 40, 70, 3.4, p.mid);
  }

  // ------------------------------------------------------------------ rungs

  function drawRung(frame: Frame, rung: Rung, p: Palette) {
    const { state, still } = frame;
    const y = up(rung.y);
    if (y < -40 || y > VIEW_HEIGHT + 60) return;
    const x = rungX(rung, state.time);
    const w = rung.width;
    // It gives a little under a landing.
    const since = rung.landedAt === null ? 9 : state.time - rung.landedAt;
    const dip = still || since > 0.22 ? 0 : Math.sin((since / 0.22) * Math.PI) * 5;
    ctx.save();
    ctx.translate(x, y + dip);
    ctx.lineCap = ctx.lineJoin = 'round';
    const gloss = () => { line([-w / 2 + 8, 4], [w / 2 - 8, 4]); stroke(WHITE, 2.4, theme.dark ? 0.28 : 0.42); };
    if (rung.kind === 'solid') {
      box(-w / 2, 0, w, 13, 6.5); fill(p.rail); gloss();
    } else if (rung.kind === 'slider') {
      // The rail it runs on shows how far it goes.
      line([rung.home - x - rung.reach - w / 2 + 6, 6.5], [rung.home - x + rung.reach + w / 2 - 6, 6.5]); stroke(p.rail, 2, 0.3);
      box(-w / 2, 0, w, 13, 6.5); fill(p.rail);
      for (const side of [-1, 1]) { line([side * (w / 2 - 15), 3], [side * (w / 2 - 9), 6.5], [side * (w / 2 - 15), 10]); stroke(WHITE, 2.4, 0.8); }
    } else if (rung.kind === 'false-start') {
      const gone = rung.landedAt === null ? 0 : still ? 1 : Math.min(1, since / 0.55);
      if (gone < 1) for (const side of [-1, 1]) {
        ctx.save();
        ctx.globalAlpha = 1 - gone;
        ctx.translate(side * (w / 4 + gone * 14), gone * gone * 70); ctx.rotate(side * gone * 0.9);
        // Two halves that never quite met.
        ctx.beginPath(); ctx.moveTo(side * (w / 4), 0); ctx.lineTo(side * (-w / 4 + 1), 0); ctx.lineTo(side * (-w / 4 + 6), 5); ctx.lineTo(side * (-w / 4 + 2), 9); ctx.lineTo(side * (-w / 4 + 6), 13); ctx.lineTo(side * (w / 4), 13); ctx.closePath();
        fill(mix(p.rail, p.low, 0.42)); stroke(p.rail, 1.8);
        ctx.restore();
      }
    } else if (rung.kind === 'bead') {
      // DNA wound on a bead, with a round top.
      line([-w / 2 - 20, 26], [w / 2 + 20, 26]); stroke(p.rail, 3.4, 0.55);
      ctx.beginPath(); ctx.ellipse(0, 23, w / 2, 23, 0, 0, Math.PI * 2); fill(p.rail);
      for (const dy of [13, 27]) { ctx.beginPath(); ctx.ellipse(0, dy, w / 2 - 1.5, 7, 0, 0.1, Math.PI - 0.1); stroke(WHITE, 3, theme.dark ? 0.4 : 0.6); }
    } else {
      const open = bubbleOpenness(rung, state.time);
      ctx.setLineDash([5, 7]); box(-w / 2, 0, w, 17, 8.5); stroke(p.rail, 1.8, 0.45); ctx.setLineDash([]);
      if (open > 0) {
        const wide = w * (0.35 + 0.65 * open);
        box(-wide / 2, 0, wide, 17, 8.5); fill(mix(p.rail, p.low, 0.55), 0.35 + open * 0.6); stroke(p.rail, 2.6, 0.4 + open * 0.6);
        line([-wide / 2 + 9, 5], [wide / 2 - 9, 5]); stroke(WHITE, 2.2, 0.7 * open);
      }
    }
    if (rung.spring) {
      const press = still || since > 0.3 ? 0 : 1 - since / 0.3;
      const h = 17 - press * 9;
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.ellipse(0, -3 - (i * h) / 3, 11, 3.4, 0, 0, Math.PI * 2); stroke(theme.accent, 2.8); }
      box(-15, -h - 5, 30, 5.5, 2.7); fill(theme.accent);
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- pickups

  function drawPickups(frame: Frame) {
    const { state, still, clock } = frame;
    for (const base of state.bases) {
      const y = up(base.y) + (still ? 0 : Math.sin(clock * 3.4 + base.id) * 2.5);
      if (y < -20 || y > VIEW_HEIGHT + 20) continue;
      disc(base.x, y, 11.5); ctx.fillStyle = BASE_COLORS[base.base]; ctx.fill(); stroke(WHITE, 2, 0.75);
      letter(base.base, base.x, y + 1, 14);
    }
    for (const boost of state.boosts) {
      const y = up(boost.y) + (still ? 0 : Math.sin(clock * 2.6 + boost.id) * 3);
      if (y < -30 || y > VIEW_HEIGHT + 30) continue;
      disc(boost.x, y, 21 + (still ? 0 : Math.sin(clock * 5) * 1.5)); fill(theme.accent, 0.16); stroke(theme.accent, 1.8, 0.6);
      box(boost.x - 11, y - 15, 22, 30, 9); fill(theme.accent);
      ctx.lineCap = ctx.lineJoin = 'round';
      for (const dy of [-5, 3]) { line([boost.x - 5, y + dy + 3], [boost.x, y + dy - 2], [boost.x + 5, y + dy + 3]); stroke(WHITE, 2.8); }
    }
  }
  function letter(text: string, x: number, y: number, size: number) {
    ctx.fillStyle = '#fff'; ctx.font = `700 ${size}px ${theme.mono}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, x, y);
  }

  // ---------------------------------------------------------------- hazards

  const lit = (c: RGB) => (theme.dark ? mix(c, WHITE, 0.12) : c);
  function eyes(x: number, y: number, gap: number, r: number, frown = 0) {
    for (const side of [-1, 1]) {
      disc(x + side * gap, y, r); fill(WHITE);
      disc(x + side * gap, y + r * 0.2, r * 0.5); fill([34, 26, 34]);
      if (frown) { line([x + side * (gap + r), y - r - 2.4], [x + side * (gap - r), y - r + 0.8]); stroke([34, 26, 34], 2); }
    }
  }

  function drawHazard(frame: Frame, hazard: Hazard) {
    const { state, still, clock } = frame;
    const { x, kind } = hazard;
    const y = up(hazard.y);
    ctx.lineCap = ctx.lineJoin = 'round';
    if (kind === 'torpedo') {
      const left = hazard.rises - state.time;
      if (left > 0) {
        // The column it will come up, before it does.
        const beat = still ? 1 : 0.65 + 0.35 * Math.sin(clock * 16);
        const lane = ctx.createLinearGradient(0, VIEW_HEIGHT, 0, VIEW_HEIGHT * 0.3);
        lane.addColorStop(0, css(AMBER, 0.5 * beat)); lane.addColorStop(1, css(AMBER, 0));
        ctx.fillStyle = lane; ctx.fillRect(x - 21, VIEW_HEIGHT * 0.3, 42, VIEW_HEIGHT * 0.7);
        for (let i = 0; i < 3; i++) { const cy = VIEW_HEIGHT - 58 - i * 22 - (still ? 0 : (clock * 40) % 22); line([x - 9, cy + 7], [x, cy - 2], [x + 9, cy + 7]); stroke(lit(AMBER), 4, 0.9 - i * 0.25); }
        disc(x, VIEW_HEIGHT - 24, 16); fill(lit(AMBER)); ctx.fillStyle = '#fff'; ctx.font = `800 22px ${theme.font}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('!', x, VIEW_HEIGHT - 23);
        return;
      }
      // It chews as it comes, and leaves crumbs.
      const jaw = still ? 0.42 : 0.16 + 0.34 * Math.abs(Math.sin(clock * 15));
      for (let i = 0; i < 4; i++) { disc(x + Math.sin(i * 2.1 + clock * 9) * 6, y + 24 + i * 13, 4.4 - i * 0.8); fill(lit(AMBER), 0.6 - i * 0.13); }
      ctx.beginPath(); ctx.moveTo(x, y + 2); ctx.arc(x, y, HAZARD_RADIUS + 2, -Math.PI / 2 + jaw, -Math.PI / 2 - jaw + Math.PI * 2); ctx.closePath(); fill(lit(AMBER)); stroke(mix(AMBER, [20, 20, 30], 0.35), 2);
      eyes(x, y + 3, 6, 3.4, 1);
      return;
    }
    if (y < -HAZARD_RADIUS || y > VIEW_HEIGHT + 40) return;
    if (kind === 'lesion') {
      const spin = still ? 0 : Math.sin(clock * 2 + hazard.id) * 0.12;
      ctx.save(); ctx.translate(x, y); ctx.rotate(spin);
      ctx.beginPath();
      for (let i = 0; i < 18; i++) { const r = i % 2 ? HAZARD_RADIUS - 2 : HAZARD_RADIUS + 5; const a = (i / 18) * Math.PI * 2; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
      ctx.closePath(); fill(lit(CORAL)); stroke(lit(CORAL), 3);
      ctx.restore();
      eyes(x, y - 2, 5.5, 4, 1);
      line([x - 4, y + 7], [x + 4, y + 7]); stroke([34, 26, 34], 2);
      return;
    }
    // A machine passing through, with the line it keeps to.
    const color = lit(PLUM);
    ctx.setLineDash([3, 9]); line([10, y], [WORLD_WIDTH - 10, y]); stroke(color, 2, 0.4); ctx.setLineDash([]);
    const span = WORLD_WIDTH - HAZARD_RADIUS * 2;
    const heading = (hazard.phase + (state.time * hazard.rate) / span) % 2 < 1 ? 1 : -1;
    for (let i = 1; i < 4; i++) { line([x - heading * (17 + i * 8), y - 5 + (i % 2) * 10], [x - heading * (23 + i * 8), y - 5 + (i % 2) * 10]); stroke(color, 2.6, 0.6 - i * 0.14); }
    ctx.save(); ctx.translate(x, y); ctx.rotate(still ? 0 : clock * 3 * heading);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; disc(Math.cos(a) * 12, Math.sin(a) * 12, 7); fill(i % 2 ? color : mix(color, WHITE, 0.2)); }
    ctx.restore();
    disc(x, y, 10); fill(mix(color, [20, 20, 30], 0.2));
    eyes(x + heading * 2.5, y - 1, 4.4, 3.6, 1);
  }

  /** Something still above the picture is pointed out before it comes into it. */
  function drawWarnings(frame: Frame) {
    for (const hazard of frame.state.hazards) {
      if (hazard.kind === 'torpedo') continue;
      const above = -up(hazard.y) - HAZARD_RADIUS;
      if (above < 0 || above > 190) continue;
      const near = 1 - above / 190;
      const c = lit(hazard.kind === 'lesion' ? CORAL : PLUM);
      const s = 0.7 + near * 0.5;
      ctx.beginPath(); ctx.moveTo(hazard.x - 11 * s, 5); ctx.lineTo(hazard.x + 11 * s, 5); ctx.lineTo(hazard.x, 5 + 14 * s); ctx.closePath();
      ctx.lineJoin = 'round'; fill(c, 0.35 + near * 0.65); stroke(c, 3, 0.35 + near * 0.65);
    }
  }

  // ---------------------------------------------------------------- climber

  const BODY: readonly Point[] = [[-16, -5], [-19, -17], [-18, -29], [-14, -41], [-5, -42], [-1, -33], [4, -33], [9, -44], [17, -42], [20, -30], [19, -16], [15, -5], [6, -2], [-7, -2]];

  function drawTail(frame: Frame) {
    const { state, tail } = frame;
    if (!tail.length) return;
    const last = state.sequence.slice(-tail.length).reverse();
    ctx.lineCap = ctx.lineJoin = 'round';
    const points = [[state.player.x - frame.facing * 9, state.player.y + 9] as Point, ...tail].map(([x, y]) => [x, up(y)] as Point);
    blob(points, false); stroke(theme.ink, 2.2, 0.5);
    for (let i = last.length - 1; i >= 0; i--) {
      const [x, y] = points[i + 1];
      disc(x, y, 7.4); ctx.fillStyle = BASE_COLORS[last[i]]; ctx.fill(); stroke(theme.bg, 1.4);
      letter(last[i], x, y + 0.5, 9.5);
    }
  }

  function drawClimber(frame: Frame, shift = 0) {
    const { state, still, clock, facing, sinceBounce } = frame;
    const { player } = state;
    const over = state.status === 'over';
    const coat = theme.dark ? mix(theme.accent, WHITE, 0.04) : mix(theme.accent, [70, 170, 110], 0.22);
    const shade = mix(coat, theme.dark ? [10, 30, 24] : theme.ink, 0.34);
    const belly = mix(coat, [250, 236, 206], theme.dark ? 0.5 : 0.66);
    const boosting = isBoosting(state);
    const rise = over ? 0 : Math.max(-1, Math.min(1, player.vy / 700));
    ctx.save();
    ctx.translate(player.x + shift, up(player.y));
    ctx.lineCap = ctx.lineJoin = 'round';
    if (over && !still && state.endedBy !== 'fall') {
      // Knocked up and over, then down out of the picture.
      const t = frame.sinceEnd;
      ctx.translate(facing * -36 * t, -260 * t + 640 * t * t); ctx.translate(0, -22); ctx.rotate(-facing * t * 5); ctx.translate(0, 22);
    }
    if (boosting) {
      for (const [dx, h] of [[-8, 26], [8, 26], [0, 40]] as const) {
        const flick = still ? 1 : 0.75 + 0.25 * Math.sin(clock * 40 + dx);
        ctx.beginPath(); ctx.moveTo(dx - 6, -4); ctx.quadraticCurveTo(dx, h * flick * 1.5, dx + 6, -4); fill(dx ? AMBER : theme.accent, dx ? 0.75 : 0.5);
      }
    }
    // Squash on landing, stretch on the way up.
    const squash = still ? 0 : Math.max(0, 1 - sinceBounce / 0.13);
    const breathe = state.status === 'ready' && !still ? Math.sin(clock * 3) * 0.025 : 0;
    ctx.rotate(still || over ? 0 : (player.vx / 335) * 0.16);
    ctx.scale(1 + squash * 0.16 - Math.abs(rise) * 0.05 - breathe, 1 - squash * 0.2 + Math.abs(rise) * 0.07 + breathe);
    ctx.scale(facing, 1);
    // Feet: tucked on the way up, reaching on the way down.
    const reach = over ? 6 : lerp(9, 3, (rise + 1) / 2);
    for (const side of [-1, 1]) {
      line([side * 8, -5], [side * (8 + (rise < 0 ? 2.5 : -1)), reach - 5]); stroke(shade, 5.5);
      line([side * (8 + (rise < 0 ? 2.5 : -1)), reach - 5], [side * (8 + (rise < 0 ? 2.5 : -1)) + 5, reach - 5]); stroke(shade, 5);
    }
    // Arms go up as it falls.
    for (const side of [-1, 1]) { line([side * 16, -18], [side * 24, -18 + rise * 9 - (rise < 0 ? 5 : -2)]); stroke(shade, 5); }
    // Two lobes with a groove between them, where a real polymerase holds the DNA.
    blob(BODY); fill(coat);
    ctx.beginPath(); ctx.ellipse(1.5, -12, 11, 9, 0, 0, Math.PI * 2); fill(belly);
    ctx.beginPath(); ctx.ellipse(-12, -34, 2.6, 4.4, 0.2, 0, Math.PI * 2); fill(WHITE, 0.25);
    const look = Math.max(-1.6, Math.min(1.6, -rise * 1.8));
    for (const ex of [-2.5, 10]) {
      if (over) { for (const [a, b] of [[-3, -3], [-3, 3]] as const) { line([ex + a, -24 + b], [ex - a, -24 - b]); stroke(WHITE, 2.4); } continue; }
      const shut = !still && clock % 3.1 < 0.11;
      ctx.beginPath(); ctx.ellipse(ex, -24, 5, shut ? 0.9 : 5.4, 0, 0, Math.PI * 2); fill(WHITE);
      if (!shut) { disc(ex + 1.4, -24 + look, 2.7); fill([24, 34, 38]); }
    }
    ctx.beginPath(); if (over) ctx.arc(4, -10.5, 3, Math.PI * 1.1, Math.PI * 1.9); else ctx.arc(4, -16, 3.6, Math.PI * 0.12, Math.PI * 0.88); stroke(shade, 2);
    if (state.capReady) {
      // The cap: worn while it is ready to be spent.
      ctx.save(); ctx.translate(1.5, -38); ctx.rotate(-0.08);
      ctx.beginPath(); ctx.moveTo(-17, 0); ctx.quadraticCurveTo(-15, -17, 1, -17); ctx.quadraticCurveTo(16, -17, 17, 0); ctx.closePath(); fill(AMBER);
      box(-18, -3, 44, 6, 3); fill(mix(AMBER, [90, 50, 10], 0.25));
      disc(1, -17, 3); fill(WHITE, 0.85);
      ctx.restore();
    }
    ctx.restore();
    const graced = state.time < state.graceUntil && !boosting;
    if (!over && (boosting || graced || frame.sinceSave < 0.5)) {
      const t = Math.min(1, frame.sinceSave / 0.5);
      const c = boosting ? theme.accent : AMBER;
      ctx.beginPath(); ctx.ellipse(player.x + shift, up(player.y + 21), 32 + (1 - t) * 30, 34 + (1 - t) * 30, 0, 0, Math.PI * 2);
      ctx.setLineDash([11, 8]); ctx.lineDashOffset = still ? 0 : -clock * 40; stroke(c, 2.6, 0.75); ctx.setLineDash([]);
    }
  }

  // ------------------------------------------------------------------ words

  /** Names the nearest thing this player has not met before, one at a time. */
  function drawLesson(frame: Frame, size: number) {
    const { state, teach } = frame;
    if (!teach.size || state.status === 'over') return;
    let best: { what: Lesson; x: number; y: number } | null = null;
    const offer = (what: Lesson, x: number, y: number, lift: number) => {
      const top = up(y);
      const place = top - lift;
      const body = up(state.player.y + 21);
      if (!teach.has(what) || top < 74 || top > VIEW_HEIGHT - 20 || (best && best.y > place)) return;
      if (Math.abs(place - body) < 46 && Math.abs(x - state.player.x) < 150) return;
      // Nor on the chapter's name, while that is up.
      if (frame.sinceChapter < 2.6 && Math.abs(place - 176) < 52) return;
      best = { what, x, y: place };
    };
    for (const hazard of state.hazards) offer(hazard.kind, hazard.x, hazard.kind === 'torpedo' ? camera + 120 : hazard.y, hazard.kind === 'torpedo' ? 0 : 36);
    if (!best) {
      for (const rung of state.rungs) {
        if (rung.y < state.player.y - 30) continue;
        if (rung.spring) offer('spring', rung.home, rung.y, 42);
        else if (rung.kind !== 'solid' && rung.landedAt === null) offer(rung.kind, rungX(rung, state.time), rung.y - (rung.kind === 'bead' ? 46 : 16), -20);
      }
      for (const boost of state.boosts) offer('boost', boost.x, boost.y, 40);
    }
    if (best) { const { what, x, y } = best as { what: Lesson; x: number; y: number }; label(LESSONS[what], x, y, WORLD_WIDTH, size, theme); }
  }

  function drawChapterName(frame: Frame) {
    const { state, still, sinceChapter } = frame;
    if (state.status === 'ready' || sinceChapter > 2.6) return;
    const { chapter, lap } = chapterAt(state.height);
    ctx.globalAlpha = still ? 1 : Math.min(1, sinceChapter / 0.25, (2.6 - sinceChapter) / 0.5);
    const y = 168 + (still ? 0 : (1 - smooth(sinceChapter / 0.4)) * 12);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = css(theme.ink);
    // An edge in the sky's colour, so nothing behind it cuts through the letters.
    ctx.strokeStyle = css(paletteAt(state.height).sky, 0.85); ctx.lineWidth = 9; ctx.lineJoin = 'round';
    const line = (text: string, size: number, at: number) => { ctx.font = `600 ${size}px ${theme.font}`; ctx.strokeText(text, WORLD_WIDTH / 2, at); ctx.fillText(text, WORLD_WIDTH / 2, at); };
    line(chapter.name, 36, y);
    if (lap) line(`Lap ${lap + 1}`, 18, y + 32);
    ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------------ frame

  function draw(frame: Frame) {
    const { state } = frame;
    const { player } = state;
    camera = state.cameraY;
    const p = paletteAt(state.height);
    const size = Math.max(15, 13 * frame.unit);
    ctx.save();
    drawSky(frame, p);
    column(frame, FAR_X, 0.28, 0.72, p.far, p);
    drawGround(p);
    column(frame, NEAR_X, 0.5, 1.1, p.mid, p);
    for (const rung of state.rungs) drawRung(frame, rung, p);
    drawPickups(frame);
    for (const hazard of state.hazards) if (hazard.alive) drawHazard(frame, hazard);
    ctx.lineCap = 'round';
    for (const shot of state.projectiles) { const y = up(shot.y); line([shot.x, y + 26], [shot.x, y + 10]); stroke(theme.accent, 4, 0.35); line([shot.x, y + 8], [shot.x, y - 6]); stroke(theme.accent, 6); }
    drawTail(frame);
    drawClimber(frame);
    // The two edges are one place, so a climber across them shows at both.
    if (player.x < 28) drawClimber(frame, WORLD_WIDTH);
    else if (player.x > WORLD_WIDTH - 28) drawClimber(frame, -WORLD_WIDTH);
    for (const s of frame.sparks) { ctx.globalAlpha = Math.max(0, s.life / s.max); disc(s.x, up(s.y), s.size); ctx.fillStyle = s.color; ctx.fill(); }
    ctx.globalAlpha = 1;
    drawWarnings(frame);
    drawLesson(frame, size);
    drawChapterName(frame);
    for (const note of frame.notes) { ctx.globalAlpha = Math.min(1, (note.life / note.max) * 2.5); label(note.text, WORLD_WIDTH / 2, 236, WORLD_WIDTH, size * 1.05, theme); }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  return { draw, refresh };
}
