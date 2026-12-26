import { setLabel } from '../lib/domLabel';
import { RESTART_DELAY_MS } from '../lib/gameInput';

/**
 * How long a result has been on screen. It counts from the frame that shows it: on a slow phone,
 * working the result out can take longer than the whole pause, and nobody has seen it yet.
 */
export function createResultClock() {
  let shownAt = Infinity;
  let frame = 0;
  const reset = () => {
    cancelAnimationFrame(frame);
    shownAt = Infinity;
  };
  return {
    reset,
    start(onShown?: () => void) {
      reset();
      frame = requestAnimationFrame(() => {
        shownAt = performance.now();
        onShown?.();
      });
    },
    /** Milliseconds up at a given moment: an event's own `timeStamp`, or now. Below zero if not yet up. */
    age: (at = performance.now()) => at - shownAt,
  };
}

/**
 * Holds a result's buttons for a moment after it appears. A tap or click already on its way when the
 * run ended is not an answer to a card the player has not seen yet.
 */
export function holdAnswers(card: HTMLElement) {
  let timer = 0;
  const clock = createResultClock();
  const buttons = () => card.querySelectorAll('button');
  const block = (event: Event) => {
    if (event.target instanceof Element && event.target.closest('[aria-disabled="true"]'))
      event.stopImmediatePropagation();
  };
  card.addEventListener('click', block, true);
  function free() {
    clearTimeout(timer);
    for (const button of buttons()) button.removeAttribute('aria-disabled');
  }
  function release() {
    clock.reset();
    free();
  }
  return {
    release,
    age: clock.age,
    hold() {
      release();
      for (const button of buttons()) button.setAttribute('aria-disabled', 'true');
      clock.start(() => (timer = window.setTimeout(free, RESTART_DELAY_MS)));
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

export interface CardGoal {
  label: string;
  done?: number;
  target?: number;
  /** Said instead of "done / target" while the goal is open. */
  note?: string;
  met: boolean;
}

/** Fills a card's list of goals. The words say whether each is met, so the tick is only decoration. */
export function showGoals(list: HTMLElement | null, goals: readonly CardGoal[]) {
  if (!list) return;
  list.hidden = !goals.length;
  const text = JSON.stringify(goals);
  if (list.dataset.goals === text) return;
  list.dataset.goals = text;
  list.replaceChildren(
    ...goals.map((goal) => {
      const row = document.createElement('li');
      const label = document.createElement('span');
      const count = document.createElement('span');
      row.dataset.met = String(goal.met);
      label.textContent = goal.label;
      count.textContent = goal.met ? 'Done' : (goal.note ?? `${goal.done} / ${goal.target}`);
      row.append(label, count);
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
  goals?: readonly CardGoal[];
  tip?: string;
}

/** Drives a `GameCard`. `onPrimary` starts, resumes or plays again, whichever the card is asking. */
export function createGameCard(root: ParentNode, onPrimary: () => void) {
  const overlay = root.querySelector<HTMLElement>('[data-game-card]');
  if (!overlay) return { show: (_view: CardView | null) => {}, age: () => Infinity, destroy() {} };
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
    showGoals(part('goals'), view.goals ?? []);
  }
  return {
    show,
    /** How long the result had been up when an event happened. */
    age: answers.age,
    destroy() {
      answers.destroy();
      overlay.removeEventListener('click', onClick);
    },
  };
}
