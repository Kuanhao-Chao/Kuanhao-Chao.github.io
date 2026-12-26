/**
 * Phage Defense: the rules. Pure and repeatable; drawing, input, sound and storage belong to
 * `src/scripts/phageDefense.ts` and `phageDefenseArt.ts`.
 *
 * The board is a grid. Phages walk a route from the cell wall to the chromosome, and defenses stand
 * on the free cells. What a defense does to a phage follows what that phage is made of (`WORKS`);
 * the walking, the energy, the health and the powers are the game's own. Nothing here is random, so
 * a mission can be learned.
 */

export type PhageId = 'lambda' | 't7' | 'ms2' | 't4' | 'phikz';
export type TowerId = 'ecori' | 'cas9' | 'cas13' | 'gmrsd' | 'ligase';
export type PowerId = 'hold' | 'surge' | 'rush';
export type Aim = 'first' | 'strong' | 'near';
export type Cell = readonly [column: number, row: number];
export type GameStatus = 'ready' | 'playing' | 'won' | 'lost';

export const COLS = 12;
export const ROWS = 8;

/** `speed` is in cells a second, `gap` the seconds between two of a kind, `breach` what one costs the cell. */
export const PHAGES: Record<PhageId, { name: string; health: number; speed: number; gap: number; breach: number; pays: number }> = {
  lambda: { name: 'λ', health: 60, speed: 1, gap: 1.3, breach: 5, pays: 5 },
  t7: { name: 'T7', health: 50, speed: 1.6, gap: 1.3, breach: 5, pays: 6 },
  ms2: { name: 'MS2', health: 32, speed: 1.15, gap: 0.45, breach: 3, pays: 2 },
  t4: { name: 'T4', health: 210, speed: 0.75, gap: 2.4, breach: 12, pays: 13 },
  phikz: { name: 'φKZ', health: 1000, speed: 0.45, gap: 7, breach: 40, pays: 50 },
};

/** `reach` is in cells. Cas13a strikes everything it reaches; the others one phage at a time. */
export const TOWERS: Record<TowerId, { name: string; cost: number; reach: number; damage: number; rate: number }> = {
  ecori: { name: 'EcoRI', cost: 100, reach: 1.9, damage: 15, rate: 2 },
  cas9: { name: 'Cas9', cost: 160, reach: 3.1, damage: 42, rate: 0.6 },
  cas13: { name: 'Cas13a', cost: 130, reach: 1.9, damage: 10, rate: 1 },
  gmrsd: { name: 'GmrSD', cost: 130, reach: 2.2, damage: 34, rate: 1 },
  ligase: { name: 'Ligase', cost: 120, reach: 1.9, damage: 0, rate: 0 },
};

/**
 * How well each defense works on each phage. The zeros are biology:
 * EcoRI cuts at GAATTC: λ has 5 of them (NC_001416), T7 has none (NC_001604), MS2 is RNA, T4 writes
 * its C with a sugar on it, and φKZ keeps its DNA in a shell. Cas9 cuts DNA, so not MS2 and not φKZ,
 * and it holds T4's sugared DNA badly. GmrSD cuts only sugared DNA. Cas13a cuts RNA, which φKZ
 * makes outside its shell. That Cas13a only slows the DNA phages is the game's choice: in the lab it
 * can stop them too.
 */
export const WORKS: Record<TowerId, Record<PhageId, number>> = {
  ecori: { lambda: 1, t7: 0, ms2: 0, t4: 0, phikz: 0 },
  cas9: { lambda: 1, t7: 1, ms2: 0, t4: 0.25, phikz: 0 },
  cas13: { lambda: 0, t7: 0, ms2: 1, t4: 0, phikz: 1 },
  gmrsd: { lambda: 0, t7: 0, ms2: 0, t4: 1, phikz: 0 },
  ligase: { lambda: 0, t7: 0, ms2: 0, t4: 0, phikz: 0 },
};

export const POWERS: Record<PowerId, { name: string; cost: number; seconds: number }> = {
  hold: { name: 'Hold', cost: 60, seconds: 5 },
  surge: { name: 'Surge', cost: 90, seconds: 0 },
  rush: { name: 'Rush', cost: 70, seconds: 8 },
};
const SURGE_DAMAGE = 40;
const RUSH_RATE = 2;

export const TOP_LEVEL = 3;
const LEVEL_DAMAGE = [1, 1.6, 2.4];
const LEVEL_REACH = [0, 0.25, 0.5];
const LEVEL_COST = [0.7, 1];
/** Cas13a slows what it reaches; a ligase speeds its neighbors and mends the cell. */
const SLOW = [0.7, 0.65, 0.6];
const HELP = [1.25, 1.35, 1.45];
const MEND = [0.3, 0.45, 0.6];
const KEEP = 0.7;
const CLEAR_PAY = 110;

export interface Group { phage: PhageId; count: number; route: number }
interface Core { c: number; r: number; w: number; h: number }
export interface Mission {
  name: string;
  idea: string;
  routes: readonly (readonly Cell[])[];
  core: Core;
  towers: readonly TowerId[];
  energy: number;
  waves: readonly (readonly Group[])[];
  /** How much closer together phages come with every wave. */
  hurry?: number;
  /** The goals: health at the end, how many defenses, and energy left over. */
  aim: { health: number; built: number; left: number };
}

const g = (phage: PhageId, count: number, route = 0): Group => ({ phage, count, route });

export const MISSIONS: readonly Mission[] = [
  {
    name: 'First contact', idea: 'EcoRI cuts DNA at the letters GAATTC. λ has five of them.',
    routes: [[[0, 1], [8, 1], [8, 4], [2, 4], [2, 6], [8, 6]]], core: { c: 9, r: 5, w: 2, h: 2 },
    towers: ['ecori'], energy: 220,
    waves: [[g('lambda', 5)], [g('lambda', 9)], [g('lambda', 14)], [g('lambda', 22)]],
    aim: { health: 90, built: 3, left: 200 },
  },
  {
    name: 'Nothing to cut', idea: 'T7 has no GAATTC anywhere, so EcoRI passes it by. Cas9 reads other letters.',
    routes: [[[2, 0], [2, 5], [5, 5], [5, 2], [9, 2], [9, 4]]], core: { c: 8, r: 5, w: 3, h: 2 },
    towers: ['ecori', 'cas9'], energy: 330,
    waves: [[g('t7', 4)], [g('lambda', 12)], [g('t7', 10)], [g('lambda', 12), g('t7', 10)], [g('t7', 18), g('lambda', 14)]],
    aim: { health: 90, built: 4, left: 200 },
  },
  {
    name: 'Made of RNA', idea: 'MS2 is RNA, and EcoRI and Cas9 cut DNA. Cas13a cuts RNA, and slows what it reaches.',
    routes: [[[0, 1], [8, 1], [8, 3], [7, 3]], [[11, 6], [3, 6], [3, 4], [4, 4]]], core: { c: 5, r: 3, w: 2, h: 2 },
    towers: ['ecori', 'cas9', 'cas13'], energy: 450,
    waves: [[g('ms2', 8)], [g('ms2', 10, 1)], [g('ms2', 12), g('lambda', 6, 1)], [g('t7', 6), g('ms2', 14, 1)], [g('ms2', 18), g('ms2', 18, 1), g('t7', 5)]],
    aim: { health: 90, built: 6, left: 100 },
  },
  {
    name: 'Sugar coat', idea: 'T4 puts a sugar on its C’s. EcoRI cannot cut that and Cas9 grips it badly. GmrSD cuts nothing else.',
    routes: [[[0, 1], [10, 1], [10, 6], [2, 6], [2, 3], [6, 3]]], core: { c: 7, r: 3, w: 2, h: 2 },
    towers: ['ecori', 'cas9', 'cas13', 'gmrsd'], energy: 400,
    waves: [[g('t4', 2)], [g('t4', 5)], [g('ms2', 18), g('t4', 4)], [g('t7', 14), g('t4', 7)], [g('t4', 13), g('lambda', 14)]],
    aim: { health: 90, built: 6, left: 200 },
  },
  {
    name: 'The giant', idea: 'φKZ hides its DNA in a shell, but its RNA comes out. Ligase speeds its neighbors and mends the cell.',
    routes: [[[0, 6], [3, 6], [3, 1], [6, 1], [6, 6], [9, 6], [9, 3]]], core: { c: 9, r: 1, w: 2, h: 2 },
    towers: ['ecori', 'cas9', 'cas13', 'gmrsd', 'ligase'], energy: 640,
    waves: [[g('t4', 3), g('t7', 5)], [g('phikz', 1)], [g('ms2', 20), g('lambda', 10)], [g('phikz', 1), g('t4', 5)], [g('t7', 12), g('t4', 6)], [g('phikz', 3), g('ms2', 16)]],
    aim: { health: 80, built: 8, left: 100 },
  },
  {
    name: 'Full outbreak', idea: 'Fifteen waves by two routes, with every phage. Each wave shows what is coming.',
    routes: [[[0, 1], [4, 1], [4, 4], [1, 4], [1, 6], [7, 6], [7, 4], [8, 4]], [[11, 1], [6, 1], [6, 4], [8, 4]]], core: { c: 9, r: 3, w: 2, h: 2 },
    towers: ['ecori', 'cas9', 'cas13', 'gmrsd', 'ligase'], energy: 420, hurry: 0.03,
    waves: [
      [g('lambda', 5)],
      [g('lambda', 9)],
      [g('t7', 7)],
      [g('lambda', 8, 1), g('t7', 5)],
      [g('ms2', 22)],
      [g('t4', 3), g('lambda', 8, 1)],
      [g('ms2', 18, 1), g('t7', 12)],
      [g('t4', 6), g('t7', 12, 1)],
      [g('ms2', 36), g('lambda', 20, 1)],
      [g('phikz', 2), g('t7', 18), g('lambda', 10, 1)],
      [g('t4', 12), g('ms2', 36, 1)],
      [g('t7', 26, 1), g('lambda', 34), g('t4', 7)],
      [g('phikz', 4), g('ms2', 46, 1), g('t7', 12)],
      [g('t4', 20), g('t7', 28, 1), g('lambda', 20)],
      [g('phikz', 6), g('t4', 14), g('ms2', 46, 1), g('t7', 24, 1)],
    ],
    aim: { health: 70, built: 14, left: 0 },
  },
];
export const OUTBREAK = MISSIONS.length;

export interface Phage { id: number; kind: PhageId; route: number; along: number; x: number; y: number; health: number; slowed: boolean }
export interface Tower {
  id: number;
  kind: TowerId;
  c: number;
  r: number;
  level: number;
  aim: Aim;
  /** What it has cost, and whether all of that can still be had back. */
  spent: number;
  fresh: boolean;
  wait: number;
  cuts: number;
}
interface Arrival { kind: PhageId; route: number; at: number }
export interface Goal { label: string; note: string; met: boolean }

export interface GameState {
  mission: number;
  status: GameStatus;
  paused: boolean;
  time: number;
  energy: number;
  health: number;
  score: number;
  /** Waves sent so far, whether one is on the board, and its own clock, which a hold stops. */
  wave: number;
  active: boolean;
  waveTime: number;
  coming: Arrival[];
  phages: Phage[];
  towers: Tower[];
  built: number;
  used: PowerId[];
  powers: { hold: number; rush: number };
  goals: Goal[];
  nextId: number;
}

export type GameEvent =
  | { type: 'arrive'; phage: Phage }
  | { type: 'shot'; tower: Tower; hits: number[]; at: { x: number; y: number } }
  | { type: 'gone'; phage: Phage; pays: number }
  | { type: 'breach'; phage: Phage }
  | { type: 'clear'; wave: number }
  | { type: 'won' }
  | { type: 'lost' };

// ---------------------------------------------------------------- the map

const missionOf = (game: GameState) => MISSIONS[game.mission - 1];

/** Every cell of a route, from its corners. */
export function routeCells(route: readonly Cell[]): Cell[] {
  const cells: Cell[] = [route[0]];
  for (const [tc, tr] of route.slice(1)) {
    let [c, r] = cells[cells.length - 1];
    while (c !== tc || r !== tr) {
      c += Math.sign(tc - c);
      r += Math.sign(tr - r);
      cells.push([c, r]);
    }
  }
  return cells;
}
const CELLS = new Map(MISSIONS.flatMap(({ routes }) => routes.map((route) => [route, routeCells(route)] as const)));
const cellsOf = (route: readonly Cell[]) => CELLS.get(route) ?? routeCells(route);
export const routeLength = (route: readonly Cell[]): number => cellsOf(route).length - 1;

function pointOn(route: readonly Cell[], along: number) {
  const cells = cellsOf(route);
  const at = Math.max(0, Math.min(cells.length - 1, along));
  const i = Math.min(cells.length - 2, Math.floor(at));
  const [a, b] = [cells[i], cells[i + 1]];
  return { x: a[0] + (b[0] - a[0]) * (at - i) + 0.5, y: a[1] + (b[1] - a[1]) * (at - i) + 0.5 };
}

/** Where a place on the board is drawn. Upright, columns run down the screen. */
export const place = (x: number, y: number, upright: boolean) => (upright ? { x: y, y: x } : { x, y });

export function buildable(game: GameState, c: number, r: number): boolean {
  if (!Number.isInteger(c) || !Number.isInteger(r) || c < 0 || r < 0 || c >= COLS || r >= ROWS) return false;
  const { routes, core } = missionOf(game);
  if (c >= core.c && c < core.c + core.w && r >= core.r && r < core.r + core.h) return false;
  if (routes.some((route) => cellsOf(route).some((cell) => cell[0] === c && cell[1] === r))) return false;
  return !game.towers.some((tower) => tower.c === c && tower.r === r);
}

// ---------------------------------------------------------------- defenses

export const reachOf = (kind: TowerId, level = 1): number => TOWERS[kind].reach + LEVEL_REACH[level - 1];
export const damageOf = (kind: TowerId, level = 1): number => Math.round(TOWERS[kind].damage * LEVEL_DAMAGE[level - 1]);
export const slowOf = (level = 1): number => SLOW[level - 1];
export const helpOf = (level = 1): number => HELP[level - 1];
export const mendOf = (level = 1): number => MEND[level - 1];

const towerBy = (game: GameState, id: number) => game.towers.find((tower) => tower.id === id);
const isOver = (game: GameState) => game.status === 'won' || game.status === 'lost';

export function build(game: GameState, kind: TowerId, c: number, r: number): Tower | null {
  const { cost } = TOWERS[kind];
  if (isOver(game) || !missionOf(game).towers.includes(kind) || game.energy < cost || !buildable(game, c, r)) return null;
  const tower: Tower = { id: game.nextId++, kind, c, r, level: 1, aim: 'first', spent: cost, fresh: !game.active, wait: 0, cuts: 0 };
  game.energy -= cost;
  game.built++;
  game.towers.push(tower);
  updateGoals(game);
  return tower;
}

export const upgradeCost = (tower: Tower): number | null =>
  (tower.level >= TOP_LEVEL ? null : Math.round((TOWERS[tower.kind].cost * LEVEL_COST[tower.level - 1]) / 5) * 5);

export function upgrade(game: GameState, id: number): boolean {
  const tower = towerBy(game, id);
  const cost = tower ? upgradeCost(tower) : null;
  if (!tower || cost === null || game.energy < cost || isOver(game)) return false;
  game.energy -= cost;
  tower.spent += cost;
  tower.level++;
  updateGoals(game);
  return true;
}

export const refundOf = (tower: Tower): number => (tower.fresh ? tower.spent : Math.round(tower.spent * KEEP));

export function recycle(game: GameState, id: number): number {
  const tower = towerBy(game, id);
  if (!tower || isOver(game)) return 0;
  const back = refundOf(tower);
  if (tower.fresh) game.built--;
  game.energy += back;
  game.towers = game.towers.filter((other) => other !== tower);
  updateGoals(game);
  return back;
}

export function aimTower(game: GameState, id: number, aim: Aim): boolean {
  const tower = towerBy(game, id);
  if (tower) tower.aim = aim;
  return !!tower;
}

// ---------------------------------------------------------------- the run

export function createGame(mission: number): GameState {
  const game: GameState = {
    mission, status: 'ready', paused: false, time: 0, energy: MISSIONS[mission - 1].energy, health: 100, score: 0,
    wave: 0, active: false, waveTime: 0, coming: [], phages: [], towers: [], built: 0, used: [], powers: { hold: 0, rush: 0 },
    goals: [], nextId: 1,
  };
  updateGoals(game);
  return game;
}
export function startGame(game: GameState) {
  if (game.status === 'ready') game.status = 'playing';
}

function updateGoals(game: GameState) {
  const { aim, waves } = missionOf(game);
  const won = game.status === 'won';
  const goals: Goal[] = [{ label: `End with the cell at ${aim.health}%`, note: `${Math.ceil(game.health)}%`, met: won && game.health >= aim.health }];
  goals.push({ label: `At most ${aim.built} defenses`, note: `${game.built} built`, met: won && game.built <= aim.built });
  if (aim.left) goals.push({ label: `${aim.left} energy left over`, note: `${game.energy} left`, met: won && game.energy >= aim.left });
  else goals.push({ label: 'Clear 10 waves', note: `${game.wave - Number(game.active || game.status === 'lost')} / ${waves.length}`, met: game.wave - Number(game.active || game.status === 'lost') >= 10 });
  game.goals = goals;
}

export const nextWave = (game: GameState): readonly Group[] | null => missionOf(game).waves[game.wave] ?? null;

export function phageAt(game: GameState, kind: PhageId, route: number, along: number): Phage {
  return { id: game.nextId++, kind, route, along, ...pointOn(missionOf(game).routes[route], along), health: PHAGES[kind].health, slowed: false };
}

/** Seconds between two phages of a kind in a wave. */
export const gapOf = (mission: number, wave: number, phage: PhageId): number =>
  PHAGES[phage].gap * Math.max(0.5, 1 - (MISSIONS[mission - 1].hurry ?? 0) * (wave - 1));

/** Groups on one route follow each other; two routes run side by side. */
export function sendWave(game: GameState): boolean {
  const wave = nextWave(game);
  if (!wave || game.active || game.status !== 'playing') return false;
  const free: Record<number, number> = {};
  game.coming = wave.flatMap(({ phage, count, route }) => {
    const gap = gapOf(game.mission, game.wave + 1, phage);
    const from = free[route] ?? 0.4;
    free[route] = from + count * gap + 0.8;
    return Array.from({ length: count }, (_, i): Arrival => ({ kind: phage, route, at: from + i * gap }));
  }).sort((a, b) => a.at - b.at);
  game.wave++;
  game.active = true;
  game.waveTime = 0;
  game.used = [];
  for (const tower of game.towers) tower.fresh = false;
  return true;
}

export function usePower(game: GameState, power: PowerId): boolean {
  const { cost, seconds } = POWERS[power];
  if (!game.active || game.paused || game.status !== 'playing' || game.energy < cost || game.used.includes(power)) return false;
  game.energy -= cost;
  game.used.push(power);
  if (power === 'surge') for (const phage of game.phages) phage.health -= SURGE_DAMAGE;
  else game.powers[power] = seconds;
  updateGoals(game);
  return true;
}

const away = (tower: Tower, phage: Phage) => Math.hypot(tower.c + 0.5 - phage.x, tower.r + 0.5 - phage.y);
const toGo = (game: GameState, phage: Phage) => routeLength(missionOf(game).routes[phage.route]) - phage.along;

/** What a defense would strike now: everything for Cas13a, one phage for the others. */
export function targetsOf(game: GameState, tower: Tower): Phage[] {
  const reach = reachOf(tower.kind, tower.level);
  const near = game.phages.filter((phage) => phage.health > 0 && WORKS[tower.kind][phage.kind] > 0 && away(tower, phage) <= reach);
  if (tower.kind === 'cas13' || near.length < 2) return near;
  const rank: Record<Aim, (phage: Phage) => number> = {
    first: (phage) => toGo(game, phage), strong: (phage) => -phage.health, near: (phage) => away(tower, phage),
  };
  return [near.reduce((best, phage) => (rank[tower.aim](phage) < rank[tower.aim](best) ? phage : best))];
}

const ligasesNear = (game: GameState, tower: Tower) =>
  game.towers.filter((other) => other.kind === 'ligase' && Math.hypot(other.c - tower.c, other.r - tower.r) <= reachOf('ligase', other.level));
/** How fast a defense works now. Only the best ligase counts. */
export const paceOf = (game: GameState, tower: Tower): number =>
  Math.max(1, ...ligasesNear(game, tower).map(({ level }) => helpOf(level))) * (game.powers.rush > 0 ? RUSH_RATE : 1);

export function step(game: GameState, dt: number): GameEvent[] {
  if (game.status !== 'playing' || game.paused) return [];
  const events: GameEvent[] = [];
  game.time += dt;
  if (!game.active) return events;

  const held = game.powers.hold > 0;
  game.powers.hold = Math.max(0, game.powers.hold - dt);
  game.powers.rush = Math.max(0, game.powers.rush - dt);

  if (!held) {
    game.waveTime += dt;
    while (game.coming.length && game.coming[0].at <= game.waveTime) {
      const { kind, route } = game.coming.shift()!;
      const phage = phageAt(game, kind, route, 0);
      game.phages.push(phage);
      events.push({ type: 'arrive', phage });
    }
  }

  const slowers = game.towers.filter((tower) => tower.kind === 'cas13');
  for (const phage of game.phages) {
    const slow = Math.min(1, ...slowers.filter((tower) => away(tower, phage) <= reachOf('cas13', tower.level)).map(({ level }) => slowOf(level)));
    phage.slowed = slow < 1;
    if (held || phage.health <= 0) continue;
    phage.along += PHAGES[phage.kind].speed * slow * dt;
    Object.assign(phage, pointOn(missionOf(game).routes[phage.route], phage.along));
    if (toGo(game, phage) <= 0) {
      game.health = Math.max(0, game.health - PHAGES[phage.kind].breach);
      events.push({ type: 'breach', phage });
    }
  }
  game.phages = game.phages.filter((phage) => toGo(game, phage) > 0);

  for (const tower of game.towers) {
    const { rate } = TOWERS[tower.kind];
    if (!rate) continue;
    tower.wait = Math.max(0, tower.wait - dt * paceOf(game, tower));
    if (tower.wait > 0) continue;
    const hits = targetsOf(game, tower);
    if (!hits.length) continue;
    tower.wait += 1 / rate;
    for (const phage of hits) {
      phage.health -= damageOf(tower.kind, tower.level) * WORKS[tower.kind][phage.kind];
      if (phage.health <= 0) tower.cuts++;
    }
    events.push({ type: 'shot', tower, hits: hits.map(({ id }) => id), at: { x: hits[0].x, y: hits[0].y } });
  }

  for (const phage of game.phages) {
    if (phage.health > 0) continue;
    const { pays, health } = PHAGES[phage.kind];
    game.energy += pays;
    game.score += health;
    events.push({ type: 'gone', phage, pays });
  }
  game.phages = game.phages.filter((phage) => phage.health > 0);

  const menders = game.towers.filter((tower) => tower.kind === 'ligase');
  if (menders.length && game.health > 0) game.health = Math.min(100, game.health + Math.max(...menders.map(({ level }) => mendOf(level))) * dt);

  if (game.health <= 0) {
    game.status = 'lost';
    events.push({ type: 'lost' });
  } else if (!game.coming.length && !game.phages.length) {
    game.active = false;
    game.powers = { hold: 0, rush: 0 };
    game.energy += CLEAR_PAY;
    game.score += 100;
    events.push({ type: 'clear', wave: game.wave });
    if (!nextWave(game)) {
      game.status = 'won';
      game.score += Math.round(game.health) * 50 + game.energy;
      events.push({ type: 'won' });
    }
  }
  updateGoals(game);
  return events;
}
