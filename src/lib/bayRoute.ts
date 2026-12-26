/**
 * BayRoute's rules: twelve small maps, the searches that solve them, and what a tap does.
 *
 * Three kinds of map. `draw`: draw the quickest way, then watch a search do it. `order`: be the search,
 * and tap the junctions in the order it checks them. `close`: find the one road whose closing hurts most.
 * Everything here is pure; `bayRoute.test.ts` proves each map's lesson by trying every route.
 */
export type How = 'dijkstra' | 'astar' | 'greedy' | 'bfs' | 'both';
type Side = 'n' | 'e' | 's' | 'w';
export interface Place { id: string; name: string; x: number; y: number; side: Side }
/** `at` is where along the road its number sits, 0 at `a` and 1 at `b`. */
export interface Road { a: string; b: string; cost: number; oneWay?: boolean; at?: number }
type Point = readonly [number, number];
export interface Puzzle {
  id: string;
  title: string;
  kind: 'draw' | 'order' | 'close';
  /** The search this map plays, or asks you to play. */
  how: How;
  ask: string;
  why: string;
  start: string;
  goal: string;
  places: readonly Place[];
  roads: readonly Road[];
  water: readonly (readonly Point[])[];
  green: readonly (readonly Point[])[];
  /** The straight-line guess is part of this map, so it is written beside each name. */
  guesses?: boolean;
}

/** The size every map is drawn in, and how many of its units a minute covers at best. */
export const MAP = { w: 720, h: 600 } as const;
const UNITS_PER_MINUTE = 40;

/** `id Name x y side`, a comma between places. A name may hold spaces. */
const places = (text: string): Place[] => text.split(', ').map((one) => {
  const [id, ...rest] = one.split(' ');
  const side = rest.pop() as Side;
  const [y, x] = [Number(rest.pop()), Number(rest.pop())];
  return { id, name: rest.join(' '), x, y, side };
});
/** `a-b minutes`, or `a>b minutes` for a one-way street, with `@` for where the number sits. */
const roads = (text: string): Road[] => text.split(', ').map((one) => {
  const [, a, way, b, cost, at] = /^(\w+)([->])(\w+) (\d+)(?:@([\d.]+))?$/.exec(one)!;
  return { a, b, cost: Number(cost), ...(way === '>' ? { oneWay: true } : {}), ...(at ? { at: Number(at) } : {}) };
});
const TOWN = places('home Home 80 320 s, kiosk Kiosk 220 150 n, arch Arch 400 110 s, park Park 245 440 s, mill Mill 400 300 s, quarry Quarry 420 510 s, plaza Plaza 560 360 e, tower Tower 640 180 n');
const PLAIN = places('farm Farm 80 295 s, cross Cross 230 295 s, point Point 405 300 s, north North 335 130 n, ridge Ridge 505 95 n, dome Dome 640 285 s, south South 345 480 s, basin Basin 505 500 s, west West 160 110 n, field Field 165 480 s');

export const PUZZLES: readonly Puzzle[] = [
  {
    id: 'direct', title: 'The direct road', kind: 'draw', how: 'dijkstra', start: 'home', goal: 'pier',
    ask: 'Find the quickest way from Home to the Pier. The numbers are minutes.',
    why: 'One road goes straight there, over the hill, and takes 9 minutes. Three short roads take 6. A search that only counts roads picks the slow one.',
    places: places('home Home 85 330 s, mill Mill 210 120 n, market Market 440 105 n, pier Pier 635 300 s, school School 330 495 s'),
    roads: roads('home-mill 2, mill-market 2, market-pier 2, home-pier 9, home-school 3, school-pier 4'), water: [[[740, 345], [660, 385], [565, 470], [540, 620], [740, 620]]], green: [[[225, 300], [300, 232], [425, 228], [500, 296], [435, 378], [300, 388]]],
  },
  {
    id: 'one-way', title: 'One-way streets', kind: 'draw', how: 'dijkstra', start: 'depot', goal: 'harbor',
    ask: 'Get from the Depot to the Harbor. Arrows are one-way streets.',
    why: 'Without the arrows, 8 minutes past the Square would win. The map keeps two directions for every road, and a one-way street has only one of them.',
    places: places('depot Depot 85 150 n, bakery Bakery 290 95 n, square Square 345 290 w, library Library 120 410 s, canal Canal 390 500 s, garden Garden 545 130 n, harbor Harbor 630 410 s'),
    roads: roads('depot-bakery 3, bakery-square 2, harbor>square 3, depot-library 4, library-canal 4, canal-harbor 3, canal>square 1, bakery-garden 4, garden-harbor 3, square-garden 4'), water: [[[-20, 520], [150, 492], [320, 560], [520, 545], [740, 480], [740, 620], [-20, 620]]], green: [[[425, 30], [560, -10], [705, 50], [700, 190], [600, 235], [470, 190]]],
  },
  {
    id: 'so-close', title: 'So close', kind: 'draw', how: 'dijkstra', start: 'station', goal: 'beacon',
    ask: 'The Beacon is just across the lake from the Jetty. Find the quickest way there.',
    why: 'The Jetty is the nearest place to the Beacon, and it is a dead end. What counts is the roads, not how close a place looks.',
    places: places('station Station 85 460 s, orchard Orchard 110 230 e, gate Gate 270 90 s, smith Smithy 480 95 n, hill Hill 640 195 n, beacon Beacon 575 330 s, jetty Jetty 435 325 n, quay Quay 280 480 s, dock Dock 610 500 s'),
    roads: roads('station-quay 3, quay-jetty 2, station-orchard 3, orchard-gate 3, gate-smith 2, smith-beacon 4, smith-hill 2, hill-beacon 1, quay-orchard 4, quay-dock 7, dock-beacon 3@0.35'), water: [[[395, 205], [450, 165], [500, 220], [525, 320], [515, 415], [478, 450], [455, 385], [432, 320], [405, 265]]], green: [[[20, 150], [110, 120], [200, 170], [190, 285], [90, 330], [15, 260]]],
  },
  {
    id: 'first-step', title: 'A cheap first step', kind: 'draw', how: 'dijkstra', start: 'home', goal: 'tower',
    ask: 'The cheapest road out of Home takes 1 minute. Does the quickest way to the Tower start there?',
    why: 'Always taking the cheapest next road looks clever and costs 11 minutes here. The best way starts with a dearer road and takes 9.',
    places: TOWN,
    roads: roads('home-kiosk 1, kiosk-arch 1, arch-tower 9, home-park 4, park-plaza 2, plaza-tower 3, home-mill 5, mill-plaza 4, park-quarry 3, quarry-plaza 4'), water: [[[520, 440], [640, 400], [740, 420], [740, 620], [500, 620], [480, 530]]], green: [[[150, 405], [245, 365], [350, 415], [345, 520], [235, 565], [145, 505]]],
  },
  {
    id: 'jam', title: 'One slow road', kind: 'draw', how: 'dijkstra', start: 'home', goal: 'tower',
    ask: 'The same town, one jam: Park to Plaza now takes 7 minutes. Which way is quickest today?',
    why: 'One changed number moved the whole route. Yesterday’s 9 minutes became 11, and the way that was a trap is now the best one.',
    places: TOWN,
    roads: roads('home-kiosk 1, kiosk-arch 1, arch-tower 9, home-park 4, park-plaza 7, plaza-tower 3, home-mill 5, mill-plaza 4, park-quarry 3, quarry-plaza 4'), water: [[[520, 440], [640, 400], [740, 420], [740, 620], [500, 620], [480, 530]]], green: [[[150, 405], [245, 365], [350, 415], [345, 520], [235, 565], [145, 505]]],
  },
  {
    id: 'rings', title: 'Ring by ring', kind: 'order', how: 'bfs', start: 'home', goal: 'fort',
    ask: 'Now you are the search. This one ignores minutes and checks junctions by how few roads they are from Home. Tap them ring by ring.',
    why: 'This is breadth-first search. It finds the way with the fewest roads, which is the quickest one only when every road costs the same.',
    places: places('home Home 90 300 e, cafe Cafe 230 150 n, pond Pond 235 440 s, mill Mill 400 90 s, shop Shop 390 290 n, quay Quay 410 500 s, farm Farm 565 180 n, fort Fort 630 370 s'),
    roads: roads('home-cafe 1, home-pond 1, cafe-mill 1, cafe-shop 1, pond-shop 1, pond-quay 1, mill-farm 1, shop-fort 1, quay-fort 1, farm-fort 1'), water: [[[-20, 430], [95, 405], [180, 480], [165, 620], [-20, 620]]], green: [[[470, 60], [590, 20], [710, 80], [700, 220], [600, 265], [480, 200]]],
  },
  {
    id: 'ripple', title: 'Like a ripple', kind: 'order', how: 'dijkstra', start: 'home', goal: 'fair',
    ask: 'Tap the junctions in the order they are reached: always the one with the fewest minutes from Home.',
    why: 'This is Dijkstra’s algorithm. It spreads like a ripple, so when it checks a junction, no quicker way to it is left. The Fair is 11 minutes away, and all 8 junctions were checked on the way.',
    places: places('home Home 265 300 w, bank Bank 150 150 n, well Well 330 120 n, pond Pond 105 400 s, shop Shop 400 375 n, quay Quay 280 515 s, mill Mill 520 150 n, fair Fair 620 350 s'),
    roads: roads('home-bank 5, home-well 3, home-pond 6, home-shop 4, home-quay 9, bank-well 4, well-mill 5, shop-quay 3, shop-fair 7, mill-fair 4, pond-quay 5'), water: [[[-20, 440], [80, 455], [165, 520], [180, 620], [-20, 620]]], green: [[[420, 40], [540, 10], [680, 60], [690, 190], [570, 240], [440, 180]]],
  },
  {
    id: 'compass', title: 'Follow the compass', kind: 'order', how: 'greedy', start: 'farm', goal: 'dome', guesses: true,
    ask: 'This search goes by eye: from the junctions it can see, tap the one nearest the Dome. ≈ is the straight-line guess.',
    why: 'This is greedy search. It checked only 4 junctions, and the slow causeway from the Point made it 23 minutes. The quickest way takes 20.',
    places: PLAIN,
    roads: roads('farm-cross 4, cross-point 5, point-dome 14, cross-north 5, north-ridge 5@0.6, ridge-dome 6, cross-south 9@0.55, south-basin 5, basin-dome 7, farm-west 9, farm-field 9@0.6, west-north 6, field-south 6'), water: [[[450, 235], [530, 195], [600, 235], [592, 350], [525, 415], [440, 365]]], green: [[[80, 60], [170, 30], [260, 70], [250, 170], [150, 205], [70, 150]]],
  },
  {
    id: 'a-star', title: 'Road plus guess', kind: 'order', how: 'astar', start: 'farm', goal: 'dome', guesses: true,
    ask: 'Same map, better idea: tap the junction where minutes from the Farm plus the ≈ guess is smallest.',
    why: 'This is A*. The guess is never too high, so the first way it finishes is the quickest: 20 minutes, and 6 junctions checked. Dijkstra needs 10.',
    places: PLAIN,
    roads: roads('farm-cross 4, cross-point 5, point-dome 14, cross-north 5, north-ridge 5@0.6, ridge-dome 6, cross-south 9@0.55, south-basin 5, basin-dome 7, farm-west 9, farm-field 9@0.6, west-north 6, field-south 6'), water: [[[450, 235], [530, 195], [600, 235], [592, 350], [525, 415], [440, 365]]], green: [[[80, 60], [170, 30], [260, 70], [250, 170], [150, 205], [70, 150]]],
  },
  {
    id: 'both-ends', title: 'From both ends', kind: 'draw', how: 'both', start: 'home', goal: 'port',
    ask: 'Find the quickest way from Home to the Port. Then watch two searches meet.',
    why: 'The two searches first touched at the Mill, for 12 minutes. They went on until nothing left could beat 11. The first meeting is not always the best one.',
    places: places('home Home 80 300 s, barn Barn 245 160 s, lake Lake 250 440 s, moor Moor 385 70 e, mill Mill 375 300 n, wood Wood 390 520 s, vale Vale 510 165 n, glen Glen 520 430 s, port Port 640 310 n'),
    roads: roads('home-barn 4, home-lake 3, home-mill 6, mill-port 6, barn-vale 3, vale-port 4@0.4, barn-moor 4, moor-vale 5, lake-wood 4, wood-glen 4, glen-port 3, lake-mill 5, glen-mill 5'), water: [[[740, 90], [665, 150], [690, 300], [660, 440], [740, 520]]], green: [[[150, 85], [240, 60], [330, 110], [320, 215], [220, 245], [145, 180]], [[290, 470], [390, 440], [480, 490], [470, 590], [350, 610], [280, 560]]],
  },
  {
    id: 'one-road', title: 'The road that matters', kind: 'close', how: 'dijkstra', start: 'gate', goal: 'crown',
    ask: 'The quickest way from the Gate to the Crown takes 14 minutes. Close the one road that slows it down most.',
    why: 'It is the shortest road on the way, 2 minutes over the bridge. Without it the trip takes 20. What makes a road important is how bad the way round it is.',
    places: places('gate Gate 85 280 n, oak Oak 230 130 n, lane Lane 205 410 s, weir Weir 390 195 n, ford Ford 360 530 e, elm Elm 525 95 n, ash Ash 495 370 e, crown Crown 650 235 s'),
    roads: roads('gate-oak 4, gate-lane 3, lane-oak 3, oak-weir 2, weir-elm 5, elm-crown 3, weir-ash 3, ash-elm 3, ash-crown 6@0.45, lane-ford 6, ford-ash 5'), water: [[[272, -20], [345, -20], [345, 120], [318, 240], [330, 380], [405, 470], [425, 620], [310, 620], [300, 480], [250, 380], [255, 240], [285, 120]]], green: [[[430, 40], [530, 20], [620, 60], [610, 150], [520, 180], [430, 130]]],
  },
  {
    id: 'bay', title: 'Round the bay', kind: 'draw', how: 'dijkstra', start: 'palo', goal: 'rafael',
    ask: 'Real towns now, with minutes at the speed limit and no traffic. Drive from Palo Alto to San Rafael.',
    why: 'Four ways round the bay come within four minutes: 60 by San Francisco, 61 by Fremont, 63 by Hayward, and 64 by the bridge to Oakland. On a real day, traffic decides.',
    places: places('rafael San Rafael 190 100 n, sausalito Sausalito 85 215 e, francisco San Francisco 195 335 e, mateo San Mateo 230 475 s, palo Palo Alto 425 512 s, fremont Fremont 600 475 s, hayward Hayward 538 345 e, oakland Oakland 420 215 e, richmond Richmond 410 95 n'),
    roads: roads('francisco-sausalito 20, sausalito-rafael 9, rafael-richmond 13, richmond-oakland 11, francisco-oakland 9, francisco-mateo 19, mateo-hayward 15, oakland-hayward 12, mateo-palo 12@0.6, palo-fremont 17@0.4, hayward-fremont 8'), water: [[[225, -20], [370, -20], [370, 140], [385, 250], [470, 350], [540, 440], [545, 500], [480, 500], [400, 462], [300, 430], [262, 380], [245, 300], [175, 262], [60, 290], [60, 262], [150, 240], [165, 190], [235, 150]], [[-20, -20], [95, -20], [45, 130], [35, 260], [120, 330], [155, 470], [215, 620], [-20, 620]]], green: [],
  },
];

export interface Link { to: string; cost: number; road: number }

/** Where one road from here leads, one-way streets included. */
export function linksFrom(puzzle: Puzzle, id: string, closed = -1): Link[] {
  return puzzle.roads.flatMap(({ a, b, cost, oneWay }, road) => {
    if (road === closed) return [];
    if (a === id) return [{ to: b, cost, road }];
    return b === id && !oneWay ? [{ to: a, cost, road }] : [];
  });
}
const linksInto = (puzzle: Puzzle, id: string): Link[] => puzzle.places.flatMap((place) => linksFrom(puzzle, place.id).filter((link) => link.to === id).map((link) => ({ ...link, to: place.id })));

export const placeOf = (puzzle: Puzzle, id: string): Place => puzzle.places.find((place) => place.id === id)!;
const apart = (a: Place, b: Place) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Minutes still to go if a straight, fast road led to the goal. The scale is the fastest road on the map,
 * and it is rounded down, so the guess is never more than the real answer.
 */
export function guessOf(puzzle: Puzzle, id: string): number {
  const units = Math.max(UNITS_PER_MINUTE, ...puzzle.roads.map((road) => apart(placeOf(puzzle, road.a), placeOf(puzzle, road.b)) / road.cost));
  return Math.floor(apart(placeOf(puzzle, id), placeOf(puzzle, puzzle.goal)) / units + 1e-9);
}

export function routeCost(puzzle: Puzzle, route: readonly string[]): number {
  return route.slice(1).reduce((sum, id, i) => sum + (linksFrom(puzzle, route[i]).find((link) => link.to === id)?.cost ?? Infinity), 0);
}

/** One junction the search checks: how it got there, and what it had seen but not checked by then. */
export interface Check { id: string; from: string | null; side: 'start' | 'goal'; cost: number; seen: Record<string, number> }
export interface Search { how: How; checks: Check[]; route: string[]; cost: number; crossings: number[] }

/**
 * Every search here is the same loop: check the most promising junction seen so far, then look down its
 * roads. They differ only in what "promising" means.
 */
function rankOf(puzzle: Puzzle, how: How, id: string, cost: number, roads: number): number {
  if (how === 'greedy') return guessOf(puzzle, id);
  if (how === 'astar') return cost + guessOf(puzzle, id);
  return how === 'bfs' ? roads : cost;
}
export interface Seen { cost: number; roads: number; from: string | null }

export function search(puzzle: Puzzle, how: How, closed = -1): Search {
  if (how === 'both') return searchBoth(puzzle);
  const seen = new Map<string, Seen>([[puzzle.start, { cost: 0, roads: 0, from: null }]]);
  const done = new Map<string, Seen>();
  const checks: Check[] = [];
  while (seen.size) {
    let next = '';
    for (const [id, at] of seen) {
      const best = seen.get(next);
      const [a, b] = [rankOf(puzzle, how, id, at.cost, at.roads), best ? rankOf(puzzle, how, next, best.cost, best.roads) : Infinity];
      if (a < b || (a === b && id === puzzle.goal)) next = id;
    }
    const at = seen.get(next)!;
    seen.delete(next);
    done.set(next, at);
    if (next !== puzzle.goal) {
      for (const { to, cost } of linksFrom(puzzle, next, closed)) {
        if (done.has(to)) continue;
        const known = seen.get(to);
        const better = !known || (how === 'bfs' ? at.roads + 1 < known.roads : at.cost + cost < known.cost);
        if (better) seen.set(to, { cost: at.cost + cost, roads: at.roads + 1, from: next });
      }
    }
    checks.push({ id: next, from: at.from, side: 'start', cost: at.cost, seen: Object.fromEntries([...seen].map(([id, one]) => [id, one.cost])) });
    if (next === puzzle.goal) return { how, checks, route: trace(done, next), cost: at.cost, crossings: [] };
  }
  return { how, checks, route: [], cost: Infinity, crossings: [] };
}

function trace(done: Map<string, Seen>, end: string): string[] {
  const route: string[] = [];
  for (let id: string | null = end; id !== null; id = done.get(id)?.from ?? null) route.unshift(id);
  return route;
}

/** Dijkstra from both ends, taking turns by whichever ripple is smaller. */
function searchBoth(puzzle: Puzzle): Search {
  const sides = (['start', 'goal'] as const).map((side) => ({
    side, links: side === 'start' ? linksFrom : linksInto, done: new Map<string, Seen>(),
    seen: new Map<string, Seen>([[side === 'start' ? puzzle.start : puzzle.goal, { cost: 0, roads: 0, from: null }]]),
  }));
  const nearest = (seen: Map<string, Seen>) => Math.min(...[...seen.values()].map((at) => at.cost));
  const checks: Check[] = [];
  const crossings: number[] = [];
  let best = Infinity;
  let meeting = '';
  while (sides.every(({ seen }) => seen.size) && nearest(sides[0].seen) + nearest(sides[1].seen) < best) {
    const turn = nearest(sides[0].seen) <= nearest(sides[1].seen) ? 0 : 1;
    const { side, links, seen, done } = sides[turn];
    const other = sides[1 - turn];
    const low = nearest(seen);
    const [id, at] = [...seen].find(([, one]) => one.cost === low)!;
    seen.delete(id);
    done.set(id, at);
    for (const { to, cost } of links(puzzle, id)) {
      if (done.has(to)) continue;
      const known = seen.get(to);
      if (!known || at.cost + cost < known.cost) seen.set(to, { cost: at.cost + cost, roads: at.roads + 1, from: id });
      const there = other.done.get(to) ?? other.seen.get(to);
      if (there && at.cost + cost + there.cost < best) {
        best = at.cost + cost + there.cost;
        meeting = to;
        crossings.push(best);
      }
    }
    checks.push({ id, from: at.from, side, cost: at.cost, seen: Object.fromEntries([...seen].map(([name, one]) => [name, one.cost])) });
  }
  if (!meeting) return { how: 'both', checks, route: [], cost: Infinity, crossings };
  const all = sides.map(({ seen, done }) => new Map([...seen, ...done]));
  return { how: 'both', checks, route: [...trace(all[0], meeting), ...trace(all[1], meeting).reverse().slice(1)], cost: best, crossings };
}

/** What the trip costs with each road closed in turn, and `null` where no way is left. */
export const closures = (puzzle: Puzzle): { cost: number | null }[] =>
  puzzle.roads.map((_, road) => { const { cost } = search(puzzle, 'dijkstra', road); return { cost: Number.isFinite(cost) ? cost : null }; });

/** One go at a map. In an `order` map, `route` is the junctions checked so far. */
export interface Play { puzzle: Puzzle; route: string[]; arrived: boolean; done: boolean; misses: number; closed: number | null }
export type Said = 'add' | 'back' | 'arrive' | 'there' | 'no-road' | 'wrong-way' | 'same' | 'right' | 'wrong' | 'unseen' | 'solved';
export interface Tapped { play: Play; said: Said }

export const createPlay = (puzzle: Puzzle): Play => ({ puzzle, route: [puzzle.start], arrived: false, done: false, misses: 0, closed: null });

/** The junctions the search could check next: one, or a whole ring when it only counts roads. */
export function nextChoices({ puzzle, route }: Play): string[] {
  const { seen } = replay(puzzle, route);
  const ranks = [...seen].map(([id, at]) => ({ id, rank: rankOf(puzzle, puzzle.how, id, at.cost, at.roads) }));
  const low = Math.min(...ranks.map(({ rank }) => rank));
  return ranks.filter(({ rank }) => rank === low).map(({ id }) => id);
}

/** A search that has checked these junctions, in this order: how far each is, and what else it can see. */
export function replay(puzzle: Puzzle, checked: readonly string[]): { done: Map<string, Seen>; seen: Map<string, Seen> } {
  const done = new Map<string, Seen>();
  const seen = new Map<string, Seen>([[puzzle.start, { cost: 0, roads: 0, from: null }]]);
  for (const id of checked) {
    const at = seen.get(id);
    if (!at) continue;
    seen.delete(id);
    done.set(id, at);
    for (const { to, cost } of linksFrom(puzzle, id)) {
      const known = seen.get(to);
      if (!done.has(to) && (!known || at.cost + cost < known.cost)) seen.set(to, { cost: at.cost + cost, roads: Math.min(at.roads + 1, known?.roads ?? Infinity), from: id });
    }
  }
  return { done, seen };
}

export function tapPlace(play: Play, id: string): Tapped {
  const { puzzle, route } = play;
  if (puzzle.kind === 'order') {
    if (play.done || route.includes(id)) return { play, said: 'same' };
    if (!nextChoices(play).includes(id)) return { play: { ...play, misses: play.misses + 1 }, said: replay(puzzle, route).seen.has(id) ? 'wrong' : 'unseen' };
    const done = id === puzzle.goal;
    return { play: { ...play, route: [...route, id], done }, said: done ? 'solved' : 'right' };
  }
  const at = route.indexOf(id);
  if (at === route.length - 1) return { play, said: 'same' };
  if (at >= 0) return { play: { ...play, route: route.slice(0, at + 1), arrived: false }, said: 'back' };
  if (play.arrived) return { play, said: 'there' };
  const here = route[route.length - 1];
  if (!linksFrom(puzzle, here).some((link) => link.to === id)) return { play, said: linksFrom(puzzle, id).some((link) => link.to === here) ? 'wrong-way' : 'no-road' };
  const arrived = id === puzzle.goal;
  return { play: { ...play, route: [...route, id], arrived }, said: arrived ? 'arrive' : 'add' };
}

export const undo = (play: Play): Play => (play.route.length > 1 && !play.done && play.puzzle.kind === 'draw' ? { ...play, route: play.route.slice(0, -1), arrived: false } : play);

export function closeRoad(play: Play, road: number): Tapped {
  if (play.done) return { play, said: 'same' };
  const costs = closures(play.puzzle).map(({ cost }) => cost ?? Infinity);
  const done = costs[road] === Math.max(...costs);
  return { play: { ...play, closed: road, done, misses: play.misses + (done ? 0 : 1) }, said: done ? 'solved' : 'wrong' };
}

/** 1 for solved, 2 for solved at the first go. */
export type Solved = Record<string, 1 | 2>;
export const record = (solved: Solved, id: string, first: boolean): Solved => ({ ...solved, [id]: first || solved[id] === 2 ? 2 : 1 });
export const encodeSolved = (solved: Solved): string => JSON.stringify(solved);
export function decodeSolved(text: string | null): Solved {
  try {
    const saved: unknown = JSON.parse(text ?? 'null');
    if (!saved || typeof saved !== 'object') return {};
    return Object.fromEntries(Object.entries(saved).filter(([id, mark]) => (mark === 1 || mark === 2) && PUZZLES.some((puzzle) => puzzle.id === id))) as Solved;
  } catch {
    return {};
  }
}

/** The sizes the page draws at, in CSS pixels. `src/styles/bayRoute.css` uses the same ones. */
export const sizesAt = (width: number) => (width < 480 ? { disc: 12, font: 12, name: 15, chip: 16, digit: 7.5, pad: 7 } : { disc: 17, font: 15, name: 19, chip: 21, digit: 9, pad: 10 });
export const nameOf = (puzzle: Puzzle, place: Place): string => (puzzle.guesses && place.id !== puzzle.start && place.id !== puzzle.goal ? `${place.name} ≈${guessOf(puzzle, place.id)}` : place.name);

export interface Box { what: string; x: number; y: number; w: number; h: number }
/** The room taken by every junction, name and number on a board this wide, so a test can look for overlaps. */
export function boxesOf(puzzle: Puzzle, width: number): Box[] {
  const size = sizesAt(width);
  const k = width / MAP.w;
  const names = puzzle.places.map((place): Box => {
    const end = place.id === puzzle.start || place.id === puzzle.goal;
    const [w, h, gap] = [nameOf(puzzle, place).length * size.font * 0.6 + (end ? 12 : 4), size.name + (end ? 3 : 0), size.disc + 2];
    const [x, y] = [place.x * k, place.y * k];
    const corner = { n: [x - w / 2, y - gap - h], s: [x - w / 2, y + gap], e: [x + gap, y - h / 2], w: [x - gap - w, y - h / 2] }[place.side];
    return { what: `name ${place.name}`, x: corner[0], y: corner[1], w, h };
  });
  const discs = puzzle.places.map(({ name, x, y }): Box => ({ what: name, x: x * k - size.disc, y: y * k - size.disc, w: 2 * size.disc, h: 2 * size.disc }));
  const chips = puzzle.roads.map((road): Box => {
    const [x, y] = middleOf(puzzle, road);
    const w = String(road.cost).length * size.digit + size.pad;
    return { what: `${road.a}-${road.b}`, x: x * k - w / 2, y: y * k - size.chip / 2, w, h: size.chip };
  });
  return [...names, ...discs, ...chips];
}

/** Where a road's number sits. */
export function middleOf(puzzle: Puzzle, road: Road): Point {
  const [a, b, at] = [placeOf(puzzle, road.a), placeOf(puzzle, road.b), road.at ?? 0.5];
  return [a.x + (b.x - a.x) * at, a.y + (b.y - a.y) * at];
}

/** "the Depot", but "Home" and "Palo Alto". */
const called = (puzzle: Puzzle, place: Place): string => (puzzle.id === 'bay' || place.name === 'Home' ? place.name : `the ${place.name}`);

/** Why a tap did not count. It uses the numbers on the map and never names the right junction. */
export function reasonFor(play: Play, id: string, said: Said): string {
  const { puzzle, route } = play;
  const place = placeOf(puzzle, id);
  if (said === 'wrong-way') return 'That street is one-way, the other way.';
  if (said === 'no-road') return `No road goes straight from ${called(puzzle, placeOf(puzzle, route[route.length - 1]))} to ${called(puzzle, place)}.`;
  if (said === 'unseen') return `The search cannot see ${called(puzzle, place)} yet. No junction it has checked has a road there.`;
  const at = replay(puzzle, route).seen.get(id);
  if (said !== 'wrong' || !at) return '';
  if (puzzle.how === 'bfs') return `${place.name} is ${at.roads} roads from ${placeOf(puzzle, puzzle.start).name}. Finish the closer ring first.`;
  if (puzzle.how === 'greedy') return `${place.name} looks ${guessOf(puzzle, id)} away. Another junction in sight looks nearer.`;
  if (puzzle.how === 'astar') return `${place.name} adds up to ${at.cost} + ${guessOf(puzzle, id)} = ${at.cost + guessOf(puzzle, id)}. Another junction in sight adds up to less.`;
  return `${place.name} takes ${at.cost} minutes from ${placeOf(puzzle, puzzle.start).name}. Another junction in sight takes less.`;
}

/** Where a car that left `minutes` ago is on this route. */
export function alongRoute(puzzle: Puzzle, route: readonly string[], minutes: number): Point {
  let left = minutes;
  for (let i = 1; i < route.length; i++) {
    const [a, b] = [placeOf(puzzle, route[i - 1]), placeOf(puzzle, route[i])];
    const cost = routeCost(puzzle, [a.id, b.id]);
    if (left < cost) return [a.x + ((b.x - a.x) * left) / cost, a.y + ((b.y - a.y) * left) / cost];
    left -= cost;
  }
  const last = placeOf(puzzle, route[route.length - 1]);
  return [last.x, last.y];
}

const inside = (x: number, y: number, shape: readonly Point[]): boolean => shape.reduce((within, [ax, ay], i) => {
  const [bx, by] = shape[(i + 1) % shape.length];
  return ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !within : within;
}, false);

/** The stretches of road that cross water, as shares of the road's length. */
export function bridgesOf(puzzle: Puzzle): { road: number; from: number; to: number }[] {
  return puzzle.roads.flatMap((road, i) => {
    const [a, b] = [placeOf(puzzle, road.a), placeOf(puzzle, road.b)];
    const steps = Array.from({ length: 101 }, (_, n) => n / 100).filter((t) => puzzle.water.some((shape) => inside(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, shape)));
    return steps.length > 5 ? [{ road: i, from: steps[0], to: steps[steps.length - 1] }] : [];
  });
}

export interface Thing { kind: 'tree' | 'wave' | 'house'; x: number; y: number; size: number }
/** Trees in the parks, waves on the water and a few houses, wherever nothing that matters is drawn. */
export function sceneryOf(puzzle: Puzzle): Thing[] {
  const taken = [286, 820].flatMap((width) => boxesOf(puzzle, width).map(({ x, y, w, h }) => { const k = MAP.w / width; return { x: x * k, y: y * k, w: w * k, h: h * k }; }));
  const things: Thing[] = [];
  // Each map gets its own arrangement, the same one on every visit.
  let seed = [...puzzle.title].reduce((sum, letter) => Math.imul(sum, 31) + letter.charCodeAt(0), 7) >>> 0;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const most = { tree: 9, wave: 6, house: 9 };
  for (let tries = 0; tries < 900; tries++) {
    const [x, y, size] = [24 + next() * (MAP.w - 48), 24 + next() * (MAP.h - 48), 0.8 + next() * 0.5];
    const kind = puzzle.water.some((shape) => inside(x, y, shape)) ? 'wave' : puzzle.green.some((shape) => inside(x, y, shape)) ? 'tree' : 'house';
    if (things.filter((thing) => thing.kind === kind).length >= most[kind]) continue;
    const gap = kind === 'wave' ? 70 : 46;
    const clear = things.every((thing) => Math.hypot(thing.x - x, thing.y - y) > gap)
      && taken.every((box) => x < box.x - 20 || x > box.x + box.w + 20 || y < box.y - 20 || y > box.y + box.h + 20)
      && puzzle.roads.every((road) => fromRoad(puzzle, road, x, y) > 34);
    // The shore and the edge of a park stay clean.
    const edge = [[-16, 0], [16, 0], [0, -14], [0, 14]].every(([dx, dy]) => {
      const [wet, leafy] = [puzzle.water, puzzle.green].map((shapes) => shapes.some((shape) => inside(x + dx, y + dy, shape)));
      return wet === (kind === 'wave') && (wet || leafy === (kind === 'tree'));
    });
    if (clear && edge) things.push({ kind, x: Math.round(x), y: Math.round(y), size: Math.round(size * 100) / 100 });
  }
  return things.sort((a, b) => a.y - b.y);
}

/** How far a point is from a road, in map units. */
export function fromRoad(puzzle: Puzzle, road: Road, x: number, y: number): number {
  const [a, b] = [placeOf(puzzle, road.a), placeOf(puzzle, road.b)];
  const t = Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / ((b.x - a.x) ** 2 + (b.y - a.y) ** 2)));
  return Math.hypot(x - a.x - (b.x - a.x) * t, y - a.y - (b.y - a.y) * t);
}
