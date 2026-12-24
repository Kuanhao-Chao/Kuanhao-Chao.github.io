/**
 * Dino Run controller: input, the fixed-step loop, the page's own text, and what gets remembered.
 * The rules live in `src/lib/dino.ts` and the drawing in `src/scripts/dinoArt.ts`.
 */
import {
  BASES_PER_REPAIR,
  PRACTICE,
  RANKED,
  UNITS_PER_BP,
  createGame,
  duck,
  goalProgress,
  jump,
  placeAt,
  releaseDuck,
  releaseJump,
  start,
  step as engineStep,
  type DinoState,
  type ObstacleKind,
} from '../lib/dino';
import { setButtonLabel, setLabel } from '../lib/domLabel';
import { restartsRun } from '../lib/gameInput';
import { BASE_COLORS, createDinoArt, type Look, type Note, type Spark, type View } from './dinoArt';
import { createGameCard, type CardView } from './gameCard';

interface DinoRunTestApi {
  state: () => DinoState;
  status: () => DinoState['status'];
  score: () => number;
  best: () => number;
  jump: () => void;
  releaseJump: () => void;
  duck: () => void;
  releaseDuck: () => void;
  restart: () => void;
  pause: () => void;
  resume: () => void;
  tick: (frames?: number) => void;
  isRunning: () => boolean;
}

declare global {
  interface Window {
    __dinoRun?: DinoRunTestApi;
    __dinoRunInstances?: number;
  }
}

export interface DinoRunController {
  destroy: () => void;
}

/** The course changed in version 2, so its best is a new one. The old one is kept and still shown. */
const BEST_KEY = 'khc-dino-run-best-v2';
const OLD_BEST_KEY = 'khc-dino-run-best';
const SOUND_KEY = 'khc-dino-sound';
const MET_KEY = 'khc-dino-met';
const COURSE = '2';
const STEP_MS = 1000 / 60;
/** The moment between losing and the result, so the stumble can be seen. */
const FALL_MS = 420;

const read = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* Nothing is remembered without storage. */ } };

const isInteractive = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && !!target.closest('a[href], button, input, select, textarea, [contenteditable="true"]');

const TIPS: Record<ObstacleKind, string> = {
  'variant-block': 'Jump a low block when it is about two strides away.',
  'repeat-stack': 'Hold the jump for a tall stack. A tap is too short.',
  'splice-arch': 'Loops reach the sky. Hold Down until you are past.',
  'track-gap': 'Run to the edge before you leap, and hold the jump.',
};

export function initDinoRun(root: ParentNode = document): DinoRunController | null {
  const canvas = root.querySelector<HTMLCanvasElement>('[data-dino-canvas]')!;
  if (!canvas || canvas.dataset.dinoReady === 'true') return null;
  const ctx = canvas.getContext('2d')!;
  if (!ctx) return null;
  canvas.dataset.dinoReady = 'true';

  const q = <T extends HTMLElement>(name: string) => root.querySelector<T>(`[data-dino-${name}]`);
  const statusEl = q('status');
  const pauseBtn = q<HTMLButtonElement>('pause');
  const soundBtn = q<HTMLButtonElement>('sound');
  const modeSelect = q<HTMLSelectElement>('mode');
  const params = new URLSearchParams(location.search);
  if (modeSelect && params.get('mode') === 'practice') modeSelect.value = 'practice';
  const practice = () => modeSelect?.value === 'practice';

  const abort = new AbortController();
  const { signal } = abort;
  const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
  let still = motionQuery.matches;

  const seedParam = params.get('seed');
  const freshSeed = () => (seedParam != null ? Number(seedParam) >>> 0 : (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0);
  let seed = freshSeed();
  let best = Number(read(BEST_KEY)) || 0;
  const newGame = () => createGame(seed, practice() ? PRACTICE : RANKED, best * UNITS_PER_BP);
  const state = newGame();

  const met = new Set<string>((read(MET_KEY) ?? '').split(',').filter(Boolean));
  const kinds = Object.keys(TIPS) as ObstacleKind[];
  let teach = new Set(kinds.filter((kind) => !met.has(kind)));

  const art = createDinoArt(ctx, (params.get('look') as Look) || 'paper');
  const view: View = { width: 960, height: 420, ground: 318 };
  const sparks: Spark[] = [];
  const notes: Note[] = [];
  const goalsMet = new Set<string>();

  let raf = 0;
  let last = 0;
  let acc = 0;
  let clock = 0;
  let paused = false;
  let endedAt = 0;
  let improved = false;
  /** Beating nothing is not a record, so a first run says so plainly. */
  let bestBefore = best;
  let crouch = 0;
  let sinceRepair = 9;
  let dirty = true;
  let message = seedParam != null && params.get('v') !== COURSE && params.has('mode')
    ? 'This challenge was made on the earlier course. Same number, new track.' : '';

  // ------------------------------------------------------------------ sound

  let soundOn = read(SOUND_KEY) === 'on';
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

  // ---------------------------------------------------------------- picture

  function resize() {
    const box = canvas.getBoundingClientRect();
    const w = Math.max(1, box.width);
    const h = Math.max(1, box.height);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const wide = w / h > 1.6;
    view.width = wide ? 960 : 600;
    view.height = (view.width * h) / w;
    // A phone keeps more room under the track, where the thumbs are.
    view.ground = view.height - (wide ? 102 : 176);
    ctx.setTransform(canvas.width / view.width, 0, 0, canvas.height / view.height, 0, 0);
    render();
  }

  function render() {
    dirty = false;
    art.draw({
      state, view, still, crouch, teach, sparks, notes, clock, sinceRepair,
      sinceLanding: (state.elapsedMs - state.landedAt) / 1000,
      sinceEnd: state.status === 'over' ? (performance.now() - endedAt) / 1000 : 0,
    });
  }

  function burst(x: number, y: number, count: number, colors: readonly string[], push: number) {
    if (still) return;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.5;
      const speed = push * (0.5 + Math.random());
      const max = 0.3 + Math.random() * 0.3;
      sparks.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - push * 0.4, color: colors[i % colors.length], size: 2 + Math.random() * 2.5, life: max, max });
    }
  }
  function note(text: string) {
    notes.length = 0;
    notes.push({ x: view.width / 2, y: -view.ground * 0.52, text, life: 1.7, max: 1.7 });
  }

  // ------------------------------------------------------------------- loop

  function tickOnce() {
    const before = { ...state, runner: { ...state.runner } };
    const ahead = new Map(state.bases.map((base) => [base.id, base]));
    engineStep(state, STEP_MS);
    const dt = STEP_MS / 1000;
    const { runner } = state;
    const body = runner.x + 22;
    const height = runner.y - state.groundY;

    if (state.collected > before.collected) {
      for (const base of state.bases) ahead.delete(base.id);
      for (const base of ahead.values()) {
        if (base.x < state.distance) continue;
        burst(base.x - state.distance, base.y - state.groundY, 6, [BASE_COLORS[base.letter]], 60);
        tone({ A: 660, C: 740, G: 830, T: 590 }[base.letter] ?? 660, 990, 0.07);
      }
    }
    if (state.earned > before.earned) { note('Repair ready: your next mistake is mended'); tone(520, 1040, 0.22, 'triangle'); }
    if (state.repairs > before.repairs) { sinceRepair = 0; note('Mended'); burst(body, height - 34, 16, ['#e29c2e', '#fff'], 150); tone(300, 620, 0.2, 'triangle'); }
    if (!before.runner.grounded && runner.grounded) burst(body, 0, before.runner.diving ? 9 : 4, ['rgba(140,130,110,.55)'], 46);
    if (runner.ducking && !still && state.ticks % 5 === 0) sparks.push({ x: runner.x + 6, y: -2, vx: -state.speed * 0.3, vy: -22, color: 'rgba(140,130,110,.5)', size: 2.4, life: 0.25, max: 0.25 });
    for (const goal of state.goals) {
      if (goalsMet.has(goal.kind) || !goalProgress(state, goal).met) continue;
      goalsMet.add(goal.kind);
      note(`Goal met: ${goal.label}`);
      tone(700, 1400, 0.25, 'triangle');
    }
    for (const obstacle of state.obstacles) {
      if (!obstacle.passed || obstacle.mended || !teach.has(obstacle.kind)) continue;
      teach.delete(obstacle.kind);
      met.add(obstacle.kind);
      write(MET_KEY, [...met].join(','));
    }
    if (!practice() && state.score > best) { best = state.score; improved = true; }
    if (state.status === 'over') {
      endedAt = performance.now();
      paused = false;
      if (improved) write(BEST_KEY, String(best));
      tone(260, 90, 0.3, 'triangle');
      if (state.endedBy !== 'track-gap') burst(body + 24, height - 30, 12, ['#d8583f', '#e29c2e'], 130);
    }
    crouch += ((runner.ducking ? 1 : 0) - crouch) * (still ? 1 : 0.38);
    sinceRepair += dt;
    moveEffects(dt);
  }

  function moveEffects(dt: number) {
    for (const spark of sparks) {
      spark.x += (spark.vx - (state.status === 'playing' ? state.speed * 0.5 : 0)) * dt;
      spark.y += spark.vy * dt;
      spark.vy += 260 * dt;
      spark.life -= dt;
    }
    for (const item of notes) { item.life -= dt; if (!still) item.y -= 9 * dt; }
    for (const list of [sparks, notes]) for (let i = list.length - 1; i >= 0; i--) if (list[i].life <= 0) list.splice(i, 1);
  }

  /** The stumble plays out before the result covers it. */
  const showsResult = () => state.status === 'over' && performance.now() - endedAt >= (still ? 0 : FALL_MS);

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const passed = last ? Math.min(200, Math.max(0, now - last)) : 0;
    last = now;
    const playing = state.status === 'playing' && !paused;
    if (playing) {
      clock += passed / 1000;
      acc = Math.min(200, acc + passed);
      while (acc >= STEP_MS && state.status === 'playing') { acc -= STEP_MS; tickOnce(); }
    } else if (state.status === 'over' && now - endedAt < 1200) moveEffects(passed / 1000);
    else if (state.status === 'ready' && !still) clock += passed / 1000;
    // A picture that is not changing is not drawn again.
    if (playing || dirty || (state.status === 'ready' && !still) || (state.status === 'over' && now - endedAt < 1300)) render();
    updatePage();
  }

  // ------------------------------------------------------------------- page

  function cardView(): CardView | null {
    const goals = state.goals.map((goal) => ({ label: goal.label, ...goalProgress(state, goal), target: goal.target }));
    if (state.status === 'ready') return { state: 'ready', title: 'Ready to run?', detail: 'Five places, something new in each.', primary: 'Start', goals };
    if (state.status === 'playing') return paused ? { state: 'paused', title: 'Paused', detail: placeAt(state.distance).place.name, primary: 'Resume', goals } : null;
    if (!showsResult()) return null;
    return {
      state: 'over',
      title: improved && bestBefore ? 'New best!' : 'Run over',
      detail: practice() ? 'Practice runs are not ranked.' : `Stopped in the ${placeAt(state.distance).place.name.replace(/^[A-Z]/, (c) => c.toLowerCase())}.`,
      primary: 'Play again',
      facts: [['Distance', `${state.score} bp`], ['Best', `${best} bp`], ['Bases', String(state.collected)]],
      goals,
      tip: state.endedBy ? TIPS[state.endedBy] : '',
    };
  }

  const card = createGameCard(root, onPrimary);
  let announced = '';
  function statusText(): string {
    if (message) return message;
    const label = practice() ? 'Practice · ' : '';
    if (state.status === 'ready') return `${label}Ready when you are.`;
    if (state.status === 'over') return `${label}Run over · ${state.score} bp`;
    return label + (paused ? 'Paused' : placeAt(state.distance).place.name);
  }
  function updatePage() {
    setLabel(q('score'), String(state.score));
    setLabel(q('best'), String(best));
    setLabel(q('repair'), state.repairReady ? 'Ready' : `${state.charge} / ${BASES_PER_REPAIR}`);
    card.show(cardView());
    const text = statusText();
    if (statusEl && text !== announced) { announced = text; statusEl.textContent = text; }
    if (soundBtn) { setButtonLabel(soundBtn, soundOn ? 'Sound on' : 'Sound off'); soundBtn.setAttribute('aria-pressed', String(soundOn)); }
    if (pauseBtn) {
      pauseBtn.disabled = state.status !== 'playing';
      pauseBtn.dataset.active = String(paused);
      setButtonLabel(pauseBtn, paused ? 'Resume' : 'Pause');
    }
  }
  const refresh = () => { render(); updatePage(); };

  // ------------------------------------------------------------------ input

  function restart(startNow = true, sameSeed = false) {
    if (!sameSeed) seed = freshSeed();
    if (startNow) message = '';
    Object.assign(state, newGame());
    sparks.length = notes.length = 0;
    goalsMet.clear();
    teach = new Set(kinds.filter((kind) => !met.has(kind)));
    paused = improved = false;
    bestBefore = best;
    acc = crouch = 0;
    sinceRepair = 9;
    held.clear();
    if (startNow) { start(state); canvas.focus({ preventScroll: true }); }
    refresh();
  }
  function setPaused(next: boolean) {
    if (state.status !== 'playing' || paused === next) return;
    paused = next;
    if (paused) letGo();
    else { acc = 0; canvas.focus({ preventScroll: true }); }
    dirty = true;
    updatePage();
  }
  function onPrimary() {
    if (state.status === 'playing') setPaused(!paused);
    else restart(true, state.status === 'ready');
  }

  type Move = 'jump' | 'duck';
  /** Who is holding each move: a key, a button or a finger. */
  const held = new Map<string, Move>();
  function press(by: string, move: Move) {
    if (state.status === 'over') return;
    message = '';
    paused = false;
    held.set(by, move);
    if (move === 'jump') { if (jump(state)) tone(420, 700, 0.12); } else duck(state);
    refresh();
  }
  function release(by: string) {
    const move = held.get(by);
    if (!move) return;
    held.delete(by);
    if ([...held.values()].includes(move)) return;
    if (move === 'jump') releaseJump(state); else releaseDuck(state);
  }
  function letGo() {
    held.clear();
    releaseJump(state);
    releaseDuck(state);
    state.jumpBufferedMs = 0;
  }

  const KEYS: Record<string, Move> = { ' ': 'jump', arrowup: 'jump', w: 'jump', arrowdown: 'duck', s: 'duck' };
  function onKeyDown(event: KeyboardEvent) {
    if (isInteractive(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (state.status === 'over') {
      if (key !== 'enter' && key !== ' ') return;
      event.preventDefault();
      if (restartsRun(event, card.age(event.timeStamp))) restart();
      return;
    }
    const move = KEYS[key];
    // Nothing to duck yet: before the run, Down still scrolls the page.
    if (move === 'duck' && state.status === 'ready') return;
    if (!move && key !== 'enter' && key !== 'p') return;
    event.preventDefault();
    if (event.repeat) return;
    if (move) press(key, move);
    else if (key === 'enter') onPrimary();
    else setPaused(!paused);
  }

  /** The right half of the board jumps and the left half ducks, like the buttons in its corners. */
  function onBoardDown(event: PointerEvent) {
    if (event.button !== 0) return;
    const box = canvas.getBoundingClientRect();
    const left = event.pointerType !== 'mouse' && event.clientX < box.left + box.width / 2;
    canvas.setPointerCapture?.(event.pointerId);
    swipes.set(event.pointerId, event.clientY);
    press(`p${event.pointerId}`, left ? 'duck' : 'jump');
  }
  const swipes = new Map<number, number>();
  function onBoardMove(event: PointerEvent) {
    const from = swipes.get(event.pointerId);
    const by = `p${event.pointerId}`;
    const move = held.get(by);
    if (from === undefined || !move) return;
    const dy = event.clientY - from;
    // Swiping across a finger already down changes its mind: down to drop, up to jump.
    if (Math.abs(dy) < 34 || (dy > 0) === (move === 'duck')) return;
    swipes.set(event.pointerId, event.clientY);
    release(by);
    press(by, dy > 0 ? 'duck' : 'jump');
  }
  function onBoardUp(event: PointerEvent) {
    swipes.delete(event.pointerId);
    release(`p${event.pointerId}`);
  }

  function bindHold(button: HTMLButtonElement | null, move: Move) {
    if (!button) return;
    const by = `b-${move}`;
    const isKey = (event: KeyboardEvent) => event.key === ' ' || event.key === 'Enter';
    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      button.setPointerCapture?.(event.pointerId);
      press(by, move);
    }, { signal });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) button.addEventListener(type, () => release(by), { signal });
    button.addEventListener('keydown', (event) => { if (!isKey(event)) return; event.preventDefault(); if (!event.repeat) press(by, move); }, { signal });
    button.addEventListener('keyup', (event) => { if (!isKey(event)) return; event.preventDefault(); release(by); }, { signal });
    // A click with no press behind it comes from assistive technology.
    button.addEventListener('click', (event) => { if (event.detail) return; press(by, move); window.setTimeout(() => release(by), 380); }, { signal });
  }

  const on = <K extends keyof HTMLElementEventMap>(name: string, type: K, run: (event: HTMLElementEventMap[K]) => void) =>
    q(name)?.addEventListener(type, run, { signal });
  const keySurface: EventTarget = canvas.closest('[data-game-root]') ?? window;
  keySurface.addEventListener('keydown', onKeyDown as EventListener, { signal });
  window.addEventListener('keyup', (event) => release(event.key.toLowerCase()), { signal });
  canvas.addEventListener('pointerdown', onBoardDown, { signal });
  canvas.addEventListener('pointermove', onBoardMove, { signal });
  canvas.addEventListener('pointerup', onBoardUp, { signal });
  canvas.addEventListener('pointercancel', onBoardUp, { signal });
  bindHold(q<HTMLButtonElement>('jump'), 'jump');
  bindHold(q<HTMLButtonElement>('duck'), 'duck');
  on('pause', 'click', () => setPaused(!paused));
  on('restart', 'click', () => restart());
  on('retry-seed', 'click', () => restart(true, true));
  on('mode', 'change', () => restart(false, true));
  on('sound', 'click', () => { soundOn = !soundOn; write(SOUND_KEY, soundOn ? 'on' : 'off'); updatePage(); });
  on('share', 'click', async () => {
    const url = new URL(`/games/dino-run/?seed=${seed}&mode=${practice() ? 'practice' : 'ranked'}&v=${COURSE}`, location.origin).href;
    const text = `Dino Run · ${state.score} bp${practice() ? ' (practice)' : ''} · ${url}`;
    try { await navigator.clipboard.writeText(text); message = 'Challenge copied: the same course, for a friend.'; } catch { message = `Challenge link: ${url}`; }
    if (canvas.isConnected) updatePage();
  });
  motionQuery.addEventListener('change', () => { still = motionQuery.matches; if (still) sparks.length = 0; dirty = true; }, { signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) setPaused(true); }, { signal });
  window.addEventListener('blur', () => setPaused(true), { signal });
  document.addEventListener('khc:theme-change', () => { art.refresh(); render(); }, { signal });
  void document.fonts?.ready.then(() => { dirty = true; });

  const earlier = Number(read(OLD_BEST_KEY)) || 0;
  const earlierEl = q('earlier');
  if (earlierEl && earlier) { earlierEl.hidden = false; setLabel(earlierEl, `Your best on the earlier course: ${earlier} bp.`); }

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  updatePage();
  raf = requestAnimationFrame(frame);

  window.__dinoRunInstances = (window.__dinoRunInstances ?? 0) + 1;
  window.__dinoRun = {
    state: () => state,
    status: () => state.status,
    score: () => state.score,
    best: () => best,
    jump: () => press('api', 'jump'),
    releaseJump: () => releaseJump(state),
    duck: () => press('api', 'duck'),
    releaseDuck: () => releaseDuck(state),
    restart: () => restart(),
    pause: () => setPaused(true),
    resume: () => setPaused(false),
    tick: (frames = 1) => {
      start(state);
      for (let i = 0; i < frames && state.status === 'playing'; i++) tickOnce();
      // Stepped by hand there is no stumble to wait for.
      if (state.status === 'over') endedAt = performance.now() - FALL_MS;
      refresh();
    },
    isRunning: () => raf !== 0 && state.status === 'playing' && !paused,
  };

  return {
    destroy() {
      cancelAnimationFrame(raf);
      raf = 0;
      abort.abort();
      observer.disconnect();
      card.destroy();
      void audio?.close().catch(() => {});
      delete canvas.dataset.dinoReady;
      window.__dinoRunInstances = Math.max(0, (window.__dinoRunInstances ?? 1) - 1);
      if (window.__dinoRunInstances === 0) delete window.__dinoRun;
    },
  };
}
