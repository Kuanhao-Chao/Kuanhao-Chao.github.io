/** Input rules every browser game on the site shares. Pure: no DOM, so they can be tested. */

/** How long the result stays put before a key or tap may start another run. */
export const RESTART_DELAY_MS = 600;

/** A board counts as "what the visitor is looking at" from this share of it (or of the window). */
const IN_VIEW_SHARE = 0.6;

/** R is left out on purpose: 2048 and Minesweeper throw the current board away on it. */
const GAME_KEY = /^(Arrow(Up|Down|Left|Right)|Enter| |[wasdfejmp123])$/i;

interface KeyPress {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

/** An unmodified key that a game could use. Tab, Escape, search and paging stay with the page. */
export function isGameKey({ key, ctrlKey, metaKey, altKey }: KeyPress): boolean {
  return !ctrlKey && !metaKey && !altKey && GAME_KEY.test(key);
}

/**
 * After a run ends only a fresh Enter or Space starts another, and only once the result has been up
 * long enough to read. Movement keys are still being pressed at that moment, and so is a held jump.
 */
export function restartsRun(
  press: { key: string; repeat: boolean },
  msSinceEnd: number
): boolean {
  return !press.repeat && msSinceEnd >= RESTART_DELAY_MS && (press.key === 'Enter' || press.key === ' ');
}

export function boardInView(board: { top: number; bottom: number }, windowHeight: number): boolean {
  const height = board.bottom - board.top;
  if (height <= 0 || windowHeight <= 0) return false;
  const visible = Math.min(board.bottom, windowHeight) - Math.max(board.top, 0);
  return visible / Math.min(height, windowHeight) >= IN_VIEW_SHARE;
}
