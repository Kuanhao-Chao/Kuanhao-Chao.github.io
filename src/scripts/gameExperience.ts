import { boardInView, isGameKey } from '../lib/gameInput';
import { setLabel } from '../lib/domLabel';

/**
 * With nothing focused, a key press belongs to <body>, which is outside every game, so on arrival
 * Space used to scroll the page past the board it was meant to start. When the board is what the
 * visitor is looking at, the press is handed to it instead. Games listen on their own root, so a key
 * pressed in the search box or a menu never reaches one, and nothing here has to swallow it.
 */
function offerToBoard(event: KeyboardEvent, doc: Document, root: HTMLElement) {
  const unfocused = event.target === doc.body || event.target === doc.documentElement;
  if (!unfocused || event.defaultPrevented || !isGameKey(event) || doc.querySelector('dialog[open]')) return;
  const board = root.querySelector<HTMLElement>('[data-game-board]') ?? root.querySelector('canvas') ?? root;
  if (!boardInView(board.getBoundingClientRect(), window.innerHeight)) return;
  event.stopImmediatePropagation();
  const { key, code, location, repeat, shiftKey } = event;
  const used = !board.dispatchEvent(
    new KeyboardEvent('keydown', { key, code, location, repeat, shiftKey, bubbles: true, cancelable: true })
  );
  if (!used) return; // The game has no use for it, so the page still scrolls.
  event.preventDefault();
  if (doc.activeElement === doc.body || !doc.activeElement) (board.tabIndex >= 0 ? board : root).focus({ preventScroll: true });
}
/** Browser adapter shared by games; gameplay stays in each game's engine. */
export function mountGameTools(doc: Document) {
  const abort = new AbortController();
  const { signal } = abort;
  const cleanups: Array<() => void> = [];
  doc.querySelectorAll<HTMLElement>('[data-game-tools]').forEach((toolbar) => {
    const root = toolbar.closest<HTMLElement>('[data-game-root]');
    const button = toolbar.querySelector<HTMLButtonElement>('[data-game-focus]');
    const fullscreen = toolbar.querySelector<HTMLButtonElement>('[data-game-fullscreen]');
    if (!root || !button) return;
    root.tabIndex = 0;
    let priorFocus: HTMLElement | null = null;
    let priorScroll = 0;
    let priorOverflow = '';
    let focused = false;
    const announce = (message: string) => {
      const status = toolbar.querySelector('[data-game-announcement]');
      if (status) status.textContent = message;
    };
    function exit() {
      if (!focused) return;
      focused = false;
      root!.classList.remove('game-focus-view');
      doc.body.style.overflow = priorOverflow;
      setLabel(button, 'Focus view');
      button!.setAttribute('aria-pressed', 'false');
      if (doc.fullscreenElement === root) void doc.exitFullscreen().catch(() => {});
      priorFocus?.focus({ preventScroll: true });
      window.scrollTo({ top: priorScroll, behavior: 'instant' });
      window.dispatchEvent(new Event('resize'));
      announce('Focus view closed.');
      root!.dispatchEvent(new CustomEvent('khc:game-focus-change', { detail: { focused: false } }));
    }
    function enter() {
      if (focused) return;
      priorFocus = doc.activeElement instanceof HTMLElement ? doc.activeElement : null;
      priorScroll = window.scrollY;
      priorOverflow = doc.body.style.overflow;
      focused = true;
      root!.classList.add('game-focus-view');
      doc.body.style.overflow = 'hidden';
      setLabel(button, 'Exit focus · Esc');
      button!.setAttribute('aria-pressed', 'true');
      button!.focus({ preventScroll: true });
      window.dispatchEvent(new Event('resize'));
      announce('Focus view opened. Escape or Exit focus closes it.');
      root!.dispatchEvent(new CustomEvent('khc:game-focus-change', { detail: { focused: true } }));
    }
    button.addEventListener('click', () => focused ? exit() : enter(), { signal });
    fullscreen?.addEventListener('click', () => {
      enter();
      if (root.requestFullscreen) void root.requestFullscreen().catch(() => announce('Focus view is available; native fullscreen is not supported here.'));
    }, { signal });
    doc.addEventListener('fullscreenchange', () => { if (!doc.fullscreenElement) exit(); }, { signal });
    root.addEventListener('pointerdown', (event) => {
      if (!(event.target instanceof Element) || event.target.closest('input,select,textarea,button,a')) return;
      root.focus({ preventScroll: true });
    }, { signal });
    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && focused) { event.preventDefault(); exit(); return; }
      offerToBoard(event, doc, root);
    }, { capture: true, signal });
    cleanups.push(exit);
  });
  return () => { abort.abort(); cleanups.forEach((cleanup) => cleanup()); };
}
