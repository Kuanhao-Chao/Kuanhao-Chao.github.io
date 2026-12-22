/**
 * The cell division scene, as pure geometry and time. No DOM and no WebGL: `divisionRenderer.ts`
 * uploads what this file builds, and its vertex shader follows `pointState` below.
 *
 * Every point rides a closed curve (a "row"). Each stage of division is a "form": one position for
 * every row and every place along it. The scene moves between forms by blending.
 *
 * How the loop closes. A dividing cell ends as two cells and the film starts with one, so the last
 * change follows a single daughter while the other fades out. That only looks seamless if the grown
 * daughter is the first frame again, point for point. Rows come in groups of four, two that go to
 * the left daughter (members 0 and 1) and two that go right (2 and 3), and the four share a speed,
 * a size and a phase. In a daughter, member 1 takes the place member 2 had in the parent, and the
 * other way round. So each daughter is a complete cell drawn with half the points, and when the
 * faded half returns, the drawing is the first frame with its points relabelled.
 */
export const DIVISION_STAGES = [
  {
    id: 'interphase',
    label: 'Interphase: the cell grows and copies its DNA',
    spread: 0,
    neck: 1,
    reach: [1.05, 1.05],
  },
  {
    id: 'prophase',
    label: 'Prophase: DNA packs into chromosomes',
    spread: 0,
    neck: 1,
    reach: [1.05, 1.05],
  },
  {
    id: 'metaphase',
    label: 'Metaphase: the chromosomes line up',
    spread: 0.12,
    neck: 1,
    reach: [1.11, 1],
  },
  {
    id: 'anaphase',
    label: 'Anaphase: the copies are pulled apart',
    spread: 0.7,
    neck: 0.9,
    reach: [1.44, 0.91],
  },
  {
    id: 'telophase',
    label: 'Telophase: two nuclei form',
    spread: 1.03,
    neck: 0.2,
    reach: [1.69, 0.92],
  },
  {
    id: 'two-cells',
    label: 'Two cells, each with a full copy',
    spread: 0,
    neck: 1,
    reach: [1.79, 0.87],
  },
] as const;

const HOLD = 3;
const CHANGE = 4;
const STEP = HOLD + CHANGE;
export const LOOP_SECONDS = DIVISION_STAGES.length * STEP;
/** Reduced motion, a saved pause and the static fallback show metaphase, the most readable form. */
export const STILL_SECONDS = 2 * STEP + 1.5;

/** How much of a change is spent letting some points start before others. */
export const STAGGER = 0.35;
export const MEMBERS = 4;
export const CHROMOSOMES = 8;
/** Half the volume of the parent. */
export const DAUGHTER_RADIUS = Math.cbrt(0.5);
/** Where the two daughters sit once they have separated. */
export const daughterCentre = 0.9;
const NUCLEUS = 0.44;

/** Chromosomes come in two tints, so it is easy to see that each daughter gets the same set. */
export const ROLES = [
  'membrane',
  'cytoplasm',
  'mitochondria',
  'envelope',
  'spindle',
  'chromatinA',
  'chromatinB',
] as const;

/** Opacity of each role at each stage, in ROLES order. The nuclear envelope really does dissolve. */
const OPACITY: readonly (readonly number[])[] = [
  [0.8, 0.45, 0.75, 0.62, 0.3, 0.8, 0.8],
  [0.8, 0.42, 0.62, 0.22, 0.55, 1, 1],
  [0.8, 0.36, 0.5, 0.05, 0.85, 1, 1],
  [0.8, 0.36, 0.5, 0.05, 0.8, 1, 1],
  [0.8, 0.4, 0.6, 0.5, 0.5, 0.9, 0.9],
  [0.8, 0.45, 0.75, 0.62, 0.3, 0.8, 0.8],
];

export interface DivisionNow {
  /** Forms being blended. `to` is 6 in the last change: the grown daughter, equal to form 0. */
  from: number;
  to: number;
  /** Progress of the change, 0 while a stage is held. */
  t: number;
  /** The stage to name on screen: it switches halfway through a change. */
  stage: number;
}

export function divisionAt(seconds: number): DivisionNow {
  const safe = Number.isFinite(seconds) ? seconds : 0;
  const local = ((safe % LOOP_SECONDS) + LOOP_SECONDS) % LOOP_SECONDS;
  const from = Math.min(DIVISION_STAGES.length - 1, Math.floor(local / STEP));
  const t = Math.min(1, Math.max(0, (local - from * STEP - HOLD) / CHANGE));
  return { from, to: from + 1, t, stage: (t < 0.5 ? from : from + 1) % DIVISION_STAGES.length };
}

export const smooth = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

/** Opacity per role right now. */
export function roleOpacity(now: DivisionNow): number[] {
  const to = OPACITY[now.to % OPACITY.length];
  return OPACITY[now.from].map((value, i) => mix(value, to[i], smooth(now.t)));
}

/** Points are drawn from this far away, in cell radii. */
export const EYE = 7;

/** The tilt of the division axis that lets two cells fill a space of w by h pixels. */
function tilt(w: number, h: number) {
  let [low, high] = [0.15, 0.62];
  for (let i = 0; i < 14; i++) {
    const mid = (low + high) / 2;
    // Turn further for as long as the width is what limits the size.
    if ((daughterCentre * Math.cos(mid) + 0.85) * h > (daughterCentre * Math.sin(mid) + 0.85) * w)
      low = mid;
    else high = mid;
  }
  return low;
}

/** How to look at the drawing now so that all of it fits in a space of w by h pixels. */
export function divisionView(w: number, h: number, seconds: number) {
  const { from, to, t } = divisionAt(seconds);
  const a = DIVISION_STAGES[from].reach;
  const b = DIVISION_STAGES[to % DIVISION_STAGES.length].reach;
  // Make room for the first points to move out, and wait for the last to move in.
  const extent = (axis: 0 | 1) => {
    const start = from === 5 || b[axis] > a[axis] ? 0 : STAGGER;
    const span = from === 5 ? 1 : 1 - STAGGER;
    return mix(a[axis], b[axis], smooth(clamp((t - start) / span)));
  };
  const [along, across] = [extent(0), extent(1)];
  const roll = tilt(w, h);
  // A slow turn that is side-on around metaphase, when the axis matters most.
  const turn = 2 * Math.PI * (seconds / LOOP_SECONDS - 2.6 / DIVISION_STAGES.length);
  return {
    yaw: 0.42 * Math.sin(turn),
    pitch: 0.16 + 0.05 * Math.sin(turn * 2),
    roll,
    // The drawing is as long as `along`, with ends as round as `across`.
    scale: Math.max(
      0.001,
      Math.min(
        w / 2 / ((along - across) * Math.cos(roll) + across),
        h / 2 / ((along - across) * Math.sin(roll) + across)
      )
    ),
  };
}

type Vec = [number, number, number];

function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The outline of a dividing cell, turned about the division axis and scaled to the volume of the
 * unit sphere: two round lobes `spread` apart from the centre, joined by a neck (both in units of the
 * lobe's radius). Spread 0 is a sphere, a neck of 1 a capsule, and a thin neck the last moment before
 * the cells part. `at(v)` spaces points evenly over the surface.
 */
export function outline(spread: number, neck: number) {
  const soft = Math.min(0.3, 1 - neck);
  const raw = (x: number) => {
    const lobe = Math.sqrt(Math.max(0, 1 - (Math.abs(x) - spread) ** 2));
    if (Math.abs(x) >= spread) return lobe;
    const blend = soft > 0 ? Math.max(0, soft - Math.abs(lobe - neck)) / soft : 0;
    return Math.max(lobe, neck) + (blend * blend * soft) / 4;
  };
  const end = 1 + spread;
  const N = 256;
  let volume = 0;
  const area = new Float64Array(N + 1);
  // Cosine spacing resolves the rounded tips.
  const xs = Array.from({ length: N + 1 }, (_, i) => -end * Math.cos((Math.PI * i) / N));
  for (let i = 0; i < N; i++) {
    const [r0, r1, dx] = [raw(xs[i]), raw(xs[i + 1]), xs[i + 1] - xs[i]];
    volume += (Math.PI * (r0 * r0 + r0 * r1 + r1 * r1) * dx) / 3;
    area[i + 1] = area[i] + (r0 + r1) * Math.hypot(dx, r1 - r0);
  }
  const k = Math.cbrt((4 * Math.PI) / 3 / volume);
  return {
    radius: (x: number) => (Math.abs(x) >= end * k ? 0 : k * raw(x / k)),
    at(v: number) {
      const want = clamp(v) * area[N];
      let lo = 0;
      let hi = N;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (area[mid] <= want) lo = mid;
        else hi = mid;
      }
      const f = (want - area[lo]) / Math.max(1e-12, area[hi] - area[lo]);
      const x = mix(xs[lo], xs[hi], f);
      return { x: k * x, r: k * raw(x) };
    },
  };
}

export interface DivisionRow {
  role: number;
  /** 0 and 1 go to the left daughter, 2 and 3 to the right. */
  member: number;
  /** Whole trips round the curve per loop, so the flow closes with everything else. */
  cycles: number;
  /** -1 for anything that is not chromatin. */
  chromosome: number;
  /** When in a change this row moves, 0 to 1. A chromosome shares one, so it moves as one body. */
  delay: number;
}

export const COLUMNS = 48;
export const FORMS = 7;

/** The place each member takes in a daughter: 1 and 2 swap. See the note at the top. */
const SWAP = [0, 2, 1, 3];

interface Blueprint {
  row: DivisionRow;
  /** x, y, z and the thickness of the curve at place u, for forms 0 to 4. */
  place(form: number, u: number): [number, number, number, number];
}

/** There and back along an open path, so that it closes. */
const pingPong = (u: number) => (u < 0.5 ? u * 2 : 2 - u * 2);

function blueprints(): Blueprint[] {
  const rnd = random(20261221);
  const between = (lo: number, hi: number) => lo + (hi - lo) * rnd();
  const profiles = DIVISION_STAGES.map((stage) => outline(stage.spread, stage.neck));
  const out: Blueprint[] = [];

  /** Adds four rows. `make` gets the member, and builds that member's geometry. */
  const group = (
    role: (typeof ROLES)[number],
    options: { cycles: number; chromosome?: number; delay?: number },
    make: (member: number, side: -1 | 1) => Blueprint['place']
  ) => {
    const delay = options.delay ?? rnd();
    for (let member = 0; member < MEMBERS; member++)
      out.push({
        row: {
          role: ROLES.indexOf(role),
          member,
          cycles: options.cycles,
          chromosome: options.chromosome ?? -1,
          delay,
        },
        place: make(member, member < 2 ? -1 : 1),
      });
  };
  const spin = () => (rnd() < 0.5 ? -1 : 1);

  /** Carries a point of the round cell to the same relative place in form `form`. */
  const carry = (form: number, [x, y, z]: Vec): Vec => {
    const depth = Math.hypot(x, y, z);
    if (depth < 1e-6) return [x, y, z];
    const edge = profiles[form].at((x / depth + 1) / 2);
    const across = Math.hypot(y, z) || 1;
    return [edge.x * depth, (y / across) * edge.r * depth, (z / across) * edge.r * depth];
  };

  /** A smooth closed squiggle, about one unit across. */
  const squiggle = (harmonics: number) => {
    const terms = Array.from({ length: harmonics }, (_, h) =>
      Array.from({ length: 6 }, () => between(-1, 1) / (h + 1) ** 0.6)
    );
    return (u: number): Vec => {
      const p: Vec = [0, 0, 0];
      terms.forEach((term, h) => {
        const angle = 2 * Math.PI * (h + 1) * u;
        const [c, s] = [Math.cos(angle), Math.sin(angle)];
        for (let axis = 0; axis < 3; axis++) p[axis] += (term[axis] * c + term[axis + 3] * s) / 2;
      });
      return p;
    };
  };
  const direction = (side: number): Vec => {
    const x = side * between(0.05, 0.98);
    const angle = between(0, 2 * Math.PI);
    const r = Math.sqrt(1 - x * x);
    return [x, r * Math.cos(angle), r * Math.sin(angle)];
  };

  // Cell membrane: rings about the division axis, each a little wavy so they do not read as stripes.
  const RINGS = 32;
  for (let q = 0; q < RINGS; q++)
    group('membrane', { cycles: spin() }, (member) => {
      const half = (q + (member % 2 ? 0.75 : 0.25)) / RINGS / 2;
      const v0 = member < 2 ? half : 0.5 + half;
      const start = rnd();
      const waves = 2 + Math.floor(rnd() * 3);
      const swing = between(0.006, 0.02);
      return (form, u) => {
        const angle = 2 * Math.PI * (u + start);
        const v = clamp(v0 + swing * Math.sin(waves * angle + start * 9), 0.0005, 0.9995);
        const { x, r } = profiles[form].at(v);
        return [x, r * Math.cos(angle), r * Math.sin(angle), 0.012];
      };
    });

  // Cytoplasm: loose loops that fill the space between nucleus and membrane.
  for (let q = 0; q < 6; q++)
    group('cytoplasm', { cycles: spin() }, (_, side) => {
      const centre = direction(side).map((c) => c * between(0.6, 0.72)) as Vec;
      const loop = squiggle(3);
      return (form, u) => {
        const s = loop(u);
        const p = centre.map((c, i) => c + 0.2 * s[i]) as Vec;
        const depth = Math.hypot(...p);
        const fit = Math.min(1, 0.92 / depth);
        return [...carry(form, p.map((c) => c * fit) as Vec), 0.045];
      };
    });

  // Mitochondria: short bent rods.
  for (let q = 0; q < 12; q++)
    group('mitochondria', { cycles: 2 * spin() }, (_, side) => {
      const out0 = direction(side);
      const centre = out0.map((c) => c * between(0.62, 0.82)) as Vec;
      const along = squiggle(1)(0);
      const size = Math.hypot(...along) || 1;
      const axis = along.map((c) => c / size) as Vec;
      const half = between(0.055, 0.095);
      const bend = between(-0.03, 0.03);
      const wide = between(0.017, 0.024);
      return (form, u) => {
        const angle = 2 * Math.PI * u;
        const l = Math.cos(angle);
        // Metaphase and anaphase clear the middle, where the spindle works.
        const push = form === 2 || form === 3 ? 1.1 : 1;
        const c = carry(form, centre.map((v) => v * push) as Vec);
        return [
          c[0] + axis[0] * half * l + bend * l * l,
          c[1] + axis[1] * half * l + wide * Math.sin(angle),
          c[2] + axis[2] * half * l + wide * Math.sin(angle) * 0.6,
          0.017,
        ];
      };
    });

  // Nuclear envelope: a sphere that comes apart in prophase and is remade twice in telophase.
  const SHELLS = 9;
  for (let q = 0; q < SHELLS; q++)
    group('envelope', { cycles: spin() }, (member, side) => {
      const half = (q + (member % 2 ? 0.75 : 0.25)) / SHELLS / 2;
      const v = member < 2 ? half : 0.5 + half;
      const start = rnd();
      const piece = direction(side);
      const drift = between(0.62, 0.86);
      return (form, u) => {
        const angle = 2 * Math.PI * (u + start);
        const x = 2 * v - 1;
        const r = Math.sqrt(1 - x * x);
        const shell: Vec = [x, r * Math.cos(angle), r * Math.sin(angle)];
        if (form === 0) return [...(shell.map((c) => c * NUCLEUS) as Vec), 0.008];
        if (form === 1) return [...(shell.map((c) => c * (NUCLEUS + 0.1)) as Vec), 0.05];
        // Fragments, scattered through the cytoplasm.
        const p = piece.map((c, i) => c * drift + shell[i] * 0.1) as Vec;
        return [...carry(form, p), 0.03];
      };
    });

  // Spindle. In interphase the same rows are the microtubules that fan out from the centrosome.
  const plate = Array.from({ length: CHROMOSOMES }, (_, c) => {
    // Eight places on a disc across the axis, spaced so that none hides another from the front.
    const y = -0.6 + (1.2 * c) / (CHROMOSOMES - 1);
    const z = (c % 2 ? 1 : -1) * 0.36 * Math.sqrt(1 - (y / 0.66) ** 2);
    return { y, z, tilt: between(-0.35, 0.35) };
  });
  const centrosome: Vec = [0.02, 0.53, 0.1];
  const poles: Vec[] = [centrosome, [0.52, 0.3, 0.12], [0.76, 0, 0], [1.04, 0, 0], [1.1, 0, 0]];
  const FIBRES = 24;
  for (let q = 0; q < FIBRES; q++) {
    // Half the fibres hold a chromosome, a quarter overlap in the middle, a quarter reach outward.
    const kind = q % 4 < 2 ? 'chromosome' : q % 4 === 2 ? 'overlap' : 'aster';
    group('spindle', { cycles: 3 * spin() }, (member, side) => {
      const c = ((q >> 2) * 4 + (q % 4) * 2 + (member % 2)) % CHROMOSOMES;
      const end = direction(rnd() < 0.5 ? -1 : 1).map((v) => v * 0.93) as Vec;
      const ray = direction(1);
      const round = between(0, 2 * Math.PI);
      const wide = between(0.14, 0.34);
      const jitter = () => between(-0.02, 0.02);
      const [jy, jz] = [jitter(), jitter()];
      return (form, u) => {
        const s = pingPong(u);
        if (form === 0) {
          // From the centrosome, round the nucleus, out towards the membrane.
          const p = centrosome.map((v, i) => mix(v, end[i], s)) as Vec;
          const depth = Math.hypot(...p);
          const clear = Math.max(1, (NUCLEUS + 0.06) / Math.max(0.05, depth));
          return [...(p.map((v) => v * clear) as Vec), 0.006];
        }
        const pole: Vec = [side * poles[form][0], poles[form][1], poles[form][2]];
        if (form === 1 || (kind === 'aster' && form < 4)) {
          const length = form === 1 ? 0.3 : 0.22;
          const p = pole.map((v, i) => v + (i === 0 ? side : 1) * ray[i] * length * s) as Vec;
          const depth = Math.hypot(...p);
          const limit = form === 3 ? 9 : 0.93;
          return [...(p.map((v) => v * Math.min(1, limit / depth)) as Vec), 0.008];
        }
        if (kind === 'chromosome' && form < 4) {
          const gather = form === 2 ? 1 : 0.8;
          const stop = side * (form === 2 ? 0.05 : 0.72);
          const bow = Math.sin(Math.PI * s) * 0.05;
          const { y, z } = plate[c];
          return [
            mix(pole[0], stop, s),
            (y * gather + jy) * s * (1 + bow),
            (z * gather + jz) * s * (1 + bow),
            0.006,
          ];
        }
        // Fibres from both poles overlap in the middle; as the cell pinches they become the midbody.
        const far = form === 4 ? 0.5 : pole[0] * side;
        const reach = form === 2 ? 0.3 : form === 3 ? 0.22 : 0.08;
        const x = side * mix(far, -reach, s);
        const swell = form === 4 ? 0.05 + 0.1 * (1 - s) ** 2 : wide * Math.cos((x / far) * 1.45);
        return [x, swell * Math.cos(round), swell * Math.sin(round), 0.006];
      };
    });
  }

  // Chromosomes: two copies of each, four strands of loose chromatin a copy per group member.
  const PER_CHROMOSOME = 4;
  for (let c = 0; c < CHROMOSOMES; c++) {
    const corner: Vec = [c & 1 ? 1 : -1, c & 2 ? 1 : -1, c & 4 ? 1 : -1];
    const territory = corner.map((v) => v * 0.17 + between(-0.05, 0.05)) as Vec;
    const length = 0.4 - 0.022 * c;
    // Where the two copies are joined, as a fraction along the chromosome from -1 to 1.
    const joint = between(-0.35, 0.35);
    const ring = (2 * Math.PI * (c + 0.5)) / CHROMOSOMES;
    const away = c % 2 ? 0.5 : 0.25;
    // Neighbours differ in tint, in the resting nucleus and along the plate.
    const tint = (c ^ (c >> 1) ^ (c >> 2)) & 1 ? 'chromatinB' : 'chromatinA';
    const early: Vec = [
      Math.cos(ring) * away * 1.05,
      Math.sin(ring) * away * 0.95,
      between(-0.2, 0.2),
    ];
    const turn = between(-0.7, 0.7);
    const delay = rnd();
    for (let strand = 0; strand < PER_CHROMOSOME; strand++) {
      const cycles = spin() * (1 + (strand % 2));
      group(tint, { cycles, chromosome: c, delay }, (member, side) => {
        const loose = squiggle(5);
        const winding = strand * 2 + (member % 2);
        return (form, u) => {
          if (form === 0) {
            const s = loose(u);
            const p = territory.map((v, i) => v + 0.24 * s[i]) as Vec;
            const depth = Math.hypot(...p) || 1;
            const held = (0.4 * Math.tanh(depth / 0.36)) / depth;
            return [...(p.map((v) => v * held) as Vec), 0.012];
          }
          // A strand winds up the rod and back down, so the points pack into a coil.
          const l = 2 * pingPong(u) - 1;
          const angle = 2 * Math.PI * (l * 2.5 + winding / 8 + (u < 0.5 ? 0 : 0.5 / 8));
          const reach = Math.abs(l - joint);
          const taper = Math.sqrt(Math.max(0, 1 - l ** 8)) * (0.55 + 0.45 * Math.min(1, reach * 4));
          const thick = 0.036 * taper;
          const arm = (l - joint) * (length / 2);
          // The copies touch at the joint and splay apart along the arms: an X.
          const splay = side * (0.028 + 0.062 * Math.min(1, reach) ** 1.4);
          const [ca, sa] = [Math.cos(angle) * thick, Math.sin(angle) * thick];
          if (form === 1) {
            const [ct, st] = [Math.cos(turn), Math.sin(turn)];
            const across = splay + ca;
            return [
              early[0] + across * ct - arm * st,
              early[1] + across * st + arm * ct,
              early[2] + sa,
              0.01,
            ];
          }
          const { y, z, tilt } = plate[c];
          const [ct, st] = [Math.cos(tilt), Math.sin(tilt)];
          if (form === 2) return [splay + ca, y + arm * ct - sa * st, z + arm * st + sa * ct, 0.01];
          // Pulled from the joint, so the arms trail behind it.
          const trail = Math.abs(arm) * 0.72;
          const up = arm * 0.62;
          return [
            side * (0.74 - trail) + ca,
            y * 0.8 + up * ct - sa * st,
            z * 0.8 + up * st + sa * ct,
            0.01,
          ];
        };
      });
    }
  }
  return out;
}

export interface DivisionModel {
  rows: DivisionRow[];
  /** One array per form: rows × COLUMNS × (x, y, z, thickness). */
  forms: Float32Array[];
  count: number;
  /** Per point: phase along its row, and three offsets inside the thickness of the curve, then size. */
  phase: Float32Array;
  offset: Float32Array;
  size: Float32Array;
}

/** `layers` points on every row. Drawing the first n layers is an even thinning of the whole. */
export function buildDivision(layers: number): DivisionModel {
  const steps = divisionSteps(layers);
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
  }
}

/** The same work in slices of a few milliseconds, so a page can stay responsive between them. */
export function* divisionSteps(layers: number): Generator<undefined, DivisionModel> {
  const plan = blueprints();
  const rows = plan.map((p) => p.row);
  const forms = Array.from({ length: FORMS }, () => new Float32Array(rows.length * COLUMNS * 4));
  const put = (form: number, row: number, column: number, p: ArrayLike<number>) =>
    forms[form].set(p, (row * COLUMNS + column) * 4);
  // Telophase keeps its own outline and midbody; everything else in it is already two small cells.
  const telophase = (row: DivisionRow) =>
    row.chromosome >= 0 || ROLES[row.role] === 'envelope' ? 0.6 : 0.74;
  const early = (row: DivisionRow) => {
    const name = ROLES[row.role];
    return name === 'membrane' || name === 'spindle';
  };
  for (const [r, { row, place }] of plan.entries()) {
    if (r % 48 === 47) yield;
    const side = row.member < 2 ? -1 : 1;
    const settled = plan[r - row.member + SWAP[row.member]].place;
    for (let column = 0; column < COLUMNS; column++) {
      const u = column / COLUMNS;
      for (let form = 0; form < 4; form++) put(form, r, column, place(form, u));
      const grown = settled(0, u);
      const shrink = (centre: number, scale: number) => [
        side * centre + grown[0] * scale,
        grown[1] * scale,
        grown[2] * scale,
        grown[3] * scale,
      ];
      put(4, r, column, early(row) ? place(4, u) : shrink(0.84, telophase(row)));
      put(5, r, column, shrink(daughterCentre, DAUGHTER_RADIUS));
      put(6, r, column, grown);
    }
  }

  const count = rows.length * layers;
  const phase = new Float32Array(count);
  const offset = new Float32Array(count * 3);
  const size = new Float32Array(count);
  const rnd = random(7);
  const groups = rows.length / MEMBERS;
  for (let layer = 0; layer < layers; layer++) {
    if (layer % 32 === 31) yield;
    for (let g = 0; g < groups; g++) {
      // The golden ratio keeps points even along a curve however many layers are drawn.
      const p = (layer * 0.6180339887 + g * 0.7548776662) % 1;
      const theta = 2 * Math.PI * rnd();
      const z = 2 * rnd() - 1;
      const r = Math.cbrt(rnd());
      const flat = Math.sqrt(1 - z * z);
      const s = 0.65 + 0.7 * rnd() ** 2;
      for (let m = 0; m < MEMBERS; m++) {
        const i = layer * rows.length + g * MEMBERS + m;
        phase[i] = p;
        offset.set([r * flat * Math.cos(theta), r * flat * Math.sin(theta), r * z], i * 3);
        size[i] = s;
      }
    }
  }
  return { rows, forms, count, phase, offset, size };
}

/** Opacity of the half that leaves with the other daughter, and whether it has come back yet. */
export function departure(t: number): { alpha: number; back: boolean } {
  const back = t >= 0.5;
  return { back, alpha: back ? smooth(clamp((t - 0.5) / 0.4)) : 1 - smooth(clamp(t / 0.4)) };
}

export interface DivisionPoint {
  x: number;
  y: number;
  z: number;
  /** 1 unless this point belongs to the daughter that leaves. Role opacity is separate. */
  alpha: number;
  size: number;
  role: number;
}

/**
 * Where point `i` is at a given time: the reference the vertex shader follows, without the drift and
 * swirl it adds (both vanish while a stage is held).
 */
export function pointState(model: DivisionModel, i: number, seconds: number): DivisionPoint {
  const { rows, forms, phase, offset, size } = model;
  const r = i % rows.length;
  const row = rows[r];
  const now = divisionAt(seconds);
  const local = ((seconds % LOOP_SECONDS) + LOOP_SECONDS) % LOOP_SECONDS;
  const turn = phase[i] + (row.cycles * local) / LOOP_SECONDS;
  const u = (turn - Math.floor(turn)) * COLUMNS;
  const c0 = Math.floor(u) % COLUMNS;
  const c1 = (c0 + 1) % COLUMNS;
  const f = u - Math.floor(u);
  const read = (form: number) => {
    const data = forms[form];
    const [a, b] = [(r * COLUMNS + c0) * 4, (r * COLUMNS + c1) * 4];
    const w = mix(data[a + 3], data[b + 3], f);
    return [0, 1, 2].map((k) => mix(data[a + k], data[b + k], f) + offset[i * 3 + k] * w);
  };
  let to = read(now.to);
  let from = read(now.from);
  let alpha = 1;
  let e = smooth(clamp((now.t - row.delay * STAGGER) / (1 - STAGGER)));
  if (now.from === 5) {
    // The view follows the left daughter, so growth is one motion for every point.
    e = smooth(now.t);
    if (row.member >= 2 && now.t > 0) {
      const { alpha: a, back } = departure(now.t);
      alpha = a;
      // Back inside the daughter we followed, in the places its own points leave free.
      if (back) from = to.map((v, k) => v * DAUGHTER_RADIUS - (k === 0 ? daughterCentre : 0));
      // Until then it slides out of view, as the other daughter is centred and enlarged.
      else to = from.map((v, k) => (v + (k === 0 ? daughterCentre : 0)) / DAUGHTER_RADIUS);
    }
  }
  return {
    x: mix(from[0], to[0], e),
    y: mix(from[1], to[1], e),
    z: mix(from[2], to[2], e),
    alpha,
    size: size[i],
    role: row.role,
  };
}
