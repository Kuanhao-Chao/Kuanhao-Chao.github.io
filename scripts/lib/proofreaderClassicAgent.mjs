/**
 * A scripted player for Proofreader Classic that only uses what a visitor has: turning, walking and firing.
 * It shows that a mission can be finished. It does not show how hard it is for a person.
 *
 * It holds everything it needs, so the unit tests can call it and a browser check can send it into the page.
 */
export function driveProofreaderClassic({ api = globalThis.window?.__proofreaderClassic, seconds = 600, pace = 4 } = {}) {
  const wrap = (a) => ((((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
  const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const angle = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
  const cell = (at) => ({ x: Math.floor(at.x), y: Math.floor(at.y) });
  const blocksSight = (value) => (value > 0 && value < 6) || (value >= 10 && value < 20);
  const sees = (s, a, b) => {
    const n = Math.ceil(far(a, b) / 0.06);
    for (let i = 1; i < n; i++) if (blocksSight(s.map[Math.floor(a.y + ((b.y - a.y) * i) / n)][Math.floor(a.x + ((b.x - a.x) * i) / n)])) return false;
    return true;
  };
  const free = (s, x, y) => [[-1, -1], [1, -1], [-1, 1], [1, 1]].every(([dx, dy]) => s.map[Math.floor(y + dy * 0.24)]?.[Math.floor(x + dx * 0.24)] === 0);
  /** Steps from every square to `to`; -1 where there is no way. */
  const field = (s, to) => {
    const steps = s.map.map((row) => row.map(() => -1)), queue = [cell(to)];
    if (s.map[queue[0].y]?.[queue[0].x] === undefined) return steps;
    steps[queue[0].y][queue[0].x] = 0;
    for (const at of queue) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = at.x + dx, y = at.y + dy;
      if (s.map[y]?.[x] !== 0 || steps[y][x] >= 0) continue;
      steps[y][x] = steps[at.y][at.x] + 1;
      queue.push({ x, y });
    }
    return steps;
  };
  const awayFrom = (s, at) => { const steps = field(s, at), here = cell(s.player); return steps[here.y][here.x]; };
  const toward = (s, to) => {
    const steps = field(s, to), here = cell(s.player);
    let best = steps[here.y][here.x], next = null;
    if (best < 0) return null;
    if (best === 0) next = to;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const value = steps[here.y + dy]?.[here.x + dx] ?? -1;
      if (value >= 0 && value < best) { best = value; next = { x: here.x + dx + 0.5, y: here.y + dy + 0.5 }; }
    }
    if (!next || far(next, s.player) < 0.05) return { dx: 0, dy: 0 };
    const a = angle(s.player, next);
    return { dx: Math.cos(a), dy: Math.sin(a) };
  };
  const open = (e) => (e.kind === 'deletion' ? ['windup', 'rest', 'panic'].includes(e.mode) : e.kind === 'guardian' ? ['rest', 'stunned'].includes(e.mode) : true);
  /** Sideways out of a lane: on to the side it is already on, if there is room, or to the side with more. */
  const aside = (s, heading, off = 0) => {
    const { player } = s;
    const [one, two] = [1, -1].map((side) => {
      const a = heading + (side * Math.PI) / 2;
      let room = 0;
      while (room < 2 && free(s, player.x + Math.cos(a) * (room + 0.1), player.y + Math.sin(a) * (room + 0.1))) room += 0.1;
      return { side, room, dx: Math.cos(a), dy: Math.sin(a) };
    });
    const on = off > 0 ? one : two;
    if (Math.abs(off) > 0.05 && on.room + Math.abs(off) > 0.8) return on;
    return one.room >= two.room ? one : two;
  };

  let still = 0, last = { x: 0, y: 0 };
  for (let ticks = 0; ticks < seconds * 120 && api.state().status === 'playing'; ticks += pace) {
    const s = api.state(), { player } = s;
    const live = s.enemies.filter((e) => e.hp > 0);
    const seen = live.filter((e) => far(e, player) < 14 && sees(s, player, e)).sort((a, b) => far(a, player) - far(b, player));
    const cracks = s.map.flatMap((row, y) => row.flatMap((value, x) => (value === 5 ? [{ x: x + 0.5, y: y + 0.5 }] : [])));
    const ways = s.consoles.filter((c) => !c.on).map((c) => ({ c, steps: awayFrom(s, c) })).filter((w) => w.steps >= 0).sort((a, b) => a.steps - b.steps);
    const doors = s.gates.filter((g) => g.open < 1 && g.by < 3 && s.consoles[g.by]?.on);

    // Where to go.
    let goal = null, bait = null;
    const supply = (kind) => s.supplies.filter((one) => one.kind === kind && one.back === 0).map((one) => ({ one, steps: awayFrom(s, one) })).filter((w) => w.steps >= 0).sort((a, b) => a.steps - b.steps)[0]?.one;
    if (s.exitOpen) goal = s.exit;
    else if (player.ammo < 8 && supply('charge')) goal = supply('charge');
    else if (player.health < 55 && supply('health')) goal = supply('health');
    else if (ways.length) goal = ways[0].c;
    else if (doors.length) {
      // The free square beside the door that is nearest.
      goal = doors.flatMap((g) => [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: g.x + dx + 0.5, y: g.y + dy + 0.5 })))
        .filter((at) => s.map[Math.floor(at.y)]?.[Math.floor(at.x)] === 0 && awayFrom(s, at) >= 0)[0] ?? null;
    } else if (cracks.length) {
      // Stand before a cracked wall and wait for an insertion to run at it.
      bait = cracks.flatMap((crack) => [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: crack.x + dx, y: crack.y + dy, crack })))
        .filter((at) => s.map[Math.floor(at.y)]?.[Math.floor(at.x)] === 0).map((at) => ({ at, steps: awayFrom(s, at) })).filter((w) => w.steps >= 0)
        .sort((a, b) => a.steps - b.steps)[0]?.at ?? null;
      goal = bait;
    }
    const boss = live.find((e) => e.kind === 'guardian');
    if (!goal && boss) goal = null;
    else if (!goal && live[0]) goal = live[0];

    let move = goal ? (toward(s, goal) ?? { dx: 0, dy: 0 }) : { dx: 0, dy: 0 };
    let aim = move.dx || move.dy ? Math.atan2(move.dy, move.dx) : player.angle, fire = false, pulse = false;

    // Who to shoot. While it is the bait for a cracked wall, it leaves the last insertion alone.
    const chargers = live.filter((e) => e.kind === 'insertion' && e.mode !== 'asleep' && far(e, player) < 12).length;
    const targets = seen.filter((e) => open(e) && !(bait && e.kind === 'insertion' && chargers < 2));
    const target = targets.find((e) => e.mode === 'stunned') ?? targets[0];
    if (target) {
      aim = angle(player, target);
      if (target.kind === 'repeat' && !target.small && player.ammo >= 9 && s.pulseCooldown <= 0 && far(target, player) < 6) pulse = true;
      else fire = !(target.kind === 'repeat' && !target.small && player.ammo >= 9 && far(target, player) > 2.5);
      const d = far(target, player);
      // Give ground to what bites, and circle what shoots.
      if (['substitution', 'repeat'].includes(target.kind) && d < 3) move = { dx: -Math.cos(aim), dy: -Math.sin(aim) };
      if (target.kind === 'guardian') move = { dx: 0, dy: 0 };
    }
    const next = { x: player.x + move.dx * 0.3, y: player.y + move.dy * 0.3 };
    if (target && !free(s, next.x, next.y)) { const out = aside(s, aim); move = { dx: out.dx, dy: out.dy }; }

    // Out of the way of whatever is coming.
    const runner = [...seen].sort((a, b) => (b.mode === 'act') - (a.mode === 'act')).find((e) => (e.mode === 'act' || (e.mode === 'windup' && e.t > 0.1)) && (e.kind === 'insertion' || (e.kind === 'guardian' && e.hp <= 18 && e.hp > 9)));
    if (runner) {
      const off = Math.sin(angle(runner, player) - runner.heading) * far(runner, player);
      if (Math.abs(off) < 1.2) move = aside(s, runner.heading, off);
      else if (bait) move = { dx: 0, dy: 0 };
    }
    const shell = s.shells.filter((one) => far(one, player) < 5 && Math.abs(wrap(angle(one, player) - Math.atan2(one.vy, one.vx))) < 0.5).sort((a, b) => far(a, player) - far(b, player))[0];
    if (shell && !runner) {
      const heading = Math.atan2(shell.vy, shell.vx), off = Math.sin(angle(shell, player) - heading) * far(shell, player);
      if (Math.abs(off) < 0.6) {
        const side = off >= 0 ? 1 : -1, a = heading + (side * Math.PI) / 2;
        move = free(s, player.x + Math.cos(a) * 0.4, player.y + Math.sin(a) * 0.4) ? { dx: Math.cos(a), dy: Math.sin(a) } : aside(s, heading);
      }
    }
    // Wedged on a corner: head for the middle of the square.
    still = far(last, player) < 0.01 && (move.dx || move.dy) ? still + 1 : 0;
    last = { x: player.x, y: player.y };
    if (still > 8) { const c = cell(player), a = angle(player, { x: c.x + 0.5, y: c.y + 0.5 }); move = { dx: Math.cos(a), dy: Math.sin(a) }; if (still > 16) still = 0; }

    api.turn(wrap(aim - player.angle));
    api.setInput({ forward: move.dx * Math.cos(aim) + move.dy * Math.sin(aim), strafe: -move.dx * Math.sin(aim) + move.dy * Math.cos(aim), turn: 0, fire, pulse });
    api.tick(pace);
  }
  api.setInput({ forward: 0, strafe: 0, turn: 0, fire: false, pulse: false });
  const s = api.state();
  return { status: s.status, time: Math.round(s.time), health: s.player.health, lost: s.damageTaken, kills: s.kills, wave: s.wave, shots: s.shots, hits: s.hits, consoles: s.consoles.filter((c) => c.on).length, exit: s.exitOpen, at: cell(s.player) };
}
