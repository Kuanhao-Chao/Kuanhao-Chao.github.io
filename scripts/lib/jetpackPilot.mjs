/**
 * A player for Jetpack Joyride who does not know the way through. It looks at what is on the screen, tries
 * a few heights in its head, and answers late, as a person does. Used by the tests and the page checks.
 */
import { DT, H, R, setHold, step, tryHeights } from '../../src/lib/jetpackJoyride.ts';

const HEIGHTS = Array.from({ length: 13 }, (_, i) => R + 6 + (i * (H - 2 * R - 12)) / 12);

/** The height worth flying to now, looking one change of mind ahead: safest first, then the most bases. */
export function bestHeight(game, sees, now) {
  let best = { y: now, worth: -Infinity };
  const near = game.bases.filter((b) => !b.gone && b.x > game.d && b.x < game.d + sees * 0.6);
  for (const first of HEIGHTS) {
    const bases = near.filter((b) => Math.abs(b.y - first) < 34).length;
    for (const then of HEIGHTS) {
      const { lasts, room } = tryHeights(game, first, then, sees * 0.4, sees);
      const worth = Math.min(lasts, sees) * 10 + Math.min(room, 30) * 12 + bases * 60 - Math.abs(first - game.y) * 0.25 - Math.abs(first - now) * 0.3 - Math.abs(then - first) * 0.1;
      if (worth > best.worth) best = { y: first, worth };
    }
  }
  return best.y;
}
export const holdsFor = (game, target) => game.vy > Math.max(-420, Math.min(480, (target - game.y) * 6));

/** Plays until the flight ends. `late` is how many seconds pass between seeing and doing. */
export function flySeeing(game, { sees = 540, late = 0.2, seconds = 120 } = {}) {
  const queue = [];
  let target = game.y;
  for (let i = 0; i < seconds * 60 && game.status === 'playing'; i++) {
    if (i % 6 === 0) queue.push({ at: i + late * 60, y: bestHeight(game, sees, queue.at(-1)?.y ?? target) });
    while (queue.length && queue[0].at <= i) target = queue.shift().y;
    if (i % 3 === 0) setHold(game, holdsFor(game, target));
    step(game, DT);
  }
  return game;
}
