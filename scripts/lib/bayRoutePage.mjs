/**
 * Plays BayRoute's page the way a visitor does, for the audits: real clicks, taps and keys.
 * The answers come from the game's own rules, which have tests of their own in `src/lib/bayRoute.test.ts`.
 */
import { PUZZLES, createPlay, nextChoices, search, tapPlace } from '../../src/lib/bayRoute.ts';

export const MAPS = PUZZLES.map(({ id }) => id);
export const place = (id) => `[data-br-place="${id}"]`;
export const state = (page) => page.evaluate(() => window.__bayRoute.state());
export const open = (page, id) => page.locator('[data-br-pick]').selectOption(id);

/** Skips to the result. Reading and pressing happen together, so a search that ends by itself is not pressed again. */
export const skip = (page) => page.evaluate(() => {
  const go = document.querySelector('[data-br-go]');
  if (window.__bayRoute.state().phase === 'watch') go.click();
  return window.__bayRoute.state();
});

/** What to press to solve a map at the first go. */
export function answer(id) {
  const map = PUZZLES.find((one) => one.id === id);
  if (map.kind === 'draw') return search(map, 'dijkstra').route.slice(1).map(place);
  if (map.kind === 'close') {
    const costs = map.roads.map((_, i) => search(map, 'dijkstra', i).cost);
    return [`[data-br-road="${costs.indexOf(Math.max(...costs))}"]`];
  }
  const presses = [];
  for (let play = createPlay(map); !play.done;) {
    const [next] = nextChoices(play);
    presses.push(place(next));
    play = tapPlace(play, next).play;
  }
  return presses;
}

/** Solves one map by `press`, and says what went wrong, if anything. */
export async function solve(page, id, press) {
  await open(page, id);
  for (const selector of answer(id)) await press(page.locator(selector));
  if ((await state(page)).phase === 'play') {
    await press(page.locator('[data-br-go]'));
    await page.waitForFunction(() => window.__bayRoute.state().phase === 'done');
  }
  const { phase, solved } = await state(page);
  return phase === 'done' && solved[id] === 2 ? '' : `${id} was not solved at the first go: ${phase}, ${solved[id]}`;
}

/** Names, junctions and numbers that touch each other or leave the map, on every map. */
export const crowded = (page) => page.evaluate((ids) => {
  const found = [];
  for (const id of ids) {
    window.__bayRoute.load(id);
    const board = document.querySelector('[data-br-map]').getBoundingClientRect();
    const boxes = [...document.querySelectorAll('.br-name, .br-disc, .br-chip > span')].map((node) => {
      const { left, top, right, bottom } = node.getBoundingClientRect();
      return { name: node.textContent || node.parentElement.dataset.brPlace, left, top, right, bottom };
    });
    boxes.forEach((a, i) => {
      if (a.left < board.left - 0.6 || a.right > board.right + 0.6 || a.top < board.top - 0.6 || a.bottom > board.bottom + 0.6) found.push(`${id}: ${a.name} leaves the map`);
      for (const b of boxes.slice(i + 1)) if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.6 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.6) found.push(`${id}: ${a.name} touches ${b.name}`);
    });
  }
  window.__bayRoute.load(ids[0]);
  return found;
}, MAPS);

/** A junction the search would not check next, on a map where the player is the search. */
export function wrongStep(id) {
  const play = createPlay(PUZZLES.find((one) => one.id === id));
  return play.puzzle.places.map((one) => one.id).find((one) => !nextChoices(play).includes(one) && !play.route.includes(one));
}
