import { setLabel } from '../lib/domLabel';
import { RESTART_DELAY_MS } from '../lib/gameInput';

/**
 * Holds a result's buttons for a moment after it appears. A tap or click already on its way when the
 * run ended is not an answer to a card the player has not seen yet.
 */
export function holdAnswers(card: HTMLElement) {
  let timer = 0;
  const buttons = () => card.querySelectorAll('button');
  const block = (event: Event) => {
    if (event.target instanceof Element && event.target.closest('[aria-disabled="true"]'))
      event.stopImmediatePropagation();
  };
  card.addEventListener('click', block, true);
  function release() {
    clearTimeout(timer);
    for (const button of buttons()) button.removeAttribute('aria-disabled');
  }
  return {
    release,
    hold() {
      release();
      for (const button of buttons()) button.setAttribute('aria-disabled', 'true');
      timer = window.setTimeout(release, RESTART_DELAY_MS);
    },
    destroy() {
      release();
      card.removeEventListener('click', block, true);
    },
  };
}

export type Fact = readonly [label: string, value: string];

/** Fills a card's row of numbers, and hides the row when there is nothing to report. */
export function showFacts(list: HTMLElement | null, facts: readonly Fact[]) {
  if (!list) return;
  list.hidden = !facts.length;
  const text = JSON.stringify(facts);
  if (list.dataset.facts === text) return;
  list.dataset.facts = text;
  list.replaceChildren(
    ...facts.map(([label, value]) => {
      const row = document.createElement('div');
      const term = document.createElement('dt');
      const data = document.createElement('dd');
      term.textContent = label;
      data.textContent = value;
      row.append(term, data);
      return row;
    })
  );
}

export interface CardView {
  state: 'ready' | 'paused' | 'over';
  title: string;
  detail: string;
  primary: string;
  facts?: readonly Fact[];
  tip?: string;
}

/** Drives a `GameCard`. `onPrimary` starts, resumes or plays again, whichever the card is asking. */
export function createGameCard(root: ParentNode, onPrimary: () => void) {
  const overlay = root.querySelector<HTMLElement>('[data-game-card]');
  if (!overlay) return { show: (_view: CardView | null) => {}, destroy() {} };
  const part = (name: string) => overlay.querySelector<HTMLElement>(`[data-game-card-${name}]`);
  const answers = holdAnswers(overlay);
  let shown: CardView['state'] | null = 'ready';

  const onClick = (event: MouseEvent) => {
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('[data-game-again]')) onPrimary();
    // Anywhere on a start or pause card is fine; a result waits for its own button.
    else if (!target?.closest('button, a') && shown !== 'over') onPrimary();
  };
  overlay.addEventListener('click', onClick);

  function show(view: CardView | null) {
    overlay!.hidden = !view;
    if (!view) {
      shown = null;
      return;
    }
    if (view.state === 'over' && shown !== 'over') answers.hold();
    else if (view.state !== 'over') answers.release();
    shown = view.state;
    overlay!.dataset.state = view.state;
    setLabel(part('title'), view.title);
    setLabel(part('detail'), view.detail);
    setLabel(overlay!.querySelector('[data-game-again]'), view.primary);
    const tip = part('tip');
    if (tip) {
      tip.hidden = !view.tip;
      setLabel(tip, view.tip ?? '');
    }
    showFacts(part('facts'), view.facts ?? []);
  }
  return {
    show,
    destroy() {
      answers.destroy();
      overlay.removeEventListener('click', onClick);
    },
  };
}
