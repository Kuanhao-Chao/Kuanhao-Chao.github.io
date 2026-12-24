import { describe, expect, it } from 'vitest';
import {
  BASES_PER_CAP,
  CHAPTERS,
  CHAPTER_METRES,
  PHYSICS,
  UNITS_PER_METRE,
  VIEW_HEIGHT,
  WORLD_WIDTH,
  bubbleIsOpen,
  chapterAt,
  createGame,
  fire,
  follow,
  goalsFor,
  isBoosting,
  pause,
  rungX,
  setSteering,
  start,
  step,
  type Cause,
  type GameState,
  type Hazard,
  type Rung,
  type RungKind,
} from './genomeJumper';

const DT = 1 / 120;
const LAP_UNITS = CHAPTERS.length * CHAPTER_METRES * UNITS_PER_METRE;
const SEEDS = Array.from({ length: 200 }, (_, i) => i * 7919 + 1);

const playing = (seed = 1): GameState => { const game = createGame(seed); start(game); return game; };
/** A game with nothing in it but the climber, high enough up that nothing scripted is near. */
const empty = (y = 400): GameState => {
  const game = playing();
  Object.assign(game, { rungs: [], bases: [], boosts: [], hazards: [] });
  Object.assign(game.player, { x: 210, y, vx: 0, vy: 0 });
  return game;
};
const advance = (game: GameState, seconds: number) => {
  for (let i = 0; i < Math.round(seconds / DT) && game.status === 'playing'; i++) step(game, DT);
};
const rung = (kind: RungKind, y: number, extra: Partial<Rung> = {}): Rung =>
  ({ id: 9001, kind, y, home: 210, reach: 0, phase: 0, width: 100, spring: false, landedAt: null, ...extra });
const hazard = (kind: Hazard['kind'], y: number, extra: Partial<Hazard> = {}): Hazard =>
  ({ id: 9100, kind, x: 210, y, phase: 0, rate: 0, rises: 0, alive: true, ...extra });

/** Everything the generator places in the first `units` of a seed's climb, by lifting a climber through it. */
function survey(seed: number, units: number) {
  const game = playing(seed);
  const rungs = new Map<number, Rung>();
  const hazards = new Map<number, Hazard>();
  const bases = new Map<number, GameState['bases'][number]>();
  const boosts = new Map<number, GameState['boosts'][number]>();
  while (game.player.y < units) {
    for (const item of game.rungs) rungs.set(item.id, item);
    for (const item of game.hazards) if (item.kind !== 'torpedo') hazards.set(item.id, item);
    for (const item of game.bases) bases.set(item.id, item);
    for (const item of game.boosts) boosts.set(item.id, item);
    game.player.y += 200;
    game.player.vy = 100;
    game.graceUntil = game.time + 1;
    game.player.x = 5;
    step(game, 0);
    if (game.status !== 'playing') throw new Error('the survey ended early');
  }
  const byHeight = <T extends { y: number }>(items: Map<number, T>) => [...items.values()].sort((a, b) => a.y - b.y).filter((item) => item.y < units);
  return { rungs: byHeight(rungs), hazards: byHeight(hazards), bases: byHeight(bases), boosts: byHeight(boosts) };
}
const metres = (y: number) => (y - 60) / UNITS_PER_METRE;
const SURVEYS = SEEDS.slice(0, 60).map((seed) => survey(seed, LAP_UNITS * 1.5));

describe('the climb', () => {
  it('has four chapters in order, then starts again harder', () => {
    expect(CHAPTERS.map((chapter) => chapter.name)).toEqual(['Initiation', 'Elongation', 'Chromatin traffic', 'Beyond the runway']);
    expect([0, 1, 2, 3, 4].map((i) => chapterAt(i * CHAPTER_METRES + 1)).map(({ lap, index }) => [lap, index])).toEqual([[0, 0], [0, 1], [0, 2], [0, 3], [1, 0]]);
    expect(chapterAt(CHAPTER_METRES * 1.5).into).toBeCloseTo(CHAPTER_METRES * 0.5);
  });

  it('is the same for the same seed however it is played', () => {
    const map = (seed: number, lift: number) => {
      const game = playing(seed);
      const seen = new Map<number, string>();
      while (game.cameraY < 9000) {
        Object.assign(game.player, { vy: lift, x: (game.time * 70) % WORLD_WIDTH });
        game.graceUntil = game.time + 1;
        game.collected += lift > 500 ? 1 : 0;
        step(game, DT);
        for (const item of game.rungs) seen.set(item.id, [item.kind, item.y, item.home, item.width, item.spring].join());
      }
      return [...seen].filter(([, text]) => Number(text.split(',')[1]) < 8000).map(([id, text]) => `${id}:${text}`).join('|');
    };
    expect(map(81, 300)).toBe(map(81, 700));
    expect(map(81, 300)).not.toBe(map(82, 300));
  });

  it('adds one kind of rung and one hazard per chapter on the first lap', () => {
    const first = { 'false-start': 0, slider: 1, bead: 2, bubble: 3 } as const;
    const threat = { lesion: 1, crosser: 2 } as const;
    for (const { rungs, hazards } of SURVEYS) {
      for (const item of rungs) if (item.kind !== 'solid' && metres(item.y) < CHAPTER_METRES * 4) expect(chapterAt(metres(item.y)).index).toBeGreaterThanOrEqual(first[item.kind]);
      for (const item of hazards) if (metres(item.y) < CHAPTER_METRES * 4) expect(chapterAt(metres(item.y)).index).toBeGreaterThanOrEqual(threat[item.kind as 'lesion']);
      for (const kind of Object.keys(first) as (keyof typeof first)[]) {
        const own = rungs.filter((item) => item.kind === kind && metres(item.y) < CHAPTER_METRES * 4 && chapterAt(metres(item.y)).index === first[kind]);
        expect(own.length, kind).toBeGreaterThanOrEqual(5);
      }
    }
  });

  it('opens every chapter with three plain rungs and no hazard', () => {
    for (const { rungs, hazards } of SURVEYS) for (let i = 1; i < 6; i++) {
      const from = 60 + i * CHAPTER_METRES * UNITS_PER_METRE;
      const opening = rungs.filter((item) => item.y >= from).slice(0, 3);
      expect(opening.map((item) => item.kind)).toEqual(['solid', 'solid', 'solid']);
      expect(hazards.filter((item) => item.y >= from && item.y <= opening[2].y)).toEqual([]);
    }
  });

  it('can always be climbed: the next rung that is sure to hold is within one jump', () => {
    const { jumpVelocity: v, gravity: g, maxSpeed, acceleration } = PHYSICS;
    for (const { rungs, hazards } of SURVEYS) {
      const blocked = new Set(hazards.filter((item) => item.kind === 'lesion').map((item) => rungs.find((r) => r.y < item.y && item.y - r.y < 40)?.id));
      const sure = rungs.filter((item) => item.kind !== 'bubble' && item.kind !== 'false-start' && !blocked.has(item.id));
      sure.slice(1).forEach((item, i) => {
        const from = sure[i];
        const rise = item.y - from.y;
        const spare = v * v - 2 * g * rise;
        expect(spare, `rise ${rise}`).toBeGreaterThan(0);
        const flight = (v + Math.sqrt(spare)) / g;
        const travel = maxSpeed * flight - (maxSpeed * maxSpeed) / (2 * acceleration);
        const apart = Math.abs(item.home - from.home) + item.reach + from.reach;
        const across = Math.min(WORLD_WIDTH / 2, apart) - from.width / 2 - item.width / 2;
        expect(across).toBeLessThan(travel);
      });
    }
  });

  it('keeps hazards apart, and out of the way of a spring', () => {
    for (const { rungs, hazards } of SURVEYS) {
      hazards.slice(1).forEach((item, i) => expect(item.y - hazards[i].y).toBeGreaterThan(150));
      for (const spring of rungs.filter((item) => item.spring)) {
        const top = spring.y + (PHYSICS.springVelocity ** 2) / (2 * PHYSICS.gravity);
        expect(hazards.filter((item) => item.y > spring.y && item.y < top)).toEqual([]);
      }
    }
  });

  it('holds enough for every goal', () => {
    for (const { rungs, hazards, bases } of SURVEYS) {
      const lap = <T extends { y: number }>(items: readonly T[]) => items.filter((item) => metres(item.y) < CHAPTER_METRES * 4);
      const own = <T extends { y: number }>(items: readonly T[], index: number) => lap(items).filter((item) => chapterAt(metres(item.y)).index === index);
      const goals = goalsFor(0);
      expect(own(bases, 0).length).toBeGreaterThanOrEqual(goals[0].target * 1.2);
      expect(own(hazards, 1).length).toBeGreaterThanOrEqual(goals[1].target);
      expect(own(rungs.filter((item) => item.kind === 'bead'), 2).length).toBeGreaterThanOrEqual(goals[2].target);
    }
  });

  it('uses uracil and never thymine, and opens the last chapter with AAUAAA', () => {
    for (const { bases } of SURVEYS.slice(0, 20)) {
      expect(new Set(bases.map((item) => item.base))).toEqual(new Set(['A', 'C', 'G', 'U']));
      const last = bases.filter((item) => metres(item.y) >= CHAPTER_METRES * 3);
      expect(last.slice(0, 6).map((item) => item.base).join('')).toBe('AAUAAA');
    }
  });

  it('ends Initiation with the boost that lets the polymerase go', () => {
    for (const { boosts } of SURVEYS) {
      const near = boosts.filter((item) => { const at = chapterAt(metres(item.y)); return at.index === 0 && at.into > CHAPTER_METRES * 0.8; });
      expect(near.length).toBeGreaterThanOrEqual(1);
    }
  });
});

describe('moving', () => {
  it('bounces by itself, and pausing stops everything', () => {
    const game = playing(2);
    step(game, DT);
    expect(game.player.vy).toBe(PHYSICS.jumpVelocity);
    pause(game);
    const before = JSON.stringify(game);
    step(game, DT);
    expect(JSON.stringify(game)).toBe(before);
  });

  it('speeds up, slows down and wraps round the edges', () => {
    const game = empty();
    setSteering(game, 1);
    advance(game, 0.1);
    expect(game.player.vx).toBeGreaterThan(0);
    setSteering(game, 0);
    advance(game, 0.2);
    expect(game.player.vx).toBe(0);
    game.player.x = WORLD_WIDTH - 1;
    game.player.vx = PHYSICS.maxSpeed;
    step(game, 0.02);
    expect(game.player.x).toBeLessThan(20);
  });

  it('goes to a finger and stays under it', () => {
    const game = empty(5000);
    follow(game, 330);
    for (let i = 0; i < 80; i++) { game.player.vy = 0; step(game, DT); }
    expect(Math.abs(game.player.x - 330)).toBeLessThan(4);
    expect(Math.abs(game.player.vx)).toBeLessThan(20);
    follow(game, null);
    step(game, DT);
    expect(game.target).toBeNull();
  });

  it('never moves the view down', () => {
    const game = empty(700);
    game.player.vy = 100;
    step(game, DT);
    const high = game.cameraY;
    expect(high).toBeGreaterThan(0);
    Object.assign(game.player, { y: high + 100, vy: -10 });
    step(game, DT);
    expect(game.cameraY).toBe(high);
  });

  it('can see a rung it has just left, so a missed jump can be taken again', () => {
    const apex = PHYSICS.jumpVelocity ** 2 / (2 * PHYSICS.gravity);
    const game = empty(5000);
    game.rungs = [rung('solid', 5000)];
    game.player.vy = -1;
    advance(game, 0.7);
    expect(game.player.y).toBeGreaterThan(5000 + apex * 0.7);
    expect(game.cameraY).toBeLessThan(5000 - 40);
  });
});

describe('rungs', () => {
  const land = (item: Rung, at: Partial<GameState['player']> = {}) => {
    const game = empty();
    game.rungs = [item];
    Object.assign(game.player, { y: item.y + 1, vy: -200, ...at });
    step(game, 0.01);
    return game;
  };

  it('holds only on the way down', () => {
    const game = land(rung('solid', 200), { y: 199, vy: 300 });
    expect(game.player.vy).toBeLessThan(300);
  });

  it('gives one bounce from a false start, then lets go', () => {
    const item = rung('false-start', 200);
    const game = land(item);
    expect(game.player.vy).toBe(PHYSICS.jumpVelocity);
    Object.assign(game.player, { y: 201, vy: -200 });
    step(game, 0.01);
    expect(game.player.vy).toBeLessThan(0);
  });

  it('slides a slider to and fro, the same way at the same moment in every run', () => {
    const item = rung('slider', 200, { reach: 60, phase: 1.2 });
    const spots = Array.from({ length: 50 }, (_, i) => rungX(item, i * 0.2));
    expect(Math.max(...spots) - Math.min(...spots)).toBeGreaterThan(90);
    for (const x of spots) expect(Math.abs(x - 210)).toBeLessThanOrEqual(60);
  });

  it('kicks the climber sideways off the shoulder of a bead', () => {
    const middle = land(rung('bead', 200, { width: 62 }));
    const right = land(rung('bead', 200, { width: 62 }), { x: 232 });
    const left = land(rung('bead', 200, { width: 62 }), { x: 188 });
    expect(Math.abs(middle.player.vx)).toBeLessThan(5);
    expect(right.player.vx).toBeGreaterThan(80);
    expect(left.player.vx).toBeLessThan(-80);
  });

  it('holds on an open bubble and drops through a closed one', () => {
    const item = rung('bubble', 200);
    const open = Array.from({ length: 200 }, (_, i) => i * 0.05).filter((t) => bubbleIsOpen(item, t));
    expect(open.length).toBeGreaterThan(100);
    expect(open.length).toBeLessThan(170);
    const at = (time: number) => { const game = empty(); game.time = time; game.rungs = [item]; Object.assign(game.player, { y: 201, vy: -200 }); step(game, 0.01); return game.player.vy; };
    expect(at(open[4])).toBe(PHYSICS.jumpVelocity);
    const closed = Array.from({ length: 200 }, (_, i) => i * 0.05).find((t) => !bubbleIsOpen(item, t) && !bubbleIsOpen(item, t + 0.02))!;
    expect(at(closed)).toBeLessThan(0);
  });

  it('throws the climber higher from a spring', () => {
    expect(land(rung('solid', 200, { spring: true })).player.vy).toBe(PHYSICS.springVelocity);
  });
});

describe('hazards', () => {
  const meet = (kind: Hazard['kind'], change: (game: GameState) => void = () => {}) => {
    const game = empty();
    game.hazards = [hazard(kind, 420)];
    change(game);
    step(game, DT);
    return game;
  };

  it('ends the run on contact, and says what did it', () => {
    for (const kind of ['lesion', 'crosser', 'torpedo'] as const) {
      const game = meet(kind);
      expect(game.status).toBe('over');
      expect(game.endedBy).toBe(kind);
    }
  });

  it('is cleared by landing on top of it, except a torpedo coming up from below', () => {
    const drop = (kind: Hazard['kind']) => {
      const game = empty(470);
      game.player.vy = -200;
      game.hazards = [hazard(kind, 420)];
      advance(game, 0.25);
      return game;
    };
    for (const kind of ['lesion', 'crosser'] as const) {
      const game = drop(kind);
      expect(game.status).toBe('playing');
      expect(game.cleared).toBe(1);
      expect(game.bonus).toBe(100);
      expect(game.player.vy).toBeGreaterThan(0);
    }
    expect(drop('torpedo').endedBy).toBe('torpedo');
  });

  it('is cleared by a shot, which needs a moment before the next', () => {
    const game = empty();
    game.hazards = [hazard('lesion', 540)];
    expect(fire(game)).toBe(true);
    expect(fire(game)).toBe(false);
    game.player.vy = 200;
    advance(game, 0.3);
    expect(game.cleared).toBe(1);
    expect(game.bonus).toBe(100);
    expect(fire(game)).toBe(true);
  });

  it('cannot hurt a boosting climber', () => {
    const game = meet('crosser', (g) => { g.boostUntil = g.time + 1; });
    expect(game.status).toBe('playing');
    expect(game.cleared).toBe(1);
  });

  it('sweeps a crosser from one side to the other', () => {
    const game = empty(5000);
    game.hazards = [hazard('crosser', 5200, { rate: 90 })];
    const spots: number[] = [];
    for (let i = 0; i < 1400; i++) { game.player.y = 5000; game.player.vy = 0; step(game, DT); spots.push(game.hazards[0].x); }
    expect(Math.min(...spots)).toBeLessThan(30);
    expect(Math.max(...spots)).toBeGreaterThan(WORLD_WIDTH - 30);
  });

  it('warns of a torpedo for a full second, then sends it straight up where the climber was', () => {
    const game = empty(60 + CHAPTER_METRES * 3.3 * UNITS_PER_METRE);
    const hold = () => { game.player.vy = 0; game.rungs = []; game.bases = []; game.boosts = []; game.hazards = game.hazards.filter((h) => h.kind === 'torpedo'); step(game, DT); };
    let warnedAt = -1; let column = 0; let rose = -1;
    for (let i = 0; i < 1200 && rose < 0; i++) {
      hold();
      const torpedo = game.hazards.find((item) => item.kind === 'torpedo');
      if (torpedo && warnedAt < 0) { warnedAt = game.time; column = torpedo.x; expect(torpedo.x).toBeCloseTo(game.player.x); game.player.x = 60; }
      if (torpedo && torpedo.y > game.cameraY + 20) rose = game.time;
    }
    expect(rose - warnedAt).toBeGreaterThan(1);
    expect(game.hazards.find((item) => item.kind === 'torpedo')!.x).toBe(column);
    // Long enough to pass, and too short for the next one to arrive.
    for (let i = 0; i < 150; i++) hold();
    expect(game.status).toBe('playing');
    expect(game.dodged).toBeGreaterThanOrEqual(1);
  });

  it('sends no torpedo before the last chapter of the first lap', () => {
    const game = empty(60 + CHAPTER_METRES * 2.5 * UNITS_PER_METRE);
    for (let i = 0; i < 1500; i++) { game.player.vy = 0; game.rungs = []; game.hazards = game.hazards.filter((h) => h.kind === 'torpedo'); step(game, DT); }
    expect(game.hazards).toEqual([]);
  });
});

describe('bases, caps and goals', () => {
  const give = (game: GameState, count: number) => {
    game.bases = Array.from({ length: count }, (_, i) => ({ id: 100 + i, x: game.player.x, y: game.player.y + 22, base: 'ACGU'[i % 4] as 'A' }));
    step(game, 0);
  };

  it('keeps the bases in the order they were collected, and scores a quick streak', () => {
    const game = empty();
    give(game, 7);
    expect(game.sequence.join('')).toBe('ACGUACG');
    expect(game.events.filter((event) => event.type === 'base').map((event) => event.points)).toEqual([25, 30, 35, 40, 45, 45, 45]);
    expect(game.bonus).toBe(265);
  });

  it('makes a cap from enough bases, and one is held at a time', () => {
    const game = empty();
    give(game, BASES_PER_CAP - 1);
    expect(game.capReady).toBe(false);
    give(game, 1);
    expect(game.capReady).toBe(true);
    expect(game.charge).toBe(0);
    give(game, BASES_PER_CAP);
    expect(game.capReady).toBe(true);
    expect(game.charge).toBe(0);
  });

  it('spends a cap on a hit, clears what did it, and gives a moment to recover', () => {
    const game = empty();
    game.capReady = true;
    game.hazards = [hazard('crosser', 420)];
    step(game, DT);
    expect(game.status).toBe('playing');
    expect(game.capReady).toBe(false);
    expect(game.hazards.filter((item) => item.alive)).toEqual([]);
    game.hazards = [hazard('lesion', game.player.y + 20, { id: 9 })];
    step(game, DT);
    expect(game.status).toBe('playing');
  });

  it('spends a cap on a fall, and throws the climber back into view', () => {
    const game = empty(5000);
    game.cameraY = 5100;
    game.player.vy = -500;
    game.capReady = true;
    step(game, DT);
    expect(game.status).toBe('playing');
    expect(game.player.vy).toBeGreaterThan(PHYSICS.jumpVelocity);
    advance(game, 0.3);
    expect(game.player.y).toBeGreaterThan(game.cameraY);
  });

  it('ends a fall without one', () => {
    const game = empty(5000);
    game.cameraY = 5100;
    game.player.vy = -500;
    step(game, DT);
    expect(game.status).toBe('over');
    expect(game.endedBy).toBe('fall');
  });

  it('counts each goal, pays for it once, and asks for more on the next lap', () => {
    const game = empty();
    give(game, goalsFor(0)[0].target + 3);
    expect(game.goals[0]).toMatchObject({ met: true });
    expect(game.goalsMet).toBe(1);
    expect(game.events.filter((event) => event.type === 'goal')).toHaveLength(1);
    game.player.y = 60 + LAP_UNITS + 200;
    game.player.vy = 1;
    step(game, DT);
    expect(game.goals.map((goal) => [goal.done, goal.met])).toEqual([[0, false], [0, false], [0, false], [0, false]]);
    goalsFor(1).forEach((goal, i) => expect(goal.target).toBeGreaterThan(goalsFor(0)[i].target));
  });

  it('boosts from a P-TEFb pickup, and keeps the climber safe while it lasts', () => {
    const game = empty();
    game.boosts = [{ id: 90, x: 210, y: 420 }];
    step(game, DT);
    expect(isBoosting(game)).toBe(true);
    const from = game.player.y;
    advance(game, 1);
    expect(game.player.y - from).toBeGreaterThan(500);
  });
});

/**
 * A scripted climber. It looks again every `react` seconds, picks the highest rung it can reach, and
 * lands `sloppy` units away from where it meant to. It does what a person does, not what a solver can.
 */
function climb(seed: number, skill: { react: number; sloppy: number; notice: number }, seconds: number) {
  const game = playing(seed);
  let noise = seed >>> 0;
  const random = () => { noise = (Math.imul(noise, 1664525) + 1013904223) >>> 0; return noise / 4294967296; };
  let next = 0;
  let aim = game.player.x;
  let sidestep = 0;
  const wrap = (dx: number) => ((dx + WORLD_WIDTH * 1.5) % WORLD_WIDTH) - WORLD_WIDTH / 2;
  while (game.status === 'playing' && game.time < seconds) {
    if (game.time >= next) {
      next = game.time + skill.react * (0.6 + random() * 0.8);
      const { x, y, vy } = game.player;
      const g = PHYSICS.gravity;
      const apex = y + (vy > 0 ? (vy * vy) / (2 * g) : 0);
      const threats = game.hazards.filter((h) => h.alive && h.y > game.cameraY - 60 && h.y < game.cameraY + VIEW_HEIGHT);
      let best = -Infinity;
      for (const item of game.rungs) {
        if (item.y > apex - 12 || item.landedAt !== null && item.kind === 'false-start') continue;
        const flight = (vy + Math.sqrt(Math.max(0, vy * vy + 2 * g * (y - item.y)))) / g;
        if (!(flight > 0.02) || (item.kind === 'bubble' && !bubbleIsOpen(item, game.time + flight))) continue;
        const at = rungX(item, game.time + flight);
        const dx = wrap(at - x);
        if (Math.abs(dx) - item.width / 2 > PHYSICS.maxSpeed * Math.max(0, flight - 0.1)) continue;
        if (threats.some((h) => h.kind !== 'torpedo' && Math.abs(h.y - item.y - 30) < 45 && Math.abs(wrap(h.x - at)) < 50)) continue;
        const worth = item.y - Math.abs(dx) * 0.15 + (item.spring ? 60 : 0) - (item.kind === 'false-start' ? 20 : 0);
        if (worth > best) { best = worth; aim = at + (random() + random() - 1) * skill.sloppy; }
      }
      const torpedo = threats.find((h) => h.kind === 'torpedo' && h.y < y + 40 && Math.abs(wrap(h.x - aim)) < 46);
      sidestep = torpedo && random() < skill.notice ? (wrap(aim - torpedo.x) >= 0 ? 1 : -1) * 48 + wrap(torpedo.x - aim) : 0;
      if (threats.some((h) => h.kind !== 'torpedo' && h.y > y + 40 && Math.abs(wrap(h.x - x)) < 22) && random() < skill.notice) fire(game);
    }
    const dx = wrap(aim + sidestep - game.player.x);
    setSteering(game, Math.abs(dx) < 9 ? 0 : dx);
    step(game, DT);
  }
  return game;
}

describe('what a climber can do', () => {
  it('lets a careful player see all four chapters on most seeds', () => {
    const runs = SEEDS.slice(0, 100).map((seed) => climb(seed, { react: 0.07, sloppy: 14, notice: 0.98 }, 150));
    const through = runs.filter((game) => game.height > CHAPTER_METRES * 4).length;
    expect(through).toBeGreaterThanOrEqual(75);
  });

  it('ends runs in different ways: no one cause takes more than 70 of 100', () => {
    for (const skill of [{ react: 0.16, sloppy: 46, notice: 0.7 }, { react: 0.12, sloppy: 34, notice: 0.8 }]) {
      const causes: Partial<Record<Cause, number>> = {};
      for (const seed of SEEDS.slice(0, 100)) {
        const game = climb(seed, skill, 400);
        if (game.endedBy) causes[game.endedBy] = (causes[game.endedBy] ?? 0) + 1;
      }
      const all = Object.values(causes);
      expect(all.reduce((a, b) => a + b, 0)).toBeGreaterThan(90);
      expect(Math.max(...all), JSON.stringify(causes)).toBeLessThanOrEqual(70);
      expect(Object.keys(causes).length).toBe(4);
    }
  });

  it('does not let anyone win by standing still or by only firing', () => {
    for (const seed of SEEDS) {
      const game = playing(seed);
      while (game.status === 'playing' && game.time < 60) { fire(game); step(game, DT); }
      expect(game.height).toBeLessThan(CHAPTER_METRES);
    }
  });
});
