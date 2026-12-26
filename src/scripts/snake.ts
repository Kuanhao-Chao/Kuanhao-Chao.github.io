/**
 * Snake controller: input, the loop, the page's own text, and what gets remembered.
 * The rules live in `src/lib/snake.ts` and the drawing in `snakeArt.ts`.
 */
import { GARDENS, MOTIFS, createGame, pauseGame, startGame, step, stepMs, timesOf, turn, type Dir, type GameState, type GardenId, type Hit, type SnakeEvent } from '../lib/snake';
import { earlierSnakeBest } from '../lib/arcadeStorage';
import { setButtonLabel, setLabel } from '../lib/domLabel';
import { restartsRun } from '../lib/gameInput';
import { createGameCard, type CardView } from './gameCard';
import { VIEW, createSnakeArt, type Note, type Spark } from './snakeArt';
import type { RGB } from './paperArt';

/** The state as the page and its checks see it: an ended run is over, won or not. */
type PublicState = Omit<GameState, 'status'> & { status: 'ready' | 'playing' | 'paused' | 'over'; won: boolean };
interface SnakeTestApi {
  state: () => PublicState;
  start: () => void;
  restart: () => void;
  load: (garden: GardenId, seed?: number) => void;
  tick: (steps?: number) => void;
  turn: (dir: Dir) => void;
  practice: (on: boolean) => void;
  pause: () => void;
  resume: () => void;
  isRunning: () => boolean;
  endRun: () => void;
  share: () => Promise<void>;
}
declare global {
  interface Window {
    __snake?: SnakeTestApi;
    __snakeInstances?: number;
  }
}
export interface SnakeController { destroy: () => void }

/** The rules changed in version 3, so endless and motif hunt have new bests. The older one is kept, and shown. */
const VERSION = '3';
const BEST_KEYS = { endless: 'khc-snake-endless-v3', motif: 'khc-snake-motif-v3' } as const;
const PROGRESS_KEY = 'khc-snake-progress-v3';
const SOUND_KEY = 'khc-snake-sound';
/** A moment between the end of a run and its result. */
const END_MS = 700;
const SWIPE = 18;

const read = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* Nothing is remembered without storage. */ } };
const isInteractive = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && !!target.closest('a[href], button, input, select, textarea, [contenteditable="true"]');

const WHAT: Record<Hit, string> = {
  edge: 'You ran into the edge.', wall: 'You ran into a hedge.', gate: 'You ran into a closed gate.', arrow: 'You went against an arrow.', block: 'You ran into a log.', self: 'You ran into your own tail.',
};
const TIPS: readonly string[] = [
  'Leave the middle free, and turn along the edge while you wait.',
  'A gate’s bars reach further in just before it closes.',
  'The far side is often one step away: look at the edge behind you.',
  'The way in is not the way out. Plan the round trip first.',
  'Pass right behind a log. It has just left that square.',
  'Save the trimmer until you need it. It rests after every meal.',
];
const KEYS: Record<string, Dir> = { arrowup: 'up', w: 'up', arrowdown: 'down', s: 'down', arrowleft: 'left', a: 'left', arrowright: 'right', d: 'right' };

export function initSnake(root: ParentNode = document): SnakeController | null {
  const canvas = root.querySelector<HTMLCanvasElement>('[data-snake-canvas]')!;
  if (!canvas || canvas.dataset.snakeReady === 'true') return null;
  const ctx = canvas.getContext('2d')!;
  if (!ctx) return null;
  canvas.dataset.snakeReady = 'true';

  const q = <T extends HTMLElement>(name: string) => root.querySelector<T>(`[data-snake-${name}]`);
  const statusEl = q('status');
  const pauseBtn = q<HTMLButtonElement>('pause');
  const soundBtn = q<HTMLButtonElement>('sound');
  const practiceBtn = q<HTMLButtonElement>('practice');
  const shareBtn = q<HTMLButtonElement>('share');
  const againBtn = q<HTMLButtonElement>('again');
  const modeSelect = q<HTMLSelectElement>('mode');
  const motifEl = q('motif');
  const lettersEl = q('letters');

  const abort = new AbortController();
  const { signal } = abort;
  const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
  let still = motionQuery.matches;

  // -------------------------------------------------------------- remembered

  /** For each garden, the goals ever met: bit 0, 1 and 2, with bit 3 for a finish. */
  const progress: number[] = (() => {
    try { const saved: unknown = JSON.parse(read(PROGRESS_KEY) ?? '[]'); return GARDENS.map((_, i) => (Array.isArray(saved) ? Number(saved[i]) & 15 || 0 : 0)); } catch { return GARDENS.map(() => 0); }
  })();
  const best = { endless: Math.max(0, Number(read(BEST_KEYS.endless)) || 0), motif: Math.max(0, Number(read(BEST_KEYS.motif)) || 0) };
  let bestBefore = 0;
  let improved = false;
  let practice = false;

  const params = new URLSearchParams(location.search);
  const seedParam = params.get('seed');
  const fromLink = (): GardenId | 0 => {
    const asked = params.get('garden');
    if (asked === 'endless' || asked === 'motif') return asked;
    if (seedParam != null && asked === null) return 'endless';
    return Number(asked) >= 1 && Number(asked) <= GARDENS.length ? Math.floor(Number(asked)) : 0;
  };
  const freshSeed = () => (seedParam != null ? Number(seedParam) >>> 0 : (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0);
  const firstOpen = (): GardenId => { const found = progress.findIndex((bits) => !(bits & 8)); return found < 0 ? 'endless' : found + 1; };
  let garden: GardenId = fromLink() || firstOpen();
  let state = createGame({ garden, seed: freshSeed() });
  let message = seedParam != null && params.get('v') !== VERSION ? 'This link is from the earlier game. Same number, new garden.' : '';

  // ---------------------------------------------------------------- picture

  const art = createSnakeArt(ctx);
  const sparks: Spark[] = [];
  const notes: Note[] = [];
  let raf = 0;
  let last = 0;
  let time = 0;
  /** Milliseconds into the present step. */
  let into = 0;
  let unit = 1;
  let endedAt = 0;
  let fallen = 0;
  let dirty = true;

  const over = () => state.status === 'won' || state.status === 'lost';

  function resize() {
    const { width } = canvas.getBoundingClientRect();
    const w = Math.max(1, width);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = canvas.height = Math.round(w * dpr);
    unit = VIEW / w;
    ctx.setTransform(canvas.width / VIEW, 0, 0, canvas.height / VIEW, 0, 0);
    render();
  }
  function render() {
    dirty = false;
    art.draw({ state, still, clock: time, t: Math.min(1, into / stepMs(state)), unit, sparks, notes, fallen });
  }
  function burst(x: number, y: number, count: number, color: RGB, push: number) {
    if (still) return;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.5;
      const speed = push * (0.5 + Math.random());
      const max = 0.28 + Math.random() * 0.22;
      sparks.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, color, size: 1.8 + Math.random() * 2, life: max, max });
    }
  }
  function say(text: string) {
    const { x, y } = art.place(state.snake[0]);
    notes.length = 0;
    notes.push({ text, x, y: y - 24, life: 1, max: 1 });
  }

  // ------------------------------------------------------------------ sound

  let soundOn = read(SOUND_KEY) === 'true';
  let audio: AudioContext | null = null;
  function tone(from: number, to: number, seconds: number, type: OscillatorType = 'sine', volume = 0.05) {
    if (!soundOn) return;
    audio ??= new AudioContext();
    void audio.resume().catch(() => {});
    const now = audio.currentTime;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, now);
    oscillator.frequency.exponentialRampToValueAtTime(to, now + seconds);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + seconds + 0.02);
    oscillator.connect(gain);
    gain.connect(audio.destination);
    oscillator.start();
    oscillator.stop(now + seconds + 0.03);
  }

  // ------------------------------------------------------------------- loop

  function react(event: SnakeEvent) {
    if (event.type === 'base') {
      const { x, y } = art.place(event);
      burst(x, y, 7, art.colors.base(event.base), 70);
      const note = { A: 440, C: 523, G: 392, T: 587 }[event.base];
      tone(note, note * 1.5, 0.08, 'triangle', 0.045);
      if (garden !== 'motif' && (state.quick === 3 || state.quick === 6)) say(`${state.quick} quick: ×${timesOf(state)}`);
    } else if (event.type === 'chip-in') { message = 'A gold chip is out. It wanders off before long.'; tone(880, 1320, 0.12, 'sine', 0.03); }
    else if (event.type === 'chip') { const { x, y } = art.place(event); burst(x, y, 12, art.colors.gold, 110); say('Chip +50'); message = ''; tone(880, 1760, 0.2, 'triangle'); }
    else if (event.type === 'chip-gone') message = 'The chip is gone. Every fourth base brings another.';
    else if (event.type === 'motif') { say(`${event.letters} +${event.worth}`); message = `${event.name} found. ${MOTIFS.find((one) => one.name === event.name)!.fact}`; tone(523, 1046, 0.25, 'triangle'); }
    else if (event.type === 'slip') { message = state.matched ? `Not that one. Your end still spells ${MOTIFS[state.motif].letters.slice(0, state.matched)}.` : 'Not that one. Start the motif again.'; tone(300, 210, 0.12, 'sine', 0.035); }
    else if (event.type === 'cut') { const { x, y } = art.place(event); burst(x, y, 14, art.colors.cut, 100); say(`${event.count} off your tail`); tone(620, 180, 0.2, 'triangle'); }
    else if (event.type === 'gates') tone(180, 150, 0.09, 'square', 0.015);
    else if (event.type === 'grace') { if (!state.practice) tone(210, 190, 0.07, 'square', 0.03); }
    else if (event.type === 'won' || event.type === 'lost') finish(event.type === 'won');
  }

  function finish(won: boolean) {
    endedAt = performance.now();
    fallen = 0;
    if (!state.practice) {
      if (typeof garden === 'string') {
        improved = state.score > best[garden];
        if (improved) { best[garden] = state.score; write(BEST_KEYS[garden], String(state.score)); }
      } else if (won) {
        progress[garden - 1] |= state.goals.reduce((bits, goal, i) => bits | (goal.met ? 1 << i : 0), 8);
        write(PROGRESS_KEY, JSON.stringify(progress));
        labelModes();
      }
    }
    message = '';
    if (won) { tone(523, 1046, 0.3, 'triangle'); tone(659, 1318, 0.42, 'triangle', 0.03); }
    else { const { x, y } = art.place(state.snake[0]); burst(x, y, 16, art.colors.danger, 130); tone(260, 70, 0.4, 'triangle', 0.07); }
  }

  function tickOnce() { for (const event of step(state)) react(event); }
  function moveEffects(dt: number) {
    for (const spark of sparks) { spark.x += spark.vx * dt; spark.y += spark.vy * dt; spark.life -= dt; }
    for (const note of notes) note.life -= dt;
    for (const list of [sparks, notes]) for (let i = list.length - 1; i >= 0; i--) if (list[i].life <= 0) list.splice(i, 1);
  }
  const showsResult = () => over() && performance.now() - endedAt >= (still ? 0 : END_MS);

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const passed = last ? Math.min(0.1, Math.max(0, (now - last) / 1000)) : 0;
    last = now;
    const ending = over() && now - endedAt < 1300;
    if (state.status === 'playing') {
      time += passed;
      into += passed * 1000;
      while (state.status === 'playing' && into >= stepMs(state)) { into -= stepMs(state); tickOnce(); }
    } else if (state.status === 'ready' && !still) time += passed;
    if (over()) into = stepMs(state);
    if (ending && state.status === 'lost' && !still) fallen += passed;
    if (state.status === 'playing' || ending) moveEffects(passed);
    // A picture that is not changing is not drawn again.
    if (state.status === 'playing' || dirty || ending || (state.status === 'ready' && !still)) render();
    updatePage();
  }

  // ------------------------------------------------------------------- page

  const number = (value: number) => value.toLocaleString('en-US');
  const titleOf = (one: GardenId) => (one === 'endless' ? 'Endless' : one === 'motif' ? 'Motif Hunt' : `${one}. ${GARDENS[one - 1].name}`);
  const ideaOf = (one: GardenId) => (one === 'endless' ? 'One open garden, and a little faster with every base.' : one === 'motif' ? 'Eat bases in order until the end of your sequence spells the motif.' : GARDENS[one - 1].idea);
  const nextOf = (one: GardenId): GardenId => (typeof one === 'string' ? one : one >= GARDENS.length ? 'endless' : one + 1);

  function cardView(): CardView | null {
    const goals = state.goals.map((goal) => ({ label: goal.label, met: goal.met, done: goal.done, target: goal.target, ...(goal.kind === 'time' ? { note: state.status === 'won' ? `${goal.done} s` : 'Not yet' } : {}) }));
    if (state.status === 'ready') return { state: 'ready', title: `${practice ? 'Practice · ' : ''}${titleOf(garden)}`, detail: ideaOf(garden), primary: 'Start', goals: practice ? [] : goals.map((goal) => ({ ...goal, note: '' })) };
    if (state.status === 'paused') return { state: 'paused', title: 'Paused', detail: `${titleOf(garden)}. ${ideaOf(garden)}`, primary: 'Resume' };
    if (!showsResult()) return null;
    const won = state.status === 'won';
    const facts: [string, string][] = [
      ['Score', number(state.score)],
      garden === 'motif' ? ['Motifs', String(state.motifs)] : ['Bases', String(state.eaten)],
      typeof garden === 'string' ? ['Best', number(best[garden])] : ['Time', `${Math.round(state.time)} s`],
    ];
    if (practice) return { state: 'over', title: 'Practice done', detail: 'All the bases are in. Ready for the real garden.', primary: 'Practice again', facts };
    return {
      state: 'over',
      title: won ? 'Garden cleared' : improved && bestBefore ? 'New best!' : 'Run over',
      detail: won ? `${titleOf(garden)} done.` : WHAT[state.hit ?? 'self'],
      primary: won ? (garden === GARDENS.length ? 'Play endless' : 'Next garden') : 'Try again',
      facts,
      goals,
      tip: won ? undefined : typeof garden === 'number' ? TIPS[garden - 1] : garden === 'motif' ? 'A wrong base need not lose everything: only the end of your sequence counts.' : TIPS[0],
    };
  }

  const card = createGameCard(root, onPrimary);
  let announced = '';
  let spelled = '';
  function statusText(): string {
    if (message) return message;
    if (state.status === 'ready') return 'Ready when you are.';
    if (state.status === 'paused') return 'Paused';
    if (over()) return `${state.status === 'won' ? 'Garden cleared' : 'Run over'} · ${number(state.score)} points`;
    return ideaOf(garden);
  }
  function labelModes() {
    for (const option of modeSelect?.options ?? []) {
      const one = Number(option.value);
      if (!one) continue;
      const bits = progress[one - 1];
      const met = [0, 1, 2].filter((bit) => bits & (1 << bit)).length;
      setLabel(option, `${titleOf(one)}${bits & 8 ? ` · done, ${met} of 3 goals` : ''}`);
    }
  }
  /** The motif as page text: its name, and its letters with the ones you have already. */
  function showMotif() {
    if (!motifEl || !lettersEl) return;
    motifEl.hidden = garden !== 'motif';
    const { letters, name } = MOTIFS[state.motif];
    const now = `${letters} ${state.matched}`;
    if (garden !== 'motif' || now === spelled) return;
    spelled = now;
    setLabel(q('motif-name'), name);
    lettersEl.setAttribute('aria-label', `${letters.split('').join(' ')}, ${state.matched} of ${letters.length} found`);
    lettersEl.replaceChildren(...letters.split('').map((base, i) => {
      const el = document.createElement('b');
      el.textContent = base;
      el.dataset.base = base;
      el.dataset.state = i < state.matched ? 'done' : i === state.matched ? 'next' : 'later';
      return el;
    }));
  }
  function updatePage() {
    const playing = state.status === 'playing';
    setLabel(q('score'), number(state.score));
    setLabel(q('bases-name'), garden === 'motif' ? 'Motifs' : 'Bases');
    setLabel(q('bases'), garden === 'motif' ? String(state.motifs) : typeof garden === 'number' ? `${state.eaten}/${GARDENS[garden - 1].bases}` : String(state.eaten));
    setLabel(q('times'), `×${timesOf(state)}`);
    setLabel(q('time'), `${Math.floor(state.time)} s`);
    showMotif();
    card.show(cardView());
    const text = statusText();
    if (statusEl && text !== announced) { announced = text; statusEl.textContent = text; }
    if (soundBtn) { setButtonLabel(soundBtn, soundOn ? 'Sound on' : 'Sound off'); soundBtn.setAttribute('aria-pressed', String(soundOn)); }
    if (practiceBtn) { practiceBtn.setAttribute('aria-pressed', String(practice)); setLabel(practiceBtn, practice ? 'Practice on' : 'Practice off'); }
    if (pauseBtn) {
      pauseBtn.disabled = !playing && state.status !== 'paused';
      pauseBtn.dataset.active = String(state.status === 'paused');
      setButtonLabel(pauseBtn, state.status === 'paused' ? 'Resume' : 'Pause');
    }
    const shows = showsResult();
    if (shareBtn) shareBtn.hidden = shareBtn.disabled = !shows || practice;
    if (againBtn) againBtn.hidden = againBtn.disabled = !shows || state.status !== 'won' || practice;
  }
  const refresh = () => { render(); updatePage(); };

  // ------------------------------------------------------------------ input

  function steer(dir: Dir) {
    if (over()) return;
    if (state.status !== 'playing') begin();
    turn(state, dir);
  }
  function begin() {
    if (state.status !== 'ready' && state.status !== 'paused') return;
    message = '';
    startGame(state);
    canvas.focus({ preventScroll: true });
    refresh();
  }
  /** Puts a garden on the board, waiting for Start. */
  function load(next: GardenId, seed = freshSeed()) {
    garden = next;
    state = createGame({ garden: next, seed, practice });
    message = '';
    into = 0;
    fallen = 0;
    sparks.length = notes.length = 0;
    bestBefore = typeof next === 'string' ? best[next] : 0;
    improved = false;
    if (modeSelect) modeSelect.value = String(next);
    refresh();
  }
  function restart() { load(garden); begin(); }
  function setPaused(next: boolean) {
    if (!next) { begin(); return; }
    if (state.status !== 'playing') return;
    state.turns = [];
    pauseGame(state);
    refresh();
  }
  function onPrimary() {
    if (state.status === 'won' && !practice) { load(nextOf(garden)); canvas.focus({ preventScroll: true }); }
    else if (over()) restart();
    else begin();
  }
  function setPractice(on: boolean) { practice = on; load(garden); }

  function onKeyDown(event: KeyboardEvent) {
    if (isInteractive(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (over()) {
      if (key !== 'enter' && key !== ' ') return;
      event.preventDefault();
      if (restartsRun(event, card.age(event.timeStamp))) onPrimary();
      return;
    }
    const dir = KEYS[key];
    if (!dir && key !== ' ' && key !== 'enter' && key !== 'p' && key !== 'escape') return;
    if (key === 'escape' && state.status === 'ready') return;
    event.preventDefault();
    if (event.repeat) return;
    if (dir) steer(dir);
    else if (state.status === 'playing') { if (key !== 'enter') setPaused(true); }
    else begin();
  }
  /** A swipe turns as soon as it is clear which way it goes, and one touch can turn many times. */
  const touches = new Map<number, { x: number; y: number }>();
  function onPointerDown(event: PointerEvent) {
    if (event.button !== 0 || over()) return;
    event.preventDefault();
    canvas.focus({ preventScroll: true });
    if (state.status !== 'playing') begin();
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    try { canvas.setPointerCapture(event.pointerId); } catch { /* A pointer that is already gone. */ }
  }
  function onPointerMove(event: PointerEvent) {
    const from = touches.get(event.pointerId);
    if (!from) return;
    const [dx, dy] = [event.clientX - from.x, event.clientY - from.y];
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE) return;
    steer(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up');
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }
  const onPointerEnd = (event: PointerEvent) => touches.delete(event.pointerId);

  async function shareResult() {
    if (!over()) return;
    const url = new URL(`/games/snake/?garden=${garden}${typeof garden === 'string' ? `&seed=${state.seed}` : ''}&v=${VERSION}`, location.origin).href;
    const text = garden === 'motif' ? `I found ${state.motifs} DNA motifs and scored ${number(state.score)} in Snake.` : garden === 'endless' ? `I ate ${state.eaten} bases and scored ${number(state.score)} in Snake.` : `I scored ${number(state.score)} in garden ${garden} of Snake.`;
    try {
      if (navigator.share) { await navigator.share({ title: 'Snake', text, url }); message = 'Result shared, with the same garden for a friend.'; }
      else { await navigator.clipboard.writeText(`${text} ${url}`); message = 'Result copied, with the same garden for a friend.'; }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      message = `Challenge link: ${url}`;
    }
    if (canvas.isConnected) updatePage();
  }

  const on = <K extends keyof HTMLElementEventMap>(name: string, type: K, run: (event: HTMLElementEventMap[K]) => void) =>
    q(name)?.addEventListener(type, run, { signal });
  const keySurface: EventTarget = canvas.closest('[data-game-root]') ?? window;
  keySurface.addEventListener('keydown', onKeyDown as EventListener, { signal });
  canvas.addEventListener('pointerdown', onPointerDown, { signal });
  canvas.addEventListener('pointermove', onPointerMove, { signal });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) canvas.addEventListener(type, onPointerEnd, { signal });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault(), { signal });
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-snake-dir]')) {
    // On the press, not on the release: a turn that waits for the finger to lift comes too late.
    button.addEventListener('pointerdown', (event) => { if (event.button !== 0) return; event.preventDefault(); steer(button.dataset.snakeDir as Dir); }, { signal });
    button.addEventListener('keydown', (event) => { if (event.key !== ' ' && event.key !== 'Enter') return; event.preventDefault(); if (!event.repeat) { steer(button.dataset.snakeDir as Dir); button.focus(); } }, { signal });
    // A screen reader's own press arrives as a click with no pointer behind it.
    button.addEventListener('click', (event) => { if (event.detail === 0) steer(button.dataset.snakeDir as Dir); }, { signal });
  }
  on('pause', 'click', () => setPaused(state.status === 'playing'));
  on('restart', 'click', () => restart());
  on('again', 'click', () => restart());
  on('sound', 'click', () => { soundOn = !soundOn; write(SOUND_KEY, String(soundOn)); updatePage(); });
  on('practice', 'click', () => setPractice(!practice));
  on('mode', 'change', () => { const { value } = modeSelect!; load(value === 'endless' || value === 'motif' ? value : Number(value)); });
  on('share', 'click', () => void shareResult());
  motionQuery.addEventListener('change', () => { still = motionQuery.matches; if (still) sparks.length = 0; dirty = true; }, { signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) setPaused(true); }, { signal });
  window.addEventListener('blur', () => setPaused(true), { signal });
  document.addEventListener('khc:theme-change', () => { art.refresh(); render(); }, { signal });
  void document.fonts?.ready.then(() => { dirty = true; });

  const earlier = earlierSnakeBest(read);
  const earlierEl = q('earlier');
  if (earlierEl && earlier > 0) { earlierEl.hidden = false; setLabel(earlierEl, `Your best in the earlier version: ${number(earlier)}.`); }

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  labelModes();
  if (modeSelect) modeSelect.value = String(garden);
  resize();
  updatePage();
  raf = requestAnimationFrame(frame);

  window.__snakeInstances = (window.__snakeInstances ?? 0) + 1;
  window.__snake = {
    state: () => ({ ...state, status: over() ? 'over' : (state.status as 'ready' | 'playing' | 'paused'), won: state.status === 'won' }),
    start: begin,
    restart,
    load: (next, seed) => load(next, seed),
    tick: (steps = 1) => {
      for (let i = 0; i < steps && state.status === 'playing'; i++) { tickOnce(); if (!still) { time += stepMs(state) / 1000; moveEffects(stepMs(state) / 1000); } }
      into = 0;
      // Stepped by hand there is no last moment to wait for.
      if (over()) endedAt = performance.now() - END_MS;
      refresh();
    },
    turn: (dir) => { turn(state, dir); },
    practice: setPractice,
    pause: () => setPaused(true),
    resume: begin,
    isRunning: () => state.status === 'playing',
    endRun: () => {
      startGame(state);
      state.practice = false;
      state.wrap = false;
      state.snake = [{ x: 0, y: 5 }, { x: 1, y: 5 }, { x: 2, y: 5 }];
      state.dir = 'left';
      state.turns = [];
      tickOnce();
      tickOnce();
      endedAt = performance.now() - END_MS;
      refresh();
    },
    share: shareResult,
  };

  return {
    destroy() {
      cancelAnimationFrame(raf);
      raf = 0;
      abort.abort();
      observer.disconnect();
      card.destroy();
      void audio?.close().catch(() => {});
      delete canvas.dataset.snakeReady;
      window.__snakeInstances = Math.max(0, (window.__snakeInstances ?? 1) - 1);
      if (window.__snakeInstances === 0) delete window.__snake;
    },
  };
}
