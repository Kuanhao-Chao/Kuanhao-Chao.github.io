/**
 * Tetris controller: keys, touch, the clock, the page's own text, and what gets remembered.
 * The rules live in `src/lib/tetris.ts` and the drawing in `tetrisArt.ts`.
 */
import {
  COLS, MARATHON_LINES, PUZZLES, SPRINT_LINES, ULTRA_MS,
  advance, createGame, createPuzzle, goalsOf, keepGoing, pause, press, release, resume, start, takeBack,
  type Action, type ClearEvent, type GameState, type Mode, type Puzzle,
} from '../lib/tetris';
import { setButtonLabel, setLabel } from '../lib/domLabel';
import { restartsRun } from '../lib/gameInput';
import { createGameCard, showGoals, type CardGoal, type CardView, type Fact } from './gameCard';
import { CLEAR_SECONDS, LANDED_SECONDS, createTetrisArt, type Cleared, type Landed } from './tetrisArt';

/** The state as the page and its checks see it: an ended run is over, won or not. */
type PublicState = Omit<GameState, 'status'> & { status: 'ready' | 'playing' | 'paused' | 'over'; won: boolean };

interface TetrisTestApi {
  state: () => PublicState;
  start: () => void;
  restart: () => void;
  /** 'marathon', 'sprint', 'ultra', or 'puzzle-1' to 'puzzle-12'. */
  load: (way: string) => void;
  /** Lets this many milliseconds of play go by. */
  tick: (ms?: number) => void;
  press: (action: Action) => void;
  release: (action: Action) => void;
  pause: () => void;
  resume: () => void;
  endRun: () => void;
  share: () => Promise<void>;
}

declare global {
  interface Window {
    __tetris?: TetrisTestApi;
    __tetrisInstances?: number;
  }
}

export interface TetrisController {
  destroy: () => void;
}

/** The scoring changed in version 2, so there are new bests. The older one is kept, and shown. */
const BEST_KEY = 'khc-tetris-best-v2';
const OLDER_BEST_KEY = 'khc-tetris-best';
const PROGRESS_KEY = 'khc-tetris-progress';
const SOUND_KEY = 'khc-tetris-sound';
/** A moment between the last piece and the result. */
const END_MS = 550;
const CALL_MS = 1700;

const read = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* Nothing is remembered without storage. */ } };
const readObject = (key: string): Record<string, unknown> => {
  try { const saved: unknown = JSON.parse(read(key) ?? '{}'); return saved && typeof saved === 'object' ? (saved as Record<string, unknown>) : {}; } catch { return {}; }
};

const isInteractive = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && !!target.closest('a[href], button, input, select, textarea, [contenteditable="true"]');

type Run = Exclude<Mode, 'puzzle'>;
const RUNS: readonly Run[] = ['marathon', 'sprint', 'ultra'];
const WAYS: Record<Run, { name: string; idea: string }> = {
  marathon: { name: 'Marathon', idea: `Clear ${MARATHON_LINES} lines. The pieces fall faster after every ten.` },
  sprint: { name: '40 lines', idea: `Clear ${SPRINT_LINES} lines as fast as you can. The speed never changes.` },
  ultra: { name: 'Two minutes', idea: 'Score as much as you can before the time is up.' },
};
const TIPS: readonly string[] = [
  'Keep one column open for the long piece. Four lines at once pay 800, and one line pays 100.',
  'The pale shape shows where the piece will land.',
  'Hold a piece that fits nowhere, and swap it back when it does.',
  'Look at the next pieces before you place this one.',
  'A flat stack takes every piece. Fill the deep gaps first.',
];
const KEYS: Record<string, Action> = {
  arrowleft: 'left', a: 'left', arrowright: 'right', d: 'right', arrowdown: 'soft', s: 'soft',
  arrowup: 'cw', x: 'cw', w: 'cw', z: 'ccw', control: 'ccw', ' ': 'hard', shift: 'hold', c: 'hold',
};

const number = (value: number) => value.toLocaleString('en-US');
const clockOf = (ms: number, tenths = false) => {
  const all = tenths ? Math.floor(ms / 100) / 10 : Math.ceil(ms / 1000);
  const rest = all % 60;
  return `${Math.floor(all / 60)}:${tenths ? rest.toFixed(1).padStart(4, '0') : String(rest).padStart(2, '0')}`;
};
function aimOf({ aim, pieces }: Puzzle): string {
  if (aim.kind === 'empty') return `Empty the board with ${pieces.length} pieces`;
  if (aim.kind === 'lines') return `Clear ${aim.lines} lines`;
  if (aim.kind === 'combo') return `Clear a line with ${aim.clears} pieces in a row`;
  return aim.name === 'Tetris' ? 'Clear four lines at once' : `Clear ${aim.name.endsWith('triple') ? 'three' : 'two'} lines by turning a T into place`;
}

export function initTetris(root: ParentNode = document): TetrisController | null {
  const canvas = root.querySelector<HTMLCanvasElement>('[data-tetris-canvas]')!;
  if (!canvas || canvas.dataset.tetrisReady === 'true') return null;
  const ctx = canvas.getContext('2d')!;
  if (!ctx) return null;
  canvas.dataset.tetrisReady = 'true';

  const q = <T extends HTMLElement>(name: string) => root.querySelector<T>(`[data-tetris-${name}]`);
  const statusEl = q('status');
  const callEl = q('call');
  const holdCanvas = q<HTMLCanvasElement>('hold');
  const nextCanvas = q<HTMLCanvasElement>('next');
  const pauseBtn = q<HTMLButtonElement>('pause');
  const soundBtn = q<HTMLButtonElement>('sound');
  const undoBtn = q<HTMLButtonElement>('undo');
  const shareBtn = q<HTMLButtonElement>('share');
  const againBtn = q<HTMLButtonElement>('again');
  const pick = q<HTMLSelectElement>('pick');
  const ways = q('ways');
  const stats = [...root.querySelectorAll<HTMLElement>('[data-tetris-stat]')];
  const wayBtns = [...root.querySelectorAll<HTMLButtonElement>('[data-tetris-way]')];
  const moveBtns = [...root.querySelectorAll<HTMLButtonElement>('[data-tetris-btn]')];

  const abort = new AbortController();
  const { signal } = abort;
  const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
  let still = motionQuery.matches;

  // -------------------------------------------------------------- remembered

  const whole = (value: unknown, most = Infinity) => Math.min(most, Math.max(0, Math.floor(Number(value)) || 0));
  const bests = (() => { const saved = readObject(BEST_KEY); return { marathon: whole(saved.marathon), sprint: whole(saved.sprint), ultra: whole(saved.ultra) }; })();
  /** For each run: which set of goals it is on, and which of the three are met. And a bit per puzzle solved. */
  const progress = (() => {
    const saved = readObject(PROGRESS_KEY);
    const of = (run: Run) => { const pair = Array.isArray(saved[run]) ? (saved[run] as unknown[]) : []; return { tier: whole(pair[0], 2), met: whole(pair[1]) & 7 }; };
    return { marathon: of('marathon'), sprint: of('sprint'), ultra: of('ultra'), puzzles: whole(saved.puzzles) & (2 ** PUZZLES.length - 1) };
  })();
  const saveProgress = () => write(PROGRESS_KEY, JSON.stringify({ ...Object.fromEntries(RUNS.map((run) => [run, [progress[run].tier, progress[run].met]])), puzzles: progress.puzzles }));
  const solved = (index: number) => !!(progress.puzzles & (1 << index));
  const solvedCount = () => PUZZLES.filter((_, i) => solved(i)).length;

  const params = new URLSearchParams(location.search);
  const askedSeed = params.get('seed');
  const newSeed = () => (askedSeed === null ? (Math.random() * 2 ** 32) >>> 0 : Number(askedSeed) >>> 0);

  /** 'marathon', 'sprint', 'ultra', or 'puzzle-1' and so on: also what the menu and links use. */
  let way = 'marathon';
  let seed = 0;
  let game: GameState;
  let bestBefore = 0;
  let improved = false;
  /** All three goals were met in this run, so the next ones are harder. */
  let promoted = false;
  let message = '';

  const isRun = (mode: Mode): mode is Run => mode !== 'puzzle';
  const over = () => game.status === 'won' || game.status === 'over';
  const live = () => game.status === 'playing';

  function setUp(next: string) {
    const index = Number(/^puzzle-(\d+)$/.exec(next)?.[1]) - 1;
    seed = newSeed();
    if (PUZZLES[index]) { way = next; game = createPuzzle(index); }
    else {
      const run = RUNS.find((one) => one === next) ?? 'marathon';
      way = run;
      game = createGame(run, seed, progress[run].tier);
      bestBefore = bests[run];
    }
    improved = promoted = false;
    message = '';
    cleared = landed = null;
    gray = 0;
    call('');
  }

  // ---------------------------------------------------------------- picture

  const art = createTetrisArt(ctx);
  let cleared: Cleared | null = null;
  let landed: Landed | null = null;
  let gray = 0;
  let raf = 0;
  let last = 0;
  let endedAt = 0;
  let dirty = true;
  let size = { w: 1, h: 1 };

  function resize() {
    const bounds = canvas.getBoundingClientRect();
    size = { w: Math.max(1, bounds.width), h: Math.max(1, bounds.height) };
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    render();
    beside = '';
  }
  function render() {
    dirty = false;
    art.draw({ game, width: size.w, height: size.h, still, cleared, landed, gray });
  }
  /** The two small canvases change once a piece, not once a frame. */
  let beside = '';
  function drawBeside() {
    const now = `${game.hold}/${game.canHold}/${game.queue.slice(0, 5)}`;
    if (now === beside) return;
    beside = now;
    if (holdCanvas) art.pieces(holdCanvas, game.hold === null ? [] : [game.hold], 1, !game.canHold);
    if (nextCanvas) art.pieces(nextCanvas, game.queue, 5);
  }

  /** What just happened, in words beside the board. */
  let callTimer = 0;
  function call(text: string) {
    if (!callEl) return;
    clearTimeout(callTimer);
    callEl.dataset.on = String(!!text);
    if (!text) return;
    setLabel(callEl, text);
    callTimer = window.setTimeout(() => { callEl.dataset.on = 'false'; }, CALL_MS);
  }

  // ------------------------------------------------------------------ sound

  let soundOn = read(SOUND_KEY) === 'true';
  let audio: AudioContext | null = null;
  function tone(from: number, to: number, seconds: number, volume = 0.05, wait = 0) {
    if (!soundOn) return;
    audio ??= new AudioContext();
    void audio.resume().catch(() => {});
    const now = audio.currentTime + wait;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = 'triangle';
    oscillator.frequency.setValueAtTime(from, now);
    oscillator.frequency.exponentialRampToValueAtTime(to, now + seconds);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + seconds + 0.02);
    oscillator.connect(gain);
    gain.connect(audio.destination);
    oscillator.start(now);
    oscillator.stop(now + seconds + 0.03);
  }

  // ------------------------------------------------------------------- loop

  function nameOf({ name, combo, backToBack, perfect, points }: ClearEvent): string {
    const lines = [backToBack ? 'Back-to-back' : '', name === 'Single' ? '' : name, combo > 0 ? `${combo + 1} in a row` : '', perfect ? 'Empty board' : ''].filter(Boolean);
    return [...lines, ...(game.mode === 'marathon' || game.mode === 'ultra' ? [`+${number(points)}`] : [])].join('\n');
  }
  /** Turns what the rules report into pictures, sounds and words. */
  function react() {
    for (const event of game.events.splice(0)) {
      if (event.type === 'lock') {
        landed = { piece: event.piece, fell: event.fell, age: 0 };
        cleared = null;
        tone(event.fell ? 150 : 190, 90, 0.07, 0.05);
      } else if (event.type === 'clear') {
        if (event.rows.length) cleared = { rows: event.rows, cut: event.cut, age: 0 };
        call(nameOf(event));
        const steps = Math.max(1, event.rows.length) + (event.name.includes('T-spin') ? 1 : 0);
        for (let i = 0; i < steps; i++) tone(392 * 1.25 ** i, 440 * 1.25 ** i, 0.12, 0.05, i * 0.07);
        // The rest is read from the board: every line announced would be a stream of talk.
        if (event.name === 'Tetris' || event.name.includes('T-spin') || event.perfect) message = nameOf(event).replaceAll('\n', ', ');
      } else {
        message = `Level ${event.level}. The pieces fall faster.`;
        tone(523, 1046, 0.25, 0.05, 0.2);
      }
      dirty = true;
    }
    if (over() && !endedAt) finish();
  }
  function finish() {
    endedAt = performance.now();
    const won = game.status === 'won';
    if (game.puzzle !== null) {
      if (won) progress.puzzles |= 1 << game.puzzle;
    } else if (isRun(game.mode)) {
      const goals = progress[game.mode];
      if (goals.tier === game.tier) {
        goalsOf(game).forEach((goal, i) => { if (goal.met) goals.met |= 1 << i; });
        if (goals.met === 7 && goals.tier < 2) { goals.tier += 1; goals.met = 0; promoted = true; }
      }
    }
    saveProgress();
    labelMenu();
    recordBest();
    if (won) [523, 659, 784].forEach((note, i) => tone(note, note * 1.01, 0.22, 0.05, i * 0.12));
    else if (game.puzzle === null) tone(240, 80, 0.5, 0.05);
  }
  /** A score counts as it is made; a time only once the last line is gone. */
  function recordBest() {
    if (!isRun(game.mode)) return;
    const { mode } = game;
    const result = mode === 'sprint' ? (game.status === 'won' ? game.time : 0) : game.score;
    if (!result || (mode === 'sprint' && bests.sprint ? result >= bests.sprint : result <= bests[mode])) return;
    bests[mode] = result;
    improved = true;
    write(BEST_KEY, JSON.stringify(bests));
  }
  const showsResult = () => over() && performance.now() - endedAt >= END_MS;

  /** True while something on the board is still changing. */
  function moveEffects(seconds: number): boolean {
    const busy = !!cleared || !!landed || (game.status === 'over' && gray < 1);
    if (cleared && (cleared.age += seconds) > CLEAR_SECONDS) cleared = null;
    if (landed && (landed.age += seconds) > LANDED_SECONDS) landed = null;
    if (game.status === 'over') gray = still ? 1 : Math.min(1, gray + seconds / 0.4);
    return busy;
  }
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    // A page that was asleep does not play the time it missed.
    const passed = last ? Math.min(100, Math.max(0, now - last)) : 0;
    last = now;
    const pieces = game.pieces;
    if (live()) advance(game, passed);
    react();
    if (pieces !== game.pieces) recordBest();
    const effects = game.status !== 'paused' && moveEffects(passed / 1000);
    if ((live() && game.puzzle === null) || effects || dirty) render();
    updatePage();
  }

  // ------------------------------------------------------------------- page

  const puzzleTitle = (index: number) => `${index + 1}. ${PUZZLES[index].name}`;
  const titleOf = () => (game.puzzle === null ? WAYS[game.mode as Run].name : puzzleTitle(game.puzzle));
  function goalRows(): CardGoal[] {
    if (!isRun(game.mode)) return [];
    const saved = progress[game.mode];
    return goalsOf(game).map((goal, i) => ({ label: goal.text, note: '', met: goal.met || promoted || (saved.tier === game.tier && !!(saved.met & (1 << i))) }));
  }
  const bestText = (run: Run) => (!bests[run] ? '–' : run === 'sprint' ? clockOf(bests.sprint, true) : number(bests[run]));

  /** The last one is dropped on a phone, where there is no room for it. */
  function statRows(): (Fact | null)[] {
    if (game.puzzle !== null) return [['Puzzle', `${game.puzzle + 1}/${PUZZLES.length}`], ['Pieces', String(piecesLeft())], null, ['Solved', String(solvedCount())]];
    const best: Fact = ['Best', bestText(game.mode as Run)];
    if (game.mode === 'sprint') return [['Time', clockOf(game.time, true)], ['Lines', `${Math.min(game.lines, SPRINT_LINES)}/${SPRINT_LINES}`], ['Pieces', String(game.pieces)], best];
    if (game.mode === 'ultra') return [['Time left', clockOf(Math.max(0, ULTRA_MS - game.time))], ['Score', number(game.score)], ['Lines', String(game.lines)], best];
    return [['Score', number(game.score)], ['Lines', String(game.lines)], ['Level', String(game.level)], best];
  }
  const piecesLeft = () => (over() ? 0 : 1) + game.queue.length + (game.hold === null ? 0 : 1);

  function cardView(): CardView | null {
    if (game.status === 'ready') {
      if (game.puzzle !== null) return { state: 'ready', title: titleOf(), detail: PUZZLES[game.puzzle].idea, primary: 'Start', goals: [{ label: aimOf(PUZZLES[game.puzzle]), note: '', met: false }] };
      return { state: 'ready', title: titleOf(), detail: WAYS[game.mode as Run].idea, primary: 'Start', goals: goalRows() };
    }
    if (game.status === 'paused') return { state: 'paused', title: 'Paused', detail: `${titleOf()}. ${game.puzzle === null ? WAYS[game.mode as Run].idea : PUZZLES[game.puzzle].idea}`, primary: 'Resume' };
    if (!showsResult()) return null;
    return game.puzzle === null ? runResult(game.mode as Run) : puzzleResult(game.puzzle);
  }
  function puzzleResult(index: number): CardView {
    const won = game.status === 'won';
    const all = solvedCount() === PUZZLES.length;
    return {
      state: 'over',
      title: won ? 'Solved' : 'Not quite',
      detail: won ? (all ? `All ${PUZZLES.length} puzzles are solved.` : `${solvedCount()} of ${PUZZLES.length} puzzles solved.`) : `${aimOf(PUZZLES[index])}.`,
      primary: won ? (index < PUZZLES.length - 1 ? 'Next puzzle' : 'First puzzle') : 'Try again',
      tip: won ? undefined : PUZZLES[index].idea,
    };
  }
  function runResult(mode: Run): CardView {
    const won = game.status === 'won';
    const newBest = improved && bestBefore > 0;
    const main: Fact = mode === 'sprint' ? ['Time', clockOf(game.time, true)] : ['Score', number(game.score)];
    const second: Fact = mode === 'marathon' ? ['Level', String(game.level)] : mode === 'sprint' ? ['Pieces', String(game.pieces)] : ['Lines', String(game.lines)];
    const ended = mode === 'marathon' ? `All ${MARATHON_LINES} lines. You can stop here or go on.` : mode === 'sprint' ? `${SPRINT_LINES} lines cleared.` : 'Time is up.';
    return {
      state: 'over',
      title: newBest ? 'New best!' : won ? (mode === 'ultra' ? 'Time' : 'You made it') : 'Stacked to the top',
      detail: won ? ended : `You cleared ${game.lines} ${game.lines === 1 ? 'line' : 'lines'}${mode === 'sprint' ? ` of ${SPRINT_LINES}` : ''}.`,
      primary: won && mode === 'marathon' ? 'Keep going' : 'Play again',
      facts: [main, second, ['Best', bestText(mode)]],
      goals: goalRows(),
      tip: promoted ? 'Next time there are three harder goals.' : won ? undefined : TIPS[game.pieces % TIPS.length],
    };
  }

  const card = createGameCard(root, onPrimary);
  let announced = '';
  function statusText(): string {
    if (message) return message;
    if (game.status === 'ready') return 'Ready when you are.';
    if (game.status === 'paused') return 'Paused';
    if (over()) return game.puzzle !== null ? (game.status === 'won' ? 'Solved' : 'No pieces left') : `Run over · ${game.mode === 'sprint' && game.status === 'won' ? clockOf(game.time, true) : `${number(game.score)} points`}`;
    return game.puzzle === null ? WAYS[game.mode as Run].idea : `${aimOf(PUZZLES[game.puzzle])}.`;
  }
  function labelMenu() {
    for (const option of pick?.options ?? []) {
      const index = Number(/^puzzle-(\d+)$/.exec(option.value)?.[1]) - 1;
      if (PUZZLES[index]) setLabel(option, `${puzzleTitle(index)}${solved(index) ? ' · solved' : ''}`);
    }
    if (pick) pick.value = way;
  }

  function updatePage() {
    const rows = statRows();
    stats.forEach((stat, i) => {
      const row = rows[i];
      stat.hidden = !row;
      if (!row) return;
      setLabel(stat.firstElementChild, row[0]);
      setLabel(stat.lastElementChild, row[1]);
    });
    card.show(cardView());
    const text = statusText();
    if (statusEl && text !== announced) { announced = text; statusEl.textContent = text; }
    drawBeside();

    const puzzle = game.puzzle === null ? null : PUZZLES[game.puzzle];
    const aim = q('aim');
    if (aim) { aim.hidden = !puzzle; if (puzzle) setLabel(aim, aimOf(puzzle)); }
    showGoals(q('goals'), goalRows());
    if (undoBtn) { undoBtn.hidden = !puzzle; undoBtn.disabled = !game.past.length || game.status === 'ready'; }
    if (ways) ways.hidden = game.status !== 'ready';
    for (const button of wayBtns) button.setAttribute('aria-pressed', String(button.dataset.tetrisWay === game.mode));

    if (soundBtn) { setButtonLabel(soundBtn, soundOn ? 'Sound on' : 'Sound off'); soundBtn.setAttribute('aria-pressed', String(soundOn)); }
    if (pauseBtn) {
      const paused = game.status === 'paused';
      pauseBtn.disabled = !live() && !paused;
      pauseBtn.dataset.active = String(paused);
      setButtonLabel(pauseBtn, paused ? 'Resume' : 'Pause');
    }
    const shows = showsResult();
    if (shareBtn) shareBtn.hidden = shareBtn.disabled = !shows || game.puzzle !== null;
    if (againBtn) {
      // The second answer to a result: once more from the start, or one piece back.
      const again = shows && ((game.status === 'won' && (game.mode === 'marathon' || !!puzzle)) || (game.status === 'over' && !!puzzle));
      againBtn.hidden = againBtn.disabled = !again;
      setLabel(againBtn, puzzle && game.status === 'over' ? 'Undo' : 'Play again');
    }
  }
  const refresh = () => { render(); updatePage(); };

  // ------------------------------------------------------------------ input

  function begin() {
    if (game.status === 'ready') start(game);
    else if (game.status === 'paused') resume(game);
    else return;
    message = '';
    canvas.focus({ preventScroll: true });
    refresh();
  }
  /** Puts a way to play on the board, waiting for Start. */
  function load(next: string) {
    endedAt = 0;
    letGo();
    setUp(next);
    if (pick) pick.value = way;
    refresh();
  }
  function restart() { load(way); begin(); }
  function setPaused(next: boolean) {
    if (!next) { if (game.status === 'paused') begin(); return; }
    if (!live()) return;
    letGo();
    pause(game);
    refresh();
  }
  function onPrimary() {
    if (!over()) { begin(); return; }
    if (game.status === 'won' && game.puzzle !== null) {
      load(`puzzle-${((game.puzzle + 1) % PUZZLES.length) + 1}`);
      canvas.focus({ preventScroll: true });
    } else if (game.status === 'won' && game.mode === 'marathon') {
      endedAt = 0;
      message = '';
      keepGoing(game);
      canvas.focus({ preventScroll: true });
      refresh();
    } else restart();
  }
  function undo() {
    if (game.puzzle === null || !game.past.length) return;
    takeBack(game);
    endedAt = gray = 0;
    cleared = landed = null;
    message = '';
    call('');
    canvas.focus({ preventScroll: true });
    refresh();
  }

  /** Every move goes through here. Before the start or on pause, any of them only starts the game. */
  function act(action: Action) {
    if (game.status === 'ready' || game.status === 'paused') { begin(); return; }
    if (!live()) return;
    message = '';
    press(game, action);
    if (action === 'hard') recordBest();
    react();
    dirty = true;
  }
  const tap = (action: Action) => { act(action); release(game, action); };
  /** Keys and buttons that are down, so that each one is let go of once. */
  const down = new Set<Action>();
  function letGo() {
    for (const action of down) release(game, action);
    down.clear();
    for (const button of moveBtns) button.dataset.down = 'false';
  }

  function onKeyDown(event: KeyboardEvent) {
    const key = event.key.toLowerCase();
    if (isInteractive(event.target) || event.metaKey || event.altKey || (event.ctrlKey && !(key in KEYS))) return;
    if (over()) {
      if (key === 'u' && game.puzzle !== null && showsResult()) { event.preventDefault(); undo(); return; }
      if (key !== 'enter' && key !== ' ') return;
      event.preventDefault();
      if (restartsRun(event, card.age(event.timeStamp))) onPrimary();
      return;
    }
    const action = KEYS[key];
    // Shift and Control are used on their way to something else, so they never start a game.
    if (!live() && (key === 'shift' || key === 'control' || event.ctrlKey)) return;
    if (!action && !['enter', 'p', 'escape', 'u', 'backspace'].includes(key)) return;
    if (key === 'escape' && !live() && game.status !== 'paused') return;
    event.preventDefault();
    if (event.repeat) return;
    if (key === 'p' || key === 'escape') { if (live()) setPaused(true); else begin(); }
    else if (key === 'u' || key === 'backspace') { if (live()) undo(); }
    else if (!live()) begin();
    else if (action) { act(action); down.add(action); }
    updatePage();
  }
  function onKeyUp(event: KeyboardEvent) {
    const action = KEYS[event.key.toLowerCase()];
    if (action && down.delete(action)) release(game, action);
  }

  /** Dragging moves the piece a column at a time. Once that piece has landed, the finger starts afresh. */
  let drag: { id: number; x: number; y: number; from: [number, number]; at: number; pieces: number; moved: boolean; trail: [number, number][] } | null = null;
  function onPointerDown(event: PointerEvent) {
    if (event.button !== 0 || drag) return;
    canvas.focus({ preventScroll: true });
    if (!live()) return;
    canvas.setPointerCapture(event.pointerId);
    const { clientX: x, clientY: y } = event;
    drag = { id: event.pointerId, x, y, from: [x, y], at: event.timeStamp, pieces: game.pieces, moved: false, trail: [[event.timeStamp, y]] };
  }
  function onPointerMove(event: PointerEvent) {
    if (!drag || drag.id !== event.pointerId || !live() || drag.pieces !== game.pieces) return;
    const step = Math.max(16, size.w / COLS);
    const { clientX: x, clientY: y } = event;
    drag.trail.push([event.timeStamp, y]);
    if (drag.trail.length > 6) drag.trail.shift();
    const sideways = Math.abs(x - drag.from[0]) > Math.abs(y - drag.from[1]);
    if (sideways || drag.moved) for (let left = Math.trunc((x - drag.x) / step); left; left -= Math.sign(left)) {
      tap(left < 0 ? 'left' : 'right');
      drag.x += Math.sign(left) * step;
      drag.moved = true;
    }
    for (; y - drag.y >= step && drag.pieces === game.pieces; drag.y += step) { tap('soft'); drag.moved = true; }
    if (y < drag.y) drag.y = Math.max(y, drag.from[1]);
  }
  function onPointerUp(event: PointerEvent) {
    if (!drag || drag.id !== event.pointerId) return;
    const { from, at, pieces, moved, trail } = drag;
    drag = null;
    if (event.type === 'pointercancel' || !live() || pieces !== game.pieces) return;
    const [dx, dy] = [event.clientX - from[0], event.clientY - from[1]];
    const [then, y] = trail[0];
    const speed = (event.clientY - y) / Math.max(1, event.timeStamp - then);
    if (dy > 40 && speed > 0.7 && dy > Math.abs(dx)) tap('hard');
    else if (dy < -40 && speed < -0.5 && -dy > Math.abs(dx)) tap('hold');
    else if (!moved && Math.hypot(dx, dy) < 12 && event.timeStamp - at < 400) tap('cw');
    updatePage();
  }

  async function shareResult() {
    if (!over() || game.puzzle !== null) return;
    const url = new URL(`/games/tetris/?mode=${game.mode}&seed=${seed}`, location.origin).href;
    const text = game.mode === 'sprint'
      ? game.status === 'won' ? `I cleared ${SPRINT_LINES} lines in ${clockOf(game.time, true)} in Tetris.` : `I cleared ${game.lines} of ${SPRINT_LINES} lines in Tetris.`
      : `I scored ${number(game.score)} with ${game.lines} lines in Tetris${game.mode === 'ultra' ? ', in two minutes' : ''}.`;
    try {
      if (navigator.share) { await navigator.share({ title: 'Tetris', text, url }); message = 'Result shared: the same pieces, for a friend.'; }
      else { await navigator.clipboard.writeText(`${text} ${url}`); message = 'Result copied: the same pieces, for a friend.'; }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      message = `Challenge link: ${url}`;
    }
    if (canvas.isConnected) updatePage();
  }

  const click = (name: string, run: () => void) => q(name)?.addEventListener('click', () => { run(); updatePage(); }, { signal });
  const keySurface: EventTarget = canvas.closest('[data-game-root]') ?? window;
  keySurface.addEventListener('keydown', onKeyDown as EventListener, { signal });
  // A key can be let go of anywhere.
  window.addEventListener('keyup', onKeyUp, { signal });
  canvas.addEventListener('pointerdown', onPointerDown, { signal });
  canvas.addEventListener('pointermove', onPointerMove, { signal });
  for (const type of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(type, onPointerUp, { signal });
  for (const button of moveBtns) {
    const action = button.dataset.tetrisBtn as Action;
    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      act(action);
      down.add(action);
      button.dataset.down = 'true';
      updatePage();
    }, { signal });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const)
      button.addEventListener(type, () => { button.dataset.down = 'false'; if (down.delete(action)) release(game, action); }, { signal });
    // A press from the keyboard or a screen reader has no pointer.
    button.addEventListener('click', (event) => { if (!event.detail) { tap(action); updatePage(); } }, { signal });
    button.addEventListener('contextmenu', (event) => event.preventDefault(), { signal });
  }
  for (const button of wayBtns) button.addEventListener('click', () => {
    const next = button.dataset.tetrisWay!;
    const open = PUZZLES.findIndex((_, i) => !solved(i));
    load(next === 'puzzle' ? `puzzle-${Math.max(0, open) + 1}` : next);
  }, { signal });
  click('pause', () => setPaused(live()));
  click('restart', restart);
  click('again', () => { if (game.puzzle !== null && game.status === 'over') undo(); else restart(); });
  click('undo', undo);
  click('sound', () => { soundOn = !soundOn; write(SOUND_KEY, String(soundOn)); });
  pick?.addEventListener('change', () => load(pick.value), { signal });
  q('share')?.addEventListener('click', () => void shareResult(), { signal });
  motionQuery.addEventListener('change', () => { still = motionQuery.matches; dirty = true; }, { signal });
  // Nothing moves by itself in a puzzle, so there is nothing to pause.
  const leave = () => { letGo(); if (game.puzzle === null) setPaused(true); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); }, { signal });
  window.addEventListener('blur', leave, { signal });
  document.addEventListener('khc:theme-change', () => { art.refresh(); beside = ''; refresh(); }, { signal });
  void document.fonts?.ready.then(() => { dirty = true; beside = ''; });

  const earlier = whole(read(OLDER_BEST_KEY));
  const earlierEl = q('earlier');
  if (earlierEl && earlier) { earlierEl.hidden = false; setLabel(earlierEl, `Your best in the earlier version: ${number(earlier)}.`); }

  setUp(params.get('mode') ?? 'marathon');
  labelMenu();
  const observer = new ResizeObserver(() => { resize(); drawBeside(); });
  for (const one of [canvas, holdCanvas, nextCanvas]) if (one) observer.observe(one);
  updatePage();
  resize();
  raf = requestAnimationFrame(frame);

  window.__tetrisInstances = (window.__tetrisInstances ?? 0) + 1;
  window.__tetris = {
    state: () => ({ ...game, status: over() ? 'over' : (game.status as 'ready' | 'playing' | 'paused'), won: game.status === 'won' }),
    start: begin,
    restart,
    load,
    tick: (ms = 1000 / 60) => { advance(game, ms); react(); recordBest(); settleEnd(); refresh(); },
    press: (action) => { act(action); settleEnd(); refresh(); },
    release: (action) => release(game, action),
    pause: () => setPaused(true),
    resume: begin,
    endRun: () => {
      begin();
      while (live()) press(game, 'hard');
      react();
      settleEnd();
      refresh();
    },
    share: shareResult,
  };
  /** Stepped by hand there is no last moment to wait for. */
  function settleEnd() { if (over()) endedAt = performance.now() - END_MS; }

  return {
    destroy() {
      cancelAnimationFrame(raf);
      clearTimeout(callTimer);
      abort.abort();
      observer.disconnect();
      card.destroy();
      void audio?.close().catch(() => {});
      delete canvas.dataset.tetrisReady;
      window.__tetrisInstances = Math.max(0, (window.__tetrisInstances ?? 1) - 1);
      if (window.__tetris && window.__tetrisInstances === 0) delete window.__tetris;
    },
  };
}
