/**
 * Jetpack Joyride controller: input, the fixed-step loop, the page's own text, and what gets remembered.
 * The rules live in `src/lib/jetpackJoyride.ts` and the drawing in `jetpackJoyrideArt.ts`.
 */
import { DT, FLIGHTS, createGame, pauseGame, setHold, startGame, step, timesOf, type FlightId, type GameState, type JetEvent } from '../lib/jetpackJoyride';
import { earlierJetpackBest } from '../lib/arcadeStorage';
import { setButtonLabel, setLabel } from '../lib/domLabel';
import { createGameClock } from '../lib/gameClock';
import { restartsRun } from '../lib/gameInput';
import { createGameCard, type CardView } from './gameCard';
import { EDGE, VIEW_H, createJetpackArt, flyerX, type Note, type Spark } from './jetpackJoyrideArt';
import { mix, type RGB } from './paperArt';

/** The state as the page and its checks see it: an ended flight is over, won or not. */
type PublicState = Omit<GameState, 'status'> & { status: 'ready' | 'playing' | 'paused' | 'over'; won: boolean };

interface JetpackTestApi {
  state: () => PublicState;
  start: () => void;
  restart: () => void;
  load: (flight: FlightId, seed?: number) => void;
  tick: (frames?: number) => void;
  hold: (on: boolean) => void;
  practice: (on: boolean) => void;
  pause: () => void;
  resume: () => void;
  endRun: () => void;
  share: () => Promise<void>;
}
declare global {
  interface Window {
    __jetpackJoyride?: JetpackTestApi;
    __jetpackJoyrideInstances?: number;
  }
}
export interface JetpackJoyrideController { destroy: () => void }

/** The rules changed in version 3, so endless has a new best. The older ones are kept, and shown. */
const VERSION = '3';
const BEST_KEY = 'khc-jetpack-joyride-best-v3';
const PROGRESS_KEY = 'khc-jetpack-joyride-progress';
const SOUND_KEY = 'khc-jetpack-joyride-sound';
const TAP_KEY = 'khc-jetpack-joyride-tap';
/** A moment between the end of a flight and its result. */
const END_MS = 750;

const read = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* Nothing is remembered without storage. */ } };
const isInteractive = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && !!target.closest('a[href], button, input, select, textarea, [contenteditable="true"]');

const LOST_TIPS: readonly string[] = [
  'Small taps hold you level. A long press takes you to the ceiling.',
  'Look at the second door before you are through the first.',
  'The dashes grow until the beam turns on. Leave while they are short.',
  'Stay on one side until the marker fills in, then cross.',
  'The turning bar reaches as far as its two ends. Give it all of that.',
  'When the arrows point up, press less. When they point down, press longer.',
];

export function initJetpackJoyride(root: ParentNode = document): JetpackJoyrideController | null {
  const canvas = root.querySelector<HTMLCanvasElement>('[data-jetpack-canvas]')!;
  if (!canvas || canvas.dataset.jetpackReady === 'true') return null;
  const ctx = canvas.getContext('2d')!;
  if (!ctx) return null;
  canvas.dataset.jetpackReady = 'true';

  const q = <T extends HTMLElement>(name: string) => root.querySelector<T>(`[data-jetpack-${name}]`);
  const statusEl = q('status');
  const pauseBtn = q<HTMLButtonElement>('pause');
  const soundBtn = q<HTMLButtonElement>('sound');
  const practiceBtn = q<HTMLButtonElement>('practice');
  const tapBtn = q<HTMLButtonElement>('tap');
  const thrustBtn = q<HTMLButtonElement>('thrust');
  const shareBtn = q<HTMLButtonElement>('share');
  const againBtn = q<HTMLButtonElement>('again');
  const modeSelect = q<HTMLSelectElement>('mode');

  const abort = new AbortController();
  const { signal } = abort;
  const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
  let still = motionQuery.matches;

  // -------------------------------------------------------------- remembered

  /** For each flight, the goals ever met: bit 0, 1 and 2, with bit 3 for a finish. */
  const progress: number[] = (() => {
    try { const saved: unknown = JSON.parse(read(PROGRESS_KEY) ?? '[]'); return FLIGHTS.map((_, i) => (Array.isArray(saved) ? Number(saved[i]) & 15 || 0 : 0)); } catch { return FLIGHTS.map(() => 0); }
  })();
  let best = Math.max(0, Number(read(BEST_KEY)) || 0);
  let bestBefore = best;
  let improved = false;
  let practice = false;
  let tapMode = read(TAP_KEY) === 'true';

  const params = new URLSearchParams(location.search);
  const seedParam = params.get('seed');
  const fromLink = (): FlightId => {
    const asked = params.get('flight');
    if (asked === 'endless' || (seedParam != null && asked === null)) return 'endless';
    return Number(asked) >= 1 && Number(asked) <= FLIGHTS.length ? Math.floor(Number(asked)) : 0;
  };
  const freshSeed = () => (seedParam != null ? Number(seedParam) >>> 0 : (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0);
  const firstOpen = (): FlightId => { const at = progress.findIndex((bits) => !(bits & 8)); return at < 0 ? 'endless' : at + 1; };
  let flight: FlightId = fromLink() || firstOpen();
  let state = createGame({ flight, seed: freshSeed() });
  let message = seedParam != null && params.get('v') !== VERSION ? 'This link is from the earlier game. Same number, new course.' : '';

  // ---------------------------------------------------------------- picture

  const art = createJetpackArt(ctx);
  const clock = createGameClock();
  const sparks: Spark[] = [];
  const notes: Note[] = [];
  const view = { w: 1000, h: VIEW_H };
  let raf = 0;
  let last = 0;
  let time = 0;
  let unit = 1;
  let endedAt = 0;
  let fallen = 0;
  let puff = 0;
  let dirty = true;

  const over = () => state.status === 'won' || state.status === 'lost';

  function resize() {
    const bounds = canvas.getBoundingClientRect();
    const [w, h] = [Math.max(1, bounds.width), Math.max(1, bounds.height)];
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    unit = VIEW_H / h;
    view.w = w * unit;
    ctx.setTransform(canvas.width / view.w, 0, 0, canvas.height / VIEW_H, 0, 0);
    render();
  }
  function render() {
    dirty = false;
    art.draw({ state, still, clock: time, unit, view, sparks, notes, fallen });
  }
  function burst(x: number, y: number, count: number, color: RGB, push: number) {
    if (still) return;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.5;
      const speed = push * (0.5 + Math.random());
      const max = 0.3 + Math.random() * 0.25;
      sparks.push({ x, y, vx: Math.cos(angle) * speed - 60, vy: Math.sin(angle) * speed, color, size: 3 + Math.random() * 3, life: max, max });
    }
  }
  function say(text: string, bad = false) {
    notes.length = 0;
    const max = bad ? 1.4 : 1;
    notes.push({ text, x: flyerX(view.w) + 40, y: Math.max(80, Math.min(VIEW_H - EDGE * 2 - 60, state.y - 52)), life: max, max, bad });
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

  function react(event: JetEvent) {
    const x = flyerX(view.w);
    if (event.type === 'base') {
      burst(x, event.y, event.gold ? 12 : 5, event.gold ? art.colors.gold : art.colors.base('A'), event.gold ? 170 : 90);
      const scale = [0, 2, 4, 7, 9, 12][Math.min(5, state.chain % 6)];
      tone(event.gold ? 880 : 520 * 2 ** (scale / 12), event.gold ? 1760 : 560 * 2 ** (scale / 12), event.gold ? 0.18 : 0.06, 'triangle', 0.04);
      if (event.gold) say(`Gold +${50 * timesOf(state)}`);
      else if (state.chain % 5 === 0 && state.chain <= 15) say(`${state.chain} in a row: ×${timesOf(state)}`);
    } else if (event.type === 'near') { say('Close! +25'); tone(700, 1100, 0.09, 'sine', 0.03); }
    else if (event.type === 'missed') { message = 'A missed base ends the row.'; tone(300, 240, 0.08, 'sine', 0.02); }
    else if (event.type === 'shield') { message = 'Shield on: it takes one hit.'; say('Shield'); tone(440, 880, 0.18, 'triangle'); }
    else if (event.type === 'magnet') { message = 'Magnet on: bases come to you.'; say('Magnet'); tone(330, 990, 0.2, 'triangle'); }
    else if (event.type === 'hit') { message = state.practice ? `Hit ${state.hits}. Practice goes on.` : 'The shield took that one.'; say(state.practice ? 'Hit' : 'Shield gone', true); burst(x, state.y, 16, art.colors.shield, 220); tone(240, 90, 0.26, 'triangle', 0.07); }
    else if (event.type === 'lock') tone(900, 900, 0.07, 'square', 0.025);
    else if (event.type === 'beam') tone(150, 110, 0.2, 'sawtooth', 0.025);
    else if (event.type === 'place') { message = `${FLIGHTS[event.place].place}: ${FLIGHTS[event.place].name.toLowerCase()}.`; say(FLIGHTS[event.place].place); tone(520, 1040, 0.25, 'triangle'); }
    else if (event.type === 'won' || event.type === 'lost') finish(event.type === 'won');
  }

  function finish(won: boolean) {
    endedAt = performance.now();
    fallen = 0;
    if (!state.practice) {
      if (flight === 'endless') {
        improved = state.score > best;
        if (improved) { best = state.score; write(BEST_KEY, String(best)); }
      } else if (won) {
        progress[flight - 1] |= state.goals.reduce((bits, goal, i) => bits | (goal.met ? 1 << i : 0), 8);
        write(PROGRESS_KEY, JSON.stringify(progress));
        labelModes();
      }
    }
    message = '';
    release();
    if (won) { tone(523, 1046, 0.3, 'triangle'); tone(659, 1318, 0.42, 'triangle', 0.03); }
    else { burst(flyerX(view.w), state.y, 22, mix(art.colors.danger, art.colors.flame, 0.4), 260); tone(260, 70, 0.45, 'triangle', 0.07); }
  }

  function tickOnce(dt = DT) { for (const event of step(state, dt)) react(event); }
  function moveEffects(dt: number) {
    const speed = state.status === 'playing' ? 300 : 0;
    for (const spark of sparks) { spark.x += (spark.vx - speed * 0.5) * dt; spark.y += spark.vy * dt; spark.life -= dt; }
    for (const note of notes) note.life -= dt;
    for (const list of [sparks, notes]) for (let i = list.length - 1; i >= 0; i--) if (list[i].life <= 0) list.splice(i, 1);
    puff -= dt;
    if (!still && state.hold && puff <= 0) { puff = 0.035; const max = 0.42; sparks.push({ x: flyerX(view.w) - 16, y: state.y + 22, vx: -70, vy: 190 + Math.random() * 70, color: art.colors.flame, size: 5 + Math.random() * 3, life: max, max }); }
  }

  const showsResult = () => over() && performance.now() - endedAt >= (still ? 0 : END_MS);

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const passed = last ? Math.min(0.1, Math.max(0, (now - last) / 1000)) : 0;
    last = now;
    const ending = over() && now - endedAt < 1400;
    if (state.status === 'playing') { time += passed; clock.advance(passed, (dt) => { if (state.status === 'playing') tickOnce(dt); }); }
    else if (state.status === 'ready' && !still) time += passed;
    if (ending && state.status === 'lost' && !still) fallen += passed;
    if (state.status === 'playing' || ending) moveEffects(passed);
    // A picture that is not changing is not drawn again.
    if (state.status === 'playing' || dirty || ending || (state.status === 'ready' && !still)) render();
    updatePage();
  }

  // ------------------------------------------------------------------- page

  const number = (value: number) => value.toLocaleString('en-US');
  const titleOf = (one: FlightId) => (one === 'endless' ? 'Endless' : `${one}. ${FLIGHTS[one - 1].name}`);
  const ideaOf = (one: FlightId) => (one === 'endless' ? 'All six places in turn, and always a little faster.' : FLIGHTS[one - 1].idea);
  const nextOf = (one: FlightId): FlightId => (one === 'endless' || one >= FLIGHTS.length ? 'endless' : one + 1);

  function cardView(): CardView | null {
    const goals = state.goals.map((goal) => ({ label: goal.label, met: goal.met, done: goal.done, target: goal.target, ...(goal.kind === 'shield' ? { note: 'Not yet' } : {}) }));
    if (state.status === 'ready') return { state: 'ready', title: `${practice ? 'Practice · ' : ''}${titleOf(flight)}`, detail: ideaOf(flight), primary: 'Start', goals: practice ? [] : goals.map((goal) => ({ ...goal, note: '' })) };
    if (state.status === 'paused') return { state: 'paused', title: 'Paused', detail: `${titleOf(flight)}. ${ideaOf(flight)}`, primary: 'Resume' };
    if (!showsResult()) return null;
    const won = state.status === 'won';
    const facts: [string, string][] = [['Score', number(state.score)], ['Bases', String(state.taken)], flight === 'endless' ? ['Best', number(best)] : ['Time', `${Math.round(state.time)} s`]];
    if (practice) return { state: 'over', title: 'Practice done', detail: state.hits ? `${state.hits} ${state.hits === 1 ? 'hit' : 'hits'} on the way.` : 'Not one hit. Ready for the real flight.', primary: 'Practice again', facts };
    return {
      state: 'over',
      title: won ? 'You made it' : improved && bestBefore ? 'New best!' : 'Flight over',
      detail: won ? `${titleOf(flight)} done.` : flight === 'endless' ? `You flew for ${Math.round(state.time)} seconds.` : titleOf(flight),
      primary: won ? (flight === FLIGHTS.length ? 'Fly endless' : 'Next flight') : 'Try again',
      facts,
      goals,
      tip: won ? undefined : LOST_TIPS[state.place],
    };
  }

  const card = createGameCard(root, onPrimary);
  let announced = '';
  function statusText(): string {
    if (message) return message;
    if (state.status === 'ready') return 'Ready when you are.';
    if (state.status === 'paused') return 'Paused';
    if (over()) return `${state.status === 'won' ? 'Flight done' : 'Flight over'} · ${number(state.score)} points`;
    return ideaOf(flight);
  }
  function labelModes() {
    for (const option of modeSelect?.options ?? []) {
      const at = Number(option.value);
      if (!at) continue;
      const bits = progress[at - 1];
      const met = [0, 1, 2].filter((bit) => bits & (1 << bit)).length;
      setLabel(option, `${titleOf(at)}${bits & 8 ? ` · done, ${met} of 3 goals` : ''}`);
    }
  }
  function updatePage() {
    const playing = state.status === 'playing';
    setLabel(q('score'), number(state.score));
    setLabel(q('bases'), String(state.taken));
    setLabel(q('times'), `×${timesOf(state)}`);
    setLabel(q('gear'), practice ? `${state.hits} ${state.hits === 1 ? 'hit' : 'hits'}` : state.shield ? 'On' : 'Off');
    setLabel(q('gear-name'), practice ? 'Practice' : 'Shield');
    card.show(cardView());
    const text = statusText();
    if (statusEl && text !== announced) { announced = text; statusEl.textContent = text; }
    if (soundBtn) { setButtonLabel(soundBtn, soundOn ? 'Sound on' : 'Sound off'); soundBtn.setAttribute('aria-pressed', String(soundOn)); }
    if (practiceBtn) { practiceBtn.setAttribute('aria-pressed', String(practice)); setLabel(practiceBtn, practice ? 'Practice on' : 'Practice off'); }
    if (tapBtn) { tapBtn.setAttribute('aria-pressed', String(tapMode)); setLabel(tapBtn, tapMode ? 'Tap to switch' : 'Hold to fly'); }
    if (thrustBtn) { thrustBtn.dataset.on = String(state.hold); thrustBtn.setAttribute('aria-pressed', String(state.hold)); }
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

  /** What is holding the jet on now: keys and pointers, each let go of on its own. */
  const holders = new Set<string>();
  function press(who: string) {
    if (state.status !== 'playing') return;
    if (tapMode) { setHold(state, !state.hold); return; }
    holders.add(who);
    setHold(state, true);
  }
  function letGo(who: string) {
    if (tapMode) return;
    holders.delete(who);
    if (!holders.size) setHold(state, false);
  }
  function release() { holders.clear(); setHold(state, false); }

  function begin() {
    if (state.status !== 'ready' && state.status !== 'paused') return;
    message = '';
    clock.reset();
    startGame(state);
    canvas.focus({ preventScroll: true });
    refresh();
  }
  /** Puts a flight on the board, waiting for Start. */
  function load(next: FlightId, seed = freshSeed()) {
    flight = next;
    state = createGame({ flight: next, seed, practice });
    message = '';
    sparks.length = notes.length = 0;
    holders.clear();
    fallen = 0;
    bestBefore = best;
    improved = false;
    if (modeSelect) modeSelect.value = String(next);
    refresh();
  }
  function restart() { load(flight); begin(); }
  function setPaused(next: boolean) {
    if (!next) { begin(); return; }
    if (state.status !== 'playing') return;
    release();
    pauseGame(state);
    refresh();
  }
  function onPrimary() {
    if (state.status === 'won' && !practice) { load(nextOf(flight)); canvas.focus({ preventScroll: true }); }
    else if (over()) restart();
    else begin();
  }
  function setPractice(on: boolean) { practice = on; load(flight); }

  const LIFT_KEYS = new Set([' ', 'arrowup', 'w']);
  function onKeyDown(event: KeyboardEvent) {
    if (isInteractive(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (over()) {
      if (key !== 'enter' && key !== ' ') return;
      event.preventDefault();
      if (restartsRun(event, card.age(event.timeStamp))) onPrimary();
      return;
    }
    if (!LIFT_KEYS.has(key) && key !== 'enter' && key !== 'p' && key !== 'escape' && key !== 'arrowdown') return;
    if (key === 'escape' && state.status === 'ready') return;
    event.preventDefault();
    if (event.repeat) return;
    if (key === 'p' || key === 'escape') { if (state.status === 'playing') setPaused(true); else begin(); return; }
    if (state.status !== 'playing') begin();
    if (LIFT_KEYS.has(key)) press(key);
  }
  function onKeyUp(event: KeyboardEvent) { letGo(event.key.toLowerCase()); }
  function onPointerDown(event: PointerEvent) {
    if (event.button !== 0 || over()) return;
    event.preventDefault();
    if (state.status !== 'playing') begin();
    canvas.focus({ preventScroll: true });
    press(`pointer-${event.pointerId}`);
    try { (event.currentTarget as Element).setPointerCapture(event.pointerId); } catch { /* A pointer that is already gone. */ }
  }
  const onPointerEnd = (event: PointerEvent) => letGo(`pointer-${event.pointerId}`);

  async function shareResult() {
    if (!over()) return;
    const url = new URL(`/games/jetpack-joyride/?flight=${flight}${flight === 'endless' ? `&seed=${state.seed}` : ''}&v=${VERSION}`, location.origin).href;
    const text = flight === 'endless' ? `I flew ${Math.round(state.time)} seconds and scored ${number(state.score)} in Jetpack Joyride.` : `I scored ${number(state.score)} on flight ${flight} of Jetpack Joyride.`;
    try {
      if (navigator.share) { await navigator.share({ title: 'Jetpack Joyride', text, url }); message = 'Result shared: the same course, for a friend.'; }
      else { await navigator.clipboard.writeText(`${text} ${url}`); message = 'Result copied: the same course, for a friend.'; }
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
  // A key let go of anywhere is let go of.
  window.addEventListener('keyup', onKeyUp, { signal });
  for (const surface of [canvas, thrustBtn].filter((one): one is HTMLCanvasElement | HTMLButtonElement => one !== null) as HTMLElement[]) {
    surface.addEventListener('pointerdown', onPointerDown, { signal });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) surface.addEventListener(type, onPointerEnd, { signal });
    surface.addEventListener('contextmenu', (event) => event.preventDefault(), { signal });
  }
  // The Fly button by keyboard: Space or Enter on it holds, like the keys do on the board.
  thrustBtn?.addEventListener('keydown', (event) => { if (event.key !== ' ' && event.key !== 'Enter') return; event.preventDefault(); if (event.repeat || over()) return; if (state.status !== 'playing') { begin(); thrustBtn.focus(); } press(event.key.toLowerCase()); }, { signal });
  on('pause', 'click', () => setPaused(state.status === 'playing'));
  on('restart', 'click', () => restart());
  on('again', 'click', () => restart());
  on('sound', 'click', () => { soundOn = !soundOn; write(SOUND_KEY, String(soundOn)); updatePage(); });
  on('practice', 'click', () => setPractice(!practice));
  on('tap', 'click', () => { release(); tapMode = !tapMode; write(TAP_KEY, String(tapMode)); updatePage(); });
  on('mode', 'change', () => { const { value } = modeSelect!; load(value === 'endless' ? 'endless' : Number(value)); });
  on('share', 'click', () => void shareResult());
  motionQuery.addEventListener('change', () => { still = motionQuery.matches; if (still) sparks.length = 0; dirty = true; }, { signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) setPaused(true); }, { signal });
  window.addEventListener('blur', () => setPaused(true), { signal });
  document.addEventListener('khc:theme-change', () => { art.refresh(); render(); }, { signal });
  void document.fonts?.ready.then(() => { dirty = true; });

  const earlier = earlierJetpackBest(read);
  const earlierEl = q('earlier');
  if (earlierEl && earlier > 0) { earlierEl.hidden = false; setLabel(earlierEl, `Your best in the earlier version: ${number(earlier)}.`); }

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  labelModes();
  if (modeSelect) modeSelect.value = String(flight);
  resize();
  updatePage();
  raf = requestAnimationFrame(frame);

  window.__jetpackJoyrideInstances = (window.__jetpackJoyrideInstances ?? 0) + 1;
  window.__jetpackJoyride = {
    state: () => ({ ...state, status: over() ? 'over' : (state.status as 'ready' | 'playing' | 'paused'), won: state.status === 'won' }),
    start: begin,
    restart,
    load: (next, seed) => load(next, seed),
    tick: (frames = 1) => {
      for (let i = 0; i < frames && state.status === 'playing'; i++) { tickOnce(); if (!still) { time += DT; moveEffects(DT); } }
      // Stepped by hand there is no last moment to wait for.
      if (over()) endedAt = performance.now() - END_MS;
      refresh();
    },
    hold: (next) => setHold(state, next),
    practice: setPractice,
    pause: () => setPaused(true),
    resume: begin,
    endRun: () => {
      startGame(state);
      state.practice = false;
      state.shield = false;
      state.safe = 0;
      state.hazards.push({ id: -1, kind: 'bar', look: 'bar', x: state.d + 4, y: state.y, half: 60, angle: Math.PI / 2, spin: 0, sway: 0, period: 1, phase: 0, closest: Infinity, passed: false });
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
      delete canvas.dataset.jetpackReady;
      window.__jetpackJoyrideInstances = Math.max(0, (window.__jetpackJoyrideInstances ?? 1) - 1);
      if (window.__jetpackJoyrideInstances === 0) delete window.__jetpackJoyride;
    },
  };
}
