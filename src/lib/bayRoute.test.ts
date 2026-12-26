import { describe, expect, it } from 'vitest';
import { createBayGraph, type BayEdge, type BayGraph } from './bayGraph';
import {
  MAP, PUZZLES, alongRoute, boxesOf, bridgesOf, reasonFor, replay, sceneryOf, closeRoad, closures, createPlay, decodeSolved, encodeSolved, guessOf, linksFrom, nextChoices, placeOf, record, routeCost, search, tapPlace, undo,
  type How, type Play, type Puzzle,
} from './bayRoute';
import { runPathfinding } from './pathfinding';

const byId = (id: string): Puzzle => PUZZLES.find((puzzle) => puzzle.id === id)!;
const walk = (play: Play, ...ids: string[]): Play => ids.reduce((now, id) => tapPlace(now, id).play, play);
const HOWS: How[] = ['dijkstra', 'astar', 'greedy', 'bfs', 'both'];

/** Every way from start to goal that visits no place twice, found without any search algorithm. */
function everyRoute(puzzle: Puzzle): { route: string[]; cost: number }[] {
  const found: { route: string[]; cost: number }[] = [];
  const go = (route: string[], cost: number) => {
    const here = route[route.length - 1];
    if (here === puzzle.goal) { found.push({ route, cost }); return; }
    for (const link of linksFrom(puzzle, here)) if (!route.includes(link.to)) go([...route, link.to], cost + link.cost);
  };
  go([puzzle.start], 0);
  return found.sort((a, b) => a.cost - b.cost);
}

describe('the twelve maps', () => {
  it('are twelve, each with its own name and lesson', () => {
    expect(PUZZLES).toHaveLength(12);
    expect(new Set(PUZZLES.map((puzzle) => puzzle.id)).size).toBe(12);
    expect(new Set(PUZZLES.map((puzzle) => puzzle.title)).size).toBe(12);
    expect(PUZZLES.filter((puzzle) => puzzle.kind === 'draw')).toHaveLength(7);
    expect(PUZZLES.filter((puzzle) => puzzle.kind === 'order')).toHaveLength(4);
    expect(PUZZLES.filter((puzzle) => puzzle.kind === 'close')).toHaveLength(1);
  });
  it.each(PUZZLES.map((puzzle) => [puzzle.id, puzzle] as const))('%s is a sound map', (_id, puzzle) => {
    const ids = puzzle.places.map((place) => place.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain(puzzle.start);
    expect(ids).toContain(puzzle.goal);
    for (const road of puzzle.roads) {
      expect(ids).toContain(road.a);
      expect(ids).toContain(road.b);
      expect(Number.isInteger(road.cost) && road.cost > 0).toBe(true);
    }
    const pairs = puzzle.roads.map((road) => [road.a, road.b].sort().join());
    expect(new Set(pairs).size).toBe(pairs.length);
  });
  it.each(PUZZLES.map((puzzle) => [puzzle.id, puzzle] as const))('%s has exactly one quickest way, and others close to it', (_id, puzzle) => {
    const routes = everyRoute(puzzle);
    // A search that only counts roads may finish by any of its shortest ways.
    if (puzzle.how !== 'bfs') expect(routes[1].cost).toBeGreaterThan(routes[0].cost);
    if (puzzle.kind === 'draw') expect(routes.filter((route) => route.cost <= routes[0].cost + 4).length).toBeGreaterThanOrEqual(3);
  });
  it.each(PUZZLES.map((puzzle) => [puzzle.id, puzzle] as const))('%s says only numbers that are true of its map', (_id, puzzle) => {
    const facts = new Set<number>([puzzle.places.length, puzzle.roads.length, ...puzzle.roads.map((road) => road.cost), ...everyRoute(puzzle).map((route) => route.cost)]);
    for (const how of HOWS) { const found = search(puzzle, how); facts.add(found.cost); facts.add(found.checks.length); }
    for (const change of closures(puzzle)) if (change.cost !== null) facts.add(change.cost);
    // One map says what the trip would take if its one-way streets went both ways.
    facts.add(search({ ...puzzle, roads: puzzle.roads.map((road) => ({ ...road, oneWay: false })) }, 'dijkstra').cost);
    for (const said of `${puzzle.ask} ${puzzle.why}`.match(/\d+/g) ?? []) expect(facts, `${puzzle.id} says ${said}`).toContain(Number(said));
  });
});

describe('the searches', () => {
  it.each(PUZZLES.map((puzzle) => [puzzle.id, puzzle] as const))('agree with trying every route on %s', (_id, puzzle) => {
    const best = everyRoute(puzzle)[0];
    for (const how of ['dijkstra', 'astar', 'both'] as const) {
      const found = search(puzzle, how);
      expect(found.cost, how).toBe(best.cost);
      expect(found.route, how).toEqual(best.route);
    }
  });
  it('agree with the engine that searches the real cities', () => {
    for (const puzzle of PUZZLES) {
      const graph: BayGraph = { nodes: new Map(), adjacency: new Map(), edges: [], heuristicMode: 'zero' };
      for (const { id, x, y } of puzzle.places) {
        graph.nodes.set(id, { id, name: id, city: '', region: 'global', type: 'junction', x, y, lat: y, lng: x });
        graph.adjacency.set(id, linksFrom(puzzle, id).map(({ to, cost }) => ({ target: to, weight: cost, edge: { u: id, v: to, name: '', distance: cost, speedLimit: 60, roadType: 'arterial' } as BayEdge })));
      }
      expect(runPathfinding('dijkstra', graph, puzzle.start, puzzle.goal).totalTimeMinutes).toBeCloseTo(search(puzzle, 'dijkstra').cost, 9);
    }
  });
  it('never guess more than a road costs, so A* cannot be wrong', () => {
    for (const puzzle of PUZZLES) {
      expect(guessOf(puzzle, puzzle.goal)).toBe(0);
      for (const { id } of puzzle.places) for (const { to, cost } of linksFrom(puzzle, id)) expect(guessOf(puzzle, id)).toBeLessThanOrEqual(cost + guessOf(puzzle, to));
      expect(search(puzzle, 'astar').checks.length).toBeLessThanOrEqual(search(puzzle, 'dijkstra').checks.length);
    }
  });
  it('record what was checked, in order, with nothing checked twice from one side', () => {
    for (const puzzle of PUZZLES) for (const how of HOWS) {
      const { checks } = search(puzzle, how);
      expect(checks[0].id).toBe(puzzle.start);
      const names = checks.map((check) => `${check.side} ${check.id}`);
      expect(new Set(names).size).toBe(names.length);
      if (how !== 'both') expect(checks[checks.length - 1].id).toBe(puzzle.goal);
    }
  });
  it('say so when no way is left', () => {
    const puzzle: Puzzle = { ...byId('direct'), roads: [{ a: 'home', b: 'mill', cost: 1 }] };
    for (const how of HOWS) expect(search(puzzle, how)).toMatchObject({ cost: Infinity, route: [] });
  });
});

describe('what each map teaches', () => {
  it('fewest roads is not fewest minutes', () => {
    const puzzle = byId('direct');
    expect(search(puzzle, 'bfs').route).toHaveLength(2);
    expect(search(puzzle, 'bfs').cost).toBeGreaterThan(search(puzzle, 'dijkstra').cost);
  });
  it('a one-way street only counts in its own direction', () => {
    const puzzle = byId('one-way');
    const free = { ...puzzle, roads: puzzle.roads.map((road) => ({ ...road, oneWay: false })) };
    expect(puzzle.roads.filter((road) => road.oneWay).length).toBeGreaterThanOrEqual(2);
    expect(search(free, 'dijkstra').cost).toBeLessThan(search(puzzle, 'dijkstra').cost);
  });
  it('taking the cheapest next road is a trap', () => {
    const puzzle = byId('first-step');
    const route = [puzzle.start];
    while (route[route.length - 1] !== puzzle.goal) route.push(linksFrom(puzzle, route[route.length - 1]).filter(({ to }) => !route.includes(to)).sort((a, b) => a.cost - b.cost)[0].to);
    expect(routeCost(puzzle, route)).toBeGreaterThan(search(puzzle, 'dijkstra').cost);
  });
  it('the place nearest the goal can be a dead end', () => {
    const puzzle = byId('so-close');
    const goal = placeOf(puzzle, puzzle.goal);
    const near = puzzle.places.filter(({ id }) => id !== puzzle.goal).sort((a, b) => Math.hypot(a.x - goal.x, a.y - goal.y) - Math.hypot(b.x - goal.x, b.y - goal.y))[0];
    expect(linksFrom(puzzle, near.id)).toHaveLength(1);
  });
  it('one slower road moves the whole route', () => {
    const [before, after] = [byId('first-step'), byId('jam')];
    const changed = after.roads.filter((road, i) => road.cost !== before.roads[i].cost);
    expect(changed).toHaveLength(1);
    expect(search(after, 'dijkstra').route).not.toEqual(search(before, 'dijkstra').route);
    expect(search(after, 'dijkstra').cost).toBeGreaterThan(search(before, 'dijkstra').cost);
  });
  it('heading straight for the goal is quick to decide and slower to drive', () => {
    const puzzle = byId('compass');
    const [greedy, best] = [search(puzzle, 'greedy'), search(puzzle, 'dijkstra')];
    expect(greedy.cost).toBeGreaterThan(best.cost);
    expect(greedy.checks.length).toBeLessThan(best.checks.length);
  });
  it('A* finds the quickest way on that same map and still skips junctions', () => {
    const puzzle = byId('a-star');
    expect(puzzle.places.map(({ id, x, y }) => [id, x, y])).toEqual(byId('compass').places.map(({ id, x, y }) => [id, x, y]));
    expect(search(puzzle, 'astar').cost).toBe(search(puzzle, 'dijkstra').cost);
    expect(search(puzzle, 'astar').checks.length).toBeLessThanOrEqual(search(puzzle, 'dijkstra').checks.length - 3);
  });
  it('two searches that meet check less, and the first meeting is not the best', () => {
    const puzzle = byId('both-ends');
    const found = search(puzzle, 'both');
    expect(found.crossings.length).toBeGreaterThanOrEqual(2);
    expect(found.crossings[0]).toBeGreaterThan(found.cost);
    expect(found.crossings[found.crossings.length - 1]).toBe(found.cost);
    expect(found.checks.length).toBeLessThan(search(puzzle, 'dijkstra').checks.length);
  });
  it('the road that matters most is not the longest one', () => {
    const puzzle = byId('one-road');
    const hurt = closures(puzzle).map((change, i) => ({ i, added: (change.cost ?? Infinity) - search(puzzle, 'dijkstra').cost })).sort((a, b) => b.added - a.added);
    expect(hurt[0].added).toBeGreaterThan(hurt[1].added);
    expect(Number.isFinite(hurt[0].added)).toBe(true);
    const route = search(puzzle, 'dijkstra').route;
    const onRoute = puzzle.roads.filter((road) => route.some((id, i) => i > 0 && [road.a, road.b].includes(id) && [road.a, road.b].includes(route[i - 1])));
    expect(puzzle.roads[hurt[0].i].cost).toBe(Math.min(...onRoute.map((road) => road.cost)));
  });
  it('the Bay Area map uses the minutes of the road model behind the city explorer', () => {
    const graph = createBayGraph();
    const between = (...stops: string[]) => stops.slice(1).reduce((sum, stop, i) => sum + runPathfinding('dijkstra', graph, stops[i], stop).totalTimeMinutes, 0);
    const model: Record<string, number> = {
      'francisco sausalito': between('sf_soma', 'sausalito'), 'sausalito rafael': between('sausalito', 'san_rafael_downtown'), 'rafael richmond': between('san_rafael_downtown', 'richmond_downtown'),
      'richmond oakland': between('richmond_downtown', 'oakland_downtown'), 'francisco oakland': between('sf_soma', 'oakland_downtown'), 'francisco mateo': between('sf_soma', 'sfo_airport', 'san_mateo_downtown'),
      'mateo hayward': between('san_mateo_downtown', 'hayward_downtown'), 'oakland hayward': between('oakland_downtown', 'san_leandro', 'hayward_downtown'), 'mateo palo': between('san_mateo_downtown', 'redwood_city', 'palo_alto_downtown'),
      'palo fremont': between('palo_alto_downtown', 'fremont_central'), 'hayward fremont': between('hayward_downtown', 'fremont_central'),
    };
    const puzzle = byId('bay');
    expect(puzzle.roads).toHaveLength(Object.keys(model).length);
    for (const road of puzzle.roads) expect(road.cost, `${road.a} ${road.b}`).toBe(Math.round(model[`${road.a} ${road.b}`]));
    expect(everyRoute(puzzle).slice(0, 4).map((route) => route.cost)).toEqual([60, 61, 63, 64]);
  });
});

describe('drawing a route', () => {
  const puzzle = byId('direct');
  it('starts at the start and adds one road at a time', () => {
    const play = createPlay(puzzle);
    expect(play).toMatchObject({ route: ['home'], done: false, misses: 0 });
    const one = tapPlace(play, 'mill');
    expect(one.said).toBe('add');
    expect(one.play.route).toEqual(['home', 'mill']);
    expect(routeCost(puzzle, one.play.route)).toBe(2);
    expect(play.route).toEqual(['home']);
  });
  it('says no to a place without a road, and to a street the wrong way', () => {
    expect(tapPlace(createPlay(puzzle), 'market')).toMatchObject({ said: 'no-road', play: { route: ['home'] } });
    const street = byId('one-way').roads.find((road) => road.oneWay)!;
    const wrong: Play = { ...createPlay(byId('one-way')), route: [street.b] };
    expect(tapPlace(wrong, street.a).said).toBe('wrong-way');
  });
  it('goes back to a place already on the route', () => {
    const play = walk(createPlay(puzzle), 'mill', 'market');
    const back = tapPlace(play, 'mill');
    expect(back.said).toBe('back');
    expect(back.play.route).toEqual(['home', 'mill']);
    expect(undo(play).route).toEqual(['home', 'mill']);
    expect(undo(createPlay(puzzle)).route).toEqual(['home']);
  });
  it('arrives, and can still be changed before the search runs', () => {
    const there = tapPlace(walk(createPlay(puzzle), 'mill', 'market'), 'pier');
    expect(there.said).toBe('arrive');
    expect(there.play.arrived).toBe(true);
    expect(tapPlace(there.play, 'mill').play.arrived).toBe(false);
    expect(tapPlace(there.play, 'school').said).toBe('there');
  });
});

describe('playing the search', () => {
  it.each(PUZZLES.filter((puzzle) => puzzle.kind === 'order').map((puzzle) => [puzzle.id, puzzle] as const))('%s has one right answer at every step', (_id, puzzle) => {
    let play = createPlay(puzzle);
    expect(play.route).toEqual([puzzle.start]);
    let steps = 0;
    while (!play.done) {
      const right = nextChoices(play);
      if (puzzle.how !== 'bfs') expect(right).toHaveLength(1);
      expect(right.length).toBeGreaterThan(0);
      const tapped = tapPlace(play, right[0]);
      expect(tapped.said).toBe(tapped.play.done ? 'solved' : 'right');
      play = tapped.play;
      expect(++steps).toBeLessThan(puzzle.places.length);
    }
    expect(play.misses).toBe(0);
    expect(play.route[play.route.length - 1]).toBe(puzzle.goal);
    expect(steps).toBeGreaterThanOrEqual(3);
  });
  it('counts a wrong junction and leaves the search where it was', () => {
    const play = createPlay(byId('ripple'));
    const wrong = byId('ripple').places.map(({ id }) => id).find((id) => id !== play.route[0] && !nextChoices(play).includes(id))!;
    const tapped = tapPlace(play, wrong);
    expect(['wrong', 'unseen']).toContain(tapped.said);
    expect(tapped.play.route).toEqual(play.route);
    expect(tapped.play.misses).toBe(1);
    expect(tapPlace(play, play.route[0])).toMatchObject({ said: 'same', play: { misses: 0 } });
  });
  it('knows how far each junction it has checked is, and how it got there', () => {
    const { done, seen } = replay(byId('a-star'), ['farm', 'cross', 'north']);
    expect(done.get('north')).toMatchObject({ cost: 9, roads: 2, from: 'cross' });
    expect(done.get('farm')).toMatchObject({ cost: 0, from: null });
    expect(seen.get('ridge')).toMatchObject({ cost: 14, from: 'north' });
    expect(seen.has('north')).toBe(false);
  });
  it('takes a whole ring in any order', () => {
    const play = createPlay(byId('rings'));
    const ring = nextChoices(play);
    expect(ring.length).toBeGreaterThanOrEqual(2);
    expect(tapPlace(play, ring[ring.length - 1]).said).toBe('right');
  });
});

describe('closing a road', () => {
  const puzzle = byId('one-road');
  const changes = closures(puzzle);
  const worst = changes.reduce((most, change, i) => ((change.cost ?? 0) > (changes[most].cost ?? 0) ? i : most), 0);
  it('is solved by the road with the worst detour', () => {
    const tapped = closeRoad(createPlay(puzzle), worst);
    expect(tapped.said).toBe('solved');
    expect(tapped.play).toMatchObject({ done: true, closed: worst, misses: 0 });
  });
  it('shows what any other road would cost, and counts it', () => {
    const other = changes.findIndex((_, i) => i !== worst);
    const tapped = closeRoad(createPlay(puzzle), other);
    expect(tapped.said).toBe('wrong');
    expect(tapped.play).toMatchObject({ done: false, closed: other, misses: 1 });
    expect(closeRoad(tapped.play, worst).play).toMatchObject({ done: true, misses: 1 });
  });
});

describe('what is remembered', () => {
  it('keeps the better of two results for a map', () => {
    let solved = record({}, 'direct', false);
    expect(solved).toEqual({ direct: 1 });
    solved = record(solved, 'direct', true);
    expect(solved).toEqual({ direct: 2 });
    expect(record(solved, 'direct', false)).toEqual({ direct: 2 });
  });
  it('survives a round trip and ignores anything else', () => {
    expect(decodeSolved(encodeSolved({ direct: 2, bay: 1 }))).toEqual({ direct: 2, bay: 1 });
    for (const junk of [null, '', 'x', '[]', '{"direct":9,"nowhere":2,"bay":"2"}']) expect(decodeSolved(junk)).toEqual({});
  });
});

describe('the drawing leaves room for every word', () => {
  // The board is 286 px wide on a 320 px phone and 356 px on a 390 px one.
  const widths = [286, 356, 820];
  it.each(PUZZLES.flatMap((puzzle) => widths.map((width) => [puzzle.id, width, puzzle] as const)))('%s at %i px', (_id, width, puzzle) => {
    const boxes = boxesOf(puzzle, width);
    const height = (width * 600) / 720;
    for (const box of boxes) {
      expect(box.x, `${box.what} left`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.w, `${box.what} right`).toBeLessThanOrEqual(width);
      expect(box.y, `${box.what} top`).toBeGreaterThanOrEqual(0);
      expect(box.y + box.h, `${box.what} bottom`).toBeLessThanOrEqual(height);
    }
    const meet = boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).map((b) => `${a.what} over ${b.what}`));
    expect(meet).toEqual([]);
  });
  it('leaves a finger 44 px round every junction on the smallest phone', () => {
    for (const { id, places } of PUZZLES) for (const [i, a] of places.entries()) for (const b of places.slice(i + 1)) {
      expect(Math.hypot(a.x - b.x, a.y - b.y) * (286 / 720), `${id}: ${a.name} and ${b.name}`).toBeGreaterThanOrEqual(44);
    }
  });
});

describe('what the page draws and says', () => {
  const near = (px: number, py: number, a: { x: number; y: number }, b: { x: number; y: number }) => {
    const t = Math.max(0, Math.min(1, ((px - a.x) * (b.x - a.x) + (py - a.y) * (b.y - a.y)) / ((b.x - a.x) ** 2 + (b.y - a.y) ** 2)));
    return Math.hypot(px - a.x - (b.x - a.x) * t, py - a.y - (b.y - a.y) * t);
  };
  it.each(PUZZLES.map((puzzle) => [puzzle.id, puzzle] as const))('nothing drawn for looks covers a road, a name or a number on %s', (_id, puzzle) => {
    const things = sceneryOf(puzzle);
    expect(things.length).toBeGreaterThanOrEqual(6);
    expect(sceneryOf(puzzle)).toEqual(things);
    for (const { x, y } of things) {
      for (const road of puzzle.roads) expect(near(x, y, placeOf(puzzle, road.a), placeOf(puzzle, road.b))).toBeGreaterThan(24);
      for (const width of [286, 820]) {
        const k = width / MAP.w;
        for (const box of boxesOf(puzzle, width)) expect(x * k > box.x - 3 && x * k < box.x + box.w + 3 && y * k > box.y - 3 && y * k < box.y + box.h + 3, `${box.what} at ${width}`).toBe(false);
      }
    }
  });
  it('a road over water is a bridge', () => {
    const named = (id: string) => { const puzzle = byId(id); return bridgesOf(puzzle).map(({ road }) => `${puzzle.roads[road].a}-${puzzle.roads[road].b}`); };
    expect(named('one-road')).toContain('oak-weir');
    expect(named('bay')).toContain('francisco-oakland');
    expect(named('direct')).toEqual([]);
  });
  it('two cars that leave together are where their minutes put them', () => {
    const puzzle = byId('direct');
    const route = ['home', 'mill', 'market', 'pier'];
    expect(alongRoute(puzzle, route, 0)).toEqual([placeOf(puzzle, 'home').x, placeOf(puzzle, 'home').y]);
    expect(alongRoute(puzzle, route, 2)).toEqual([placeOf(puzzle, 'mill').x, placeOf(puzzle, 'mill').y]);
    expect(alongRoute(puzzle, route, 99)).toEqual([placeOf(puzzle, 'pier').x, placeOf(puzzle, 'pier').y]);
    const [x] = alongRoute(puzzle, ['home', 'pier'], 4.5);
    expect(x).toBeCloseTo((placeOf(puzzle, 'home').x + placeOf(puzzle, 'pier').x) / 2, 6);
  });
  it('says why a tap was wrong, with the numbers on the map and without the answer', () => {
    for (const puzzle of PUZZLES.filter(({ kind }) => kind === 'order')) {
      let play = createPlay(puzzle);
      while (!play.done) {
        const right = nextChoices(play);
        for (const place of puzzle.places) {
          const { said } = tapPlace(play, place.id);
          if (said !== 'wrong' && said !== 'unseen') continue;
          const reason = reasonFor(play, place.id, said);
          expect(reason, `${puzzle.id} ${place.id}`).toMatch(/[.]$/);
          for (const id of right) expect(reason).not.toContain(placeOf(puzzle, id).name);
        }
        play = tapPlace(play, right[0]).play;
      }
    }
    const star = createPlay(byId('a-star'));
    const [near] = nextChoices(walk(star, 'cross'));
    const other = walk(star, 'cross');
    expect(near).not.toBe('west');
    expect(reasonFor(other, 'west', 'wrong')).toBe('West adds up to 9 + 12 = 21. Another junction in sight adds up to less.');
    expect(reasonFor(createPlay(byId('one-way')), 'square', 'no-road')).toBe('No road goes straight from the Depot to the Square.');
    expect(reasonFor(walk(createPlay(byId('one-way')), 'bakery', 'square'), 'harbor', 'wrong-way')).toBe('That street is one-way, the other way.');
  });
});
