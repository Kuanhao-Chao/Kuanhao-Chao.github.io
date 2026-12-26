import { describe, it, expect } from 'vitest';
import {
  buildFullCityRoadGraph,
  spliceEndpointIntoCityGraph,
  cityRoadGraphToBayGraph,
  buildFullCityGraphWithEndpoints,
} from './cityRoadGraph';
import { runPathfinding } from './pathfinding';
import type { BayEdge, BayGraph } from './bayGraph';
import { BAYROUTE_TRIPS, cityLabels, extraMinutes, tripView } from './bayRouteTrips';

/** A small graph with two-way roads and no distances to guess from. */
function exampleGraph(points: Array<[string, number, number]>, links: Array<[string, string, number]>): BayGraph {
  const graph: BayGraph = { nodes: new Map(), adjacency: new Map(), edges: [], heuristicMode: 'zero' };
  for (const [id, x, y] of points) {
    graph.nodes.set(id, { id, name: id, city: 'Test', region: 'global', type: 'junction', x, y, lat: y, lng: x });
    graph.adjacency.set(id, []);
  }
  for (const [u, v, weight] of links) {
    const edge: BayEdge = { u, v, name: `${u}–${v}`, distance: weight, speedLimit: 60, roadType: 'arterial' };
    graph.edges.push(edge);
    graph.adjacency.get(u)!.push({ target: v, weight, edge });
    graph.adjacency.get(v)!.push({ target: u, weight, edge });
  }
  return graph;
}

describe('CityRoadGraph Engine', () => {
  it('builds an interconnected curated road network', () => {
    const graph = buildFullCityRoadGraph();

    expect(graph.nodes.size).toBeGreaterThan(80);
    expect(graph.edges.length).toBeGreaterThan(150);

    // Verify all nodes have adjacency entries
    for (const [nodeId] of graph.nodes) {
      expect(graph.adjacency.has(nodeId)).toBe(true);
      expect(graph.adjacency.get(nodeId)!.length).toBeGreaterThan(0);
    }
  });

  it('connects key city landmarks across San Francisco and Bay corridors', () => {
    const cityGraph = buildFullCityRoadGraph();
    const bayGraph = cityRoadGraphToBayGraph(cityGraph);

    // Run Dijkstra from SF Ferry Building to Ocean Beach
    const oceanRes = runPathfinding('dijkstra', bayGraph, 'mkt_steuart', 'gry_ocean_beach');
    expect(oceanRes.found).toBe(true);
    expect(oceanRes.path.length).toBeGreaterThan(5);
    expect(oceanRes.totalDistanceMiles).toBeGreaterThan(5);

    // Run A* from Ferry Building to UC Berkeley across the Bay Bridge
    const berkeleyRes = runPathfinding('a_star', bayGraph, 'mkt_steuart', 'berkeley_campus');
    expect(berkeleyRes.found).toBe(true);
    expect(berkeleyRes.path.length).toBeGreaterThan(5);
    expect(berkeleyRes.totalDistanceMiles).toBeGreaterThan(8);

    // Run Bidirectional A* from Presidio to Stanford University
    const stanfordRes = runPathfinding('bidirectional_a_star', bayGraph, 'ggb_toll_plaza', 'palo_alto_stanford');
    expect(stanfordRes.found).toBe(true);
    expect(stanfordRes.path.length).toBeGreaterThan(5);
  });

  it('snaps a nearby landmark without creating local connectors and keeps a represented route', () => {
    const cityGraph = buildFullCityRoadGraph();
    const snapped = spliceEndpointIntoCityGraph(cityGraph, { name: 'Coit Tower', lat: 37.8024, lng: -122.4058 }, true);
    expect(snapped.graph).toBe(cityGraph);
    expect(snapped.graph.edges.length).toBe(cityGraph.edges.length);
    const result = runPathfinding('a_star', cityRoadGraphToBayGraph(snapped.graph), snapped.nodeId, 'twin_peaks_summit');
    expect(result.found).toBe(true);
    expect(result.path[0]).toBe(snapped.nodeId);
    expect(result.path[result.path.length - 1]).toBe('twin_peaks_summit');
  });

  it('runs all 5 algorithms on the full city network', () => {
    const cityGraph = buildFullCityRoadGraph();
    const bayGraph = cityRoadGraphToBayGraph(cityGraph);

    const startId = 'mkt_steuart';
    const goalId = 'twin_peaks_summit';

    const dijkstra = runPathfinding('dijkstra', bayGraph, startId, goalId);
    const aStar = runPathfinding('a_star', bayGraph, startId, goalId);
    const biAStar = runPathfinding('bidirectional_a_star', bayGraph, startId, goalId);
    const greedy = runPathfinding('greedy', bayGraph, startId, goalId);
    const bfs = runPathfinding('bfs', bayGraph, startId, goalId);

    expect(dijkstra.found).toBe(true);
    expect(aStar.found).toBe(true);
    expect(biAStar.found).toBe(true);
    expect(greedy.found).toBe(true);
    expect(bfs.found).toBe(true);

    // Dijkstra and A* should find the exact same optimal travel time
    expect(aStar.totalTimeMinutes).toBeCloseTo(dijkstra.totalTimeMinutes, 0.5);
    // A* should explore fewer or equal nodes than Dijkstra
    expect(aStar.exploredCount).toBeLessThanOrEqual(dijkstra.exploredCount);
  });

  it('preserves multi-point curved polyline geometry across all major bridges and freeways', () => {
    const cityGraph = buildFullCityRoadGraph();
    const bayGraph = cityRoadGraphToBayGraph(cityGraph);

    // Verify all edges have valid polyline paths
    for (const edge of bayGraph.edges) {
      expect(edge.path).toBeDefined();
      expect(edge.path!.length).toBeGreaterThanOrEqual(2);
      for (const pt of edge.path!) {
        expect(pt.lat).toBeGreaterThan(37.0);
        expect(pt.lat).toBeLessThan(38.5);
        expect(pt.lng).toBeGreaterThan(-123.0);
        expect(pt.lng).toBeLessThan(-121.5);
      }
    }

    // Verify Bay Bridge has multi-point curved polyline geometry
    const bayBridgeEdge = bayGraph.edges.find(
      (e) => e.u === 'bb_anchorage' && e.v === 'bb_yerba_buena'
    );
    expect(bayBridgeEdge).toBeDefined();
    expect(bayBridgeEdge!.path!.length).toBeGreaterThanOrEqual(4);

    // Verify Golden Gate Bridge has multi-point curved polyline geometry
    const ggbEdge = bayGraph.edges.find(
      (e) => e.u === 'ggb_toll_plaza' && e.v === 'ggb_south_tower'
    );
    expect(ggbEdge).toBeDefined();
    expect(ggbEdge!.path!.length).toBeGreaterThanOrEqual(3);

    // Verify San Mateo Bridge spans the lower bay with curved geometry
    const sanMateoEdge = bayGraph.edges.find(
      (e) => e.u === 'san_mateo_bridge_west' && e.v === 'hayward_downtown'
    );
    expect(sanMateoEdge).toBeDefined();
    expect(sanMateoEdge!.path!.length).toBeGreaterThanOrEqual(5);

    // Verify Dumbarton Bridge connects Peninsula to East Bay
    const dumbartonEdge = bayGraph.edges.find(
      (e) => e.u === 'dumbarton_bridge_west' && e.v === 'fremont_downtown'
    );
    expect(dumbartonEdge).toBeDefined();
    expect(dumbartonEdge!.path!.length).toBeGreaterThanOrEqual(4);

    // Verify Richmond-San Rafael Bridge connects North Bay to East Bay
    const richmondEdge = bayGraph.edges.find(
      (e) => e.u === 'marin_san_rafael' && e.v === 'richmond_downtown'
    );
    expect(richmondEdge).toBeDefined();
    expect(richmondEdge!.path!.length).toBeGreaterThanOrEqual(5);
  });

  it('builds and routes through the New York City full city network', () => {
    const timesSq = { name: 'Times Square', lat: 40.7580, lng: -73.9855 };
    const brooklyn = { name: 'Brooklyn Bridge Promenade', lat: 40.7061, lng: -73.9969 };

    const res = buildFullCityGraphWithEndpoints(timesSq, brooklyn);
    expect(res.graph.nodes.size).toBeGreaterThan(20);
    expect(res.graph.edges.length).toBeGreaterThan(40);
    expect(res.maneuvers.length).toBeGreaterThan(3);
    expect(res.totalDistanceMiles).toBeGreaterThan(3);

    const aStar = runPathfinding('a_star', res.graph, res.startId, res.goalId);
    expect(aStar.found).toBe(true);
    expect(aStar.totalDistanceMiles).toBeGreaterThan(3);
  });

  it('builds and routes through the Tokyo central city network', () => {
    const shibuya = { name: 'Shibuya Crossing', lat: 35.6595, lng: 139.7005 };
    const tokyoTower = { name: 'Tokyo Tower', lat: 35.6586, lng: 139.7454 };

    const res = buildFullCityGraphWithEndpoints(shibuya, tokyoTower);
    expect(res.graph.nodes.size).toBeGreaterThan(14);
    expect(res.graph.edges.length).toBeGreaterThan(25);
    expect(res.maneuvers.length).toBeGreaterThan(2);

    const aStar = runPathfinding('a_star', res.graph, res.startId, res.goalId);
    expect(aStar.found).toBe(true);
  });

  it('builds and routes through the London Thames city network', () => {
    const westminster = { name: 'Westminster Palace', lat: 51.4994, lng: -0.1248 };
    const towerBridge = { name: 'Tower Bridge', lat: 51.5055, lng: -0.0754 };

    const res = buildFullCityGraphWithEndpoints(westminster, towerBridge);
    expect(res.graph.nodes.size).toBeGreaterThan(14);
    expect(res.graph.edges.length).toBeGreaterThan(25);

    const aStar = runPathfinding('a_star', res.graph, res.startId, res.goalId);
    expect(aStar.found).toBe(true);
  });

  it('builds and routes through the Taipei city network', () => {
    const tpe101 = { name: 'Taipei 101', lat: 25.0339, lng: 121.5645 };
    const shilin = { name: 'Shilin Night Market', lat: 25.0881, lng: 121.5244 };

    const res = buildFullCityGraphWithEndpoints(tpe101, shilin);
    expect(res.graph.nodes.size).toBeGreaterThan(16);
    expect(res.graph.edges.length).toBeGreaterThan(30);

    const aStar = runPathfinding('a_star', res.graph, res.startId, res.goalId);
    expect(aStar.found).toBe(true);
  });
});

describe('curated road endpoints', () => {
  it('keeps all six trips on their supported curated graphs', () => {
    for (const trip of BAYROUTE_TRIPS) {
      const result = buildFullCityGraphWithEndpoints(trip.start, trip.goal);
      expect(result.graph.nodes.has(result.startId)).toBe(true);
      expect(result.graph.nodes.has(result.goalId)).toBe(true);
      expect(result.totalDurationMinutes).toBeGreaterThan(0);
    }
  });
  it('the two-sided search is right about a slow direct road, a dead end and an early meeting', () => {
    const cost = (graph: BayGraph) => runPathfinding('bidirectional_a_star', graph, 'S', 'T').totalTimeMinutes;
    expect(cost(exampleGraph([['S', 0, 0], ['A', 1, .7], ['B', 2, .7], ['T', 3, 0]], [['S', 'T', 9], ['S', 'A', 1], ['A', 'B', 1], ['B', 'T', 1]]))).toBe(3);
    expect(cost({ ...exampleGraph([['S', 0, 0], ['A', 0, 1], ['B', 2, 1], ['T', 2, 0], ['C', .7, .1], ['D', .75, .3]], [['S', 'A', 1], ['A', 'B', 3], ['B', 'T', 1], ['S', 'C', .2], ['C', 'D', .2]]), heuristicMode: 'geodesic' })).toBe(5);
    expect(cost(exampleGraph([['S', 0, 0], ['A', 1, .8], ['B', .6, -.7], ['C', 1.5, -.7], ['T', 2.5, 0]], [['S', 'A', 5], ['A', 'T', 5], ['S', 'B', 1], ['B', 'C', 1], ['C', 'T', 9]]))).toBe(10);
  });
  it('snaps to a represented junction without adding roads or nodes', () => {
    const graph = buildFullCityRoadGraph();
    const node = [...graph.nodes.values()][0];
    const result = spliceEndpointIntoCityGraph(graph, { name: 'Nearby', lat: node.lat + .0001, lng: node.lng }, true);
    expect(result.nodeId).toBe(node.id);
    expect(result.graph.nodes.size).toBe(graph.nodes.size);
    expect(result.graph.edges.length).toBe(graph.edges.length);
  });
  it('rejects cross-region routes instead of inventing transcontinental connectors', () => {
    expect(() => buildFullCityGraphWithEndpoints({ name: 'SF', lat: 37.79, lng: -122.4 }, { name: 'NYC', lat: 40.75, lng: -73.98 })).toThrow(/region/i);
  });
});

describe('the city explorer', () => {
  it('frames the trip, not the whole region, and keeps north up and distances even', () => {
    for (const trip of BAYROUTE_TRIPS) for (const [width, height] of [[284, 300], [720, 420]]) {
      const { graph, startId, goalId } = buildFullCityGraphWithEndpoints(trip.start, trip.goal);
      const route = runPathfinding('dijkstra', graph, startId, goalId).path.map((id) => graph.nodes.get(id)!);
      const view = tripView(route, width, height);
      const at = route.map(({ lat, lng }) => ({ x: width / 2 + (lng - view.lng) * view.x, y: height / 2 - (lat - view.lat) * view.y }));
      for (const { x, y } of at) { expect(x).toBeGreaterThanOrEqual(39); expect(x).toBeLessThanOrEqual(width - 39); expect(y).toBeGreaterThanOrEqual(39); expect(y).toBeLessThanOrEqual(height - 39); }
      const spread = Math.max(Math.max(...at.map(({ x }) => x)) - Math.min(...at.map(({ x }) => x)) - (width - 80), Math.max(...at.map(({ y }) => y)) - Math.min(...at.map(({ y }) => y)) - (height - 80));
      expect(Math.abs(spread), trip.id).toBeLessThan(1);
      expect(view.x / view.y).toBeCloseTo(Math.cos((view.lat * Math.PI) / 180), 6);
    }
  });
  it('writes both names in full, inside the picture and clear of each other', () => {
    const measure = (text: string) => text.length * 7.4;
    const ends = (ax: number, ay: number, bx: number, by: number) => [{ text: 'From: SF Ferry Building / Embarcadero', x: ax, y: ay }, { text: 'To: Berkeley', x: bx, y: by }];
    for (const [width, height] of [[284, 300], [720, 420]]) for (const points of [ends(40, 40, 60, 52), ends(width - 40, height - 40, width - 45, height - 44), ends(width / 2, height / 2, width / 2 + 5, height / 2), ends(40, 40, width - 40, height - 40)]) {
      const plates = cityLabels(points, width, height, measure);
      expect(plates).toHaveLength(2);
      for (const { x, y, w, h } of plates) { expect(x).toBeGreaterThanOrEqual(0); expect(y).toBeGreaterThanOrEqual(0); expect(x + w).toBeLessThanOrEqual(width); expect(y + h).toBeLessThanOrEqual(height); }
      const [a, b] = plates;
      expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).toBe(false);
      for (const plate of plates) for (const point of points) expect(point.x > plate.x && point.x < plate.x + plate.w && point.y > plate.y && point.y < plate.y + plate.h).toBe(false);
      if (width > 300) expect(a.text).toBe(points[0].text);
      expect(measure(a.text)).toBeLessThanOrEqual(a.w - 16);
    }
  });
  it('puts a name on the side away from the other end, where the route is not', () => {
    const [low, high] = cityLabels([{ text: 'From: Westminster', x: 60, y: 200 }, { text: 'To: Tower Bridge', x: 230, y: 150 }], 324, 360, (text) => text.length * 7.4);
    expect(low.y).toBeGreaterThan(200);
    expect(high.y + high.h).toBeLessThan(150);
  });
  it('drops what is in brackets before it cuts a name short', () => {
    const name = (text: string, width: number) => cityLabels([{ text, x: 100, y: 100 }], width, 300, (words) => words.length * 7.4)[0].text;
    expect(name('To: University Ave & Oxford St (UC Berkeley Sather Tower / Campanile)', 700)).toBe('To: University Ave & Oxford St (UC Berkeley Sather Tower / Campanile)');
    expect(name('To: University Ave & Oxford St (UC Berkeley Sather Tower / Campanile)', 324)).toBe('To: University Ave & Oxford St');
    expect(name('From: A very long name with no brackets in it anywhere', 200)).toMatch(/^From: A very.*…$/);
  });
  it('compares exact minutes, and shows a difference that adds up', () => {
    expect(extraMinutes(9.6, 9.6)).toBe('');
    expect(extraMinutes(9.94, 9.56)).toBe('+0.3');
    expect(extraMinutes(9.62, 9.6)).toBe('<0.1');
    expect(extraMinutes(10.3, 8)).toBe('+2.3');
  });
});
