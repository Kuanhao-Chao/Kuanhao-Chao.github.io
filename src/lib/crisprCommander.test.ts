import { describe, expect, it } from 'vitest';
import {
  CELL_FLANKS,
  LINE_Y,
  MEND_SECONDS,
  MISSIONS,
  POWERS,
  STRAND,
  chooseNext,
  chosenTarget,
  createGame,
  cutAlong,
  cutTarget,
  enzymesFor,
  explainMiss,
  isBlocked,
  markX,
  matchPam,
  pauseGame,
  setView,
  startGame,
  step,
  switchEnzyme,
  usePower,
  type CasType,
  type GameEvent,
  type GameState,
  type Target,
} from './crisprCommander';

const DESKTOP = { w: 1000, h: 562 };
const PHONE = { w: 600, h: 640 };
const DT = 1 / 60;

function play(mission: number | 'endless', seed = 7, view = DESKTOP): GameState {
  const state = createGame({ mission, seed });
  setView(state, view);
  startGame(state);
  return state;
}
function run(state: GameState, seconds: number, each?: (events: GameEvent[]) => void) {
  for (let t = 0; t < seconds && state.status === 'playing'; t += DT) {
    const events = step(state, DT);
    each?.(events);
  }
}
/** Puts one target of a kind on an otherwise empty board, half way down. */
function place(state: GameState, over: Partial<Target>): Target {
  state.queue.length = 0;
  state.targets.length = 0;
  const target: Target = {
    id: 900, kind: 'phage', x: 0.5, y: 0.45, left: 'GCAC', right: 'AGG', match: 'ACGTACGTACGTACGTACGTACG',
    cuts: [], needs: 1, mendsIn: 0, blocks: null, guard: 0, gesture: -1, ...over,
  };
  // A second one keeps the mission from ending.
  state.targets.push(target, { ...target, id: 901, x: 0.12, y: 0.1, kind: 'phage', left: 'GCAC', right: 'TGG', cuts: [], needs: 1, blocks: null });
  return target;
}
const types = (events: GameEvent[]) => events.map((event) => event.type);

describe('which enzyme can cut', () => {
  it('reads NGG on the right for Cas9 and TTTV on the left for Cas12a', () => {
    for (const pam of ['AGG', 'CGG', 'GGG', 'TGG']) expect(matchPam('SpCas9', pam)).toBe(true);
    for (const pam of ['AGA', 'TGC', 'GTT', 'TG', '']) expect(matchPam('SpCas9', pam)).toBe(false);
    for (const pam of ['TTTA', 'TTTC', 'TTTG']) expect(matchPam('AsCas12a', pam)).toBe(true);
    for (const pam of ['TTTT', 'TTCA', 'AGAT', 'TTT']) expect(matchPam('AsCas12a', pam)).toBe(false);
  });

  it('never gives the cell a PAM, because the repeats beside its own copies have none', () => {
    expect(CELL_FLANKS).toEqual({ left: 'AGAT', right: 'GTT' });
    expect(enzymesFor(CELL_FLANKS)).toEqual([]);
  });

  it('builds every target so that its letters say exactly what cuts it', () => {
    for (const mission of [...MISSIONS.keys(), 'endless' as const]) {
      for (let seed = 1; seed <= 12; seed++) {
        const state = play(mission === 'endless' ? mission : mission + 1, seed);
        const seen = new Map<number, Target>();
        state.health = 1e9;
        run(state, 70, () => { for (const target of state.targets) seen.set(target.id, { ...target }); });
        expect(seen.size).toBeGreaterThan(4);
        for (const target of seen.values()) {
          expect(target.left).toHaveLength(4);
          expect(target.right).toHaveLength(3);
          const open = enzymesFor(target);
          if (target.kind === 'cell') expect(open).toEqual([]);
          else if (target.kind === 'mender' || target.kind === 'giant') expect(open).toHaveLength(2);
          else expect(open.length).toBeGreaterThan(0);
          if (target.kind === 'blocker') expect(open).toEqual([target.blocks === 'SpCas9' ? 'AsCas12a' : 'SpCas9']);
        }
      }
    }
  });

  it('gives an escape mutant one PAM with a changed letter and one that still works', () => {
    const state = play(6, 3);
    const seen = new Map<number, Target>();
    state.health = 1e9;
    run(state, 70, () => { for (const target of state.targets) if (target.kind === 'escape') seen.set(target.id, target); });
    expect(seen.size).toBe(6);
    for (const { left, right } of seen.values()) {
      const open = enzymesFor({ left, right });
      expect(open).toHaveLength(1);
      const changed = open[0] === 'SpCas9' ? left : right;
      const wanted = open[0] === 'SpCas9' ? /^TTT[ACG]$/ : /^[ACGT]GG$/;
      expect(changed).not.toMatch(wanted);
      // One letter away from a real PAM, or it would not be a near miss.
      const letters = 'ACGT';
      const near = [...changed].some((_, i) => [...letters].some((letter) => wanted.test(changed.slice(0, i) + letter + changed.slice(i + 1))));
      expect(near).toBe(true);
    }
  });
});

describe('cutting', () => {
  it('cuts a target the swipe crosses, with the enzyme that fits, once per swipe', () => {
    const state = play(3);
    const target = place(state, { kind: 'giant', needs: 3, left: 'TTTA' });
    const x = target.x * DESKTOP.w;
    const y = target.y * DESKTOP.h;
    const swipe = { x1: x, y1: y - 60, x2: x, y2: y + 60, gesture: 1 };
    expect(types(cutAlong(state, swipe))).toContain('cut');
    expect(target.needs).toBe(2);
    expect(cutAlong(state, swipe)).toEqual([]);
    target.guard = 0;
    expect(types(cutAlong(state, { ...swipe, gesture: 2 }))).toContain('cut');
  });

  it('misses a swipe that passes above, below or beside', () => {
    const state = play(1);
    const target = place(state, {});
    const x = target.x * DESKTOP.w;
    const y = target.y * DESKTOP.h;
    const { w, h } = STRAND;
    for (const swipe of [
      { x1: x - 200, y1: y - h / 2 - 12, x2: x + 200, y2: y - h / 2 - 12 },
      { x1: x - 200, y1: y + h / 2 + 12, x2: x + 200, y2: y + h / 2 + 12 },
      { x1: x + w / 2 + 12, y1: y - 90, x2: x + w / 2 + 12, y2: y + 90 },
    ]) expect(cutAlong(state, { ...swipe, gesture: 5 })).toEqual([]);
    // A tap on it is a cut too, for anyone who cannot swipe.
    expect(types(cutAlong(state, { x1: x, y1: y, x2: x, y2: y, gesture: 6 }))).toContain('cut');
  });

  it('pays for a clean cut at the mark: three letters from an NGG, and at the far end from a TTTV', () => {
    const state = play(1);
    const target = place(state, {});
    const scale = STRAND.match / 20;
    const rightEnd = target.x * DESKTOP.w + STRAND.w / 2 - STRAND.right;
    expect(markX(target, 'SpCas9', DESKTOP)).toBeCloseTo(rightEnd - 3 * scale, 5);
    expect(rightEnd - markX(target, 'AsCas12a', DESKTOP)).toBeLessThan(STRAND.match / 4);

    const at = (x: number) => {
      const fresh = play(1);
      const strand = place(fresh, {});
      const y = strand.y * DESKTOP.h;
      const [cut] = cutAlong(fresh, { x1: x, y1: y - 50, x2: x, y2: y + 50, gesture: 1 });
      return { clean: cut.type === 'cut' && cut.clean, score: fresh.score };
    };
    const clean = at(markX(target, 'SpCas9', DESKTOP));
    const rough = at(target.x * DESKTOP.w - 30);
    expect(clean.clean).toBe(true);
    expect(rough.clean).toBe(false);
    expect(clean.score).toBe(150);
    expect(rough.score).toBe(100);
  });

  it('gives a fingertip more room than a mouse, and a tap only ever cuts the nearest strand', () => {
    const near = (touch: boolean) => {
      const state = play(1);
      const target = place(state, {});
      const x = markX(target, 'SpCas9', DESKTOP) + 24;
      const y = target.y * DESKTOP.h;
      const [cut] = cutAlong(state, { x1: x, y1: y - 50, x2: x, y2: y + 50, gesture: 1, touch });
      return cut.type === 'cut' && cut.clean;
    };
    expect([near(false), near(true)]).toEqual([false, true]);

    const state = play(1);
    const target = place(state, {});
    const below = target.y * DESKTOP.h + STRAND.h + 14;
    state.targets.push({ ...target, id: 903, y: below / DESKTOP.h, cuts: [] });
    const x = target.x * DESKTOP.w;
    const between = target.y * DESKTOP.h + STRAND.h / 2 + 6;
    const events = cutAlong(state, { x1: x, y1: between, x2: x, y2: between, gesture: 2, touch: true });
    expect(events.map((event) => event.type === 'cut' && event.target.id)).toEqual([900]);
  });

  it('costs time and the combo to swipe the cell’s own DNA, but never harms it', () => {
    const state = play(4);
    const target = place(state, { kind: 'cell', ...CELL_FLANKS });
    state.combo = 6;
    const events = cutTarget(state, target.id);
    expect(events).toEqual([expect.objectContaining({ type: 'miss', reason: 'cell' })]);
    expect(state.combo).toBe(0);
    expect(state.wasted).toBe(1);
    expect(state.health).toBe(100);
    expect(state.targets).toContain(target);
    // That enzyme is still busy; the other one is not.
    expect(state.busy.SpCas9).toBeGreaterThan(0.5);
    expect(state.busy.AsCas12a).toBe(0);
    expect(types(cutTarget(state, 901))).toEqual(['busy']);
    run(state, 1.2);
    expect(types(cutTarget(state, 901))).toContain('cut');
  });

  it('says what the letters say when the wrong enzyme is used', () => {
    const target = { kind: 'phage', left: 'GCAC', right: 'AGG', blocks: null } as Target;
    expect(explainMiss(target, 'AsCas12a', 'pam')).toBe('Cas12a needs TTTA, TTTC or TTTG on the left. This one starts GCAC.');
    expect(explainMiss({ ...target, left: 'TTTA', right: 'TGC' }, 'SpCas9', 'pam')).toBe('Cas9 needs a letter and then GG on the right. This one ends TGC.');
    expect(explainMiss({ ...target, kind: 'cell', ...CELL_FLANKS }, 'SpCas9', 'cell')).toContain('the cell’s own DNA');
    expect(explainMiss(target, 'SpCas9', 'blocked')).toContain('blocked');
  });

  it('raises the score with the combo, up to three times', () => {
    const state = play(1);
    const at = (combo: number) => {
      const target = place(state, {});
      state.combo = combo;
      const before = state.score;
      state.busy.SpCas9 = 0;
      const y = target.y * DESKTOP.h;
      const x = target.x * DESKTOP.w - 30;
      cutAlong(state, { x1: x, y1: y - 40, x2: x, y2: y + 40, gesture: combo + 100 });
      return state.score - before;
    };
    expect([0, 4, 9, 19, 60].map(at)).toEqual([100, 150, 200, 300, 300]);
  });
});

describe('phages that fight back', () => {
  it('mends a broken strand unless the second cut comes in time', () => {
    const state = play(5);
    const target = place(state, { kind: 'mender', needs: 2, left: 'TTTC', right: 'CGG' });
    expect(types(cutTarget(state, target.id))).toEqual(['half']);
    expect(target.mendsIn).toBeCloseTo(MEND_SECONDS);
    // The end that is already cut cannot be cut again.
    expect(types(cutTarget(state, target.id))).toEqual(['miss']);
    state.combo = 0;
    const seen: string[] = [];
    target.y = 0;
    run(state, MEND_SECONDS + 0.2, (events) => seen.push(...types(events)));
    expect(seen).toContain('mended');
    expect(target.needs).toBe(2);
    expect(target.cuts).toEqual([]);

    cutTarget(state, target.id);
    switchEnzyme(state, 'AsCas12a');
    expect(types(cutTarget(state, target.id))).toContain('cut');
    expect(state.targets).not.toContain(target);
  });

  it('blocks one enzyme everywhere until the phage that makes the blocker is cut', () => {
    const state = play(7);
    const target = place(state, { kind: 'blocker', left: 'TTTG', right: 'GTC', blocks: 'SpCas9' });
    expect(isBlocked(state, 'SpCas9')).toBe(true);
    expect(isBlocked(state, 'AsCas12a')).toBe(false);
    expect(cutTarget(state, 901)).toEqual([expect.objectContaining({ type: 'miss', reason: 'blocked' })]);
    switchEnzyme(state, 'AsCas12a');
    const events = cutTarget(state, target.id);
    expect(types(events)).toEqual(['cut', 'freed']);
    expect(isBlocked(state, 'SpCas9')).toBe(false);
  });

  it('makes the giant change which enzyme it blocks half way through, and rest between cuts', () => {
    const state = play(8);
    run(state, 4);
    const giant = state.targets.find((target) => target.kind === 'giant')!;
    expect(giant.blocks).toBe('SpCas9');
    const half = giant.needs / 2;
    switchEnzyme(state, 'AsCas12a');
    expect(types(cutTarget(state, giant.id))).toContain('cut');
    expect(cutTarget(state, giant.id)).toEqual([]);
    while (giant.needs > half) { giant.guard = 0; cutTarget(state, giant.id); }
    expect(giant.blocks).toBe('AsCas12a');
    giant.guard = 0;
    expect(types(cutTarget(state, giant.id))).toEqual(['miss']);
    switchEnzyme(state, 'SpCas9');
    while (giant.needs > 0) { giant.guard = 0; cutTarget(state, giant.id); }
    expect(state.targets).not.toContain(giant);
  });
});

describe('the board', () => {
  it.each([['desktop', DESKTOP], ['phone', PHONE]] as const)('never lets two strands overlap or hang off the edge on a %s', (_name, view) => {
    for (const mission of [1, 2, 3, 4, 5, 6, 7, 8, 'endless'] as const) {
      for (let seed = 1; seed <= 6; seed++) {
        const state = play(mission, seed, view);
        state.health = 1e9;
        run(state, 60, () => {
          for (const [i, a] of state.targets.entries()) {
            const half = (a.kind === 'giant' ? STRAND.giant : STRAND.w) / 2;
            expect(a.x * view.w - half).toBeGreaterThanOrEqual(0);
            expect(a.x * view.w + half).toBeLessThanOrEqual(view.w);
            for (const b of state.targets.slice(i + 1)) {
              const wide = half + (b.kind === 'giant' ? STRAND.giant : STRAND.w) / 2;
              const apart = Math.abs(a.x - b.x) * view.w >= wide || Math.abs(a.y - b.y) * view.h >= STRAND.h;
              if (!apart) throw new Error(`${mission}/${seed}: ${a.kind} over ${b.kind} at ${state.time.toFixed(2)} s`);
            }
          }
        });
      }
    }
  });

  it('lets the cell’s own DNA drift through unharmed and charges for a phage that gets in', () => {
    const state = play(4);
    place(state, { kind: 'cell', ...CELL_FLANKS, y: LINE_Y - 0.001 });
    run(state, 0.2);
    expect(state.health).toBe(100);
    place(state, { y: LINE_Y - 0.001 });
    state.combo = 3;
    run(state, 0.2);
    expect(state.health).toBe(100 - MISSIONS[3].breach);
    expect(state.combo).toBe(0);
  });

  it('does nothing while it is paused, or before it starts', () => {
    const state = play(3);
    run(state, 5);
    pauseGame(state);
    const frozen = JSON.stringify(state);
    for (let i = 0; i < 300; i++) step(state, DT);
    cutTarget(state, state.targets[0].id);
    cutAlong(state, { x1: 0, y1: 0, x2: 1000, y2: 560, gesture: 9 });
    switchEnzyme(state, 'AsCas12a');
    usePower(state, 'slow');
    expect(JSON.stringify(state)).toBe(frozen);
  });

  it('is the same mission for the same seed', () => {
    const list = (seed: number) => {
      const state = play(6, seed);
      state.health = 1e9;
      const seen: string[] = [];
      run(state, 40, () => { for (const t of state.targets) if (!seen.includes(`${t.id}${t.left}${t.right}`)) seen.push(`${t.id}${t.left}${t.right}`); });
      return seen.join();
    };
    expect(list(4)).toBe(list(4));
    expect(list(4)).not.toBe(list(5));
  });
});

describe('powers', () => {
  it('costs what it says, and never takes the energy when it cannot help', () => {
    const state = play(3);
    state.energy = 100;
    expect(types(usePower(state, 'slow'))).toEqual(['power']);
    expect(state.energy).toBe(100 - POWERS.slow.cost);
    expect(usePower(state, 'slow')).toEqual([]);
    state.energy = 100;
    expect(usePower(state, 'repair')).toEqual([]);
    state.health = 60;
    expect(types(usePower(state, 'repair'))).toEqual(['power']);
    expect(state.health).toBe(90);
    state.energy = POWERS.both.cost - 1;
    expect(usePower(state, 'both')).toEqual([]);
  });

  it('slows the fall, widens the cut, and lets both enzymes work at once', () => {
    const state = play(3);
    const target = place(state, { left: 'TTTA', right: 'GTC' });
    const fall = () => { const from = target.y; run(state, 0.5); return target.y - from; };
    const normal = fall();
    state.energy = 300;
    usePower(state, 'slow');
    expect(fall()).toBeLessThan(normal * 0.5);
    const above = target.y * DESKTOP.h - STRAND.h / 2 - 10;
    const near = { x1: target.x * DESKTOP.w, y1: above, x2: target.x * DESKTOP.w + 20, y2: above, gesture: 3 };
    expect(cutAlong(state, near)).toEqual([]);
    usePower(state, 'wide');
    usePower(state, 'both');
    expect(state.enzyme).toBe('SpCas9');
    expect(types(cutAlong(state, { ...near, gesture: 4 }))).toContain('cut');
  });
});

describe('playing with the keys alone', () => {
  it('starts on the target nearest the line and moves to the next one by place', () => {
    const state = play(3);
    place(state, {});
    state.targets.push({ ...state.targets[0], id: 902, x: 0.85, y: 0.2 });
    expect(chosenTarget(state)?.id).toBe(900);
    chooseNext(state, 1);
    expect(chosenTarget(state)?.id).toBe(902);
    chooseNext(state, 1);
    expect(chosenTarget(state)?.id).toBe(901);
    chooseNext(state, -1);
    expect(chosenTarget(state)?.id).toBe(902);
    state.targets.splice(state.targets.findIndex(({ id }) => id === 902), 1);
    expect(chosenTarget(state)?.id).toBe(900);
  });
});

/** Scripted players. A person needs time to read the letters, to switch, and to swipe. */
interface Habits { react: number; aim: number; only?: CasType }
function careful(state: GameState, { react, aim, only }: Habits, limit = 240) {
  let ready = react;
  let gesture = 1000;
  let nudge = 1;
  while (state.status === 'playing' && state.time < limit) {
    step(state, DT);
    if (state.status !== 'playing' || state.time < ready) continue;
    const threats = state.targets.filter((t) => t.kind !== 'cell' && t.y > 0.03);
    const can = (t: Target, e: CasType) => enzymesFor(t).includes(e) && !t.cuts.includes(e) && !isBlocked(state, e) && !state.busy[e] && t.guard <= 0;
    const enzymes = only ? [only] : (['SpCas9', 'AsCas12a'] as const);
    const rank = (t: Target) => (t.kind === 'blocker' ? 0.35 : 0) + (t.mendsIn > 0 ? 0.6 : 0) + (t.kind === 'giant' ? 0.3 : 0) + t.y;
    const pick = threats.filter((t) => enzymes.some((e) => can(t, e))).sort((a, b) => rank(b) - rank(a))[0];
    if (!pick) continue;
    const enzyme = enzymes.includes(state.enzyme) && can(pick, state.enzyme) ? state.enzyme : enzymes.find((e) => can(pick, e))!;
    const wait = enzyme === state.enzyme ? 0 : 0.2;
    switchEnzyme(state, enzyme);
    nudge = -nudge;
    const x = markX(pick, enzyme, state.view) + aim * nudge;
    const y = pick.y * state.view.h;
    cutAlong(state, { x1: x, y1: y - 45, x2: x, y2: y + 45, gesture: gesture++ });
    ready = state.time + react + wait;
  }
  return state;
}
function scribble(state: GameState) {
  let gesture = 5000;
  let next = 0;
  while (state.status === 'playing' && state.time < 240) {
    step(state, DT);
    if (state.time < next) continue;
    next = state.time + 0.25;
    if (gesture % 3 === 0) switchEnzyme(state, state.enzyme === 'SpCas9' ? 'AsCas12a' : 'SpCas9');
    const y = state.view.h * (0.1 + 0.8 * ((gesture * 0.37) % 1));
    cutAlong(state, { x1: 0, y1: y, x2: state.view.w, y2: y, gesture: gesture++ });
  }
  return state;
}
const seeds = [1, 2, 3, 4, 5, 6, 7, 8];

describe.each([['desktop', DESKTOP], ['phone', PHONE]] as const)('eight missions on a %s', (_name, view) => {
  it.each(MISSIONS.map((mission, i) => [i + 1, mission.name] as const))('%i. %s can be won, with every goal, by a careful player', (number) => {
    for (const seed of seeds) {
      const state = careful(play(number, seed, view), { react: 0.55, aim: 4 });
      expect(state.status, `seed ${seed}, health ${state.health}`).toBe('won');
      expect(state.goals.map((goal) => goal.met), `seed ${seed} ${JSON.stringify(state.goals)}`).toEqual([true, true, true]);
      expect(state.time).toBeLessThan(110);
    }
  });

  it('can still be won by someone slower, who aims less well', () => {
    for (const number of MISSIONS.keys()) {
      const wins = seeds.filter((seed) => careful(play(number + 1, seed, view), { react: 0.95, aim: 24 }).status === 'won').length;
      expect(wins, `mission ${number + 1}`).toBeGreaterThanOrEqual(6);
    }
  });

  it('is lost by doing nothing, by one enzyme alone wherever two are needed, and by scribbling', () => {
    for (const number of MISSIONS.keys()) {
      for (const seed of seeds.slice(0, 4)) {
        const idle = play(number + 1, seed, view);
        run(idle, 240);
        expect(idle.status, `idle, mission ${number + 1}`).toBe('lost');
        if (number + 1 >= 3) for (const only of ['SpCas9', 'AsCas12a'] as const)
          expect(careful(play(number + 1, seed, view), { react: 0.4, aim: 0, only }).status, `${only} only, mission ${number + 1}, seed ${seed}`).toBe('lost');
        if (number + 1 >= 4) {
          const wild = scribble(play(number + 1, seed, view));
          expect(wild.status === 'won' && wild.goals.every((goal) => goal.met), `scribbling, mission ${number + 1}`).toBe(false);
        }
      }
    }
    const wins = seeds.flatMap((seed) => [4, 5, 6, 7, 8].map((number) => scribble(play(number, seed, view)).status)).filter((status) => status === 'won').length;
    // Four swipes a second across the whole board, for as long as it takes: that must not be the way to play.
    expect(wins).toBeLessThan(40 / 3);
  });
});

describe('the giant', () => {
  it('takes even a quick player a while', () => {
    for (const seed of seeds.slice(0, 4)) expect(careful(play(8, seed), { react: 0.3, aim: 0 }).time).toBeGreaterThan(18);
  });
});

describe('endless', () => {
  it('adds each new kind in turn, gets faster, and brings a giant every fifth level', () => {
    const state = careful(play('endless', 11), { react: 0.35, aim: 2 }, 420);
    expect(state.level).toBeGreaterThanOrEqual(6);
    expect(state.met).toEqual(expect.arrayContaining(['phage', 'cell', 'mender', 'escape', 'blocker', 'giant']));
  });

  it('never brings a second giant while the first is there', () => {
    const state = play('endless', 5);
    state.level = 4;
    let most = 0;
    let since = 0;
    for (let t = 0; t < 120; t += DT) {
      state.health = 100;
      const events = step(state, DT);
      most = Math.max(most, state.targets.filter((target) => target.kind === 'giant').length);
      since = state.targets.some((target) => target.kind !== 'giant') ? 0 : since + DT;
      expect(since, `nothing came for ${since.toFixed(1)} s`).toBeLessThan(12);
      const phage = state.targets.find((target) => target.kind !== 'giant' && enzymesFor(target).some((enzyme) => !isBlocked(state, enzyme)) && target.y > 0.4);
      if (phage) { switchEnzyme(state, enzymesFor(phage).find((enzyme) => !isBlocked(state, enzyme))!); cutTarget(state, phage.id); }
      expect(events).toBeDefined();
    }
    expect(state.level).toBeGreaterThan(6);
    expect(most).toBe(1);
  });

  it('ends sooner for a slower player', () => {
    const last = (react: number) => seeds.map((seed) => careful(play('endless', seed), { react, aim: 10 }, 600).time).sort((a, b) => a - b)[4];
    const slow = last(1.1);
    expect(slow).toBeGreaterThan(40);
    expect(slow).toBeLessThan(last(0.6));
  });
});
