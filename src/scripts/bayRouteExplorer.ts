/**
 * The city explorer under BayRoute's maps: six searches on real junctions, fetched when it is opened.
 * It needs no network. A street map can be put behind it, and only then is anything requested.
 */
import type { BayGraph, BayNode, LatLngPoint } from '../lib/bayGraph';
import { haversineDistanceMiles } from '../lib/bayGraph';
import { buildFullCityGraphWithEndpoints } from '../lib/cityRoadGraph';
import { BAYROUTE_TRIPS, cityLabels, extraMinutes, tripView } from '../lib/bayRouteTrips';
import { GLOBAL_GAZETTEER, LOCAL_BAY_GAZETTEER } from '../lib/geocoding';
import { ALGORITHMS, runPathfinding, type AlgorithmId, type PathfindingResult } from '../lib/pathfinding';
import { getSecureStoredApiKey, loadGoogleMapsSDK, onGoogleMapsAuthFailure, GOOGLE_MAPS_DARK_STYLE } from '../lib/googleMaps';
import { setLabel } from '../lib/domLabel';
import { isDarkTheme } from '../lib/theme';

interface MapAdapter {
  project(point: LatLngPoint): { x: number; y: number };
  unproject(point: { x: number; y: number }): LatLngPoint;
  fit(nodes: LatLngPoint[]): void;
  resize(): void;
  destroy(): void;
}
interface ExplorerTestApi { state: () => { trip: string; startId: string; goalId: string; results: PathfindingResult[]; step: number; playing: boolean; background: string } }
declare global { interface Window { __bayRouteCities?: ExplorerTestApi } }

const COMPARED: AlgorithmId[] = ['dijkstra', 'a_star', 'bidirectional_a_star', 'greedy', 'bfs'];
/** The whole search plays in about this long, however many junctions it looks at. */
const PLAY_MS = 6000;

/** Astro would put an imported stylesheet on the page for every visitor, so this one is linked when it is needed. */
async function leafletStyles(): Promise<void> {
  const { default: href } = await import('leaflet/dist/leaflet.css?url');
  if (document.querySelector(`link[href="${href}"]`)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  await new Promise((loaded, failed) => { link.onload = loaded; link.onerror = failed; document.head.append(link); });
}

export function initExplorer(root: HTMLElement): { destroy: () => void } {
  const abort = new AbortController();
  const { signal } = abort;
  const get = <T extends HTMLElement>(name: string) => root.querySelector<T>(`[data-brc-${name}]`)!;
  const canvas = root.querySelector<HTMLCanvasElement>('[data-brc-canvas]')!;
  const ctx = canvas.getContext('2d')!;
  const [trip, how, startPick, goalPick, background] = ['trip', 'how', 'start', 'goal', 'background'].map((name) => get<HTMLSelectElement>(name));
  const [layer, status, step, table, note] = [get('basemap'), get('status'), get('step-note'), get('results'), get('note')];
  const [position, playButton] = [get<HTMLInputElement>('position'), get<HTMLButtonElement>('play')];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let graph: BayGraph;
  let [startId, goalId] = ['', ''];
  let results: PathfindingResult[] = [];
  let at = 0;
  let playing = false;
  let frame = 0;
  let [width, height] = [0, 0];
  let revision = 0;
  let gone = false;
  let view = { lng: 0, lat: 0, x: 1, y: 1 };

  const local: MapAdapter = {
    project: ({ lat, lng }) => ({ x: width / 2 + (lng - view.lng) * view.x, y: height / 2 - (lat - view.lat) * view.y }),
    unproject: ({ x, y }) => ({ lng: view.lng + (x - width / 2) / view.x, lat: view.lat - (y - height / 2) / view.y }),
    fit: (nodes) => { view = tripView(nodes, width, height); },
    resize: () => local.fit(tripNodes()),
    destroy: () => {},
  };
  let map = local;
  const main = () => results[0] as PathfindingResult | undefined;
  const longest = () => Math.max(1, ...results.map((result) => result.steps.length));
  const say = (text: string) => setLabel(status, text);
  const extraOf = (result: PathfindingResult) => (result.found ? extraMinutes(result.totalTimeMinutes, Math.min(...results.map((one) => (one.found ? one.totalTimeMinutes : Infinity)))) : '');
  /** Searches that agree share one green line. Only a slower route gets a colour of its own. */
  const isQuickest = (result: PathfindingResult) => result.found && !extraOf(result);
  const lineOf = (result: PathfindingResult) => (isQuickest(result) ? 'var(--br-best)' : ALGORITHMS[result.algorithm].color);
  /** What the view has to hold: both ends, and every route the comparison can draw. */
  function tripNodes(): BayNode[] {
    const routes = COMPARED.flatMap((id) => runPathfinding(id, graph, startId, goalId).path);
    return [...new Set([startId, goalId, ...routes])].map((id) => graph.nodes.get(id)!);
  }

  function pause() {
    playing = false;
    cancelAnimationFrame(frame);
    setLabel(playButton, 'Play');
  }
  function forget() {
    pause();
    [results, at] = [[], 0];
    table.replaceChildren();
    update();
  }
  function use(model: { graph: BayGraph; startId: string; goalId: string }) {
    ({ graph, startId, goalId } = model);
    const nodes = [...graph.nodes.values()].sort((a, b) => a.name.localeCompare(b.name));
    for (const [select, id] of [[startPick, startId], [goalPick, goalId]] as const) {
      select.replaceChildren(...nodes.map((node) => new Option(node.name, node.id)));
      select.value = id;
    }
    map.fit(tripNodes());
    forget();
    say(`${graph.nodes.size} junctions and ${new Set(graph.edges.map(({ u, v }) => [u, v].sort().join())).size} roads.`);
  }
  function loadTrip() {
    revision++;
    const chosen = BAYROUTE_TRIPS.find(({ id }) => id === trip.value) ?? BAYROUTE_TRIPS[0];
    use(buildFullCityGraphWithEndpoints(chosen.start, chosen.goal));
  }
  function compute() {
    const ids = how.value === 'all' ? COMPARED : [how.value as AlgorithmId];
    results = ids.map((id) => runPathfinding(id, graph, startId, goalId));
    at = 0;
    table.replaceChildren(...results.map((result) => {
      const row = document.createElement('tr');
      row.dataset.algorithm = result.algorithm;
      const head = document.createElement('th');
      head.scope = 'row';
      head.textContent = ALGORITHMS[result.algorithm].name;
      head.style.setProperty('--line', lineOf(result));
      row.append(head);
      for (const text of [result.found ? result.totalTimeMinutes.toFixed(1) : 'no way', extraOf(result) || '–', String(result.exploredCount)]) {
        const cell = document.createElement('td');
        cell.textContent = text;
        row.append(cell);
      }
      return row;
    }));
  }
  function update() {
    position.max = String(longest());
    position.value = String(at);
    const result = main();
    const now = result?.steps[Math.min(at, result.steps.length) - 1];
    if (!result || !now) setLabel(step, 'Press Play, or Step to go one junction at a time.');
    else if (at >= longest()) setLabel(step, result.found ? `Done. ${ALGORITHMS[result.algorithm].name} takes ${result.totalTimeMinutes.toFixed(1)} minutes and checked ${result.exploredCount} junctions.` : 'Done. These roads do not join the two places.');
    else {
      const name = graph.nodes.get(now.nodeId)?.name ?? now.nodeId;
      const far = result.algorithm === 'bfs' ? `${now.g} roads from the start` : `${now.g.toFixed(1)} minutes from the ${now.direction === 'backward' ? 'goal' : 'start'}`;
      setLabel(step, `${now.type === 'settle' ? 'Checks' : 'Sees'} ${name}: ${far}. ${now.openSetCount} waiting, ${now.closedSetCount} checked.`);
    }
    draw();
  }
  function play() {
    if (playing) { pause(); return; }
    if (!results.length || at >= longest()) compute();
    if (reduced.matches) { at = longest(); update(); return; }
    playing = true;
    setLabel(playButton, 'Pause');
    const pace = longest() / PLAY_MS;
    let last = performance.now();
    let carried = at;
    const tick = (time: number) => {
      if (!playing) return;
      carried += Math.min(100, time - last) * pace;
      last = time;
      at = Math.min(longest(), Math.floor(carried));
      update();
      if (at >= longest()) { pause(); return; }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  }

  // ---------------------------------------------------------------- drawing

  function road(u: string, v: string, color: string, size: number) {
    const edge = graph.adjacency.get(u)?.find((link) => link.target === v)?.edge;
    const [from, to] = [graph.nodes.get(u), graph.nodes.get(v)];
    if (!from || !to) return;
    const points = edge?.path?.length ? edge.path : [from, to];
    ctx.strokeStyle = color;
    ctx.lineWidth = size;
    ctx.beginPath();
    points.forEach((point, i) => { const p = map.project(point); if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); });
    ctx.stroke();
  }
  function draw() {
    if (gone || !graph || !width) return;
    const style = getComputedStyle(root);
    const color = (name: string) => style.getPropertyValue(name).trim();
    const [ink, surface, quiet, checkedColor, seenColor, best] = ['--color-ink', '--color-surface', '--br-line', '--br-checked', '--br-seen', '--br-best'].map(color);
    ctx.clearRect(0, 0, width, height);
    ctx.lineCap = ctx.lineJoin = 'round';
    const drawn = new Set<string>();
    for (const { u, v } of graph.edges) {
      const key = u < v ? `${u}|${v}` : `${v}|${u}`;
      if (drawn.has(key)) continue;
      drawn.add(key);
      road(u, v, quiet, 2);
    }
    const [checked, seen] = [new Set<string>(), new Set<string>()];
    for (const one of results.slice(0, 1)) for (const { type, nodeId } of one.steps.slice(0, at)) {
      if (type === 'settle') { checked.add(nodeId); seen.delete(nodeId); } else if (type === 'frontier' && !checked.has(nodeId)) seen.add(nodeId);
    }
    if (at >= longest()) for (const slow of [true, false]) for (const result of results) {
      if (isQuickest(result) === slow) continue;
      for (let i = 1; i < result.path.length; i++) road(result.path[i - 1], result.path[i], slow ? ALGORITHMS[result.algorithm].color : best, slow ? 4 : 6);
    }
    const ends = [startId, goalId];
    for (const node of graph.nodes.values()) {
      const { x, y } = map.project(node);
      if (x < -9 || y < -9 || x > width + 9 || y > height + 9) continue;
      const end = ends.includes(node.id);
      ctx.beginPath();
      ctx.arc(x, y, end ? 8 : checked.has(node.id) || seen.has(node.id) ? 4.5 : 2.5, 0, Math.PI * 2);
      ctx.fillStyle = end ? ink : checked.has(node.id) ? checkedColor : surface;
      ctx.strokeStyle = seen.has(node.id) ? seenColor : end ? surface : quiet;
      ctx.lineWidth = seen.has(node.id) || end ? 2.5 : 1.2;
      ctx.fill();
      ctx.stroke();
    }
    ctx.font = `600 13px ${style.getPropertyValue('--font-body') || 'sans-serif'}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const names = ends.map((id, i) => ({ text: `${i ? 'To' : 'From'}: ${graph.nodes.get(id)!.name}`, ...map.project(graph.nodes.get(id)!) }));
    for (const { text, x, y, w, h } of cityLabels(names, width, height, (words) => ctx.measureText(words).width)) {
      ctx.fillStyle = surface;
      ctx.strokeStyle = quiet;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = ink;
      ctx.fillText(text, x + 8, y + h / 2 + 0.5);
    }
  }
  function resize() {
    const box = canvas.getBoundingClientRect();
    if (!box.width || !graph) return;
    [width, height] = [box.width, box.height];
    const ratio = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    map.resize();
    draw();
  }

  // ---------------------------------------------------------------- places and backgrounds

  function choosePoint(point: LatLngPoint) {
    const [near] = [...graph.nodes.values()].map((node) => ({ node, miles: haversineDistanceMiles(point.lat, point.lng, node.lat, node.lng) })).sort((a, b) => a.miles - b.miles);
    if (!near || near.miles > 2) { say('No junction within two miles of there.'); return; }
    const goal = get<HTMLSelectElement>('sets').value === 'goal';
    if (goal) goalPick.value = goalId = near.node.id; else startPick.value = startId = near.node.id;
    forget();
    say(`${goal ? 'To' : 'From'}: ${near.node.name}.`);
  }
  const landmarks = [...LOCAL_BAY_GAZETTEER, ...GLOBAL_GAZETTEER];
  get<HTMLDataListElement>('landmarks').replaceChildren(...landmarks.map((place) => new Option(place.name, place.name)));
  function findLandmarks() {
    const find = (words: string) => { const wanted = words.toLowerCase().trim(); return landmarks.find((place) => place.name.toLowerCase() === wanted) ?? landmarks.find((place) => wanted.length > 2 && `${place.name} ${place.address}`.toLowerCase().includes(wanted)); };
    const [from, to] = [find(get<HTMLInputElement>('from').value), find(get<HTMLInputElement>('to').value)];
    if (!from || !to) { say('Choose both places from the list. Nothing is looked up online.'); return; }
    try {
      revision++;
      use(buildFullCityGraphWithEndpoints(from, to));
      trip.value = 'custom';
    } catch (error) { say(error instanceof Error ? error.message : 'These roads do not reach there.'); }
  }
  function backToPlain() {
    map.destroy();
    map = local;
    layer.replaceChildren();
    layer.hidden = true;
    canvas.style.pointerEvents = 'auto';
    local.resize();
    draw();
  }
  async function chooseBackground() {
    const mine = ++revision;
    const choice = background.value;
    const late = () => gone || mine !== revision;
    backToPlain();
    if (choice === 'plain') { say('Plain background. Nothing is requested.'); return; }
    try {
      if (choice === 'osm') {
        const [L] = await Promise.all([import('leaflet'), leafletStyles()]);
        if (late()) return;
        layer.hidden = false;
        const street = L.map(layer, { scrollWheelZoom: false });
        const tiles = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap contributors', maxZoom: 19 }).addTo(street);
        street.on('move zoom resize', draw);
        street.on('click', (event) => choosePoint(event.latlng));
        tiles.on('tileerror', () => say('Some of the street map could not load. The plain background still works.'));
        map = {
          project: (point) => street.latLngToContainerPoint(point), unproject: ({ x, y }) => street.containerPointToLatLng([x, y]),
          fit: (nodes) => { street.fitBounds(L.latLngBounds(nodes.map(({ lat, lng }) => [lat, lng] as [number, number])), { padding: [45, 45], animate: false }); },
          resize: () => { street.invalidateSize({ animate: false }); }, destroy: () => { street.off(); tiles.off(); street.remove(); },
        };
      } else {
        const key = get<HTMLInputElement>('key').value.trim() || root.dataset.gmapToken || await getSecureStoredApiKey();
        if (!key) { background.value = 'plain'; say('Google Maps needs your own browser key. The other two backgrounds do not.'); return; }
        await loadGoogleMapsSDK(key);
        if (late()) return;
        layer.hidden = false;
        const street = new google.maps.Map(layer, { center: graph.nodes.get(startId)!, zoom: 11, styles: isDarkTheme() ? GOOGLE_MAPS_DARK_STYLE : [], gestureHandling: 'cooperative', streetViewControl: false, fullscreenControl: false });
        const overlay = new google.maps.OverlayView();
        overlay.onAdd = () => {};
        overlay.draw = () => { if (!gone) draw(); };
        overlay.onRemove = () => {};
        overlay.setMap(street);
        const listener = street.addListener('click', (event: google.maps.MapMouseEvent) => { if (event.latLng) choosePoint(event.latLng.toJSON()); });
        map = {
          project: (point) => overlay.getProjection()?.fromLatLngToContainerPixel(point) ?? local.project(point),
          unproject: ({ x, y }) => overlay.getProjection()?.fromContainerPixelToLatLng(new google.maps.Point(x, y))?.toJSON() ?? local.unproject({ x, y }),
          fit: (nodes) => { const bounds = new google.maps.LatLngBounds(); nodes.forEach((node) => bounds.extend(node)); street.fitBounds(bounds, 45); },
          resize: () => google.maps.event.trigger(street, 'resize'), destroy: () => { listener.remove(); overlay.setMap(null); google.maps.event.clearInstanceListeners(street); },
        };
      }
      canvas.style.pointerEvents = 'none';
      map.fit(tripNodes());
      draw();
      say('The street map is only a background. The searches still use this page’s own roads.');
    } catch {
      if (late()) return;
      background.value = 'plain';
      backToPlain();
      say('The street map could not load. Back to the plain background.');
    }
  }
  const stopAuth = onGoogleMapsAuthFailure(() => { if (!gone && background.value === 'google') { background.value = 'plain'; void chooseBackground(); } });

  const describe = () => setLabel(note, how.value === 'all' ? 'Five searches on the same trip. The dots show the first one, Dijkstra.' : ALGORITHMS[how.value as AlgorithmId].description);
  trip.addEventListener('change', loadTrip, { signal });
  how.addEventListener('change', () => { forget(); describe(); }, { signal });
  playButton.addEventListener('click', play, { signal });
  get('step').addEventListener('click', () => { pause(); if (!results.length) compute(); at = Math.min(longest(), at + 1); update(); }, { signal });
  position.addEventListener('input', () => { const wanted = Number(position.value); pause(); if (!results.length) { compute(); at = longest(); } else at = Math.min(longest(), wanted); update(); }, { signal });
  for (const select of [startPick, goalPick]) select.addEventListener('change', () => { [startId, goalId] = [startPick.value, goalPick.value]; map.fit(tripNodes()); forget(); }, { signal });
  canvas.addEventListener('click', (event) => { const box = canvas.getBoundingClientRect(); choosePoint(map.unproject({ x: event.clientX - box.left, y: event.clientY - box.top })); }, { signal });
  get('find').addEventListener('click', findLandmarks, { signal });
  background.addEventListener('change', () => void chooseBackground(), { signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); }, { signal });
  document.addEventListener('khc:theme-change', draw, { signal });

  loadTrip();
  describe();
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  const api: ExplorerTestApi = { state: () => ({ trip: trip.value, startId, goalId, results, step: at, playing, background: background.value }) };
  window.__bayRouteCities = api;
  return {
    destroy: () => {
      if (gone) return;
      gone = true;
      revision++;
      pause();
      abort.abort();
      observer.disconnect();
      map.destroy();
      stopAuth();
      if (window.__bayRouteCities === api) delete window.__bayRouteCities;
    },
  };
}
