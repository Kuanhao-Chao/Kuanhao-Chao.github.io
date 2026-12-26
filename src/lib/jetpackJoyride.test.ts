import { describe, expect, it } from 'vitest';
import * as jet from './jetpackJoyride';
import { DT, FLIGHTS, H, R, barAt, clearance, createGame, pauseGame, resultOf, setHold, startGame, step, type Bar, type FlightId, type GameState } from './jetpackJoyride';
import { flySeeing } from '../../scripts/lib/jetpackPilot.mjs';

const ALL: FlightId[] = [1, 2, 3, 4, 5, 6, 'endless'];
const begin = (flight: FlightId = 1, seed?: number, practice = false) => { const g = createGame({ flight, seed, practice }); startGame(g); return g; };
/** Plays with a rule for holding, for at most `seconds`. */
function play(g: GameState, hold: (g: GameState) => boolean, seconds = 150) {
  for (let i = 0; i < seconds * 60 && g.status === 'playing'; i++) { setHold(g, hold(g)); step(g, DT); }
  return g;
}
/** Keeps one height as well as the engine allows. */
const stay = (at: number) => (g: GameState) => g.vy > Math.max(-300, Math.min(300, (at - g.y) * 6));
/** An empty sky, for looking at one thing at a time. */
function empty(flight: FlightId = 'endless') {
  const g = begin(flight, 1);
  g.hazards = []; g.bases = []; g.powers = []; g.flows = []; g.builtTo = Infinity; g.shield = false;
  return g;
}
const post = (g: GameState, over: Partial<Bar> = {}): Bar => ({ id: 1, kind: 'bar', look: 'bar', x: g.d, y: g.y, half: 60, angle: Math.PI / 2, spin: 0, sway: 0, period: 1, phase: 0, closest: Infinity, passed: false, ...over });

describe('flying', () => {
  it('rises while held and falls when let go', () => {
    const g = empty();
    const from = g.y;
    setHold(g, true); for (let i = 0; i < 20; i++) step(g, DT);
    expect(g.y).toBeLessThan(from - 20);
    const top = g.y; setHold(g, false); for (let i = 0; i < 50; i++) step(g, DT);
    expect(g.y).toBeGreaterThan(top);
  });
  it('rests on the floor and the ceiling without harm', () => {
    for (const hold of [true, false]) {
      const g = play(empty(), () => hold, 3);
      expect(g.y).toBeCloseTo(hold ? R : H - R);
      expect(g.vy).toBe(0);
      expect(g.status).toBe('playing');
    }
  });
  it('does nothing before the start, while paused, or for a broken time step', () => {
    const g = createGame({ flight: 1 });
    step(g, DT); expect(g.d).toBe(0);
    startGame(g); step(g, NaN); step(g, -1); expect(g.d).toBe(0);
    step(g, DT); const at = g.d; expect(at).toBeGreaterThan(0);
    setHold(g, true); pauseGame(g); step(g, DT); expect(g.d).toBe(at);
    expect(g.hold).toBe(false);
  });
  it('is pushed by a current, which can still be flown against', () => {
    const heights = [-1, 0, 1].map((way) => {
      const g = empty(); g.flows = way ? [{ x: -100, end: 9999, push: way * jet.PUSH }] : [];
      g.vy = 0; for (let i = 0; i < 12; i++) step(g, DT); return g.y;
    });
    expect(heights[0]).toBeLessThan(heights[1]); expect(heights[1]).toBeLessThan(heights[2]);
    const g = empty(); g.flows = [{ x: -100, end: 9999, push: jet.PUSH }];
    expect(play(g, () => true, 2).y).toBeCloseTo(R);
  });
});

describe('dangers', () => {
  it('a bar hurts along its whole length, at the angle it is drawn', () => {
    const g = empty();
    for (const angle of [0, 0.6, Math.PI / 2, -0.9]) {
      const bar = post(g, { angle, half: 100 });
      const { x1, y1, x2, y2 } = barAt(bar, g.d);
      expect(Math.hypot(x2 - x1, y2 - y1)).toBeCloseTo(200);
      expect(clearance(bar, g.d, (y1 + y2) / 2)).toBeLessThan(0);
      expect(clearance({ ...bar, y: bar.y + 160 }, g.d, g.y)).toBeGreaterThan(0);
    }
  });
  it('a beam only hurts while it is on', () => {
    const g = empty();
    const beam = { id: 1, kind: 'beam', y: g.y, warnAt: g.d, onAt: g.d + 100, offAt: g.d + 200, closest: Infinity, passed: false } as const;
    expect(clearance(beam, g.d + 99, g.y)).toBe(Infinity);
    expect(clearance(beam, g.d + 100, g.y)).toBeLessThan(0);
    expect(clearance(beam, g.d + 200, g.y)).toBe(Infinity);
  });
  it('a missile follows until it locks, and then flies straight', () => {
    const g = empty();
    g.hazards = [{ id: 1, kind: 'missile', y: H / 2, warnAt: 0, lockAt: 250, goAt: 340, ahead: 760, closest: Infinity, passed: false }];
    const heights: number[] = [];
    play(g, (s) => { const m = s.hazards[0]; if (m && s.d > 250) heights.push(m.y); return stay(120)(s); }, 0.95);
    expect(Math.abs(heights[0] - 120)).toBeLessThan(60);
    expect(new Set(heights).size).toBe(1);
  });
  it('the shield takes one hit, then a moment of safety, then a hit ends the run', () => {
    const g = empty(); g.shield = true;
    const stick = () => { g.hazards = [post(g)]; step(g, DT); };
    stick(); expect([g.shield, g.status, g.hits]).toEqual([false, 'playing', 1]);
    stick(); expect(g.status).toBe('playing');
    g.safe = 0; stick(); expect(g.status).toBe('lost');
  });
  it('practice counts hits and never ends the run', () => {
    const g = begin(1, undefined, true);
    play(g, () => false);
    expect(g.hits).toBeGreaterThan(2);
    expect(g.status).toBe('won');
  });
  it('pays once for flying close', () => {
    const g = empty();
    g.hazards = [post(g, { x: g.d + 150, y: g.y + 60 + 7 + R + 10, half: 60 })];
    play(g, stay(g.y), 1.5);
    expect(g.near).toBe(1); expect(g.status).toBe('playing');
  });
});

describe('what you collect', () => {
  const put = (g: GameState, count: number, gold = false, off = 0) => { g.bases = Array.from({ length: count }, (_, i) => ({ id: i, x: g.d + 60 + i * 40, y: g.y + off, letter: 'A' as const, gold, gone: false })); };
  it('pays more for a row of bases, up to four times', () => {
    const g = empty(); put(g, 22); play(g, stay(g.y), 4);
    expect(g.taken).toBe(22); expect(g.chain).toBe(22); expect(jet.timesOf(g)).toBe(4);
  });
  it('a missed base ends the row, and a missed gold one does not', () => {
    const g = empty(); put(g, 6); play(g, stay(g.y), 1.3); expect(g.chain).toBe(6);
    put(g, 1, true, 200); play(g, stay(g.y), 0.6); expect(g.chain).toBe(6);
    put(g, 1, false, 200); play(g, stay(g.y), 0.6); expect(g.chain).toBe(0);
  });
  it('gold ones are counted apart', () => {
    const g = empty(); put(g, 2, true); play(g, stay(g.y), 1); expect([g.gold, g.taken]).toEqual([2, 2]);
  });
  it('a shield and a magnet do what they say', () => {
    const g = empty();
    g.powers = [{ id: 1, kind: 'shield', x: g.d + 50, y: g.y }, { id: 2, kind: 'magnet', x: g.d + 90, y: g.y }];
    play(g, stay(g.y), 0.5); expect(g.shield).toBe(true); expect(g.magnet).toBeGreaterThan(5);
    put(g, 5, false, 110); play(g, stay(g.y), 1.2); expect(g.taken).toBe(5);
  });
});

describe('the six flights', () => {
  it('each brings one danger the ones before it did not have', () => {
    const has = (flight: number) => { const g = jet.wholeCourse(flight); return new Set([...g.hazards.map((h) => (h.kind === 'bar' ? h.look : h.kind)), ...(g.flows.length ? ['flow'] : [])]); };
    const seen = new Set<string>();
    for (const [i, one] of FLIGHTS.entries()) {
      const now = has(i + 1);
      expect(now.has(one.brings), one.name).toBe(true);
      expect(seen.has(one.brings), one.name).toBe(false);
      for (const kind of now) seen.add(kind);
    }
  });
  it('bars stand at many angles, and some come in pairs', () => {
    const bars = jet.wholeCourse(1).hazards.filter((h): h is Bar => h.kind === 'bar');
    expect(new Set(bars.map((b) => Math.round(b.angle * 4))).size).toBeGreaterThan(5);
    expect(bars.some((a) => bars.some((b) => a !== b && Math.abs(a.x - b.x) < 60))).toBe(true);
  });
  it('is always the same course, whatever the player does', () => {
    for (const flight of ALL) {
      const [a, b] = [begin(flight, 5, true), begin(flight, 5, true)];
      play(a, () => false, 12); play(b, () => true, 12);
      const shape = (g: GameState) => g.hazards.map((h) => (h.kind === 'bar' ? [h.x, h.y, h.angle] : [h.kind]));
      expect(shape(a)).toEqual(shape(b));
    }
  });
  it('lasts between 35 and 70 seconds and is won at the exit', () => {
    for (let flight = 1; flight <= 6; flight++) {
      const g = play(begin(flight, undefined, true), () => false);
      expect(g.status).toBe('won'); expect(g.time).toBeGreaterThan(35); expect(g.time).toBeLessThan(70);
    }
  });
  it('has three goals, met only by a flight that is finished', () => {
    for (let flight = 1; flight <= 6; flight++) {
      const g = begin(flight); expect(g.goals).toHaveLength(3); expect(g.goals.every((goal) => !goal.met)).toBe(true);
    }
  });
  it('meets a goal in a real flight and never in practice', () => {
    const [real, practice]: GameState[] = [flySeeing(begin(1), { late: 0.1 }), flySeeing(begin(1, undefined, true), { late: 0.1 })];
    for (const g of [real, practice]) { expect(g.status).toBe('won'); expect(g.goals.some((goal) => goal.done >= goal.target)).toBe(true); }
    expect(real.goals.some((goal) => goal.met)).toBe(true);
    expect(practice.goals.some((goal) => goal.met)).toBe(false);
  });
  it('asks only for what the flight holds, with some to spare', () => {
    for (let flight = 1; flight <= 6; flight++) {
      const { bases, goals } = jet.wholeCourse(flight);
      const gold = bases.filter((base) => base.gold).length;
      for (const { kind, target } of goals) {
        if (kind === 'gold') expect(gold, `flight ${flight}`).toBeGreaterThan(target);
        if (kind === 'bases' || kind === 'row') expect(bases.length - gold, `flight ${flight}`).toBeGreaterThan(target * 1.3);
      }
    }
  });
});

/**
 * Looks for a way through a stretch, knowing only the physics and what hurts: it changes its mind six times
 * a second and keeps one flyer for each height and speed it can be at. It shares nothing with the course
 * builder's own test pilot.
 */
function wayThrough(g: GameState, from: number, end: number, y: number, vy: number): boolean {
  const near = g.hazards.filter((h) => (h.kind === 'bar' ? h.x + h.half + 60 > from && h.x - h.half - 60 < end : h.warnAt < end && (h.kind === 'beam' ? h.offAt : h.goAt + 900) > from));
  let flyers = [{ y, vy, aims: near.map((h) => h.y) }];
  for (let d = from; d < end && flyers.length; ) {
    const seen = new Map<string, (typeof flyers)[number]>();
    let at = d;
    for (const start of flyers) for (const hold of [false, true]) {
      const one = { ...start, aims: [...start.aims] };
      let alive = true;
      at = d;
      for (let i = 0; i < 10 && alive; i++) {
        at += jet.speedAt(g.flight, at) * DT;
        const push = g.flows.reduce((sum, flow) => sum + (at >= flow.x && at < flow.end ? flow.push : 0), 0);
        one.vy = Math.max(-jet.RISE, Math.min(jet.FALL, one.vy + (push + (hold ? -jet.LIFT : jet.GRAVITY)) * DT));
        one.y += one.vy * DT;
        if (one.y <= R || one.y >= H - R) { one.y = Math.max(R, Math.min(H - R, one.y)); one.vy = 0; }
        for (const [n, h] of near.entries()) {
          if (h.kind === 'missile' && at >= h.warnAt && at < h.lockAt) one.aims[n] += (one.y - one.aims[n]) * Math.min(1, 7 * DT);
          if (clearance(h.kind === 'missile' ? { ...h, y: one.aims[n] } : h, at, one.y) <= 0) { alive = false; break; }
        }
      }
      if (alive) seen.set(`${Math.round(one.y / 22)} ${Math.round(one.vy / 160)}`, one);
    }
    flyers = [...seen.values()];
    d = at;
  }
  return flyers.length > 0;
}

describe('a promise about every stretch', () => {
  const courses = [...FLIGHTS.map((_, i) => jet.wholeCourse(i + 1)), ...Array.from({ length: 25 }, (_, i) => jet.wholeCourse('endless', i + 1, 42000))];
  it('the computer flew it first, from the floor, the ceiling and in between', () => {
    for (const g of courses) { expect(g.stretches).toBeGreaterThan(13); expect(g.plain).toBe(0); }
  });
  it('a second search, which knows only the physics, finds a way too', () => {
    for (const g of courses.slice(0, 8)) for (const [i, { end, name }] of g.marks.entries()) {
      const from = i ? g.marks[i - 1].end : 0;
      for (const [y, vy] of [[R, 0], [H - R, 0], [H / 2, 0], [H * 0.3, -300], [H * 0.7, 300]]) expect(wayThrough(g, from, end, y, vy), `${g.flight} stretch ${i + 1}, ${name}, from ${Math.round(y)}`).toBe(true);
    }
  }, 60000);
  it('every pattern comes both ways up, so no height is the safe one', () => {
    const sides = new Map<string, Set<number>>();
    for (const g of courses.slice(6)) for (const { from, end, name } of g.marks) {
      // Where the danger of this stretch sits, above or below the middle.
      const inside = g.hazards.filter((h) => (h.kind === 'bar' ? h.x : h.kind === 'beam' ? h.onAt : h.lockAt) >= from && (h.kind === 'bar' ? h.x : h.kind === 'beam' ? h.onAt : h.lockAt) < end);
      const first = inside.find((h) => h.kind === 'bar' && Math.abs(h.y - H / 2) > 30);
      if (first) sides.set(name, (sides.get(name) ?? new Set()).add(Math.sign(first.y - H / 2)));
    }
    expect(sides.size).toBeGreaterThan(8);
    for (const [name, found] of sides) expect(found.size, name).toBe(2);
  });
  it('there is always time to change height, and never long to wait', () => {
    for (const g of courses) {
      for (let i = 1; i < g.marks.length; i++) {
        const { from, end } = g.marks[i];
        const speed = jet.speedAt(g.flight, from);
        expect((from - g.marks[i - 1].end) / speed).toBeGreaterThanOrEqual(0.6);
        expect((end - from) / speed).toBeLessThan(4.2);
      }
    }
  });
  it('doing nothing, only holding, or keeping any one height loses every flight', () => {
    for (const flight of ALL) for (const seed of flight === 'endless' ? [1, 2, 3, 4, 5, 6] : [0]) {
      const g = () => begin(flight, seed || undefined);
      expect(play(g(), () => false).status, `${flight} idle`).toBe('lost');
      expect(play(g(), () => true).status, `${flight} held`).toBe('lost');
      for (let y = 40; y < H; y += 40) expect(play(g(), stay(y)).status, `${flight} at ${y}`).toBe('lost');
    }
  }, 30000);
  it('a player who sees no further than a phone shows, a quarter second late, can win every flight', () => {
    for (let flight = 1; flight <= 6; flight++) {
      const g = flySeeing(begin(flight), { sees: 540, late: 0.2 });
      expect(g.status, `flight ${flight}`).toBe('won');
    }
  }, 60000);
});

describe('endless', () => {
  it('gets faster up to a limit and changes place', () => {
    expect(jet.speedAt('endless', 0)).toBeLessThan(jet.speedAt('endless', 10000));
    expect(jet.speedAt('endless', 1e6)).toBe(jet.speedAt('endless', 2e6));
    expect(jet.placeAt('endless', 0)).toBe(0); expect(jet.placeAt('endless', jet.PLACE)).toBe(1); expect(jet.placeAt('endless', jet.PLACE * 6)).toBe(0);
    expect(jet.placeAt(4, 99)).toBe(3);
  });
  it('never ends by itself', () => {
    const g = begin('endless', 3, true); play(g, () => false, 100); expect(g.status).toBe('playing');
  });
  it('can be flown for more than a minute by a player who only sees the screen', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) expect(flySeeing(begin('endless', seed), { sees: 540, late: 0.2, seconds: 65 }).time, `seed ${seed}`).toBeGreaterThan(64);
  }, 60000);
  it('has three goals of its own, judged when the run ends', () => {
    const g = begin('endless', 1); expect(g.goals.map((goal) => goal.kind)).toEqual(['places', 'bases', 'row']);
    flySeeing(g, { late: 0.1, seconds: 75 });
    const seen = g.goals[0]; expect(seen.done).toBe(6); expect(seen.done).toBe(seen.target); expect(seen.met).toBe(false);
    g.shield = false; g.safe = 0; g.hazards.push(post(g, { x: g.d + 3 })); step(g, DT);
    expect(g.status).toBe('lost'); expect(seen.met).toBe(true);
    const short = play(begin('endless', 1), () => false); expect(short.status).toBe('lost'); expect(short.goals.some((goal) => goal.met)).toBe(false);
  });
  it('sums up a run', () => {
    const g = play(begin('endless', 3), () => false); const r = resultOf(g);
    expect(r.score).toBe(g.score); expect(r.won).toBe(false); expect(r.score).toBeGreaterThan(0);
  });
});
