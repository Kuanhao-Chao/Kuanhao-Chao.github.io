/**
 * BayRoute controller: draws a map, takes taps, drags and keys, and plays the search back.
 * The maps, the searches and what a tap means live in `src/lib/bayRoute.ts`.
 *
 * The map is SVG with real buttons on top, so the page's own colours, zoom, keyboard and screen readers
 * all work on it. The real-city explorer below it is a separate file, fetched when it is opened.
 */
import {
  MAP, PUZZLES, alongRoute, bridgesOf, closeRoad, createPlay, decodeSolved, encodeSolved, fromRoad, linksFrom, middleOf, nameOf, nextChoices, placeOf, reasonFor, record, replay, routeCost,
  sceneryOf, search, tapPlace, undo, type How, type Place, type Puzzle, type Search, type Solved,
} from '../lib/bayRoute';
import { audioEngine } from '../lib/audioFeedback';
import { setButtonLabel, setLabel } from '../lib/domLabel';

type Phase = 'play' | 'watch' | 'done';
interface BayRouteTestApi {
  state: () => { map: string; phase: Phase; route: string[]; arrived: boolean; done: boolean; misses: number; closed: number | null; step: number; search: Search | null; solved: Solved };
  load: (id: string) => void;
  tap: (id: string) => void;
  close: (road: number) => void;
  watch: () => void;
  skip: () => void;
  destroy: () => void;
}
declare global {
  interface Window {
    __bayRoute?: BayRouteTestApi;
    __bayRouteInstances?: number;
  }
}
export interface BayRouteController { destroy: () => void }

const SAVE_KEY = 'khc-bay-route-v1';
const STEP_MS = 420;
/** A long search is played faster, so that no map takes more than this. */
const LONGEST_MS = 5000;
const RACE_MS = 1700;
/** How close to a junction or a road a finger has to land, in CSS pixels. */
const REACH = 30;
const NAMES: Record<How, string> = { dijkstra: 'Dijkstra', astar: 'A*', greedy: 'Greedy', bfs: 'Fewest roads', both: 'Both ends' };

const read = (): string | null => { try { return localStorage.getItem(SAVE_KEY); } catch { return null; } };
const write = (value: string) => { try { localStorage.setItem(SAVE_KEY, value); } catch { /* Nothing is remembered without storage. */ } };
const minutes = (n: number) => `${n} minute${n === 1 ? '' : 's'}`;

const svg = (tag: string, attributes: Record<string, string | number>, ...children: Element[]): SVGElement => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  node.append(...children);
  return node;
};
const html = (tag: string, className: string, text = ''): HTMLElement => {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
};
/** A smooth closed outline through the points. */
function outline(points: readonly (readonly [number, number])[]): string {
  const at = (i: number) => points[(i + points.length) % points.length];
  return points.map((_, i) => {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const curve = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]].map((n) => n.toFixed(1));
    return `${i ? '' : `M${p1[0]} ${p1[1]}`}C${curve.join(' ')}`;
  }).join('') + 'Z';
}

export function initBayRoute(root: ParentNode = document): BayRouteController | null {
  const host = root.querySelector<HTMLElement>('[data-br-root]');
  if (!host || host.dataset.brReady) return null;
  host.dataset.brReady = 'true';
  const abort = new AbortController();
  const { signal } = abort;
  const get = <T extends HTMLElement>(name: string) => host.querySelector<T>(`[data-br-${name}]`)!;
  const [board, art, marks, spots] = [get('map'), host.querySelector<SVGSVGElement>('[data-br-art]')!, get('marks'), get('places')];
  const [title, ask, said, why, live] = [get('title'), get('ask'), get('said'), get('why'), get('live')];
  const [go, other, help, undoButton, sound] = [get<HTMLButtonElement>('go'), get<HTMLButtonElement>('other'), get<HTMLButtonElement>('help'), get<HTMLButtonElement>('undo'), get<HTMLButtonElement>('sound')];
  const [more, rows, pick] = [get('more'), get('rows'), get<HTMLSelectElement>('pick')];
  const stats = [...host.querySelectorAll<HTMLElement>('[data-br-stat]')];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

  let solved = decodeSolved(read());
  let play = createPlay(PUZZLES.find(({ id }) => !solved[id]) ?? PUZZLES[0]);
  let phase: Phase = 'play';
  let shown: Search | null = null;
  let step = 0;
  /** True until this map has been watched, solved or missed once: only then is it "first go". */
  let first = true;
  let timer = 0;
  let frame = 0;
  let lines: Record<'tree' | 'best' | 'yours', SVGElement>;
  let cars: SVGElement[] = [];
  let buttons = new Map<string, HTMLButtonElement>();
  let chips: HTMLElement[] = [];
  let roads: SVGElement[] = [];

  const puzzle = () => play.puzzle;
  const percent = (x: number, y: number) => ({ left: `${(x / MAP.w) * 100}%`, top: `${(y / MAP.h) * 100}%` });
  const pathOf = (route: readonly string[]) => route.map((id, i) => { const { x, y } = placeOf(puzzle(), id); return `${i ? 'L' : 'M'}${x} ${y}`; }).join('');
  const stop = () => { clearTimeout(timer); cancelAnimationFrame(frame); cars.forEach((car) => car.setAttribute('visibility', 'hidden')); };

  // ---------------------------------------------------------------- the map

  function build() {
    const map = puzzle();
    const draw = (kind: string, d: string) => svg('path', { class: `br-${kind}`, d });
    const wide = map.roads.map((road) => pathOf([road.a, road.b]));
    lines = { tree: svg('path', { class: 'br-web' }), best: svg('path', { class: 'br-best' }), yours: svg('path', { class: 'br-yours' }) };
    cars = ['br-car br-car--best', 'br-car'].map((name) => svg('circle', { class: name, r: 13, visibility: 'hidden' }));
    roads = wide.map((d) => draw('road', d));
    art.replaceChildren(
      ...map.green.map((shape) => draw('green', outline(shape))),
      ...map.water.map((shape) => draw('water', outline(shape))),
      ...sceneryOf(map).map(({ kind, x, y, size }) => svg('use', { href: `#br-${kind}`, transform: `translate(${x} ${y}) scale(${size})` })),
      ...bridgesOf(map).map(({ road, from, to }) => {
        const [a, b] = [placeOf(map, map.roads[road].a), placeOf(map, map.roads[road].b)];
        const at = (t: number) => `${a.x + (b.x - a.x) * t} ${a.y + (b.y - a.y) * t}`;
        return draw('bridge', `M${at(Math.max(0, from - 0.03))}L${at(Math.min(1, to + 0.03))}`);
      }),
      ...wide.map((d) => draw('edge', d)),
      ...roads,
      ...Object.values(lines),
      ...cars,
    );
    const place = (node: HTMLElement, x: number, y: number) => { Object.assign(node.style, percent(x, y)); return node; };
    chips = map.roads.map((road, i) => {
      const [x, y] = middleOf(map, road);
      const chip = place(html(map.kind === 'close' ? 'button' : 'span', 'br-chip'), x, y);
      chip.append(html('span', '', String(road.cost)));
      if (chip instanceof HTMLButtonElement) {
        chip.type = 'button';
        chip.dataset.brRoad = String(i);
        chip.setAttribute('aria-label', `Close the road from ${placeOf(map, road.a).name} to ${placeOf(map, road.b).name}, ${minutes(road.cost)}`);
      }
      return chip;
    });
    const arrows = map.roads.filter((road) => road.oneWay).flatMap((road) => {
      const [a, b, at] = [placeOf(map, road.a), placeOf(map, road.b), road.at ?? 0.5];
      return [at - 0.2, at + 0.2].map((t) => {
        const arrow = place(html('span', 'br-arrow'), a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
        arrow.style.rotate = `${Math.atan2(b.y - a.y, b.x - a.x)}rad`;
        return arrow;
      });
    });
    const numbers = map.how === 'bfs' ? [] : chips;
    marks.replaceChildren(...arrows, ...(map.kind === 'close' ? [] : numbers), ...map.places.map((one) => {
      const name = place(html('span', 'br-name', nameOf(map, one)), one.x, one.y);
      name.dataset.side = one.side;
      if (one.id === map.start || one.id === map.goal) name.classList.add('br-name--end');
      return name;
    }));
    buttons = new Map(map.places.map((one) => {
      const button = place(html('button', 'br-place'), one.x, one.y) as HTMLButtonElement;
      button.type = 'button';
      button.dataset.brPlace = one.id;
      button.append(html('span', 'br-disc'));
      if (one.id === map.start) button.dataset.end = 'start';
      if (one.id === map.goal) button.dataset.end = 'goal';
      button.tabIndex = one.id === map.start ? 0 : -1;
      return [one.id, button];
    }));
    spots.replaceChildren(...buttons.values(), ...(map.kind === 'close' ? chips : []));
    board.dataset.kind = map.kind;
    board.dataset.map = map.id;
  }

  /** What the map shows now: how far each checked junction is, and what else is in sight. */
  function marksNow() {
    const map = puzzle();
    const checked = new Map<string, { cost: number; from: string | null; side: string }>();
    const seen = new Set<string>();
    if (shown) {
      const so = shown.checks.slice(0, step);
      for (const check of so) if (!checked.has(check.id)) checked.set(check.id, check);
      for (const side of ['start', 'goal']) {
        const last = [...so].reverse().find((check) => check.side === side);
        for (const id of Object.keys(last?.seen ?? {})) if (!checked.has(id)) seen.add(id);
      }
    } else if (map.kind === 'order') {
      const at = replay(map, play.route);
      for (const [id, one] of at.done) checked.set(id, { cost: map.how === 'bfs' ? one.roads : one.cost, from: one.from, side: 'start' });
      for (const id of at.seen.keys()) seen.add(id);
    }
    return { checked, seen };
  }

  function paint() {
    const map = puzzle();
    const { checked, seen } = marksNow();
    const drawing = map.kind === 'draw' && phase === 'play';
    const end = play.route[play.route.length - 1];
    const next = drawing && !play.arrived ? new Set(linksFrom(map, end).map(({ to }) => to)) : new Set<string>();
    for (const [id, button] of buttons) {
      const at = checked.get(id);
      const state = at ? (at.side === 'goal' ? 'checked-back' : 'checked') : seen.has(id) ? 'seen' : '';
      button.dataset.state = state;
      button.toggleAttribute('data-next', next.has(id) && !play.route.includes(id));
      button.toggleAttribute('data-here', drawing && id === end);
      setLabel(button.firstElementChild, at ? String(at.cost) : '');
      const links = linksFrom(map, id).map(({ to, cost }) => (map.how === 'bfs' ? placeOf(map, to).name : `${placeOf(map, to).name} ${cost}`)).join(', ');
      const facts = [id === map.start && 'start', id === map.goal && 'goal', at && `checked, ${map.how === 'bfs' ? 'ring' : 'minutes'} ${at.cost}`, seen.has(id) && 'in sight', drawing && play.route.includes(id) && 'on your route'];
      button.setAttribute('aria-label', `${[nameOf(map, placeOf(map, id)).replace('≈', 'guess '), ...facts.filter(Boolean)].join(', ')}. Roads to ${links}.`);
    }
    const tree = [...checked].filter(([, one]) => one.from !== null).map(([id, one]) => pathOf([one.from!, id])).join('');
    const best = bestNow();
    lines.tree.setAttribute('d', tree);
    lines.best.setAttribute('d', best.length ? pathOf(best) : '');
    lines.yours.setAttribute('d', yoursNow().length > 1 ? pathOf(yoursNow()) : '');
    for (const drawn of [chips, roads]) drawn.forEach((road, i) => road.toggleAttribute('data-closed', play.closed === i));
    host!.dataset.phase = phase;
    paintText();
  }

  /** The green line: the quickest way, once it is no secret. */
  function bestNow(): string[] {
    const map = puzzle();
    if (map.kind === 'close') return search(map, 'dijkstra', play.closed ?? -1).route;
    return phase === 'done' ? search(map, map.how === 'bfs' ? 'bfs' : 'dijkstra').route : [];
  }
  /** The orange line: your route, or the way a search found when it is not the quickest. */
  function yoursNow(): string[] {
    const map = puzzle();
    if (map.kind === 'draw') return play.route;
    if (map.kind === 'order' && phase === 'done') { const found = search(map, map.how); return map.how !== 'bfs' && found.cost > search(map, 'dijkstra').cost ? found.route : []; }
    return [];
  }

  function paintText() {
    const map = puzzle();
    const index = PUZZLES.indexOf(map);
    const mine = routeCost(map, play.route);
    const trip = map.kind === 'close' ? search(map, 'dijkstra', play.closed ?? -1).cost : 0;
    const now: [string, string][] = map.kind === 'draw' ? [['Your route', play.route.length > 1 ? `${mine} min` : '–'], ['Best', phase === 'done' ? `${search(map, 'dijkstra').cost} min` : '–']]
      : map.kind === 'order' ? [['Checked', String(play.route.length)], ['Misses', String(play.misses)]]
        : [['Trip', Number.isFinite(trip) ? `${trip} min` : 'no way'], ['Misses', String(play.misses)]];
    [['Map', `${index + 1}/${PUZZLES.length}`], ...now, ['Solved', `${Object.keys(solved).length}/${PUZZLES.length}`]].forEach(([label, value], i) => {
      setLabel(stats[i].firstElementChild, label);
      setLabel(stats[i].lastElementChild, value);
    });
    const won = phase === 'done' && Boolean(solved[map.id]) && isBest();
    setLabel(go, phase === 'watch' ? 'Skip' : phase === 'done' ? (won ? nextName() : 'Try again') : 'Watch the search');
    go.hidden = phase === 'play' && map.kind !== 'draw';
    go.disabled = phase === 'play' && !play.arrived;
    setLabel(other, won ? 'Play again' : 'Next map');
    other.hidden = phase !== 'done';
    help.hidden = !(phase === 'play' && map.kind === 'order');
    undoButton.disabled = !(phase === 'play' && map.kind === 'draw' && play.route.length > 1);
    // Once a result is in, it stays while another search plays, so nothing jumps under the pointer.
    more.hidden = why.hidden = phase !== 'done' && !rows.childElementCount;
    paintLegend();
  }
  /** The legend names what this map can show, and nothing else. */
  function paintLegend() {
    const { kind } = puzzle();
    const searching = kind !== 'close' || phase !== 'play';
    const show: Record<string, boolean> = { yours: kind === 'draw' || (kind === 'order' && yoursNow().length > 0), best: kind !== 'order' || phase === 'done', checked: searching, back: shown?.how === 'both', seen: searching };
    for (const item of host!.querySelectorAll<HTMLElement>('[data-br-key]')) item.hidden = !show[item.dataset.brKey!];
    setLabel(host!.querySelector('[data-br-key="yours"] span'), kind === 'order' ? 'The way it found' : 'Your route');
  }
  const isBest = () => puzzle().kind !== 'draw' || routeCost(puzzle(), play.route) === search(puzzle(), 'dijkstra').cost;
  const nextMap = (): Puzzle => { const i = PUZZLES.indexOf(puzzle()); return [...PUZZLES.slice(i + 1), ...PUZZLES.slice(0, i)].find(({ id }) => !solved[id]) ?? PUZZLES[(i + 1) % PUZZLES.length]; };
  const nextName = () => (Object.keys(solved).length === PUZZLES.length ? 'Another map' : 'Next map');
  /** One line under the map, and the same words for a screen reader. */
  const say = (text: string, tone = '') => { setLabel(said, text); said.dataset.tone = tone; setLabel(live, text); };

  function paintPicker() {
    PUZZLES.forEach(({ id, title: name }, i) => setLabel(pick.options[i], `${i + 1}. ${name}${solved[id] === 2 ? ' ✓ first go' : solved[id] ? ' ✓' : ''}`));
    pick.value = puzzle().id;
  }

  // ---------------------------------------------------------------- playing

  function load(map: Puzzle, focus = false) {
    stop();
    play = createPlay(map);
    [phase, shown, step, first] = ['play', null, 0, true];
    setLabel(title, map.title);
    setLabel(ask, map.ask);
    setLabel(why, map.why);
    rows.replaceChildren();
    build();
    paintPicker();
    paint();
    const starts = { draw: 'Tap from junction to junction, or drag along the roads.', order: `Start from ${placeOf(map, map.start).name}. What does the search check next?`, close: 'Tap a road to close it.' };
    say(starts[map.kind]);
    if (focus) buttons.get(map.start)?.focus({ preventScroll: true });
  }

  function finish(won: boolean, text: string) {
    phase = 'done';
    if (won) {
      solved = record(solved, puzzle().id, first && play.misses === 0);
      write(encodeSolved(solved));
      paintPicker();
      audioEngine.playArrivalFanfare();
    }
    first = false;
    paint();
    const all = won && Object.keys(solved).length === PUZZLES.length;
    say(all ? `${text} That was the last one: all twelve are solved.` : text, won ? 'good' : 'warn');
  }

  function tap(id: string) {
    if (phase !== 'play' || puzzle().kind === 'close') return;
    const map = puzzle();
    const before = play;
    const { play: after, said: what } = tapPlace(play, id);
    play = after;
    const place = placeOf(map, id).name;
    if (what === 'right' || what === 'solved') audioEngine.playStepSound(play.route.length / map.places.length);
    if (what === 'solved') { showOrder(); return; }
    paint();
    if (what === 'add') { audioEngine.playStepSound(play.route.length / map.places.length); say(`${minutes(routeCost(map, play.route))} so far.`); }
    else if (what === 'arrive') { audioEngine.playStepSound(1); say(`Your route takes ${minutes(routeCost(map, play.route))}. Is there a quicker one?`); }
    else if (what === 'back') say(play.route.length > 1 ? `Back to ${place}. ${minutes(routeCost(map, play.route))} so far.` : `Back at ${place}.`);
    else if (what === 'there') say('You are there already. Tap a junction on your route to change it.');
    else if (what === 'right') { const at = replay(map, play.route).done.get(id)!; say(map.how === 'bfs' ? `Right. ${place} is ${at.roads === 1 ? 'one road' : `${at.roads} roads`} away.` : `Right. ${place} is ${minutes(at.cost)} from ${placeOf(map, map.start).name}.`, 'good'); }
    else if (what !== 'same') { say(reasonFor(before, id, what), 'warn'); shake(id); }
  }
  function shake(id: string) {
    const disc = buttons.get(id)?.firstElementChild as HTMLElement | undefined;
    if (!reduced.matches) disc?.animate([{ translate: '0' }, { translate: '-4px' }, { translate: '4px' }, { translate: '0' }], 220);
  }
  function showOrder() {
    const map = puzzle();
    const found = search(map, map.how);
    const misses = play.misses ? `, with ${play.misses} ${play.misses === 1 ? 'miss' : 'misses'}` : ' without a miss';
    finish(true, `Solved${misses}. ${play.route.length} junctions checked${map.how === 'bfs' ? '' : `, ${minutes(found.cost)}`}.`);
    addRow(NAMES[map.how], found.cost, play.route.length);
  }
  function close(road: number) {
    if (phase !== 'play' || puzzle().kind !== 'close') return;
    const map = puzzle();
    const usual = search(map, 'dijkstra').cost;
    const { play: after, said: what } = closeRoad(play, road);
    play = after;
    const { a, b } = map.roads[road];
    const trip = search(map, 'dijkstra', road).cost;
    const text = `Without ${placeOf(map, a).name}–${placeOf(map, b).name} the trip takes ${minutes(trip)}${trip > usual ? `, ${trip - usual} more` : ', the same as before'}.`;
    if (what === 'solved') finish(true, text);
    else { paint(); audioEngine.playStepSound(0.2); say(`${text} Another road matters more.`, 'warn'); }
  }

  // ---------------------------------------------------------------- watching a search

  function watch(how: How = puzzle().how) {
    if (puzzle().kind === 'draw' && !play.arrived) return;
    stop();
    const again = watchedBefore();
    shown = search(puzzle(), how);
    [phase, step] = ['watch', 0];
    const last = shown.checks.length;
    const pace = Math.min(STEP_MS, LONGEST_MS / last);
    const advance = () => {
      step++;
      if (step >= last) { ended(how, again); return; }
      paint();
      const { id, cost } = shown!.checks[step - 1];
      setLabel(said, `${NAMES[how]} checks ${placeOf(puzzle(), id).name}: ${how === 'greedy' ? 'it looks nearest' : minutes(cost)}.`);
      said.dataset.tone = '';
      audioEngine.playStepSound(step / last);
      timer = window.setTimeout(advance, pace);
    };
    if (reduced.matches) { step = last; ended(how, again); } else { paint(); timer = window.setTimeout(advance, 160); }
  }
  function skip() {
    if (phase !== 'watch' || !shown) return;
    stop();
    step = shown.checks.length;
    ended(shown.how, watchedBefore());
  }
  const watchedBefore = () => rows.childElementCount > 0;
  function ended(how: How, again: boolean) {
    const map = puzzle();
    step = shown!.checks.length;
    addRow(NAMES[how], shown!.cost, shown!.checks.length);
    const best = search(map, 'dijkstra').cost;
    if (again) {
      phase = 'done';
      paint();
      say(`${NAMES[how]}: ${minutes(shown!.cost)}${shown!.cost > best ? `, ${shown!.cost - best} more than the best` : ', the quickest way'}. ${shown!.checks.length} junctions checked.`);
      return;
    }
    const mine = routeCost(map, play.route);
    finish(mine === best, mine === best ? `You found it: ${minutes(best)}. Nothing is quicker.` : `Your route takes ${minutes(mine)}. The quickest takes ${best}.`);
    race();
  }
  /** Two cars leave together, one on your route and one on the best, and drive at the minutes on the map. */
  function race() {
    if (reduced.matches || isBest()) return;
    const map = puzzle();
    const best = search(map, 'dijkstra').route;
    const longest = routeCost(map, play.route);
    const from = performance.now();
    const drive = (now: number) => {
      const gone = Math.max(0, (now - from) / RACE_MS) * longest;
      [best, play.route].forEach((route, i) => {
        const [x, y] = alongRoute(map, route, gone);
        cars[i].setAttribute('cx', x.toFixed(1));
        cars[i].setAttribute('cy', y.toFixed(1));
        cars[i].setAttribute('visibility', gone < longest ? 'visible' : 'hidden');
      });
      if (gone < longest) frame = requestAnimationFrame(drive);
    };
    frame = requestAnimationFrame(drive);
  }
  function addRow(name: string, cost: number, checked: number) {
    [...rows.children].find((row) => row.firstElementChild?.textContent === name)?.remove();
    const row = document.createElement('tr');
    const head = html('th', '', name);
    head.setAttribute('scope', 'row');
    row.append(head, html('td', '', `${cost}`), html('td', '', String(checked)));
    rows.append(row);
  }

  // ---------------------------------------------------------------- input

  const localPoint = (event: { clientX: number; clientY: number }) => { const box = board.getBoundingClientRect(); return { x: event.clientX - box.left, y: event.clientY - box.top, k: box.width / MAP.w }; };
  const nearestPlace = (event: PointerEvent | MouseEvent, reach: number): Place | null => {
    const { x, y, k } = localPoint(event);
    const [near] = puzzle().places.map((place) => ({ place, d: Math.hypot(place.x * k - x, place.y * k - y) })).sort((a, b) => a.d - b.d);
    return near.d <= reach ? near.place : null;
  };
  let drag: { from: string; at: string; moved: boolean } | null = null;
  board.addEventListener('pointerdown', (event) => {
    if (phase !== 'play' || puzzle().kind !== 'draw' || event.button !== 0) return;
    const place = nearestPlace(event, REACH);
    drag = place ? { from: place.id, at: place.id, moved: false } : null;
  }, { signal });
  window.addEventListener('pointermove', (event) => {
    if (!drag || phase !== 'play') return;
    const place = nearestPlace(event, REACH * 0.8);
    if (!place || place.id === drag.at) return;
    // A drag that starts from a junction you have passed takes the route back to it first.
    if (!drag.moved && play.route.includes(drag.from) && play.route[play.route.length - 1] !== drag.from) tap(drag.from);
    drag.moved = true;
    drag.at = place.id;
    if (play.route[play.route.length - 2] === place.id || linksFrom(puzzle(), play.route[play.route.length - 1]).some(({ to }) => to === place.id)) tap(place.id);
  }, { signal });
  const drop = () => { const ended = drag; drag = null; if (ended?.moved) { board.dataset.dragged = 'true'; setTimeout(() => delete board.dataset.dragged, 0); } };
  window.addEventListener('pointerup', drop, { signal });
  window.addEventListener('pointercancel', () => { drag = null; }, { signal });
  board.addEventListener('click', (event) => {
    if (board.dataset.dragged) return;
    const target = event.target as HTMLElement;
    // A key press on a button has no position; a tap goes to whatever is nearest, not to what is on top.
    const byKey = event.detail === 0;
    if (puzzle().kind === 'close') {
      const chip = target.closest<HTMLElement>('[data-br-road]');
      if (byKey) { if (chip) close(Number(chip.dataset.brRoad)); return; }
      const { x, y, k } = localPoint(event);
      const [near] = puzzle().roads.map((road, i) => ({ i, d: fromRoad(puzzle(), road, x / k, y / k) * k })).sort((a, b) => a.d - b.d);
      if (near.d <= REACH) close(near.i);
      return;
    }
    const id = byKey ? target.closest<HTMLElement>('[data-br-place]')?.dataset.brPlace : nearestPlace(event, REACH)?.id;
    if (!id) return;
    roam(id);
    tap(id);
  }, { signal });

  /** Tab reaches the map once; the arrows move between its junctions. */
  function roam(id: string, focus = false) {
    for (const [one, button] of buttons) button.tabIndex = one === id ? 0 : -1;
    if (focus) buttons.get(id)?.focus();
  }
  const WAYS: Record<string, [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
  spots.addEventListener('keydown', (event) => {
    const id = (event.target as HTMLElement).dataset.brPlace;
    if (!id || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Backspace' || event.key.toLowerCase() === 'u') { event.preventDefault(); back(); return; }
    const way = WAYS[event.key];
    if (!way) return;
    event.preventDefault();
    const here = placeOf(puzzle(), id);
    const [to] = puzzle().places.filter((place) => place.id !== id).map((place) => {
      const [dx, dy] = [place.x - here.x, place.y - here.y];
      const [ahead, aside] = [dx * way[0] + dy * way[1], Math.abs(dx * way[1] - dy * way[0])];
      return { id: place.id, ahead, aside, cost: ahead + 2 * aside };
    }).filter(({ ahead, aside }) => ahead > 0 && aside < ahead * 1.8).sort((a, b) => a.cost - b.cost);
    if (to) roam(to.id, true);
  }, { signal });

  function back() {
    if (phase !== 'play' || play.route.length < 2 || puzzle().kind !== 'draw') return;
    play = undo(play);
    paint();
    say(play.route.length > 1 ? `${minutes(routeCost(puzzle(), play.route))} so far.` : 'Back at the start.');
  }
  go.addEventListener('click', () => {
    if (phase === 'watch') skip();
    else if (phase === 'play') watch();
    else if (isBest()) load(nextMap(), true);
    else again();
  }, { signal });
  /** The same map from the start. It no longer counts as the first go. */
  function again() { load(puzzle(), true); first = false; }
  other.addEventListener('click', () => (isBest() ? again() : load(nextMap(), true)), { signal });
  help.addEventListener('click', () => {
    if (phase !== 'play' || puzzle().kind !== 'order') return;
    const [id] = nextChoices(play);
    play = { ...play, misses: play.misses + 1 };
    tap(id);
  }, { signal });
  undoButton.addEventListener('click', back, { signal });
  get('restart').addEventListener('click', () => { const fresh = first && phase === 'play' && play.misses === 0; again(); first = fresh; }, { signal });
  pick.addEventListener('change', () => load(PUZZLES.find(({ id }) => id === pick.value) ?? PUZZLES[0]), { signal });
  for (const button of host.querySelectorAll<HTMLButtonElement>('[data-br-how]')) button.addEventListener('click', () => { if (phase === 'done') watch(button.dataset.brHow as How); }, { signal });
  const paintSound = () => { const on = audioEngine.isSoundEnabled(); setButtonLabel(sound, on ? 'Sound on' : 'Sound off'); sound.setAttribute('aria-pressed', String(on)); };
  sound.addEventListener('click', () => { audioEngine.toggleSound(); paintSound(); }, { signal });

  // ---------------------------------------------------------------- the city explorer

  const cities = get<HTMLDetailsElement>('cities');
  let explorer: { destroy: () => void } | null = null;
  let gone = false;
  const openCities = async () => {
    if (!cities.open || explorer || gone) return;
    const { initExplorer } = await import('./bayRouteExplorer');
    if (!gone && !explorer) explorer = initExplorer(cities);
  };
  cities.addEventListener('toggle', () => void openCities(), { signal });

  const query = new URLSearchParams(location.search);
  const asked = query.get('map');
  load(PUZZLES.find(({ id }) => id === asked) ?? puzzle());
  paintSound();
  void openCities();

  window.__bayRouteInstances = (window.__bayRouteInstances ?? 0) + 1;
  const api: BayRouteTestApi = {
    state: () => ({ map: puzzle().id, phase, route: play.route, arrived: play.arrived, done: play.done || phase === 'done', misses: play.misses, closed: play.closed, step, search: shown, solved }),
    load: (id) => load(PUZZLES.find((one) => one.id === id)!), tap, close, watch: () => watch(), skip,
    destroy: () => {
      if (gone) return;
      gone = true;
      stop();
      abort.abort();
      explorer?.destroy();
      audioEngine.destroy();
      delete host.dataset.brReady;
      window.__bayRouteInstances = Math.max(0, (window.__bayRouteInstances ?? 1) - 1);
      if (window.__bayRoute === api) delete window.__bayRoute;
    },
  };
  window.__bayRoute = api;
  return api;
}
