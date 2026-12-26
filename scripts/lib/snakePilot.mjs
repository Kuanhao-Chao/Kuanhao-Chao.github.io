/**
 * A simple computer player for Snake, used by the tests and the browser checks. It goes for the nearest
 * base it needs by the shortest way that is free by the time it gets there, and otherwise for the most room.
 */
const DELTA = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const OPPOSITE = { up: 'down', down: 'up', left: 'right', right: 'left' };
const DIRS = Object.keys(DELTA);
const SIZE = 17;

const CELLS = SIZE * SIZE;

function look(state) {
  const id = (x, y) => y * SIZE + x;
  /** When each square is free: never for a wall, and after the tail has gone for the body. */
  const until = new Float64Array(CELLS);
  state.snake.forEach((p, i) => { until[id(p.x, p.y)] = state.snake.length - i + state.grow; });
  for (const p of [...state.walls, ...state.gates.filter((g) => !g.open)]) until[id(p.x, p.y)] = Infinity;
  for (const b of state.blocks) for (const c of b.cells) for (const at of [b.at, b.at + b.way]) {
    const [x, y] = [c.x + DELTA[b.axis][0] * at, c.y + DELTA[b.axis][1] * at];
    if (x >= 0 && y >= 0 && x < SIZE && y < SIZE) until[id(x, y)] = Infinity;
  }
  const arrows = new Map(state.arrows.map((a) => [id(a.x, a.y), a.dir]));
  /** Steps to every square that can be reached, and the first turn on the way there. */
  return (from, start, taken = -1) => {
    const d = new Int16Array(CELLS).fill(-1);
    const first = new Array(CELLS).fill(null);
    const begin = id(from.x, from.y);
    d[begin] = start;
    const queue = [begin];
    for (const here of queue) {
      const [x, y] = [here % SIZE, Math.floor(here / SIZE)];
      for (const dir of DIRS) {
        if (here === begin && start === 0 && dir === OPPOSITE[state.dir]) continue;
        let [nx, ny] = [x + DELTA[dir][0], y + DELTA[dir][1]];
        if (state.wrap) [nx, ny] = [(nx + SIZE) % SIZE, (ny + SIZE) % SIZE];
        else if (nx < 0 || ny < 0 || nx >= SIZE || ny >= SIZE) continue;
        const to = id(nx, ny);
        if (d[to] >= 0 || to === taken || until[to] > d[here] + 1) continue;
        if (arrows.size && (arrows.get(to) === OPPOSITE[dir] || arrows.get(here) === OPPOSITE[dir])) continue;
        d[to] = d[here] + 1;
        first[to] = first[here] ?? dir;
        queue.push(to);
      }
    }
    return { size: queue.length, get: (at) => (d[at] >= 0 ? { d: d[at], first: first[at] } : undefined) };
  };
}

export function nextTurn(state, need = null) {
  const id = (p) => p.y * SIZE + p.x;
  const reach = look(state);
  const [head] = state.snake;
  const all = reach(head, 0);
  const room = (dir) => {
    let [x, y] = [head.x + DELTA[dir][0], head.y + DELTA[dir][1]];
    if (state.wrap) [x, y] = [(x + SIZE) % SIZE, (y + SIZE) % SIZE];
    return all.get(y * SIZE + x)?.first === dir && x >= 0 && y >= 0 && x < SIZE && y < SIZE ? reach({ x, y }, 1, id(head)).size : 0;
  };
  const wanted = state.foods.filter((food) => !need || food.base === need);
  const targets = [...wanted, ...(state.chip && state.chip.age < 30 ? [state.chip] : [])].map((p) => all.get(id(p))).filter(Boolean).sort((a, b) => a.d - b.d);
  // The first turn that leaves enough room to live in; working out all the room there is costs more.
  const enough = state.snake.length + 12;
  const rooms = {};
  const roomAt = (dir) => (rooms[dir] ??= dir === OPPOSITE[state.dir] ? 0 : room(dir));
  let good = targets.find((t) => roomAt(t.first) >= enough);
  if (!good) { const best = Math.max(...DIRS.map(roomAt)); good = targets.find((t) => roomAt(t.first) >= best); }
  const dir = good ? good.first : DIRS.reduce((a, b) => (roomAt(b) > roomAt(a) || (roomAt(b) === roomAt(a) && b === state.dir) ? b : a));
  return dir === state.dir ? null : dir;
}
