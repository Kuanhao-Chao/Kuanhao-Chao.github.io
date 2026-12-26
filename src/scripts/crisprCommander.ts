/**
 * CRISPR Commander controller: input, the fixed-step loop, the page's own text, and what gets
 * remembered. The rules live in `src/lib/crisprCommander.ts` and the drawing in `crisprCommanderArt.ts`.
 */
import {
  BLOCKERS,
  ENZYMES,
  ENZYME_NAMES,
  LINE_Y,
  MISSIONS,
  POWERS,
  chooseNext,
  chosenTarget,
  createGame,
  cutAlong,
  cutTarget,
  explainMiss,
  isBlocked,
  pauseGame,
  setView,
  startGame,
  step,
  switchEnzyme,
  usePower,
  type CasType,
  type GameEvent,
  type GameState,
  type MissReason,
  type PowerId,
  type Target,
} from '../lib/crisprCommander';
import { setButtonLabel, setLabel } from '../lib/domLabel';
import { createGameClock } from '../lib/gameClock';
import { restartsRun } from '../lib/gameInput';
import { createGameCard, type CardView } from './gameCard';
import { ENZYME_COLORS, PIECE_SECONDS, createCommanderArt, type Note, type Piece, type Spark, type TrailPoint } from './crisprCommanderArt';
import { css } from './paperArt';

type Mode = number | 'endless';
/** The state as the page and its checks see it: an ended run is over, won or not. */
type PublicState = Omit<GameState, 'status'> & { status: 'ready' | 'playing' | 'paused' | 'over'; won: boolean };

interface CrisprCommanderTestApi {
  state: () => PublicState;
  start: () => void;
  restart: () => void;
  load: (mode: Mode, seed?: number) => void;
  tick: (frames?: number) => void;
  cut: (id: number) => string[];
  enzyme: (enzyme: CasType) => void;
  power: (power: PowerId) => boolean;
  pause: () => void;
  resume: () => void;
  endRun: () => void;
  share: () => Promise<void>;
}

declare global {
  interface Window {
    __crisprCommander?: CrisprCommanderTestApi;
    __crisprCommanderInstances?: number;
  }
}

export interface CrisprCommanderController {
  destroy: () => void;
}

/** The rules changed in version 3, so endless has a new best. The older ones are kept, and shown. */
const BEST_KEY = 'khc_crispr_commander_highscore_v3';
const OLDER_BEST_KEYS = ['khc_crispr_commander_highscore_v2', 'khc_crispr_commander_highscore'];
const PROGRESS_KEY = 'khc-crispr-commander-progress';
const SOUND_KEY = 'khc_crispr_sound';
const MARKS_KEY = 'khc-crispr-commander-marks';
const VERSION = '3';
/** A moment between the last cut, or the last breach, and the result. */
const END_MS = 650;
const TAP = 9;

const read = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* Nothing is remembered without storage. */ } };

const isInteractive = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && !!target.closest('a[href], button, input, select, textarea, [contenteditable="true"]');

const SHORT: Record<MissReason, (target: Target, enzyme: CasType) => string> = {
  pam: (target, enzyme) => (enzyme === 'SpCas9' ? `${target.right} is not NGG` : `${target.left} is not TTTV`),
  cell: () => 'The cell’s own: no PAM',
  blocked: (_target, enzyme) => `${ENZYME_NAMES[enzyme]} is blocked`,
  done: (_target, enzyme) => `${ENZYME_NAMES[enzyme]} cut it already`,
};
const LOST_TIPS: readonly string[] = [
  'Cut anything that has GG at the right end. Down across the small arrows is a clean cut.',
  'Cas12a looks left: three Ts, then anything but T.',
  'Look at both ends before you swipe. GG on the right is Cas9, TTT on the left is Cas12a.',
  'A wasted cut keeps that enzyme busy, and longer each time. Let the cell’s own strands pass.',
  'Cut with one enzyme, switch, and cut again before the bar runs out.',
  'A small red mark sits under the changed letter. Use the other end.',
  'Watch the enzyme buttons: a blocked one is crossed out until its phage is cut.',
  'The giant rests between cuts. Use that time on the strands below it.',
];

export function initCrisprCommander(root: ParentNode = document): CrisprCommanderController | null {
  const canvas = root.querySelector<HTMLCanvasElement>('[data-crispr-canvas]')!;
  if (!canvas || canvas.dataset.crisprReady === 'true') return null;
  const ctx = canvas.getContext('2d')!;
  if (!ctx) return null;
  canvas.dataset.crisprReady = 'true';

  const q = <T extends HTMLElement>(name: string) => root.querySelector<T>(`[data-crispr-${name}]`);
  const statusEl = q('status');
  const pauseBtn = q<HTMLButtonElement>('pause');
  const soundBtn = q<HTMLButtonElement>('sound');
  const marksBtn = q<HTMLButtonElement>('marks');
  const shareBtn = q<HTMLButtonElement>('share');
  const againBtn = q<HTMLButtonElement>('again');
  const modeSelect = q<HTMLSelectElement>('mode');
  const enzymeBtns = [...root.querySelectorAll<HTMLButtonElement>('[data-crispr-enzyme]')];
  const powerBtns = [...root.querySelectorAll<HTMLButtonElement>('[data-crispr-power]')];

  const abort = new AbortController();
  const { signal } = abort;
  const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
  let still = motionQuery.matches;

  // -------------------------------------------------------------- remembered

  /** For each mission, the goals ever met: bit 0, 1 and 2, with bit 3 for a win. */
  const progress: number[] = (() => {
    try { const saved: unknown = JSON.parse(read(PROGRESS_KEY) ?? '[]'); return MISSIONS.map((_, i) => (Array.isArray(saved) ? Number(saved[i]) & 15 || 0 : 0)); } catch { return MISSIONS.map(() => 0); }
  })();
  let best = Math.max(0, Number(read(BEST_KEY)) || 0);
  let bestBefore = best;
  let improved = false;
  /** Outlines are on for the first three missions, until the player says otherwise. */
  let marksChoice = read(MARKS_KEY);

  const params = new URLSearchParams(location.search);
  const seedParam = params.get('seed');
  const askedMission = Number(params.get('mission'));
  const fromLink = (): Mode => {
    if (params.get('mission') === 'endless' || (seedParam != null && !params.has('mission'))) return 'endless';
    return askedMission >= 1 && askedMission <= MISSIONS.length ? Math.floor(askedMission) : 0;
  };
  const freshSeed = () => (seedParam != null ? Number(seedParam) >>> 0 : (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0);
  const firstOpen = (): Mode => { const at = progress.findIndex((bits) => !(bits & 8)); return at < 0 ? 'endless' : at + 1; };
  let mode: Mode = fromLink() || firstOpen();
  let state = createGame({ mission: mode, seed: freshSeed() });
  let message = seedParam != null && params.get('v') !== VERSION ? 'This link is from the earlier game. Same number, new rules.' : '';

  // ---------------------------------------------------------------- picture

  const art = createCommanderArt(ctx);
  const clock = createGameClock();
  const pieces: Piece[] = [];
  const sparks: Spark[] = [];
  const notes: Note[] = [];
  let trail: TrailPoint[] = [];
  let raf = 0;
  let last = 0;
  let time = 0;
  let unit = 1;
  let sinceBreach = 9;
  let endedAt = 0;
  let dirty = true;
  let keys = false;

  const over = () => state.status === 'won' || state.status === 'lost';
  const marksOn = () => (marksChoice === null ? mode !== 'endless' && mode <= 3 : marksChoice === 'on');

  function resize() {
    const bounds = canvas.getBoundingClientRect();
    const w = Math.max(1, bounds.width);
    const h = Math.max(1, bounds.height);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    // A phone shows fewer strands side by side, at a size that can still be read and touched.
    const wide = w < 620 ? 600 : 1000;
    unit = wide / w;
    setView(state, { w: wide, h: h * unit });
    ctx.setTransform(canvas.width / wide, 0, 0, canvas.width / wide, 0, 0);
    render();
  }
  function render() {
    dirty = false;
    art.draw({ state, still, clock: time, unit, marks: marksOn(), keys: keys && state.status === 'playing', trail, pieces, sparks, notes, sinceBreach });
  }

  function burst(x: number, y: number, count: number, color: string, push: number) {
    if (still) return;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.5;
      const speed = push * (0.5 + Math.random());
      const max = 0.3 + Math.random() * 0.25;
      sparks.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - push * 0.3, color, size: 2 + Math.random() * 2.6, life: max, max });
    }
  }
  function say(text: string, target: Target | null, bad = false) {
    const { w, h } = state.view;
    if (notes.length > 1) notes.shift();
    notes.push({ text, x: target ? target.x * w : w / 2, y: target ? target.y * h - 40 : h * 0.4, life: bad ? 1.5 : 1.1, max: bad ? 1.5 : 1.1, bad });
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

  function react(event: GameEvent) {
    const { w, h } = state.view;
    if (event.type === 'cut' || event.type === 'half') {
      const { target, enzyme } = event;
      const y = target.y * h;
      if (event.last) pieces.push({ target: { ...target, mendsIn: 0, blocks: null }, x: event.x, enzyme, age: 0 });
      burst(event.x, y, event.clean ? 10 : 6, css(ENZYME_COLORS[enzyme]), event.clean ? 150 : 100);
      const base = enzyme === 'SpCas9' ? 520 : 430;
      tone(base * (1 + Math.min(12, state.combo) * 0.04), base * 1.7, 0.08, 'triangle');
      if (event.clean) tone(1200, 1500, 0.06, 'sine', 0.03);
      if (event.type === 'half') say('Now the other enzyme', target);
      else if (target.kind === 'giant' && event.last) say('The giant is cut!', target);
      else if (event.clean) say(`Clean +${event.points}`, target);
    } else if (event.type === 'miss') {
      message = explainMiss(event.target, event.enzyme, event.reason);
      say(SHORT[event.reason](event.target, event.enzyme), event.target, true);
      tone(190, 120, 0.16, 'square', 0.03);
    } else if (event.type === 'busy') { tone(170, 150, 0.05, 'square', 0.02); say(`${ENZYME_NAMES[event.enzyme]} is still busy`, null, true); }
    else if (event.type === 'blocked') { message = `${BLOCKERS[event.enzyme]} blocks ${ENZYME_NAMES[event.enzyme]} until the phage that makes it is cut.`; say(`${ENZYME_NAMES[event.enzyme]} is blocked`, event.target, true); tone(330, 165, 0.3, 'sawtooth', 0.025); }
    else if (event.type === 'turned') { message = `Now ${BLOCKERS[event.enzyme]} blocks ${ENZYME_NAMES[event.enzyme]}. The other enzyme works again.`; say(`Now ${ENZYME_NAMES[event.enzyme]} is blocked`, null, true); tone(330, 165, 0.3, 'sawtooth', 0.025); }
    else if (event.type === 'freed') { message = `${ENZYME_NAMES[event.enzyme]} works again.`; say(message, null); tone(330, 660, 0.2, 'triangle'); }
    else if (event.type === 'mended') { say('It mended', event.target, true); tone(420, 300, 0.14, 'triangle'); }
    else if (event.type === 'breach') { sinceBreach = 0; message = `Phage DNA got in: ${event.damage}% lost.`; burst(event.target.x * w, LINE_Y * h, 10, '#d8583f', 130); tone(200, 70, 0.3, 'triangle', 0.07); }
    else if (event.type === 'power') { message = `${POWERS[event.power].name} on.`; tone(440, 880, 0.18, 'triangle'); }
    else if (event.type === 'level') { message = `Level ${event.level}.`; say(`Level ${event.level}`, null); tone(520, 1040, 0.25, 'triangle'); }
    else if (event.type === 'won' || event.type === 'lost') finish(event.type === 'won');
  }

  function finish(won: boolean) {
    endedAt = performance.now();
    if (mode === 'endless') {
      improved = state.score > best;
      if (improved) { best = state.score; write(BEST_KEY, String(best)); }
    } else {
      progress[mode - 1] |= state.goals.reduce((bits, goal, i) => bits | (goal.met ? 1 << i : 0), won ? 8 : 0);
      write(PROGRESS_KEY, JSON.stringify(progress));
      labelModes();
    }
    message = '';
    pointer = null;
    if (won) { tone(523, 1046, 0.3, 'triangle'); tone(659, 1318, 0.42, 'triangle', 0.03); } else tone(260, 80, 0.4, 'triangle');
  }

  function tickOnce(dt = 1 / 60) {
    for (const event of step(state, dt)) react(event);
    sinceBreach += dt;
  }
  function moveEffects(dt: number) {
    for (const piece of pieces) piece.age += dt;
    for (const spark of sparks) { spark.x += spark.vx * dt; spark.y += spark.vy * dt; spark.vy += 420 * dt; spark.life -= dt; }
    for (const note of notes) note.life -= dt;
    for (const point of trail) point.age += dt;
    trail = trail.filter((point, i) => point.age < 0.22 || (pointer !== null && i === trail.length - 1));
    for (const list of [sparks, notes]) for (let i = list.length - 1; i >= 0; i--) if (list[i].life <= 0) list.splice(i, 1);
    for (let i = pieces.length - 1; i >= 0; i--) if (pieces[i].age >= PIECE_SECONDS) pieces.splice(i, 1);
  }

  const showsResult = () => over() && performance.now() - endedAt >= (still ? 0 : END_MS);

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const passed = last ? Math.min(0.1, Math.max(0, (now - last) / 1000)) : 0;
    last = now;
    const ending = over() && now - endedAt < 1400;
    if (state.status === 'playing') { time += passed; clock.advance(passed, (dt) => { if (state.status === 'playing') tickOnce(dt); }); }
    else if (state.status === 'ready' && !still) time += passed;
    if (ending) sinceBreach += passed;
    if (state.status === 'playing' || ending) moveEffects(passed);
    // A picture that is not changing is not drawn again.
    if (state.status === 'playing' || dirty || ending || (state.status === 'ready' && !still)) render();
    updatePage();
  }

  // ------------------------------------------------------------------- page

  const number = (value: number) => value.toLocaleString('en-US');
  const titleOf = (one: Mode) => (one === 'endless' ? 'Endless' : `${one}. ${MISSIONS[one - 1].name}`);
  const ideaOf = (one: Mode) => (one === 'endless' ? 'Everything at once, faster each level.' : MISSIONS[one - 1].idea);
  const nextOf = (one: Mode): Mode => (one === 'endless' || one >= MISSIONS.length ? 'endless' : one + 1);

  function cardView(): CardView | null {
    if (state.status === 'ready') return { state: 'ready', title: titleOf(mode), detail: ideaOf(mode), primary: 'Start', goals: state.goals.map((goal) => ({ ...goal, note: '' })) };
    if (state.status === 'paused') return { state: 'paused', title: 'Paused', detail: `${titleOf(mode)}. ${ideaOf(mode)}`, primary: 'Resume' };
    if (!showsResult()) return null;
    const won = state.status === 'won';
    const facts: [string, string][] = [['Score', number(state.score)], ['Cuts', String(state.cut)], ['Clean', String(state.clean)]];
    if (mode === 'endless') facts[2] = ['Best', number(best)];
    return {
      state: 'over',
      title: won ? 'The cell is safe' : mode === 'endless' && improved && bestBefore ? 'New best!' : 'The phages got in',
      detail: won ? `${titleOf(mode)} done.` : mode === 'endless' ? `You reached level ${state.level}.` : titleOf(mode),
      primary: won ? (mode === MISSIONS.length ? 'Play endless' : 'Next mission') : 'Try again',
      facts,
      goals: state.goals,
      tip: won ? undefined : mode === 'endless' ? 'A row of cuts without a mistake pays up to three times as much.' : LOST_TIPS[mode - 1],
    };
  }

  const card = createGameCard(root, onPrimary);
  let announced = '';
  function statusText(): string {
    if (message) return message;
    if (state.status === 'ready') return 'Ready when you are.';
    if (state.status === 'paused') return 'Paused';
    if (over()) return `${state.status === 'won' ? 'Mission done' : 'Run over'} · ${number(state.score)} points`;
    return mode === 'endless' ? `Level ${state.level}` : ideaOf(mode);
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
    setLabel(q('health'), `${Math.round(state.health)}%`);
    setLabel(q('energy'), String(Math.floor(state.energy)));
    setLabel(q('combo'), `×${Math.min(3, 1 + Math.floor(state.combo / 5) * 0.5)}`);
    card.show(cardView());
    const text = statusText();
    if (statusEl && text !== announced) { announced = text; statusEl.textContent = text; }
    for (const button of enzymeBtns) {
      const enzyme = button.dataset.crisprEnzyme as CasType;
      const blocked = !over() && isBlocked(state, enzyme);
      button.setAttribute('aria-pressed', String(state.enzyme === enzyme));
      button.dataset.blocked = String(blocked);
      button.style.setProperty('--busy', String(Math.min(1, state.busy[enzyme] / 1.5)));
      button.dataset.busy = String(state.busy[enzyme] > 0);
      setLabel(button.querySelector('[data-crispr-enzyme-note]'), blocked ? 'Blocked' : state.busy[enzyme] > 0 ? 'Busy' : (button.dataset.reads ?? ''));
    }
    for (const button of powerBtns) {
      const power = button.dataset.crisprPower as PowerId;
      const on = state.powers[power] ?? 0;
      button.setAttribute('aria-disabled', String(!playing || (!on && (state.energy < POWERS[power].cost || (power === 'repair' && state.health >= 100)))));
      button.dataset.on = String(on > 0);
      button.style.setProperty('--left', String(POWERS[power].seconds ? on / POWERS[power].seconds : 0));
    }
    if (soundBtn) { setButtonLabel(soundBtn, soundOn ? 'Sound on' : 'Sound off'); soundBtn.setAttribute('aria-pressed', String(soundOn)); }
    if (marksBtn) { marksBtn.setAttribute('aria-pressed', String(marksOn())); setLabel(marksBtn, marksOn() ? 'PAM outlines on' : 'PAM outlines off'); }
    if (pauseBtn) {
      pauseBtn.disabled = !playing && state.status !== 'paused';
      pauseBtn.dataset.active = String(state.status === 'paused');
      setButtonLabel(pauseBtn, state.status === 'paused' ? 'Resume' : 'Pause');
    }
    const shows = showsResult();
    if (shareBtn) shareBtn.hidden = shareBtn.disabled = !shows;
    if (againBtn) againBtn.hidden = againBtn.disabled = !shows || state.status !== 'won';
  }
  const refresh = () => { render(); updatePage(); };

  // ------------------------------------------------------------------ input

  function begin() {
    if (state.status !== 'ready' && state.status !== 'paused') return;
    message = '';
    clock.reset();
    startGame(state);
    canvas.focus({ preventScroll: true });
    refresh();
  }
  /** Puts a mission on the board, waiting for Start. */
  function load(next: Mode, seed = freshSeed()) {
    const { view } = state;
    mode = next;
    state = createGame({ mission: next, seed });
    setView(state, view);
    message = '';
    pieces.length = sparks.length = notes.length = 0;
    trail = [];
    pointer = null;
    bestBefore = best;
    improved = false;
    sinceBreach = 9;
    if (modeSelect) modeSelect.value = String(next);
    refresh();
  }
  function restart(sameSeed = false) { load(mode, sameSeed ? state.seed : undefined); begin(); }
  function setPaused(next: boolean) {
    if (!next) { begin(); return; }
    if (state.status !== 'playing') return;
    pauseGame(state);
    pointer = null;
    trail = [];
    refresh();
  }
  function onPrimary() {
    if (state.status === 'won') { load(nextOf(mode)); canvas.focus({ preventScroll: true }); }
    else if (state.status === 'lost') restart();
    else begin();
  }
  function useEnzyme(enzyme: CasType) {
    if (switchEnzyme(state, enzyme)) tone(enzyme === 'SpCas9' ? 600 : 480, enzyme === 'SpCas9' ? 760 : 610, 0.06);
  }
  function spend(power: PowerId): boolean {
    const events = usePower(state, power);
    events.forEach(react);
    if (!events.length && state.status === 'playing' && !state.powers[power]) {
      message = power === 'repair' && state.health >= 100 ? 'The cell is whole: nothing to repair.' : `${POWERS[power].name} needs ${POWERS[power].cost} energy. Every cut gives some.`;
    }
    return events.length > 0;
  }
  function cutChosen(): string[] {
    const target = chosenTarget(state);
    if (!target) return [];
    const events = cutTarget(state, target.id);
    events.forEach(react);
    return events.map((event) => event.type);
  }

  const POWER_KEYS: Record<string, PowerId> = { a: 'slow', s: 'repair', d: 'wide', f: 'both' };
  const USED = new Set(['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' ', 'enter', '1', '2', 'e', 'p', 'escape', ...Object.keys(POWER_KEYS)]);
  function onKeyDown(event: KeyboardEvent) {
    if (isInteractive(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (over()) {
      if (key !== 'enter' && key !== ' ') return;
      event.preventDefault();
      if (restartsRun(event, card.age(event.timeStamp))) onPrimary();
      return;
    }
    if (!USED.has(key) || (key === 'escape' && state.status === 'ready')) return;
    event.preventDefault();
    if (event.repeat && key !== 'arrowleft' && key !== 'arrowright') return;
    if (key === 'p' || key === 'escape') { if (state.status === 'playing') setPaused(true); else begin(); return; }
    if (state.status !== 'playing') { begin(); return; }
    if (key === '1' || key === '2') useEnzyme(ENZYMES[Number(key) - 1]);
    else if (key === 'e' || key === 'arrowup' || key === 'arrowdown') useEnzyme(ENZYMES[state.enzyme === 'SpCas9' ? 1 : 0]);
    else if (key in POWER_KEYS) spend(POWER_KEYS[key]);
    else {
      const shown = keys;
      keys = true;
      // The first press shows which strand the keys are on.
      if (key === 'arrowleft' || key === 'arrowright') { if (shown) chooseNext(state, key === 'arrowleft' ? -1 : 1); } else cutChosen();
    }
  }

  let pointer: number | null = null;
  let gesture = 1;
  let from = { x: 0, y: 0 };
  let travelled = 0;
  const placeOf = (event: PointerEvent) => { const bounds = canvas.getBoundingClientRect(); return { x: (event.clientX - bounds.left) * unit, y: (event.clientY - bounds.top) * unit }; };
  function swipeTo(to: { x: number; y: number }, touch: boolean) {
    for (const event of cutAlong(state, { x1: from.x, y1: from.y, x2: to.x, y2: to.y, gesture, touch })) react(event);
  }
  function onPointerDown(event: PointerEvent) {
    if (event.button !== 0 || over() || pointer !== null) return;
    if (state.status !== 'playing') begin();
    canvas.focus({ preventScroll: true });
    keys = false;
    pointer = event.pointerId;
    gesture++;
    travelled = 0;
    from = placeOf(event);
    trail = [{ ...from, age: 0 }];
    try { canvas.setPointerCapture(event.pointerId); } catch { /* A pointer that is already gone. */ }
  }
  function onPointerMove(event: PointerEvent) {
    if (event.pointerId !== pointer) return;
    for (const one of event.getCoalescedEvents?.().length ? event.getCoalescedEvents() : [event]) {
      const to = placeOf(one);
      const far = Math.hypot(to.x - from.x, to.y - from.y);
      if (far < 3) continue;
      travelled += far;
      if (travelled > TAP) swipeTo(to, event.pointerType === 'touch');
      from = to;
      trail.push({ ...to, age: 0 });
    }
  }
  function onPointerEnd(event: PointerEvent) {
    if (event.pointerId !== pointer) return;
    pointer = null;
    if (event.type === 'pointerup' && travelled <= TAP) swipeTo(from, event.pointerType === 'touch');
  }

  async function shareResult() {
    if (!over()) return;
    const url = new URL(`/games/crispr-commander/?mission=${mode}&seed=${state.seed}&v=${VERSION}`, location.origin).href;
    const text = mode === 'endless' ? `I reached level ${state.level} with ${number(state.score)} points in CRISPR Commander.` : `I scored ${number(state.score)} points in mission ${mode} of CRISPR Commander.`;
    try {
      if (navigator.share) { await navigator.share({ title: 'CRISPR Commander', text, url }); message = 'Result shared: the same strands, for a friend.'; }
      else { await navigator.clipboard.writeText(`${text} ${url}`); message = 'Result copied: the same strands, for a friend.'; }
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
  canvas.addEventListener('pointerup', onPointerEnd, { signal });
  canvas.addEventListener('pointercancel', onPointerEnd, { signal });
  /** On the press, so that a second thumb can switch while the first one cuts. */
  function press(button: HTMLButtonElement, run: () => void) {
    button.addEventListener('pointerdown', (event) => { if (event.button === 0) { event.preventDefault(); run(); updatePage(); } }, { signal });
    button.addEventListener('click', (event) => { if (!event.detail) { run(); updatePage(); } }, { signal });
  }
  for (const button of enzymeBtns) press(button, () => useEnzyme(button.dataset.crisprEnzyme as CasType));
  for (const button of powerBtns) press(button, () => void spend(button.dataset.crisprPower as PowerId));
  on('pause', 'click', () => setPaused(state.status === 'playing'));
  on('restart', 'click', () => restart());
  on('again', 'click', () => restart());
  on('retry-seed', 'click', () => restart(true));
  on('sound', 'click', () => { soundOn = !soundOn; write(SOUND_KEY, String(soundOn)); updatePage(); });
  on('marks', 'click', () => { marksChoice = marksOn() ? 'off' : 'on'; write(MARKS_KEY, marksChoice); refresh(); });
  on('mode', 'change', () => { const { value } = modeSelect!; load(value === 'endless' ? 'endless' : Number(value)); });
  on('share', 'click', () => void shareResult());
  motionQuery.addEventListener('change', () => { still = motionQuery.matches; if (still) sparks.length = 0; dirty = true; }, { signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) setPaused(true); }, { signal });
  window.addEventListener('blur', () => setPaused(true), { signal });
  document.addEventListener('khc:theme-change', () => { art.refresh(); render(); }, { signal });
  void document.fonts?.ready.then(() => { dirty = true; });

  const earlier = Math.max(...OLDER_BEST_KEYS.map((key) => Number(read(key)) || 0));
  const earlierEl = q('earlier');
  if (earlierEl && earlier) { earlierEl.hidden = false; setLabel(earlierEl, `Your best in the earlier version: ${number(earlier)}.`); }

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  labelModes();
  if (modeSelect) modeSelect.value = String(mode);
  resize();
  updatePage();
  raf = requestAnimationFrame(frame);

  window.__crisprCommanderInstances = (window.__crisprCommanderInstances ?? 0) + 1;
  window.__crisprCommander = {
    state: () => ({ ...state, status: over() ? 'over' : (state.status as 'ready' | 'playing' | 'paused'), won: state.status === 'won' }),
    start: begin,
    restart: () => restart(),
    load: (next, seed) => load(next, seed),
    tick: (frames = 1) => {
      for (let i = 0; i < frames && state.status === 'playing'; i++) tickOnce();
      // Stepped by hand there is no last moment to wait for.
      if (over()) endedAt = performance.now() - END_MS;
      refresh();
    },
    cut: (id) => { const events = cutTarget(state, id); events.forEach(react); refresh(); return events.map((event) => event.type); },
    enzyme: useEnzyme,
    power: spend,
    pause: () => setPaused(true),
    resume: begin,
    endRun: () => {
      startGame(state);
      state.health = 0;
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
      delete canvas.dataset.crisprReady;
      window.__crisprCommanderInstances = Math.max(0, (window.__crisprCommanderInstances ?? 1) - 1);
      if (window.__crisprCommanderInstances === 0) delete window.__crisprCommander;
    },
  };
}
