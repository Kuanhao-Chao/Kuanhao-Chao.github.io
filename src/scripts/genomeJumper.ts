/**
 * Genome Jumper controller: input, the fixed-step loop, the page's own text, and what gets remembered.
 * The rules live in `src/lib/genomeJumper.ts` and the drawing in `src/scripts/genomeJumperArt.ts`.
 */
import {
  BASES_PER_CAP,
  VIEW_HEIGHT,
  WORLD_WIDTH,
  chapterAt,
  createGame,
  fire as engineFire,
  follow,
  pause as enginePause,
  setSteering,
  start as engineStart,
  step as engineStep,
  type Cause,
  type GameEvent,
  type GameState,
} from '../lib/genomeJumper';
import { setButtonLabel, setLabel } from '../lib/domLabel';
import { restartsRun } from '../lib/gameInput';
import { createGameCard, type CardView } from './gameCard';
import { createJumperArt, type Lesson, type Note, type Spark } from './genomeJumperArt';
import { BASE_COLORS, type Point } from './paperArt';

interface GenomeJumperTestApi {
  state: () => GameState;
  start: () => void;
  restart: () => void;
  tick: (frames?: number) => void;
  steer: (direction: number) => void;
  fire: () => boolean;
  pause: () => void;
  resume: () => void;
  endRun: () => void;
  share: () => Promise<void>;
}

declare global {
  interface Window {
    __genomeJumper?: GenomeJumperTestApi;
    __genomeJumperInstances?: number;
  }
}

export interface GenomeJumperController {
  destroy: () => void;
}

/** The climb changed in version 3, so its best is a new one. The older ones are kept, and shown. */
const BEST_KEY = 'khc-genome-jumper-best-v3';
const OLDER_BEST_KEYS = ['khc-genome-jumper-best-v2', 'khc-genome-jumper-best'];
const SOUND_KEY = 'khc-genome-jumper-sound';
const MET_KEY = 'khc-genome-jumper-met';
const COURSE = '3';
const FIXED_STEP = 1 / 120;
/** The moment between losing and the result, so the tumble can be seen. */
const FALL_MS = 750;
const TAIL = 8;
const TAIL_GAP = 13;

const read = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* Nothing is remembered without storage. */ } };

const isInteractive = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && !!target.closest('a[href], button, input, select, textarea, [contenteditable="true"]');

const LESSONS: readonly Lesson[] = ['false-start', 'slider', 'bead', 'bubble', 'spring', 'boost', 'lesion', 'crosser', 'torpedo'];
const TIPS: Record<Cause, string> = {
  lesion: 'Fire at a lesion from below, or land on top of it.',
  crosser: 'It keeps to its line. Wait a bounce, then go through behind it.',
  torpedo: 'A torpedo comes straight up. Leave its column and it misses.',
  fall: 'The left and right edges are joined: going out one side is often the short way.',
};
const MADE_OF: Record<Cause, string> = { lesion: 'a lesion', crosser: 'a crossing fork', torpedo: 'a torpedo', fall: 'a fall' };

export function initGenomeJumper(root: ParentNode = document): GenomeJumperController | null {
  const canvas = root.querySelector<HTMLCanvasElement>('[data-jumper-canvas]')!;
  if (!canvas || canvas.dataset.jumperReady === 'true') return null;
  const ctx = canvas.getContext('2d')!;
  if (!ctx) return null;
  canvas.dataset.jumperReady = 'true';

  const q = <T extends HTMLElement>(name: string) => root.querySelector<T>(`[data-jumper-${name}]`);
  const statusEl = q('status');
  const pauseBtn = q<HTMLButtonElement>('pause');
  const soundBtn = q<HTMLButtonElement>('sound');
  const fireBtn = q<HTMLButtonElement>('fire');
  const shareBtn = q<HTMLButtonElement>('share');
  const ribbon = q('sequence');

  const abort = new AbortController();
  const { signal } = abort;
  const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
  let still = motionQuery.matches;

  const params = new URLSearchParams(location.search);
  const seedParam = params.get('seed');
  const freshSeed = () => (seedParam != null ? Number(seedParam) >>> 0 : (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0);
  let state = createGame(freshSeed());
  let best = Math.max(0, Number(read(BEST_KEY)) || 0);
  let bestBefore = best;

  const met = new Set((read(MET_KEY) ?? '').split(',').filter(Boolean));
  let teach = new Set(LESSONS.filter((lesson) => !met.has(lesson)));

  const art = createJumperArt(ctx);
  const sparks: Spark[] = [];
  const notes: Note[] = [];
  let tail: Point[] = [];

  let raf = 0;
  let last = 0;
  let acc = 0;
  let clock = 0;
  let unit = 1;
  let facing = 1;
  let sinceBounce = 9;
  let sinceSave = 9;
  let sinceChapter = 0;
  let endedAt = 0;
  let improved = false;
  let dirty = true;
  let message = seedParam != null && params.get('v') !== COURSE ? 'This climb was shared from the earlier game. Same number, new climb.' : '';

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
    unit = WORLD_WIDTH / w;
    ctx.setTransform(canvas.width / WORLD_WIDTH, 0, 0, canvas.height / VIEW_HEIGHT, 0, 0);
    render();
  }

  function render() {
    dirty = false;
    art.draw({
      state, still, clock, unit, sinceBounce, sinceSave, sinceChapter, facing, tail, teach, sparks, notes,
      sinceEnd: state.status === 'over' ? (performance.now() - endedAt) / 1000 : 0,
    });
  }

  function burst(x: number, y: number, count: number, colors: readonly string[], push: number) {
    if (still) return;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.5;
      const speed = push * (0.5 + Math.random());
      const max = 0.3 + Math.random() * 0.3;
      sparks.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed + push * 0.3, color: colors[i % colors.length], size: 2 + Math.random() * 2.5, life: max, max });
    }
  }
  function note(text: string) {
    notes.length = 0;
    notes.push({ text, life: 1.8, max: 1.8 });
  }
  function learn(lesson: Lesson) {
    if (!teach.delete(lesson)) return;
    met.add(lesson);
    write(MET_KEY, [...met].join(','));
  }

  // ------------------------------------------------------------------- loop

  const HAZARD_COLORS = { lesion: ['#d8583f', '#f2b8a8'], crosser: ['#a83a76', '#dba3c4'], torpedo: ['#e29c2e', '#fff'] };
  function react(event: GameEvent) {
    const { player } = state;
    if (event.type === 'bounce') {
      sinceBounce = 0;
      burst(event.x, event.y, event.spring ? 8 : 4, ['rgba(140,130,110,.55)'], event.spring ? 90 : 46);
      if (event.spring) { tone(330, 880, 0.22, 'triangle'); learn('spring'); } else tone(event.rung === 'bead' ? 250 : 300, 430, 0.07, 'sine', 0.035);
      if (event.rung !== 'solid') learn(event.rung);
    } else if (event.type === 'base') {
      burst(event.x, event.y, 6, [BASE_COLORS[event.base]], 70);
      tone({ A: 660, C: 740, G: 830, U: 590 }[event.base], 990, 0.07);
      tail.unshift([player.x, player.y + 9]);
      if (tail.length > TAIL) tail.pop();
      showSequence();
    } else if (event.type === 'boost') { note('P-TEFb: up you go'); tone(220, 1100, 0.6, 'triangle'); learn('boost'); }
    else if (event.type === 'clear') { burst(event.x, event.y, 12, HAZARD_COLORS[event.hazard], 140); tone(520, 160, 0.16, 'triangle'); learn(event.hazard); }
    else if (event.type === 'warn') tone(880, 880, 0.09, 'square', 0.025);
    else if (event.type === 'cap') { note('Cap on: it mends one mistake'); tone(520, 1040, 0.22, 'triangle'); }
    else if (event.type === 'save') { sinceSave = 0; note('The cap saved you'); burst(player.x, player.y + 21, 16, ['#e29c2e', '#fff'], 170); tone(300, 620, 0.2, 'triangle'); }
    else if (event.type === 'goal') { note(`Goal met: ${event.goal.label.toLowerCase()}`); tone(700, 1400, 0.25, 'triangle'); }
    else if (event.type === 'chapter') { sinceChapter = 0; notes.length = 0; tone(392, 784, 0.35, 'triangle'); }
    else if (event.type === 'over') finish();
  }

  function finish() {
    endedAt = performance.now();
    improved = state.score > best;
    if (improved) { best = state.score; write(BEST_KEY, String(best)); }
    if (state.endedBy && state.endedBy !== 'fall') {
      learn(state.endedBy);
      burst(state.player.x, state.player.y + 21, 14, HAZARD_COLORS[state.endedBy], 150);
    }
    held.clear();
    pointer = null;
    tone(260, 90, 0.35, 'triangle');
  }

  function tickOnce() {
    const from = state.player.x;
    const dodged = state.dodged;
    engineStep(state, FIXED_STEP);
    for (const event of state.events) react(event);
    if (state.dodged > dodged) learn('torpedo');
    const { player } = state;
    if (Math.abs(player.vx) > 30) facing = Math.sign(player.vx);
    const jumped = player.x - from;
    if (Math.abs(jumped) > WORLD_WIDTH / 2) tail = tail.map(([x, y]) => [x + Math.sign(jumped) * WORLD_WIDTH, y] as Point);
    let ahead: Point = [player.x - facing * 9, player.y + 9];
    tail = tail.map(([x, y]) => {
      let ny = y - 120 * FIXED_STEP;
      let nx = x;
      const dx = nx - ahead[0]; const dy = ny - ahead[1];
      const far = Math.hypot(dx, dy);
      if (far > TAIL_GAP) { nx = ahead[0] + (dx / far) * TAIL_GAP; ny = ahead[1] + (dy / far) * TAIL_GAP; }
      ahead = [nx, ny];
      return ahead;
    });
    for (const timer of [() => (sinceBounce += FIXED_STEP), () => (sinceSave += FIXED_STEP), () => (sinceChapter += FIXED_STEP)]) timer();
    moveEffects(FIXED_STEP);
  }

  function moveEffects(dt: number) {
    for (const spark of sparks) { spark.x += spark.vx * dt; spark.y += spark.vy * dt; spark.vy -= 300 * dt; spark.life -= dt; }
    for (const item of notes) item.life -= dt;
    for (const list of [sparks, notes]) for (let i = list.length - 1; i >= 0; i--) if (list[i].life <= 0) list.splice(i, 1);
  }

  /** The tumble plays out before the result covers it. */
  const showsResult = () => state.status === 'over' && performance.now() - endedAt >= (still ? 0 : FALL_MS);

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const passed = last ? Math.min(0.1, Math.max(0, (now - last) / 1000)) : 0;
    last = now;
    const ending = state.status === 'over' && now - endedAt < 1300;
    if (state.status === 'playing') {
      clock += passed;
      acc = Math.min(0.1, acc + passed);
      while (acc >= FIXED_STEP && state.status === 'playing') { acc -= FIXED_STEP; tickOnce(); }
    } else if (ending) moveEffects(passed);
    else if (state.status === 'ready' && !still) clock += passed;
    // A picture that is not changing is not drawn again.
    if (state.status === 'playing' || dirty || ending || (state.status === 'ready' && !still)) render();
    updatePage();
  }

  // ------------------------------------------------------------------- page

  const number = (value: number) => value.toLocaleString('en-US');
  function cardView(): CardView | null {
    const { chapter, index } = chapterAt(state.height);
    if (state.status === 'ready') return { state: 'ready', title: 'Ready to climb?', detail: 'Four chapters, something new in each.', primary: 'Start', goals: state.goals };
    // The pause keeps to the top, so the climber can still be seen: only the goal that matters now.
    if (state.status === 'paused') return { state: 'paused', title: 'Paused', detail: chapter.name, primary: 'Resume', goals: [state.goals[index]] };
    if (state.status !== 'over' || !showsResult()) return null;
    return {
      state: 'over',
      title: improved && bestBefore ? 'New best!' : 'Climb over',
      detail: `Ended by ${MADE_OF[state.endedBy ?? 'fall']} in ${chapter.name}.`,
      primary: 'Play again',
      facts: [['Height', `${number(state.height)} m`], ['Score', number(state.score)], ['Best', number(best)]],
      goals: state.goals,
      tip: TIPS[state.endedBy ?? 'fall'],
    };
  }

  function showSequence() {
    if (!ribbon) return;
    if (!state.sequence.length) { ribbon.replaceChildren('Nothing yet.'); return; }
    ribbon.replaceChildren(...state.sequence.map((base) => {
      const item = document.createElement('span');
      item.className = 'jumper-base';
      item.style.background = BASE_COLORS[base];
      item.textContent = base;
      return item;
    }));
  }

  const card = createGameCard(root, onPrimary);
  let announced = '';
  function statusText(): string {
    if (message) return message;
    if (state.status === 'ready') return 'Ready when you are.';
    if (state.status === 'over') return `Climb over · ${number(state.height)} m · ${number(state.score)} points`;
    if (state.status === 'paused') return 'Paused';
    const { chapter, lap } = chapterAt(state.height);
    return lap ? `${chapter.name} · lap ${lap + 1}` : chapter.name;
  }
  function updatePage() {
    const { index } = chapterAt(state.height);
    const goal = state.goals[index];
    const playing = state.status === 'playing';
    setLabel(q('height'), `${number(state.height)} m`);
    setLabel(q('score'), number(state.score));
    setLabel(q('goal'), `${goal.label}: ${goal.met ? 'done' : `${goal.done} / ${goal.target}`}`);
    setLabel(q('cap'), state.capReady ? 'Cap on: mends one mistake' : `Cap: ${state.charge} / ${BASES_PER_CAP} bases`);
    const hud = q('hud');
    if (hud) hud.hidden = !playing;
    card.show(cardView());
    const text = statusText();
    if (statusEl && text !== announced) { announced = text; statusEl.textContent = text; }
    if (soundBtn) { setButtonLabel(soundBtn, soundOn ? 'Sound on' : 'Sound off'); soundBtn.setAttribute('aria-pressed', String(soundOn)); }
    if (pauseBtn) {
      pauseBtn.disabled = !playing && state.status !== 'paused';
      pauseBtn.dataset.active = String(state.status === 'paused');
      setButtonLabel(pauseBtn, state.status === 'paused' ? 'Resume' : 'Pause');
    }
    if (fireBtn) fireBtn.disabled = !playing;
    if (shareBtn) shareBtn.hidden = shareBtn.disabled = state.status !== 'over';
  }
  const refresh = () => { render(); updatePage(); };

  // ------------------------------------------------------------------ input

  function begin() {
    if (state.status === 'over' || state.status === 'playing') return;
    message = '';
    acc = 0;
    engineStart(state);
    canvas.focus({ preventScroll: true });
    refresh();
  }
  function restart(sameSeed = false) {
    state = createGame(sameSeed ? state.seed : freshSeed());
    message = '';
    sparks.length = notes.length = 0;
    tail = [];
    teach = new Set(LESSONS.filter((lesson) => !met.has(lesson)));
    bestBefore = best;
    improved = false;
    sinceBounce = sinceSave = 9;
    sinceChapter = 0;
    facing = 1;
    held.clear();
    pointer = null;
    showSequence();
    begin();
  }
  function setPaused(next: boolean) {
    if (!next) { begin(); return; }
    if (state.status !== 'playing') return;
    enginePause(state);
    letGo();
    refresh();
  }
  function onPrimary() {
    if (state.status === 'over') restart(); else begin();
  }
  function shoot(): boolean {
    if (!engineFire(state)) return false;
    tone(900, 420, 0.09, 'triangle', 0.04);
    dirty = true;
    return true;
  }

  const held = new Set<number | string>();
  let pointer: number | null = null;
  function letGo() {
    held.clear();
    pointer = null;
    setSteering(state, 0);
    follow(state, null);
  }
  const SIDES: Record<string, number> = { arrowleft: -1, a: -1, arrowright: 1, d: 1 };
  const steerByKeys = () => setSteering(state, [...held].reduce<number>((sum, key) => sum + (SIDES[key] ?? 0), 0));

  function onKeyDown(event: KeyboardEvent) {
    if (isInteractive(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (state.status === 'over') {
      if (key !== 'enter' && key !== ' ') return;
      event.preventDefault();
      if (restartsRun(event, card.age(event.timeStamp))) restart();
      return;
    }
    if (!(key in SIDES) && !['enter', ' ', 'f', 'p', 'escape'].includes(key)) return;
    if (key === 'escape' && state.status === 'ready') return;
    event.preventDefault();
    if (key in SIDES) {
      if (state.status === 'ready') begin();
      if (state.status === 'playing') { held.add(key); steerByKeys(); }
      return;
    }
    if (event.repeat && key !== ' ' && key !== 'f') return;
    if (key === 'p' || key === 'escape') { if (state.status === 'playing') setPaused(true); else begin(); }
    else if (state.status !== 'playing') { if (!event.repeat) begin(); }
    else if (key !== 'enter') shoot();
  }

  /** The first finger leads the climber; another one, anywhere, fires. */
  const boardX = (event: PointerEvent) => { const box = canvas.getBoundingClientRect(); return ((event.clientX - box.left) / box.width) * WORLD_WIDTH; };
  function onPointerDown(event: PointerEvent) {
    if (event.button !== 0 || state.status === 'over') return;
    if (state.status !== 'playing') begin();
    if (pointer !== null) { shoot(); return; }
    pointer = event.pointerId;
    try { canvas.setPointerCapture(event.pointerId); } catch { /* A pointer that is already gone. */ }
    follow(state, boardX(event));
  }
  function onPointerMove(event: PointerEvent) {
    if (event.pointerId === pointer) follow(state, boardX(event));
  }
  function onPointerEnd(event: PointerEvent) {
    if (event.pointerId !== pointer) return;
    pointer = null;
    follow(state, null);
  }

  async function shareResult() {
    if (state.status !== 'over') return;
    const url = new URL(`/games/genome-jumper/?seed=${state.seed}&v=${COURSE}`, location.origin).href;
    const text = `I climbed ${number(state.height)} m and scored ${number(state.score)} points in Genome Jumper.`;
    try {
      if (navigator.share) { await navigator.share({ title: 'Genome Jumper', text, url }); message = 'Result shared: the same climb, for a friend.'; }
      else { await navigator.clipboard.writeText(`${text} ${url}`); message = 'Result copied: the same climb, for a friend.'; }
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
  window.addEventListener('keyup', (event) => { if (held.delete(event.key.toLowerCase())) steerByKeys(); }, { signal });
  canvas.addEventListener('pointerdown', onPointerDown, { signal });
  canvas.addEventListener('pointermove', onPointerMove, { signal });
  canvas.addEventListener('pointerup', onPointerEnd, { signal });
  canvas.addEventListener('pointercancel', onPointerEnd, { signal });
  on('pause', 'click', () => setPaused(state.status === 'playing'));
  on('restart', 'click', () => restart());
  on('retry-seed', 'click', () => restart(true));
  // On the press, so that a thumb does not have to lift before it counts.
  on('fire', 'pointerdown', (event) => { if (event.button === 0) { event.preventDefault(); shoot(); } });
  on('fire', 'click', (event) => { if (!event.detail) shoot(); });
  on('sound', 'click', () => { soundOn = !soundOn; write(SOUND_KEY, soundOn ? 'on' : 'off'); updatePage(); });
  on('share', 'click', () => void shareResult());
  motionQuery.addEventListener('change', () => { still = motionQuery.matches; if (still) sparks.length = 0; dirty = true; }, { signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) setPaused(true); }, { signal });
  window.addEventListener('blur', () => setPaused(true), { signal });
  document.addEventListener('khc:theme-change', () => { art.refresh(); render(); }, { signal });
  void document.fonts?.ready.then(() => { dirty = true; });

  const earlier = Math.max(...OLDER_BEST_KEYS.map((key) => Number(read(key)) || 0));
  const earlierEl = q('earlier');
  if (earlierEl && earlier) { earlierEl.hidden = false; setLabel(earlierEl, `Your best in the earlier game: ${number(earlier)}.`); }

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  showSequence();
  updatePage();
  raf = requestAnimationFrame(frame);

  window.__genomeJumperInstances = (window.__genomeJumperInstances ?? 0) + 1;
  window.__genomeJumper = {
    state: () => state,
    start: begin,
    restart: () => restart(),
    tick: (frames = 1) => {
      for (let i = 0; i < frames && state.status === 'playing'; i++) tickOnce();
      // Stepped by hand there is no tumble to wait for.
      if (state.status === 'over') endedAt = performance.now() - FALL_MS;
      refresh();
    },
    steer: (direction) => setSteering(state, direction),
    fire: shoot,
    pause: () => setPaused(true),
    resume: begin,
    endRun: () => {
      Object.assign(state, { status: 'playing', capReady: false, boostUntil: 0, graceUntil: 0 });
      Object.assign(state.player, { y: state.cameraY - 100, vy: -900 });
      tickOnce();
      endedAt = performance.now() - FALL_MS;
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
      delete canvas.dataset.jumperReady;
      window.__genomeJumperInstances = Math.max(0, (window.__genomeJumperInstances ?? 1) - 1);
      if (window.__genomeJumperInstances === 0) delete window.__genomeJumper;
    },
  };
}
