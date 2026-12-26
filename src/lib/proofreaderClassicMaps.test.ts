import { describe, expect, it } from 'vitest';
import { ARENA, PAIR, PLANS, readPlan, type Plan } from './proofreaderClassicMaps';

const all = [...PLANS, ARENA];
const cellsOf = (plan: Plan, letters: string) =>
  plan.rows.flatMap((row, y) => [...row].flatMap((letter, x) => (letters.includes(letter) ? [{ x, y, letter }] : [])));

/** Squares the player can walk to from the start, with these letters still shut. */
function reach(plan: Plan, shut: string) {
  const [from] = cellsOf(plan, 'P');
  const seen = new Set([`${from.x},${from.y}`]);
  const queue = [from as { x: number; y: number }];
  for (const at of queue)
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = at.x + dx, y = at.y + dy, letter = plan.rows[y]?.[x];
      if (!letter || `#=%o~${shut}`.includes(letter) || seen.has(`${x},${y}`)) continue;
      seen.add(`${x},${y}`);
      queue.push({ x, y });
    }
  return seen;
}

describe('the floor plans of Proofreader Classic', () => {
  it.each(all.map((plan) => [plan.name, plan] as const))('%s is a closed rectangle with one start', (_, plan) => {
    const width = plan.rows[0].length;
    expect(plan.rows.map((row) => row.length)).toEqual(plan.rows.map(() => width));
    expect(plan.rows[0]).toMatch(/^#+$/);
    expect(plan.rows.at(-1)).toMatch(/^#+$/);
    for (const row of plan.rows) expect(row).toMatch(/^#.*#$/);
    expect(cellsOf(plan, 'P')).toHaveLength(1);
    expect(plan.rows.join('')).toMatch(/^[#=%o~x.PXQ123abcgABC+hsidr]+$/);
  });

  it('gives every mission a plan of its own', () => {
    const shapes = PLANS.map((plan) => plan.rows.map((row) => row.replace(/[^#=%o~x]/g, '.')).join('\n'));
    expect(new Set(shapes).size).toBe(6);
    for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) {
      const a = shapes[i].replace(/\n/g, ''), b = shapes[j].replace(/\n/g, '');
      const same = [...a].filter((letter, k) => letter === b[k]).length / Math.max(a.length, b.length);
      expect(same, `${PLANS[i].name} and ${PLANS[j].name}`).toBeLessThan(0.75);
    }
  });

  it('has one idea in each mission that no other mission has', () => {
    const has = (letters: string) => PLANS.map((plan) => cellsOf(plan, letters).length > 0);
    expect(has('x')).toEqual([false, true, false, false, false, false]);
    expect(has('~')).toEqual([false, false, true, false, false, false]);
    expect(PLANS.map((plan) => Boolean(plan.packets))).toEqual([false, false, false, true, false, false]);
    expect(PLANS.map((plan) => Boolean(plan.dark))).toEqual([false, false, false, false, true, false]);
    expect(has('Q')).toEqual([false, false, false, false, false, true]);
  });

  it('has a landmark in every mission but the last, whose landmark is the guardian', () => {
    for (const plan of PLANS.slice(0, 5)) expect(cellsOf(plan, '%').length, plan.name).toBeGreaterThan(3);
  });

  it.each(PLANS.map((plan) => [plan.name, plan] as const))('%s can be finished in order, and no console locks anyone in', (_, plan) => {
    let shut = 'abcgABC';
    // Cracked walls are broken by an enemy, never by the player, so they count as open here and have their own test.
    for (const [console_, gates] of [['1', 'aA'], ['2', 'bB'], ['3', 'cC']]) {
      const [at] = cellsOf(plan, console_);
      if (at) expect(reach(plan, shut).has(`${at.x},${at.y}`), `console ${console_}`).toBe(true);
      shut = [...shut].filter((letter) => !gates.includes(letter)).join('');
    }
    // The gates marked g open when every console is on.
    expect(shut.replace(/[abcABC]/g, '')).toBe('g');
    const open = reach(plan, '');
    const [exit] = cellsOf(plan, 'X');
    expect(open.has(`${exit.x},${exit.y}`)).toBe(true);
    // Nothing worth having, and nobody, stands where the player can never go.
    for (const at of cellsOf(plan, '+hsir123')) expect(open.has(`${at.x},${at.y}`), `${at.letter} at ${at.x},${at.y}`).toBe(true);
  });

  it('keeps the exit out of reach until the consoles are on', () => {
    for (const plan of PLANS.slice(0, 5)) {
      const [exit] = cellsOf(plan, 'X');
      expect(reach(plan, 'abcgABC').has(`${exit.x},${exit.y}`), plan.name).toBe(false);
    }
  });

  it('gives every cracked wall an insertion in the room before it', () => {
    const plan = PLANS[1];
    const cracks = cellsOf(plan, 'x');
    // Room by room: with the cracks shut, each room has an insertion until the last one, which has the way back.
    const open = (letter?: string) => Boolean(letter) && !'#=%o~xabcg'.includes(letter!);
    const rooms: Set<string>[] = [];
    plan.rows.forEach((row, y) => [...row].forEach((letter, x) => {
      if (!open(letter) || rooms.some((room) => room.has(`${x},${y}`))) return;
      const room = new Set([`${x},${y}`]), queue = [[x, y]];
      for (const [cx, cy] of queue) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]])
        if (open(plan.rows[cy + dy]?.[cx + dx]) && !room.has(`${cx + dx},${cy + dy}`)) { room.add(`${cx + dx},${cy + dy}`); queue.push([cx + dx, cy + dy]); }
      rooms.push(room);
    }));
    const insertions = cellsOf(plan, 'i');
    const beside = (room: Set<string>) => cracks.some(({ x, y }) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => room.has(`${x + dx},${y + dy}`)));
    for (const room of rooms.filter(beside)) expect(insertions.some(({ x, y }) => room.has(`${x},${y}`))).toBe(true);
  });

  it('starts nobody beside the player, and has supplies in every mission', () => {
    for (const plan of all) {
      const [from] = cellsOf(plan, 'P');
      for (const at of cellsOf(plan, 'sidrQ')) expect(Math.hypot(at.x - from.x, at.y - from.y), plan.name).toBeGreaterThan(3);
    }
    for (const plan of PLANS) {
      expect(cellsOf(plan, '+').length, plan.name).toBeGreaterThan(0);
      expect(cellsOf(plan, 'h').length, plan.name).toBeGreaterThan(0);
    }
  });

  it('teaches one enemy at a time', () => {
    const kinds = PLANS.map((plan) => [...'sidr'].filter((letter) => cellsOf(plan, letter).length).join(''));
    expect(kinds[0]).toBe('s');
    expect(kinds[1]).toContain('i');
    expect(kinds[2]).toContain('d');
    expect(kinds[3]).toContain('r');
    expect(kinds[1]).not.toMatch(/[dr]/);
    expect(kinds[2]).not.toContain('r');
  });

  it('opens each packet door with the base that pairs with it', () => {
    expect(PAIR).toEqual({ A: 'T', T: 'A', C: 'G', G: 'C' });
    expect(new Set(PLANS[3].packets).size).toBe(3);
  });

  it('reads a plan into cells, places and people', () => {
    const plan = readPlan(PLANS[0]);
    expect(plan.start).toEqual({ x: 13.5, y: 21.5, angle: -Math.PI / 2 });
    expect(plan.exit).toEqual({ x: 13.5, y: 2.5 });
    expect(plan.consoles).toHaveLength(2);
    expect(plan.map[0][0]).toBeGreaterThan(0);
    expect(plan.map[21][13]).toBe(0);
    expect(plan.enemies.every((enemy) => enemy.kind === 'substitution')).toBe(true);
  });
});
