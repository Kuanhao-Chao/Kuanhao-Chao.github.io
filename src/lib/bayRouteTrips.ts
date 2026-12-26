/** The trips offered by BayRoute's city explorer, and how it frames one and names its two ends. */
export const BAYROUTE_TRIPS = [
  { id: 'trip_sf_to_berkeley', title: 'SF → Berkeley', start: { name: 'SF Ferry Building', lat: 37.7955, lng: -122.3937 }, goal: { name: 'UC Berkeley', lat: 37.8722, lng: -122.258 } },
  { id: 'trip_nyc_manhattan', title: 'Times Square → Brooklyn', start: { name: 'Times Square', lat: 40.758, lng: -73.9855 }, goal: { name: 'Brooklyn Bridge', lat: 40.706, lng: -73.9969 } },
  { id: 'trip_tokyo_shibuya', title: 'Shibuya → Tokyo Tower', start: { name: 'Shibuya', lat: 35.6595, lng: 139.7005 }, goal: { name: 'Tokyo Tower', lat: 35.6586, lng: 139.7454 } },
  { id: 'trip_london_thames', title: 'Westminster → Tower Bridge', start: { name: 'Westminster', lat: 51.4995, lng: -.1248 }, goal: { name: 'Tower Bridge', lat: 51.5055, lng: -.0754 } },
  { id: 'trip_taipei_101', title: 'Taipei 101 → Shilin', start: { name: 'Taipei 101', lat: 25.0339, lng: 121.5645 }, goal: { name: 'Shilin', lat: 25.0888, lng: 121.5241 } },
  { id: 'trip_sfo_to_stanford', title: 'SFO → Stanford', start: { name: 'SFO Airport', lat: 37.6213, lng: -122.379 }, goal: { name: 'Stanford University', lat: 37.4275, lng: -122.1697 } },
] as const;

/** Room left free at each edge, so that a name fits beside a junction there. */
const MARGIN = 40;

/** The middle of the trip, and how many pixels a degree east and a degree north take. */
export function tripView(points: readonly { lat: number; lng: number }[], width: number, height: number) {
  const [lats, lngs] = [points.map(({ lat }) => lat), points.map(({ lng }) => lng)];
  const [south, north, west, east] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  const lat = (south + north) / 2;
  // A degree east is shorter than a degree north by the cosine of the latitude.
  const narrow = Math.cos((lat * Math.PI) / 180);
  const y = Math.min((width - 2 * MARGIN) / Math.max(1e-4, (east - west) * narrow), (height - 2 * MARGIN) / Math.max(1e-4, north - south));
  return { lat, lng: (west + east) / 2, x: y * narrow, y };
}

export interface Plate { text: string; x: number; y: number; w: number; h: number }
/** A plate for each end's name: inside the picture, off both junctions and off the other plate. */
export function cityLabels(ends: readonly { text: string; x: number; y: number }[], width: number, height: number, measure: (text: string) => number): Plate[] {
  const h = 24;
  const plates: Plate[] = [];
  const meets = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  for (const { text: full, x, y } of ends) {
    // The route leaves towards the other end, so the name goes on the far side.
    const below = ends.some((end) => end.y < y);
    let text = measure(full) > width - 24 ? full.replace(/ \(.*\)$/, '') : full;
    while (measure(text) > width - 24 && text.length > 8) text = `${text.replace(/…$/, '').slice(0, -1).trimEnd()}…`;
    const w = measure(text) + 16;
    const left = Math.min(width - w - 2, Math.max(2, x - w / 2));
    const rows = [...(below ? [y + 14, y - h - 14] : [y - h - 14, y + 14]), ...Array.from({ length: Math.floor(height / 6) }, (_, i) => y + (i % 2 ? 1 : -1) * (16 + 6 * i))].map((top) => Math.min(height - h - 2, Math.max(2, top)));
    const free = (top: number) => { const plate = { x: left, y: top, w, h }; return !plates.some((other) => meets(plate, other)) && !ends.some((end) => meets(plate, { x: end.x - 10, y: end.y - 10, w: 20, h: 20 })); };
    plates.push({ text, x: left, y: rows.find(free) ?? rows[0], w, h });
  }
  return plates;
}

/** How much slower than the best, or nothing for a tie. The minutes are compared as they are; only the text is rounded. */
export function extraMinutes(minutes: number, best: number): string {
  if (minutes - best < 1e-9) return '';
  const tenths = Math.round(minutes * 10) - Math.round(best * 10);
  return tenths ? `+${(tenths / 10).toFixed(1)}` : '<0.1';
}
