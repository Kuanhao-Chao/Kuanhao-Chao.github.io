import { describe, expect, it } from 'vitest';
import {
  ARCH_CLEARANCE,
  BASES_PER_REPAIR,
  DUCKING,
  GENE_LENGTH,
  PLACES,
  PLACE_LENGTH,
  PRACTICE,
  STANDING,
  createGame,
  dropFast,
  duck,
  goalProgress,
  jump,
  mulberry32,
  placeAt,
  playerHitbox,
  releaseDuck,
  releaseJump,
  speedAt,
  start,
  step,
  type DinoState,
  type Obstacle,
  type ObstacleKind,
} from './dino';

const DT = 1000 / 60;
const SEEDS = Array.from({ length: 200 }, (_, i) => i + 1);

/** An empty track, so one rule can be looked at by itself. */
function empty(seed = 7): DinoState {
  const state = createGame(seed);
  state.obstacles = [];
  state.bases = [];
  state.courseX = Number.POSITIVE_INFINITY;
  start(state);
  return state;
}
function put(state: DinoState, kind: ObstacleKind, ahead: number, width: number, height: number): Obstacle {
  const obstacle: Obstacle = {
    id: 900 + state.obstacles.length, kind, x: state.distance + state.runner.x + ahead, width, height, place: 0, passed: false,
  };
  state.obstacles.push(obstacle);
  return obstacle;
}
function run(state: DinoState, ticks: number, each?: (tick: number) => void) {
  for (let i = 0; i < ticks && state.status === 'playing'; i++) {
    each?.(i);
    step(state, DT);
  }
}
/** Highest point of a jump whose button is let go after `ticks`. */
function hop(ticks: number): { height: number; seconds: number } {
  const state = empty();
  jump(state);
  let height = 0;
  let airborne = 0;
  for (let i = 0; i < 90; i++) {
    if (i === ticks) releaseJump(state);
    step(state, DT);
    height = Math.max(height, state.groundY - state.runner.y);
    if (!state.runner.grounded) airborne++;
  }
  return { height, seconds: airborne / 60 };
}

describe('Dino Run: moving', () => {
  it('jumps higher the longer the button is held, up to a limit', () => {
    const tap = hop(0);
    const held = hop(60);
    expect(tap.height).toBeGreaterThan(70);
    expect(tap.height).toBeLessThan(90);
    expect(held.height).toBeGreaterThan(120);
    expect(held.height).toBeLessThan(140);
    expect(hop(8).height).toBeGreaterThan(tap.height);
    expect(held.seconds).toBeGreaterThan(tap.seconds + 0.1);
  });

  it('remembers a jump pressed just before landing', () => {
    const state = empty();
    jump(state);
    releaseJump(state);
    run(state, 60, () => {
      if (!state.runner.grounded && state.groundY - state.runner.y < 25 && state.runner.vy > 0 && !state.jumpBufferedMs) jump(state);
    });
    const early = empty();
    jump(early);
    releaseJump(early);
    run(early, 60);
    expect(state.jumps).toBe(2);
    expect(early.jumps).toBe(1);
  });

  it('drops fast when Down is pressed in the air, and lands already ducking', () => {
    const slow = empty();
    const fast = empty();
    jump(slow);
    jump(fast);
    run(slow, 18);
    run(fast, 18);
    dropFast(fast);
    let landed = 0;
    run(fast, 30, (i) => { if (fast.runner.grounded && !landed) landed = i; });
    expect(landed).toBeGreaterThan(0);
    expect(landed).toBeLessThan(10);
    expect(fast.runner.ducking).toBe(true);
    run(slow, 10);
    expect(slow.runner.grounded).toBe(false);
    releaseDuck(fast);
    expect(fast.runner.ducking).toBe(false);
  });

  it('is shorter while ducking', () => {
    const state = empty();
    expect(playerHitbox(state).height).toBe(STANDING.height);
    duck(state);
    expect(playerHitbox(state).height).toBe(DUCKING.height);
    expect(DUCKING.height).toBeLessThan(ARCH_CLEARANCE);
    expect(STANDING.height).toBeGreaterThan(ARCH_CLEARANCE);
  });
});

describe('Dino Run: obstacles', () => {
  it('lets no jump at all over an arch, and a duck under it', () => {
    for (let ahead = 20; ahead <= 420; ahead += 10) {
      for (const hold of [0, 4, 8, 60]) {
        const state = empty();
        put(state, 'splice-arch', ahead, 46, 0);
        jump(state);
        run(state, 140, (i) => { if (i === hold) releaseJump(state); });
        expect(state.status, `jumped an arch from ${ahead} holding ${hold}`).toBe('over');
      }
    }
    const ducked = empty();
    put(ducked, 'splice-arch', 200, 46, 0);
    duck(ducked);
    run(ducked, 140);
    expect(ducked.status).toBe('playing');
    expect(ducked.arches).toBe(1);
  });

  it('needs a held jump over a repeat stack and only a tap over a low block', () => {
    const clears = (kind: ObstacleKind, width: number, height: number, hold: number) => {
      for (let ahead = 40; ahead < 260; ahead += 4) {
        const state = empty();
        put(state, kind, ahead, width, height);
        jump(state);
        run(state, 120, (i) => { if (i === hold) releaseJump(state); });
        if (state.status === 'playing') return true;
      }
      return false;
    };
    expect(clears('variant-block', 34, 40, 0)).toBe(true);
    expect(clears('repeat-stack', 64, 64, 0)).toBe(false);
    expect(clears('repeat-stack', 80, 64, 60)).toBe(true);
  });

  it('falls through missing track, and leaps it', () => {
    const fell = empty();
    put(fell, 'track-gap', 160, 130, 0);
    run(fell, 140);
    expect(fell.status).toBe('over');
    expect(fell.endedBy).toBe('track-gap');
    const leapt = empty();
    put(leapt, 'track-gap', 160, 130, 0);
    run(leapt, 140, () => {
      const gap = leapt.obstacles[0];
      if (leapt.runner.grounded && !leapt.jumps && gap.x - leapt.distance - leapt.runner.x < 70) jump(leapt);
    });
    expect(leapt.status).toBe('playing');
    expect(leapt.gaps).toBe(1);
  });
});

describe('Dino Run: bases and repair', () => {
  it('earns one repair from enough bases, and spends it on the next mistake', () => {
    const state = empty();
    for (let i = 0; i < BASES_PER_REPAIR; i++)
      state.bases.push({ id: i, letter: 'A', x: state.distance + state.runner.x + 60 + i * 30, y: state.groundY - 30 });
    run(state, 90);
    expect(state.collected).toBe(BASES_PER_REPAIR);
    expect(state.repairReady).toBe(true);
    put(state, 'variant-block', 80, 34, 40);
    run(state, 90);
    expect(state.status).toBe('playing');
    expect(state.repairReady).toBe(false);
    expect(state.repairs).toBe(1);
    put(state, 'variant-block', 200, 34, 40);
    run(state, 90);
    expect(state.status).toBe('over');
  });

  it('repairs the track itself when it is spent over a gap', () => {
    const state = empty();
    state.repairReady = true;
    put(state, 'track-gap', 120, 150, 0);
    run(state, 160);
    expect(state.status).toBe('playing');
    expect(state.repairs).toBe(1);
    expect(state.runner.y).toBe(state.groundY);
  });
});

describe('Dino Run: the course', () => {
  it('names five places in the order they lie along a gene, then starts the next gene', () => {
    expect(PLACES.map((p) => p.id)).toEqual(['promoter', 'exon', 'intron', 'splice-site', 'poly-a']);
    expect(placeAt(0)).toMatchObject({ index: 0, lap: 0 });
    expect(placeAt(PLACE_LENGTH * 3 + 10)).toMatchObject({ index: 3, lap: 0 });
    expect(placeAt(GENE_LENGTH + 10)).toMatchObject({ index: 0, lap: 1 });
  });

  /** Everything a seed puts on the track over the first `length` units. */
  function course(seed: number, length: number) {
    const state = createGame(seed);
    start(state);
    const seen = new Map<number, Obstacle>();
    while (state.distance < length) {
      step(state, DT);
      state.status = 'playing';
      for (const o of state.obstacles) if (!seen.has(o.id)) seen.set(o.id, { ...o });
    }
    return [...seen.values()];
  }

  it('is the same for the same seed and different for another', () => {
    const key = (list: Obstacle[]) => list.map((o) => `${o.kind}@${Math.round(o.x)}`).join();
    expect(key(course(11, 9000))).toBe(key(course(11, 9000)));
    expect(key(course(11, 9000))).not.toBe(key(course(12, 9000)));
  });

  it('adds one new kind of obstacle per place, and that kind comes first there', () => {
    const introduced: (ObstacleKind | null)[] = ['variant-block', 'repeat-stack', 'splice-arch', 'track-gap', null];
    for (const seed of SEEDS.slice(0, 40)) {
      // The track is laid ahead of the runner, so the end of it already belongs to the next gene.
      const list = course(seed, GENE_LENGTH).filter((o) => o.x < GENE_LENGTH);
      const met = new Set<string>();
      for (let place = 0; place < 5; place++) {
        const here = list.filter((o) => o.place === place);
        expect(here.length, `seed ${seed}, ${PLACES[place].id}`).toBeGreaterThan(3);
        if (introduced[place]) {
          expect(here[0].kind).toBe(introduced[place]);
          expect(met.has(introduced[place]!)).toBe(false);
        }
        for (const o of here) met.add(o.kind);
        expect(met.size).toBe(Math.min(4, place + 1));
      }
    }
  });

  it('never gets faster than a phone player can see coming', () => {
    // A phone shows 600 units of track, and the runner stands 150 units in from the left.
    for (let d = 0; d < GENE_LENGTH * 6; d += 500) expect((600 - 150) / speedAt(d)).toBeGreaterThan(0.6);
    expect(speedAt(0)).toBeLessThan(speedAt(GENE_LENGTH));
    expect(speedAt(0, PRACTICE)).toBeLessThan(speedAt(0));
  });
});

/** Plays by looking at the next obstacle only, with a person's kind of timing. */
function play(seed: number, moves: { jump: boolean; duck: boolean }, until: number): DinoState {
  const state = createGame(seed);
  start(state);
  let release = 0;
  for (let i = 0; i < 60 * 240 && state.status === 'playing' && state.distance < until; i++) {
    const feet = state.distance + state.runner.x;
    const next = state.obstacles.find((o) => o.x + o.width > feet + 6);
    if (release && i >= release) { releaseJump(state); release = 0; }
    const away = next ? (next.x - feet - STANDING.width) / state.speed : 9;
    if (next?.kind === 'splice-arch' && moves.duck) {
      if (away < 0.22) { if (state.runner.grounded) duck(state); else dropFast(state); }
    } else {
      if (state.runner.ducking) releaseDuck(state);
      // A player who cannot duck tries to jump the arch; one who cannot jump tries to duck the block.
      if (next && moves.jump && state.runner.grounded) {
        const far = next.kind === 'repeat-stack' || next.kind === 'track-gap' || next.kind === 'splice-arch';
        if (away < (next.kind === 'track-gap' ? 0.06 : far ? 0.14 : 0.13)) { jump(state); release = i + (far ? 40 : 3); }
      } else if (next && !moves.jump && away < 0.2) duck(state);
    }
    step(state, DT);
  }
  return state;
}

describe('Dino Run: two moves are needed, and two are enough', () => {
  it('ends every run of a player who only jumps', () => {
    expect(SEEDS.filter((seed) => play(seed, { jump: true, duck: false }, GENE_LENGTH).status !== 'over')).toEqual([]);
  });
  it('ends every run of a player who only ducks', () => {
    expect(SEEDS.filter((seed) => play(seed, { jump: false, duck: true }, GENE_LENGTH).status !== 'over')).toEqual([]);
  });
  it('lets a player who does both clear all five places on every seed, without a repair', () => {
    const lost = SEEDS.map((seed) => play(seed, { jump: true, duck: true }, GENE_LENGTH)).filter((s) => s.status === 'over' || s.repairs);
    expect(lost.map((s) => `${s.seed}: ${s.endedBy} at ${Math.round(s.distance)}`)).toEqual([]);
  });
  it('takes about a minute to run one gene', () => {
    const seconds = play(1, { jump: true, duck: true }, GENE_LENGTH).elapsedMs / 1000;
    expect(seconds).toBeGreaterThan(45);
    expect(seconds).toBeLessThan(75);
  });
});

describe('Dino Run: goals', () => {
  it('sets three different goals per run, chosen by the seed', () => {
    for (const seed of SEEDS) {
      const goals = createGame(seed).goals;
      expect(goals).toHaveLength(3);
      expect(new Set(goals.map((g) => g.kind)).size).toBe(3);
    }
    expect(new Set(SEEDS.map((seed) => createGame(seed).goals.map((g) => g.label).join('|'))).size).toBeGreaterThan(8);
  });
  it('asks for more once a player has been further', () => {
    const reach = (best: number) => SEEDS.flatMap((seed) => createGame(seed, undefined, best).goals).filter((g) => g.kind === 'place');
    const furthest = (best: number) => Math.max(...reach(best).map((g) => g.target));
    expect(furthest(0)).toBeLessThan(PLACES.length);
    expect(Math.min(...reach(GENE_LENGTH).map((g) => g.target))).toBeGreaterThan(furthest(0));
  });
  it('counts towards a goal from the run itself, and never past it', () => {
    const state = empty();
    state.arches = 9;
    expect(goalProgress(state, { kind: 'arches', target: 5, label: '' })).toEqual({ done: 5, met: true });
    state.distance = PLACE_LENGTH * 2 + 5;
    expect(goalProgress(state, { kind: 'place', target: 3, label: '' })).toEqual({ done: 2, met: false });
  });
});

it('keeps its random numbers repeatable', () => {
  const a = mulberry32(5);
  const b = mulberry32(5);
  const first = Array.from({ length: 500 }, a);
  expect(first).toEqual(Array.from({ length: 500 }, b));
  expect(first.every((n) => n >= 0 && n < 1)).toBe(true);
  expect(mulberry32(6)()).not.toBe(first[0]);
});
