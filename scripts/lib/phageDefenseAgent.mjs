/**
 * A careful player for Phage Defense. Before each wave it reads what is coming, works out how much of
 * it the defenses can stop, and spends on whatever helps most until there is a margin. It only makes
 * moves the page offers, and keeps a list of them, so the browser checks can play the same game.
 *
 * It is evidence that a mission can be won, not a measure of how hard it is.
 */
import {
  COLS, MISSIONS, PHAGES, ROWS, TOWERS, WORKS,
  build, buildable, damageOf, gapOf, helpOf, reachOf, routeCells, sendWave, slowOf, startGame, step, upgrade, upgradeCost, usePower,
} from '../../src/lib/phageDefense.ts';

const FRAME = 1 / 60;
/** How much more than the bare need to have ready. */
const MARGIN = 1.5;
/** Shots wasted on a phage that was nearly gone, or while turning to the next. */
const USEFUL = 0.72;
/** How much each later wave counts against the one before it. */
const LATER = 0.45;

/** Cells of a route a defense there reaches. */
function reached(route, c, r, reach) {
  const cells = routeCells(route);
  let length = 0;
  for (let i = 0; i < cells.length - 1; i++)
    for (let t = 0.125; t < 1; t += 0.25) {
      const x = cells[i][0] + (cells[i + 1][0] - cells[i][0]) * t;
      const y = cells[i][1] + (cells[i + 1][1] - cells[i][1]) * t;
      if (Math.hypot(c - x, r - y) <= reach) length += 0.25;
    }
  return length;
}

/** Damage one defense can do to one group on its way past. */
function capacity({ mission, wave, routes }, { kind, c, r, level }, group, help = 1) {
  const works = WORKS[kind][group.phage];
  if (!works) return 0;
  const phage = PHAGES[group.phage];
  const length = reached(routes[group.route], c, r, reachOf(kind, level));
  if (!length) return 0;
  const dps = damageOf(kind, level) * TOWERS[kind].rate * works * help;
  if (kind === 'cas13') return (length / (phage.speed * slowOf(level))) * dps * group.count * 0.9;
  return (length / phage.speed + (group.count - 1) * gapOf(mission, wave, group.phage)) * dps * USEFUL;
}

function shortfall(at, towers, wave, margin) {
  const helped = (tower) => Math.max(1, ...towers.filter((other) => other.kind === 'ligase' && Math.hypot(other.c - tower.c, other.r - tower.r) <= reachOf('ligase', other.level)).map(({ level }) => helpOf(level)));
  return wave.reduce((sum, group) => {
    const need = PHAGES[group.phage].health * group.count * margin;
    const have = towers.reduce((total, tower) => total + capacity(at, tower, group, helped(tower)), 0);
    return sum + (Math.max(0, need - have) / PHAGES[group.phage].health) * PHAGES[group.phage].breach;
  }, 0);
}

/** The purchase that helps most, counting each later wave for less, or null once the first is covered. */
function bestBuy(game, allowed, ahead) {
  if (!ahead.length) return null;
  const at = { mission: game.mission, wave: game.wave + 1, routes: MISSIONS[game.mission - 1].routes };
  if (shortfall(at, game.towers, ahead[0], MARGIN) <= 0) return null;
  const value = (towers) => ahead.slice(0, 4).reduce((sum, wave, i) => sum + shortfall(at, towers, wave, MARGIN) * LATER ** i, 0);
  const now = value(game.towers);
  let best = null;
  const offer = (towers, cost, act) => {
    const worth = (now - value(towers)) / cost;
    if (worth > 1e-6 && (!best || worth > best.worth + 1e-9)) best = { worth, cost, act };
  };
  for (const tower of game.towers) {
    const cost = upgradeCost(tower);
    if (cost === null) continue;
    offer(game.towers.map((other) => (other === tower ? { ...tower, level: tower.level + 1 } : other)), cost, { do: 'upgrade', id: tower.id });
  }
  for (const kind of allowed)
    for (let c = 0; c < COLS; c++)
      for (let r = 0; r < ROWS; r++)
        if (buildable(game, c, r)) offer([...game.towers, { kind, c, r, level: 1 }], TOWERS[kind].cost, { do: 'build', kind, c, r });
  return best;
}

/** Plays a whole mission with only the defenses named. */
export function playMission(game, allowed, { powers = true } = {}) {
  const moves = [];
  const { waves, aim } = MISSIONS[game.mission - 1];
  startGame(game);
  const act = (move) => {
    moves.push({ wave: game.wave, at: game.waveTime, ...move });
    if (move.do === 'build') build(game, move.kind, move.c, move.r);
    else if (move.do === 'upgrade') upgrade(game, move.id);
    else if (move.do === 'power') usePower(game, move.power);
    else sendWave(game);
  };
  const health = [];
  while (game.status === 'playing') {
    for (const from of [0, 1])
      for (;;) {
        const pick = bestBuy(game, allowed, waves.slice(game.wave + from));
        if (!pick || pick.cost > game.energy) break;
        act(pick.act);
      }
    // A cell that has been hurt wants a ligase, once the wave itself is covered.
    if (allowed.includes('ligase') && allowed.length > 1 && game.towers.length && !game.towers.some(({ kind }) => kind === 'ligase') && game.energy >= TOWERS.ligase.cost + aim.left && game.health < 100) {
      const spot = { value: -1 };
      for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) if (buildable(game, c, r)) {
        const value = game.towers.filter((tower) => Math.hypot(tower.c - c, tower.r - r) <= reachOf('ligase', 1)).length;
        if (value > spot.value) Object.assign(spot, { value, c, r });
      }
      act({ do: 'build', kind: 'ligase', c: spot.c, r: spot.r });
    }
    act({ do: 'send' });
    while (game.active && game.status === 'playing') {
      step(game, FRAME);
      if (!powers || !allowed.length) continue;
      const ends = MISSIONS[game.mission - 1].routes.map((route) => routeCells(route).length - 1);
      const close = game.phages.filter((phage) => ends[phage.route] - phage.along < 2.5 * PHAGES[phage.kind].speed + 1);
      if (!close.length) continue;
      if (close.length > 5 && !game.used.includes('surge') && usePower(game, 'surge')) moves.push({ wave: game.wave, at: game.waveTime, do: 'power', power: 'surge' });
      else if (!game.powers.rush && usePower(game, 'rush')) moves.push({ wave: game.wave, at: game.waveTime, do: 'power', power: 'rush' });
      else if (!game.powers.hold && usePower(game, 'hold')) moves.push({ wave: game.wave, at: game.waveTime, do: 'power', power: 'hold' });
    }
    health.push(Math.round(game.health));
  }
  return { game, moves, health };
}
