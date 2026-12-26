/**
 * Phage Defense controller: input, the fixed-step loop, the page's own text, and what gets remembered.
 * The rules live in `src/lib/phageDefense.ts` and the drawing in `phageDefenseArt.ts`.
 */
import {
  COLS, MISSIONS, OUTBREAK, PHAGES, POWERS, ROWS, TOWERS, WORKS,
  aimTower, build, buildable, createGame, damageOf, helpOf, nextWave, recycle, refundOf, sendWave, slowOf, startGame, step, upgrade, upgradeCost, usePower,
  type Aim, type Cell, type GameEvent, type GameState, type Group, type PhageId, type PowerId, type Tower, type TowerId,
} from '../lib/phageDefense';
import { setButtonLabel, setLabel } from '../lib/domLabel';
import { createGameClock } from '../lib/gameClock';
import { restartsRun } from '../lib/gameInput';
import { createGameCard, type CardView } from './gameCard';
import { PUFF_SECONDS, SHOT_SECONDS, createDefenseArt, type Note, type Puff, type Shot } from './phageDefenseArt';

/** The state as the page and its checks see it: an ended run is over, won or not. */
type PublicState = Omit<GameState, 'status'> & { status: 'ready' | 'playing' | 'paused' | 'over'; won: boolean; speed: number; spot: Cell | null; upright: boolean };

interface PhageDefenseTestApi {
  state: () => PublicState;
  start: () => void;
  restart: () => void;
  load: (mission: number) => void;
  tick: (frames?: number) => void;
  build: (kind: TowerId, c: number, r: number) => boolean;
  upgrade: (id: number) => boolean;
  send: () => boolean;
  power: (power: PowerId) => boolean;
  /** Where a square is in the window, for a check that clicks it. */
  where: (c: number, r: number) => { x: number; y: number };
  pause: () => void;
  resume: () => void;
  endRun: () => void;
  share: () => Promise<void>;
}

declare global {
  interface Window {
    __phageDefense?: PhageDefenseTestApi;
    __phageDefenseInstances?: number;
  }
}

export interface PhageDefenseController {
  destroy: () => void;
}

/** The rules changed in version 2, so the outbreak has a new best. The older one is kept, and shown. */
const BEST_KEY = 'khc_phage_defense_highscore_v2';
const OLDER_BEST_KEY = 'khc_phage_defense_highscore';
const PROGRESS_KEY = 'khc-phage-defense-progress';
const SOUND_KEY = 'khc_phage_sound';
/** A moment between the last phage and the result. */
const END_MS = 700;

const read = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* Nothing is remembered without storage. */ } };

const isInteractive = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && !!target.closest('a[href], button, input, select, textarea, [contenteditable="true"]');

const KINDS = Object.keys(TOWERS) as TowerId[];
const AIMS: readonly Aim[] = ['first', 'strong', 'near'];
const AIM_NAMES: Record<Aim, string> = { first: 'First', strong: 'Strongest', near: 'Nearest' };
const DOORS = ['A', 'B'];
/** Said once for each phage, as the first of its kind comes in. */
const MEET: Record<PhageId, string> = {
  lambda: 'λ: DNA with five GAATTC sites. EcoRI and Cas9 both cut it.',
  t7: 'T7: DNA with no GAATTC, and fast. Use Cas9.',
  ms2: 'MS2: made of RNA. Only Cas13a cuts it.',
  t4: 'T4: DNA with sugar on every C. GmrSD cuts it, and Cas9 only a little.',
  phikz: 'φKZ: its DNA stays in a shell, but its RNA comes out. Use Cas13a.',
};
const LOST_TIPS: readonly string[] = [
  'A defense beside a bend reaches the route twice.',
  'EcoRI does nothing to T7. Keep enough energy for Cas9.',
  'MS2 comes in crowds. Put Cas13a where the route passes it more than once.',
  'T4 is slow and strong. Two or three GmrSD along one stretch bring it down.',
  'Only Cas13a hurts the giant. Give it an upgrade and a ligase beside it.',
  'The panel shows the next wave and the one after. Buy for both.',
];

const list = (words: readonly string[], join = 'and') => (words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} ${join} ${words[words.length - 1]}`);

export function initPhageDefense(root: ParentNode = document): PhageDefenseController | null {
  const canvas = root.querySelector<HTMLCanvasElement>('[data-phage-canvas]')!;
  if (!canvas || canvas.dataset.phageReady === 'true') return null;
  const ctx = canvas.getContext('2d')!;
  if (!ctx) return null;
  canvas.dataset.phageReady = 'true';

  const q = <T extends HTMLElement>(name: string) => root.querySelector<T>(`[data-phage-${name}]`);
  const statusEl = q('status');
  const panel = q('panel');
  const pauseBtn = q<HTMLButtonElement>('pause');
  const speedBtn = q<HTMLButtonElement>('speed');
  const soundBtn = q<HTMLButtonElement>('sound');
  const sendBtn = q<HTMLButtonElement>('send');
  const upgradeBtn = q<HTMLButtonElement>('upgrade');
  const aimBtn = q<HTMLButtonElement>('aim');
  const recycleBtn = q<HTMLButtonElement>('recycle');
  const shareBtn = q<HTMLButtonElement>('share');
  const againBtn = q<HTMLButtonElement>('again');
  const missionSelect = q<HTMLSelectElement>('mission');
  const towerBtns = [...root.querySelectorAll<HTMLButtonElement>('[data-phage-tower]')];
  const powerBtns = [...root.querySelectorAll<HTMLButtonElement>('[data-phage-power]')];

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

  const params = new URLSearchParams(location.search);
  const asked = Number(params.get('mission'));
  const firstOpen = () => { const at = progress.findIndex((bits) => !(bits & 8)); return at < 0 ? OUTBREAK : at + 1; };
  let mission = asked >= 1 && asked <= MISSIONS.length ? Math.floor(asked) : firstOpen();
  let game = createGame(mission);
  let message = '';

  // ---------------------------------------------------------------- picture

  const art = createDefenseArt(ctx);
  const clock = createGameClock();
  const shots: Shot[] = [];
  const puffs: Puff[] = [];
  const notes: Note[] = [];
  const met = new Set<PhageId>();
  /** The chosen square, and a defense picked up before a square was. */
  let spot: Cell | null = null;
  let plan: TowerId | null = null;
  let peek: TowerId | null = null;
  let raf = 0;
  let last = 0;
  let time = 0;
  let speed = 1;
  let upright = false;
  let sinceBreach = 9;
  let endedAt = 0;
  let dirty = true;
  let keys = false;

  const over = () => game.status === 'won' || game.status === 'lost';
  const live = () => game.status === 'playing' && !game.paused;
  const chosen = (): Tower | undefined => (spot ? game.towers.find((tower) => tower.c === spot![0] && tower.r === spot![1]) : undefined);
  const free = () => !!spot && buildable(game, spot[0], spot[1]);
  const current = () => MISSIONS[mission - 1];

  let size = { w: 1, h: 1 };
  function resize() {
    const bounds = canvas.getBoundingClientRect();
    size = { w: Math.max(1, bounds.width), h: Math.max(1, bounds.height) };
    // On a tall board the map stands up, so that its squares stay large enough to tap.
    upright = size.h > size.w;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    render();
    drawIcons();
  }
  function render() {
    dirty = false;
    art.draw({ game, width: size.w, height: size.h, upright, still, clock: time, spot, plan: spot && free() ? (plan ?? peek) : null, shots, puffs, notes, sinceBreach });
  }
  function drawIcons() {
    for (const icon of root.querySelectorAll<HTMLCanvasElement>('[data-phage-icon]')) art.icon(icon, icon.dataset.phageIcon as PhageId | TowerId);
  }
  function say(text: string, x: number, y: number, bad = false) {
    if (notes.length > 1) notes.shift();
    notes.push({ text, x, y, life: bad ? 1.6 : 1.1, max: bad ? 1.6 : 1.1, bad });
  }

  // ------------------------------------------------------------------ sound

  let soundOn = read(SOUND_KEY) === 'true';
  let audio: AudioContext | null = null;
  let quietUntil = 0;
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
  /** Twenty defenses at work are one sound, not twenty. */
  function tick(from: number, to: number, seconds: number, volume: number) {
    const now = performance.now();
    if (now < quietUntil) return;
    quietUntil = now + 90;
    tone(from, to, seconds, 'triangle', volume);
  }

  // ------------------------------------------------------------------- loop

  function react(event: GameEvent) {
    if (event.type === 'arrive') {
      const { kind } = event.phage;
      if (!met.has(kind)) { met.add(kind); message = MEET[kind]; }
    } else if (event.type === 'shot') {
      shots.push({ tower: event.tower, to: event.at, age: 0 });
      tick(event.tower.kind === 'cas9' ? 620 : 480, 380, 0.05, 0.018);
    } else if (event.type === 'gone') {
      const { kind, x, y } = event.phage;
      if (!still) puffs.push({ kind, x, y, age: 0 });
      if (event.pays >= 13) say(`+${event.pays}`, x, y);
      tick(700, 1050, 0.07, 0.035);
    } else if (event.type === 'breach') {
      const { kind } = event.phage;
      const { core } = current();
      sinceBreach = 0;
      message = `${PHAGES[kind].name} got in: ${PHAGES[kind].breach}% lost. ${works(kind)} would stop it.`;
      say(`−${PHAGES[kind].breach}%`, core.c + core.w / 2, core.r + core.h / 2, true);
      tone(200, 70, 0.3, 'triangle', 0.07);
    } else if (event.type === 'clear') {
      message = nextWave(game) ? `Wave ${event.wave} cleared. ${describeNext()}` : '';
      tone(520, 1040, 0.22, 'triangle');
    } else finish(event.type === 'won');
  }

  function finish(won: boolean) {
    endedAt = performance.now();
    if (mission === OUTBREAK) {
      improved = game.score > best;
      if (improved) { best = game.score; write(BEST_KEY, String(best)); }
    }
    progress[mission - 1] |= game.goals.reduce((bits, goal, i) => bits | (goal.met ? 1 << i : 0), won ? 8 : 0);
    write(PROGRESS_KEY, JSON.stringify(progress));
    labelMissions();
    message = '';
    spot = plan = null;
    if (won) { tone(523, 1046, 0.3, 'triangle'); tone(659, 1318, 0.42, 'triangle', 0.03); } else tone(260, 80, 0.4, 'triangle');
  }

  function tickOnce(dt = 1 / 60) {
    for (const event of step(game, dt)) react(event);
  }
  function moveEffects(dt: number) {
    for (const effect of [...shots, ...puffs]) effect.age += dt;
    for (const note of notes) note.life -= dt;
    sinceBreach += dt;
    const keep = <T>(all: T[], alive: (one: T) => boolean) => { for (let i = all.length - 1; i >= 0; i--) if (!alive(all[i])) all.splice(i, 1); };
    keep(shots, (shot) => shot.age < SHOT_SECONDS);
    keep(puffs, (puff) => puff.age < PUFF_SECONDS);
    keep(notes, (note) => note.life > 0);
  }
  const busy = () => shots.length > 0 || puffs.length > 0 || notes.length > 0 || sinceBreach < 0.6;

  const showsResult = () => over() && performance.now() - endedAt >= (still ? 0 : END_MS);

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const passed = last ? Math.min(0.1, Math.max(0, (now - last) / 1000)) : 0;
    last = now;
    const moving = live() && game.active;
    if (moving) { time += passed * speed; clock.advance(passed * speed, (dt) => { if (live()) tickOnce(dt); }); }
    // A picture that is not changing is not drawn again.
    const effects = busy() && !game.paused;
    if (effects) moveEffects(passed);
    if (moving || effects || dirty) render();
    updatePage();
  }

  // ------------------------------------------------------------------- page

  const number = (value: number) => value.toLocaleString('en-US');
  const titleOf = (one: number) => `${one}. ${MISSIONS[one - 1].name}`;
  /** The defenses of this mission that work on a phage, best first. */
  const works = (kind: PhageId) => list(current().towers.filter((tower) => WORKS[tower][kind] >= 0.5).map((tower) => TOWERS[tower].name), 'or');
  const totals = (wave: readonly Group[]) => {
    const kinds = [...new Set(wave.map(({ phage }) => phage))];
    return kinds.map((kind) => ({ kind, count: wave.reduce((sum, group) => sum + (group.phage === kind ? group.count : 0), 0) }));
  };
  function describeNext(): string {
    const wave = nextWave(game);
    return wave ? `Next: ${list(totals(wave).map(({ kind, count }) => `${count} ${PHAGES[kind].name} (${works(kind)})`))}.` : '';
  }

  function cardView(): CardView | null {
    if (game.status === 'ready') return { state: 'ready', title: titleOf(mission), detail: current().idea, primary: 'Start', goals: game.goals.map((goal) => ({ ...goal, note: '' })) };
    if (game.paused) return { state: 'paused', title: 'Paused', detail: `${titleOf(mission)}. ${current().idea}`, primary: 'Resume' };
    if (!showsResult()) return null;
    const won = game.status === 'won';
    const cleared = game.wave - (won ? 0 : 1);
    const facts: [string, string][] = [['Score', number(game.score)], ['Waves', `${cleared} / ${current().waves.length}`], mission === OUTBREAK ? ['Best', number(best)] : ['Cell', `${Math.round(game.health)}%`]];
    return {
      state: 'over',
      title: won ? 'The cell is safe' : mission === OUTBREAK && improved && bestBefore ? 'New best!' : 'The phages got in',
      detail: won ? `${titleOf(mission)} done.` : `You cleared ${cleared} of ${current().waves.length} waves.`,
      primary: won && mission < OUTBREAK ? 'Next mission' : won ? 'Play again' : 'Try again',
      facts,
      goals: game.goals,
      tip: won ? undefined : LOST_TIPS[mission - 1],
    };
  }

  const card = createGameCard(root, onPrimary);
  let announced = '';
  function statusText(): string {
    if (message) return message;
    if (game.status === 'ready') return 'Ready when you are.';
    if (game.paused) return 'Paused';
    if (over()) return `${game.status === 'won' ? 'Mission done' : 'Run over'} · ${number(game.score)} points`;
    if (plan) return `${TOWERS[plan].name}: choose a free square.`;
    return game.active ? `Wave ${game.wave} of ${current().waves.length} is on.` : describeNext();
  }
  function labelMissions() {
    for (const option of missionSelect?.options ?? []) {
      const at = Number(option.value);
      const bits = progress[at - 1];
      const done = [0, 1, 2].filter((bit) => bits & (1 << bit)).length;
      setLabel(option, `${titleOf(at)}${bits & 8 ? ` · done, ${done} of 3 goals` : ''}`);
    }
  }

  const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') => { const made = document.createElement(tag); if (className) made.className = className; if (text) made.textContent = text; return made; };
  function waveRow({ phage, count, route }: Group) {
    const row = element('li');
    const icon = element('canvas', 'phage-icon');
    icon.dataset.phageIcon = phage;
    icon.setAttribute('aria-hidden', 'true');
    const two = current().routes.length > 1;
    const name = element('span', 'phage-count');
    name.append(element('strong', '', String(count)), element('span', '', ` ${PHAGES[phage].name}`));
    row.append(icon, name);
    if (two) { const door = element('span', 'phage-door', DOORS[route]); door.title = `By route ${DOORS[route]}`; row.append(door); }
    row.append(element('span', 'phage-by', works(phage)));
    return row;
  }
  /** The lists are rebuilt only when the wave or the mission is another one. */
  let listed = '';
  function showWaves() {
    const key = `${mission}/${game.wave}`;
    if (key === listed) return;
    listed = key;
    const { waves } = current();
    q('next')?.replaceChildren(...(waves[game.wave] ?? []).map(waveRow));
    const after = waves[game.wave + 1];
    setLabel(q('after'), after ? `Then ${list(totals(after).map(({ kind, count }) => `${count} ${PHAGES[kind].name}`))}` : waves[game.wave] ? 'Then it is over' : '');
    setLabel(q('next-title'), waves[game.wave] ? `Next: wave ${game.wave + 1} of ${waves.length}` : 'No more waves');
    drawIcons();
  }

  const detailOf = ({ kind, level }: Tower) =>
    kind === 'ligase' ? `Neighbors work ${Math.round((helpOf(level) - 1) * 100)}% faster, and the cell mends during a wave.`
      : `${damageOf(kind, level)} damage, ${TOWERS[kind].rate} a second${kind === 'cas13' ? `. All phages in reach walk ${Math.round((1 - slowOf(level)) * 100)}% slower` : ''}.`;
  let shape = '';
  function updatePage() {
    const tower = chosen();
    setLabel(q('energy'), String(game.energy));
    setLabel(q('health'), `${Math.ceil(game.health)}%`);
    setLabel(q('wave'), `${game.wave}/${current().waves.length}`);
    setLabel(q('score'), number(game.score));
    const view = cardView();
    card.show(view);
    if (panel) panel.inert = !!view;
    const text = statusText();
    if (statusEl && text !== announced) { announced = text; statusEl.textContent = text; }

    if (panel) { panel.dataset.active = String(game.active); panel.dataset.picked = String(!!tower); }
    const now = `${game.active}/${tower?.id ?? 0}/${mission}`;
    for (const button of towerBtns) {
      const kind = button.dataset.phageTower as TowerId;
      button.hidden = !current().towers.includes(kind);
      button.setAttribute('aria-pressed', String(plan === kind));
      button.setAttribute('aria-disabled', String(game.energy < TOWERS[kind].cost));
    }
    if (tower) {
      const cost = upgradeCost(tower);
      setLabel(q('picked-name'), TOWERS[tower.kind].name);
      setLabel(q('picked-level'), `Level ${tower.level}`);
      setLabel(q('picked-detail'), detailOf(tower));
      setLabel(q('upgrade-cost'), cost === null ? 'Top level' : String(cost));
      upgradeBtn?.setAttribute('aria-disabled', String(cost === null || game.energy < cost));
      setLabel(q('aim-name'), AIM_NAMES[tower.aim]);
      if (aimBtn) aimBtn.hidden = tower.kind === 'cas13' || tower.kind === 'ligase';
      setLabel(q('refund'), `+${refundOf(tower)}`);
      const icon = q<HTMLCanvasElement>('picked-icon');
      if (icon) icon.dataset.phageIcon = tower.kind;
    }
    for (const button of powerBtns) {
      const power = button.dataset.phagePower as PowerId;
      const left = power === 'surge' ? 0 : game.powers[power];
      button.setAttribute('aria-disabled', String(!live() || !game.active || (!left && (game.energy < POWERS[power].cost || game.used.includes(power)))));
      button.dataset.on = String(left > 0);
      button.style.setProperty('--left', String(POWERS[power].seconds ? left / POWERS[power].seconds : 0));
      setLabel(button.querySelector('[data-phage-power-note]'), game.used.includes(power) && !left ? 'Used' : String(POWERS[power].cost));
    }
    if (sendBtn) {
      sendBtn.disabled = !live() || game.active || !nextWave(game);
    }
    showWaves();
    if (now !== shape) { shape = now; drawIcons(); }

    if (soundBtn) { setButtonLabel(soundBtn, soundOn ? 'Sound on' : 'Sound off'); soundBtn.setAttribute('aria-pressed', String(soundOn)); }
    speedBtn?.setAttribute('aria-pressed', String(speed === 2));
    if (pauseBtn) {
      pauseBtn.disabled = game.status !== 'playing';
      pauseBtn.dataset.active = String(game.paused);
      setButtonLabel(pauseBtn, game.paused ? 'Resume' : 'Pause');
    }
    const shows = showsResult();
    if (shareBtn) shareBtn.hidden = shareBtn.disabled = !shows;
    if (againBtn) againBtn.hidden = againBtn.disabled = !shows || game.status !== 'won' || mission === OUTBREAK;
  }
  const refresh = () => { render(); updatePage(); };

  // ------------------------------------------------------------------ input

  function begin() {
    if (game.status === 'ready') startGame(game);
    else if (game.paused) game.paused = false;
    else return;
    message = '';
    clock.reset();
    canvas.focus({ preventScroll: true });
    refresh();
  }
  /** Puts a mission on the board, waiting for Start. */
  function load(next: number) {
    mission = next;
    game = createGame(next);
    message = '';
    shots.length = puffs.length = notes.length = 0;
    met.clear();
    spot = plan = peek = null;
    bestBefore = best;
    improved = false;
    sinceBreach = 9;
    time = 0;
    if (missionSelect) missionSelect.value = String(next);
    refresh();
  }
  function restart() { load(mission); begin(); }
  function setPaused(next: boolean) {
    if (!next) { if (game.paused) begin(); return; }
    if (!live()) return;
    game.paused = true;
    refresh();
  }
  function onPrimary() {
    if (game.status === 'won' && mission < OUTBREAK) { load(mission + 1); canvas.focus({ preventScroll: true }); }
    else if (over()) restart();
    else begin();
  }

  function tryBuild(kind: TowerId, [c, r]: Cell): boolean {
    const { cost, name } = TOWERS[kind];
    if (!buildable(game, c, r)) return false;
    if (!build(game, kind, c, r)) {
      message = `${name} costs ${cost}, and you have ${game.energy}. Every phage stopped pays some.`;
      say(`Needs ${cost}`, c + 0.5, r + 0.5, true);
      tone(190, 120, 0.16, 'square', 0.03);
      dirty = true;
      return false;
    }
    const wave = nextWave(game);
    const idle = kind !== 'ligase' && !game.active && wave && !wave.some(({ phage }) => WORKS[kind][phage] > 0);
    message = idle ? `${name} does nothing to the next wave: ${describeNext()}` : '';
    plan = peek = null;
    if (!keys) spot = null;
    tone(330, 560, 0.12, 'triangle');
    dirty = true;
    return true;
  }
  function pressTower(kind: TowerId) {
    message = '';
    if (spot && free()) { tryBuild(kind, spot); return; }
    plan = plan === kind ? null : kind;
    if (!keys) spot = null;
    dirty = true;
  }
  function choose(cell: Cell | null) {
    message = '';
    spot = cell;
    if (cell && plan && free()) tryBuild(plan, cell);
    dirty = true;
  }
  const withTower = (run: (tower: Tower) => void) => { const tower = chosen(); if (tower && !over()) { message = ''; run(tower); dirty = true; } };
  const doUpgrade = () => withTower((tower) => {
    const cost = upgradeCost(tower);
    if (upgrade(game, tower.id)) tone(440, 880, 0.16, 'triangle');
    else message = cost === null ? `${TOWERS[tower.kind].name} is at its top level.` : `The upgrade costs ${cost}, and you have ${game.energy}.`;
  });
  const doAim = () => withTower((tower) => { if (tower.kind !== 'cas13' && tower.kind !== 'ligase') { aimTower(game, tower.id, AIMS[(AIMS.indexOf(tower.aim) + 1) % AIMS.length]); message = `Aims at the ${AIM_NAMES[tower.aim].toLowerCase()} phage.`; } });
  const doRecycle = () => withTower((tower) => { const back = recycle(game, tower.id); message = `${TOWERS[tower.kind].name} recycled: ${back} energy back.`; if (!keys) spot = null; tone(420, 260, 0.14, 'triangle'); });
  function doSend(): boolean {
    if (!sendWave(game)) return false;
    message = '';
    if (!keys) spot = null;
    plan = null;
    clock.reset();
    tone(300, 600, 0.2, 'triangle');
    refresh();
    return true;
  }
  function spend(power: PowerId): boolean {
    const { name, cost } = POWERS[power];
    if (usePower(game, power)) {
      message = power === 'hold' ? 'Hold: every phage stands still.' : power === 'surge' ? 'Surge: every phage on the board is hurt.' : 'Rush: every defense works twice as fast.';
      tone(440, 880, 0.18, 'triangle');
      return true;
    }
    if (live() && !game.powers[power as 'hold']) message = !game.active ? `${name} works only during a wave.` : game.used.includes(power) ? `${name} was used in this wave.` : `${name} needs ${cost} energy, and you have ${game.energy}.`;
    return false;
  }

  function moveSpot(dx: number, dy: number) {
    const shown = keys && spot;
    keys = true;
    if (!shown) { spot ??= [current().routes[0][0][0] === 0 ? 2 : 5, 3]; dirty = true; return; }
    const [c, r] = spot!;
    const [dc, dr] = upright ? [dy, dx] : [dx, dy];
    spot = [Math.max(0, Math.min(COLS - 1, c + dc)), Math.max(0, Math.min(ROWS - 1, r + dr))];
    message = '';
    dirty = true;
  }

  const POWER_KEYS: Record<string, PowerId> = { a: 'hold', s: 'surge', d: 'rush' };
  const ARROWS: Record<string, readonly [number, number]> = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
  const TOWER_KEYS: Record<string, () => void> = { u: doUpgrade, t: doAim, x: doRecycle, backspace: doRecycle };
  function onKeyDown(event: KeyboardEvent) {
    if (isInteractive(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (over()) {
      if (key !== 'enter' && key !== ' ') return;
      event.preventDefault();
      if (restartsRun(event, card.age(event.timeStamp))) onPrimary();
      return;
    }
    const kind = KINDS[Number(key) - 1];
    const used = key in ARROWS || key in POWER_KEYS || key in TOWER_KEYS || kind || [' ', 'enter', 'p', 'escape', 'f'].includes(key);
    if (!used || (key === 'escape' && game.status === 'ready')) return;
    event.preventDefault();
    if (event.repeat && !(key in ARROWS)) return;
    if (!live()) { begin(); return; }
    if (key === 'escape' && (spot || plan)) { spot = plan = null; message = ''; dirty = true; }
    else if (key === 'p' || key === 'escape') setPaused(true);
    else if (key in ARROWS) moveSpot(...ARROWS[key]);
    else if (key in POWER_KEYS) spend(POWER_KEYS[key]);
    else if (key in TOWER_KEYS) TOWER_KEYS[key]();
    else if (key === 'f') speed = speed === 2 ? 1 : 2;
    else if (kind) { if (current().towers.includes(kind)) pressTower(kind); }
    else doSend();
    updatePage();
  }

  /** The square under a pointer. A finger gets the nearest one that can be used. */
  function squareAt(event: PointerEvent): Cell | null {
    const bounds = canvas.getBoundingClientRect();
    const u = bounds.width / (upright ? ROWS : COLS);
    const [px, py] = [(event.clientX - bounds.left) / u, (event.clientY - bounds.top) / u];
    const [x, y] = upright ? [py, px] : [px, py];
    const usable = (c: number, r: number) => buildable(game, c, r) || game.towers.some((tower) => tower.c === c && tower.r === r);
    const [c, r] = [Math.floor(x), Math.floor(y)];
    if (usable(c, r)) return [c, r];
    if (event.pointerType === 'mouse') return null;
    let near: Cell | null = null;
    let least = 0.95;
    for (let i = c - 1; i <= c + 1; i++) for (let j = r - 1; j <= r + 1; j++) {
      const far = Math.hypot(i + 0.5 - x, j + 0.5 - y);
      if (usable(i, j) && far < least) { least = far; near = [i, j]; }
    }
    return near;
  }
  function onPointerDown(event: PointerEvent) {
    if (event.button !== 0 || !live()) return;
    canvas.focus({ preventScroll: true });
    keys = false;
    choose(squareAt(event));
    updatePage();
  }
  /** With a defense in hand, a mouse shows where it would stand and what it would reach. */
  function onPointerMove(event: PointerEvent) {
    if (event.pointerType !== 'mouse' || !plan || !live()) return;
    const cell = squareAt(event);
    if (cell?.[0] === spot?.[0] && cell?.[1] === spot?.[1]) return;
    keys = false;
    spot = cell && buildable(game, cell[0], cell[1]) ? cell : null;
    dirty = true;
  }

  async function shareResult() {
    if (!over()) return;
    const url = new URL(`/games/phage-defense/?mission=${mission}`, location.origin).href;
    const cleared = game.wave - (game.status === 'won' ? 0 : 1);
    const text = mission === OUTBREAK
      ? `I cleared ${cleared} of ${current().waves.length} waves with ${number(game.score)} points in Phage Defense.`
      : `I ${game.status === 'won' ? `finished mission ${mission} with the cell at ${Math.round(game.health)}%` : `cleared ${cleared} waves of mission ${mission}`} in Phage Defense.`;
    try {
      if (navigator.share) { await navigator.share({ title: 'Phage Defense', text, url }); message = 'Result shared: the same waves, for a friend.'; }
      else { await navigator.clipboard.writeText(`${text} ${url}`); message = 'Result copied: the same waves, for a friend.'; }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      message = `Challenge link: ${url}`;
    }
    if (canvas.isConnected) updatePage();
  }

  const on = <K extends keyof HTMLElementEventMap>(name: string, type: K, run: (event: HTMLElementEventMap[K]) => void) =>
    q(name)?.addEventListener(type, run, { signal });
  const click = (name: string, run: () => void) => on(name, 'click', () => { run(); updatePage(); });
  const keySurface: EventTarget = canvas.closest('[data-game-root]') ?? window;
  keySurface.addEventListener('keydown', onKeyDown as EventListener, { signal });
  canvas.addEventListener('pointerdown', onPointerDown, { signal });
  canvas.addEventListener('pointermove', onPointerMove, { signal });
  for (const button of towerBtns) {
    const kind = button.dataset.phageTower as TowerId;
    button.addEventListener('click', (event) => { if (event.detail) keys = false; pressTower(kind); updatePage(); }, { signal });
    // What it would reach from the chosen square, before it is bought.
    for (const type of ['pointerenter', 'focus'] as const) button.addEventListener(type, () => { if (free()) { peek = kind; dirty = true; } }, { signal });
    for (const type of ['pointerleave', 'blur'] as const) button.addEventListener(type, () => { if (peek) { peek = null; dirty = true; } }, { signal });
  }
  for (const button of powerBtns) button.addEventListener('click', () => { spend(button.dataset.phagePower as PowerId); updatePage(); }, { signal });
  // The button leaves with the wave, so the board takes the keyboard.
  click('send', () => { if (doSend()) canvas.focus({ preventScroll: true }); });
  click('upgrade', doUpgrade);
  click('aim', doAim);
  click('recycle', doRecycle);
  click('close', () => { spot = null; message = ''; dirty = true; });
  click('pause', () => setPaused(!game.paused));
  click('speed', () => { speed = speed === 2 ? 1 : 2; });
  click('restart', restart);
  click('again', restart);
  click('sound', () => { soundOn = !soundOn; write(SOUND_KEY, String(soundOn)); });
  on('mission', 'change', () => load(Number(missionSelect!.value)));
  on('share', 'click', () => void shareResult());
  motionQuery.addEventListener('change', () => { still = motionQuery.matches; if (still) puffs.length = 0; dirty = true; }, { signal });
  // Between waves nothing moves, so there is nothing to pause.
  const leave = () => { if (game.active) setPaused(true); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); }, { signal });
  window.addEventListener('blur', leave, { signal });
  document.addEventListener('khc:theme-change', () => { art.refresh(); render(); drawIcons(); }, { signal });
  void document.fonts?.ready.then(() => { dirty = true; });

  const earlier = Number(read(OLDER_BEST_KEY)) || 0;
  const earlierEl = q('earlier');
  if (earlierEl && earlier) { earlierEl.hidden = false; setLabel(earlierEl, `Your best in the earlier version: ${number(earlier)}.`); }

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  labelMissions();
  if (missionSelect) missionSelect.value = String(mission);
  updatePage();
  resize();
  raf = requestAnimationFrame(frame);

  window.__phageDefenseInstances = (window.__phageDefenseInstances ?? 0) + 1;
  window.__phageDefense = {
    state: () => ({ ...game, status: over() ? 'over' : game.paused ? 'paused' : (game.status as 'ready' | 'playing'), won: game.status === 'won', speed, spot, upright }),
    start: begin,
    restart,
    load,
    tick: (frames = 1) => {
      for (let i = 0; i < frames && live(); i++) { tickOnce(); moveEffects(1 / 60); }
      // Stepped by hand there is no last moment to wait for.
      if (over()) endedAt = performance.now() - END_MS;
      refresh();
    },
    build: (kind, c, r) => { const built = tryBuild(kind, [c, r]); refresh(); return built; },
    upgrade: (id) => { const done = upgrade(game, id); refresh(); return done; },
    send: doSend,
    power: (power) => { const done = spend(power); refresh(); return done; },
    where: (c, r) => {
      const bounds = canvas.getBoundingClientRect();
      const u = bounds.width / (upright ? ROWS : COLS);
      return upright ? { x: bounds.left + (r + 0.5) * u, y: bounds.top + (c + 0.5) * u } : { x: bounds.left + (c + 0.5) * u, y: bounds.top + (r + 0.5) * u };
    },
    pause: () => setPaused(true),
    resume: begin,
    endRun: () => {
      begin();
      sendWave(game);
      game.health = 0;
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
      delete canvas.dataset.phageReady;
      window.__phageDefenseInstances = Math.max(0, (window.__phageDefenseInstances ?? 1) - 1);
      if (window.__phageDefenseInstances === 0) delete window.__phageDefense;
    },
  };
}
