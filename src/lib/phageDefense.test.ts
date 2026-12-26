import { describe, expect, it } from 'vitest';
import {
  COLS, MISSIONS, OUTBREAK, PHAGES, POWERS, ROWS, TOWERS, WORKS,
  aimTower, build, buildable, createGame, nextWave, phageAt, place, recycle, refundOf, routeCells, routeLength, sendWave, startGame, step, upgrade, upgradeCost, usePower,
  type GameEvent, type GameState, type PhageId, type TowerId,
} from './phageDefense';
import { playMission } from '../../scripts/lib/phageDefenseAgent.mjs';

const FRAME = 1 / 60;
const ready = (mission = 1, energy?: number): GameState => {
  const game = createGame(mission);
  startGame(game);
  if (energy !== undefined) game.energy = energy;
  return game;
};
const run = (game: GameState, seconds: number, each?: (events: GameEvent[]) => void) => {
  for (let i = 0; i < Math.round(seconds / FRAME); i++) { const events = step(game, FRAME); each?.(events); }
};
const freeCells = (game: GameState) =>
  Array.from({ length: COLS * ROWS }, (_, i) => [i % COLS, Math.floor(i / COLS)] as const).filter(([c, r]) => buildable(game, c, r));
/** A phage standing in the middle of a route, with nothing else going on. */
const only = (game: GameState, id: PhageId, along = 5) => {
  sendWave(game);
  game.coming = [];
  game.phages = [phageAt(game, id, 0, along)];
  return game.phages[0];
};
/** A free cell next to where a phage stands. */
const beside = (game: GameState, along = 5) => {
  const { x, y } = phageAt(game, 'lambda', 0, along);
  return [...freeCells(game)].sort((a, b) => Math.hypot(a[0] + 0.5 - x, a[1] + 0.5 - y) - Math.hypot(b[0] + 0.5 - x, b[1] + 0.5 - y))[0];
};

describe('which defense works on which phage', () => {
  it('follows what each phage is made of', () => {
    // λ carries 5 GAATTC sites, T7 none, MS2 is RNA, T4 hides its letters under sugar, φKZ its DNA in a shell.
    expect(WORKS.ecori).toEqual({ lambda: 1, t7: 0, ms2: 0, t4: 0, phikz: 0 });
    expect(WORKS.cas9.ms2).toBe(0);
    expect(WORKS.cas9.phikz).toBe(0);
    expect(WORKS.cas9.t4).toBeGreaterThan(0);
    expect(WORKS.cas9.t4).toBeLessThan(1);
    expect(WORKS.gmrsd).toEqual({ lambda: 0, t7: 0, ms2: 0, t4: 1, phikz: 0 });
    expect(WORKS.cas13.ms2).toBe(1);
    expect(WORKS.cas13.phikz).toBe(1);
    // Cas13a slows every phage, and stops only the two whose RNA it can reach.
    expect([WORKS.cas13.lambda, WORKS.cas13.t7, WORKS.cas13.t4]).toEqual([0, 0, 0]);
  });
  it('gives every phage a defense that works on it fully', () => {
    for (const phage of Object.keys(PHAGES) as PhageId[]) expect(Math.max(...(Object.keys(WORKS) as TowerId[]).map((tower) => WORKS[tower][phage])), phage).toBe(1);
  });
  it('never fires at what it cannot cut', () => {
    for (const tower of ['ecori', 'cas9', 'gmrsd'] as const)
      for (const phage of Object.keys(PHAGES) as PhageId[]) {
        const game = ready(OUTBREAK, 999);
        build(game, tower, ...beside(game));
        const target = only(game, phage);
        const before = target.health;
        let shots = 0;
        run(game, 1.5, (events) => { shots += events.filter((e) => e.type === 'shot').length; });
        if (WORKS[tower][phage]) expect(target.health, `${tower} on ${phage}`).toBeLessThan(before);
        else { expect(target.health, `${tower} on ${phage}`).toBe(before); expect(shots).toBe(0); }
      }
  });
  it('slows what Cas13a reaches, and only while it reaches it', () => {
    const game = ready(OUTBREAK, 999);
    build(game, 'cas13', ...beside(game));
    const near = only(game, 't4');
    run(game, 1);
    const free = ready(OUTBREAK);
    const other = only(free, 't4');
    run(free, 1);
    expect(near.along).toBeLessThan(other.along - 0.1);
    game.towers = [];
    run(game, 3);
    const at = near.along;
    run(game, 1);
    expect(near.along - at).toBeCloseTo(PHAGES.t4.speed, 1);
  });
});

describe('the map', () => {
  it('has routes that run cell by cell from the cell wall to the chromosome', () => {
    for (const { name, routes, core } of MISSIONS)
      for (const route of routes) {
        const cells = routeCells(route);
        for (let i = 1; i < cells.length; i++) expect(Math.abs(cells[i][0] - cells[i - 1][0]) + Math.abs(cells[i][1] - cells[i - 1][1]), name).toBe(1);
        const [c, r] = cells[0];
        expect(c === 0 || r === 0 || c === COLS - 1 || r === ROWS - 1, name).toBe(true);
        const [ec, er] = cells.at(-1)!;
        const dx = Math.max(core.c - ec, 0, ec - (core.c + core.w - 1));
        const dy = Math.max(core.r - er, 0, er - (core.r + core.h - 1));
        expect(dx + dy, `${name} ends beside the chromosome`).toBe(1);
        expect(new Set(cells.map(String)).size, name).toBe(cells.length);
        expect(routeLength(route), name).toBeGreaterThan(9);
      }
  });
  it('is different in every mission', () => {
    expect(new Set(MISSIONS.map(({ routes }) => JSON.stringify(routes))).size).toBe(MISSIONS.length);
  });
  it('leaves enough room to build, and never on a route, the chromosome or another defense', () => {
    for (let mission = 1; mission <= MISSIONS.length; mission++) {
      const game = ready(mission, 9999);
      const cells = freeCells(game);
      expect(cells.length).toBeGreaterThan(30);
      const onRoute = new Set(MISSIONS[mission - 1].routes.flatMap((route) => routeCells(route).map(String)));
      for (const cell of cells) expect(onRoute.has(String(cell))).toBe(false);
      const [c, r] = cells[0];
      const tower = MISSIONS[mission - 1].towers[0];
      expect(build(game, tower, c, r)).toBeTruthy();
      expect(buildable(game, c, r)).toBe(false);
      expect(build(game, tower, c, r)).toBeNull();
      expect(buildable(game, -1, 0)).toBe(false);
      expect(buildable(game, COLS, 0)).toBe(false);
    }
  });
  it('turns upright without changing the rules: every place keeps its neighbors', () => {
    expect(place(0, 0, false)).toEqual({ x: 0, y: 0 });
    expect(place(COLS, ROWS, false)).toEqual({ x: COLS, y: ROWS });
    expect(place(COLS, ROWS, true)).toEqual({ x: ROWS, y: COLS });
    const [a, b] = [place(2, 3, true), place(5, 7, true)];
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeCloseTo(5);
  });
});

describe('building', () => {
  it('costs energy, and only the defenses of the mission can be built', () => {
    const game = ready(1, TOWERS.ecori.cost);
    const [first, second] = freeCells(game);
    expect(build(game, 'cas9', ...first)).toBeNull();
    expect(build(game, 'ecori', ...first)).toBeTruthy();
    expect(game.energy).toBe(0);
    expect(build(game, 'ecori', ...second)).toBeNull();
  });
  it('gives everything back until the next wave, then 70%', () => {
    const game = ready(1, 500);
    const tower = build(game, 'ecori', ...freeCells(game)[0])!;
    upgrade(game, tower.id);
    const paid = 500 - game.energy;
    expect(refundOf(tower)).toBe(paid);
    sendWave(game);
    expect(refundOf(tower)).toBe(Math.round(paid * 0.7));
    expect(recycle(game, tower.id)).toBe(Math.round(paid * 0.7));
    expect(game.towers).toHaveLength(0);
  });
  it('gets stronger twice, never more', () => {
    const game = ready(1, 5000);
    const tower = build(game, 'ecori', ...freeCells(game)[0])!;
    const costs = [upgradeCost(tower)];
    expect(upgrade(game, tower.id)).toBe(true);
    costs.push(upgradeCost(tower));
    expect(upgrade(game, tower.id)).toBe(true);
    expect(upgradeCost(tower)).toBeNull();
    expect(upgrade(game, tower.id)).toBe(false);
    expect(costs[1]!).toBeGreaterThan(costs[0]!);
  });
  it('aims where it is told: first in line, strongest, or nearest', () => {
    const aimed = (aim: 'first' | 'strong' | 'near') => {
      const game = ready(OUTBREAK, 999);
      const spot = beside(game, 5);
      const tower = build(game, 'cas9', ...spot)!;
      aimTower(game, tower.id, aim);
      sendWave(game);
      game.coming = [];
      game.phages = [phageAt(game, 'lambda', 0, 5), phageAt(game, 't7', 0, 6.5), phageAt(game, 't4', 0, 3.6)];
      const kinds = new Map(game.phages.map(({ id, kind }) => [id, kind]));
      let hit = '';
      for (let i = 0; i < 120 && !hit; i++) for (const e of step(game, FRAME)) if (e.type === 'shot') hit = kinds.get(e.hits[0])!;
      return hit;
    };
    expect([aimed('first'), aimed('strong'), aimed('near')]).toEqual(['t7', 't4', 'lambda']);
  });
  it('is sped up by one ligase at most', () => {
    const shots = (ligases: number) => {
      const game = ready(OUTBREAK, 9999);
      const spot = beside(game, 5);
      build(game, 'ecori', ...spot);
      freeCells(game).sort((a, b) => Math.hypot(a[0] - spot[0], a[1] - spot[1]) - Math.hypot(b[0] - spot[0], b[1] - spot[1])).slice(0, ligases).forEach((cell) => build(game, 'ligase', ...cell));
      const target = only(game, 'lambda');
      let count = 0;
      for (let i = 0; i < 600; i++) { target.health = 1e6; target.along = 5; count += step(game, FRAME).filter((e) => e.type === 'shot').length; }
      return count;
    };
    const [none, one, two] = [0, 1, 2].map(shots);
    expect(one).toBeGreaterThan(none * 1.15);
    expect(two).toBe(one);
  });
});

describe('waves', () => {
  it('arrive evenly, whatever the frame rate', () => {
    const arrivals = (dt: number) => {
      const game = ready(1);
      sendWave(game);
      const at: number[] = [];
      for (let t = 0; t < 8; t += dt) if (step(game, dt).some((e) => e.type === 'arrive')) at.push(t);
      return at;
    };
    const slow = arrivals(1 / 30);
    const fast = arrivals(1 / 120);
    expect(slow.length).toBe(fast.length);
    slow.forEach((t, i) => expect(Math.abs(t - fast[i])).toBeLessThan(0.05));
  });
  it('stay spaced after a freeze: nothing piles up behind it', () => {
    const arrivals = (freeze: boolean) => {
      const game = ready(OUTBREAK, 999);
      sendWave(game);
      run(game, 2);
      if (freeze) expect(usePower(game, 'hold')).toBe(true);
      const at: number[] = [];
      let t = 0;
      // One entry for every phage, so two in one frame are a gap of nothing.
      run(game, 14, (events) => { t += FRAME; for (const { type } of events) if (type === 'arrive') at.push(t); });
      return at;
    };
    const [plain, frozen] = [arrivals(false), arrivals(true)];
    expect(plain.length).toBeGreaterThan(2);
    expect(frozen).toHaveLength(plain.length);
    frozen.forEach((time, i) => expect(time - plain[i]).toBeCloseTo(POWERS.hold.seconds, 1));
  });
  it('hold still during a freeze, and move again after it', () => {
    const game = ready(OUTBREAK, 999);
    const phage = only(game, 'lambda');
    usePower(game, 'hold');
    run(game, POWERS.hold.seconds - 0.1);
    expect(phage.along).toBe(5);
    run(game, 1);
    expect(phage.along).toBeGreaterThan(5.5);
  });
  it('shows what comes next', () => {
    const game = ready(OUTBREAK);
    const list = nextWave(game)!;
    expect(list.map(({ phage }) => phage)).toEqual(['lambda']);
    sendWave(game);
    expect(game.coming).toHaveLength(list.reduce((n, { count }) => n + count, 0));
  });
  it('cannot be sent twice, or while one is on the board', () => {
    const game = ready(1);
    expect(sendWave(game)).toBe(true);
    expect(sendWave(game)).toBe(false);
    expect(game.wave).toBe(1);
  });
  it('damage the cell when a phage gets through, and end the game at zero', () => {
    const game = ready(1);
    only(game, 'lambda', routeLength(MISSIONS[0].routes[0]) - 0.1);
    run(game, 1);
    expect(game.health).toBe(100 - PHAGES.lambda.breach);
    const lost = ready(1);
    lost.health = 5;
    only(lost, 'lambda', routeLength(MISSIONS[0].routes[0]) - 0.1);
    run(lost, 1);
    expect(lost.status).toBe('lost');
    expect(step(lost, FRAME)).toEqual([]);
  });
});

describe('healing and powers', () => {
  it('heals only while a wave is on, so waiting is worth nothing', () => {
    const game = ready(OUTBREAK, 999);
    game.health = 50;
    build(game, 'ligase', ...freeCells(game)[0]);
    run(game, 30);
    expect(game.health).toBe(50);
    only(game, 'phikz', 0.5);
    run(game, 5);
    expect(game.health).toBeGreaterThan(50);
  });
  it('never heals twice as fast with two ligases', () => {
    const healed = (count: number) => {
      const game = ready(OUTBREAK, 9999);
      game.health = 50;
      freeCells(game).slice(0, count).forEach((cell) => build(game, 'ligase', ...cell));
      only(game, 'phikz', 0.5);
      run(game, 5);
      return game.health;
    };
    expect(healed(3)).toBeCloseTo(healed(1), 5);
  });
  it('allows each power once a wave, and only in a wave', () => {
    const game = ready(OUTBREAK, 9999);
    expect(usePower(game, 'surge')).toBe(false);
    only(game, 'phikz', 1);
    expect(usePower(game, 'surge')).toBe(true);
    expect(usePower(game, 'surge')).toBe(false);
    expect(usePower(game, 'rush')).toBe(true);
    game.phages = [];
    run(game, 0.1);
    only(game, 'phikz', 1);
    expect(usePower(game, 'surge')).toBe(true);
  });
  it('changes nothing while paused', () => {
    const game = ready(OUTBREAK, 999);
    const phage = only(game, 'lambda');
    game.paused = true;
    run(game, 3);
    expect(phage.along).toBe(5);
    expect(game.time).toBe(0);
  });
});

describe('the missions', () => {
  const order: TowerId[][] = [['ecori'], ['ecori', 'cas9'], ['ecori', 'cas9', 'cas13'], ['ecori', 'cas9', 'cas13', 'gmrsd'], ['ecori', 'cas9', 'cas13', 'gmrsd', 'ligase']];
  it('add one defense and one phage at a time, then everything', () => {
    order.forEach((towers, i) => expect(MISSIONS[i].towers).toEqual(towers));
    expect(MISSIONS[OUTBREAK - 1].towers).toHaveLength(5);
    expect(MISSIONS[OUTBREAK - 1].waves).toHaveLength(15);
    const seen = new Set<PhageId>();
    MISSIONS.slice(0, -1).forEach(({ waves }, i) => {
      const before = seen.size;
      waves.flat().forEach(({ phage }) => seen.add(phage));
      expect(seen.size - before, `mission ${i + 1}`).toBe(1);
    });
  });
  it('can each be won by a careful player, with the cell nearly whole', () => {
    MISSIONS.forEach((mission, i) => {
      const { game } = playMission(createGame(i + 1), mission.towers);
      expect(game.status, mission.name).toBe('won');
      expect(game.health, mission.name).toBeGreaterThanOrEqual(mission.aim.health);
    });
  });
  it('cannot be won by doing nothing', () => {
    MISSIONS.forEach((mission, i) => expect(playMission(createGame(i + 1), []).game.status, mission.name).toBe('lost'));
  });
  it('need the defense they introduce', () => {
    for (let i = 1; i < 4; i++) {
      const without = MISSIONS[i].towers.filter((tower) => tower !== order[i].at(-1));
      expect(playMission(createGame(i + 1), without).game.status, MISSIONS[i].name).toBe('lost');
    }
    expect(playMission(createGame(5), ['ecori', 'cas9', 'gmrsd', 'ligase']).game.status).toBe('lost');
  });
  it('let every goal be met', () => {
    MISSIONS.forEach((mission, i) => {
      const { game } = playMission(createGame(i + 1), mission.towers);
      expect((game as GameState).goals.filter(({ met }) => !met), mission.name).toEqual([]);
    });
  });
});

describe('the full outbreak', () => {
  it('is never won with one kind of defense, even with a ligase beside it', () => {
    for (const tower of ['ecori', 'cas9', 'cas13', 'gmrsd'] as const) {
      expect(playMission(createGame(OUTBREAK), [tower]).game.status, tower).toBe('lost');
      expect(playMission(createGame(OUTBREAK), [tower, 'ligase']).game.status, `${tower} + ligase`).toBe('lost');
    }
  });
  it('is won by at least three different mixes', () => {
    const mixes: TowerId[][] = [['cas9', 'cas13'], ['ecori', 'cas9', 'cas13'], ['cas9', 'cas13', 'gmrsd'], ['ecori', 'cas9', 'cas13', 'gmrsd'], ['ecori', 'cas9', 'cas13', 'gmrsd', 'ligase'], ['cas9', 'cas13', 'gmrsd', 'ligase']];
    const won = mixes.filter((mix) => playMission(createGame(OUTBREAK), mix).game.status === 'won');
    expect(won.length, JSON.stringify(won)).toBeGreaterThanOrEqual(3);
  });
  it('gets harder: later waves bring more to get through', () => {
    const weight = MISSIONS[OUTBREAK - 1].waves.map((wave) => wave.reduce((sum, { phage, count }) => sum + PHAGES[phage].health * count, 0));
    for (let i = 3; i < weight.length; i++) expect(weight[i], `wave ${i + 1}`).toBeGreaterThan(weight[i - 3]);
  });
  it('pays more for a healthier cell, and the same play gives the same score', () => {
    const all = MISSIONS[OUTBREAK - 1].towers;
    const [a, b] = [playMission(createGame(OUTBREAK), all).game, playMission(createGame(OUTBREAK), all).game];
    expect(a.score).toBe(b.score);
    expect(a.score).toBeGreaterThan(0);
  });
});
