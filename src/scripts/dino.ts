/**
 * Dino Run DOM controller: Canvas-2D rendering, input, HUD updates, and the
 * fixed-timestep loop. All runner rules live in `src/lib/dino.ts`.
 */
import {
  playerHitbox,
  createGame,
  duck,
  jump,
  releaseDuck,
  reset,
  start,
  step as engineStep,
  mulberry32,
  type DinoState,
  type Obstacle,
  type RNG,
} from '../lib/dino';
import { setButtonLabel, setLabel } from '../lib/domLabel';
import { restartsRun } from '../lib/gameInput';
import { createGameCard, type CardView } from './gameCard';

interface DinoRunTestApi {
  state: () => DinoState;
  status: () => DinoState['status'];
  score: () => number;
  best: () => number;
  jump: () => void;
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

const BEST_KEY = 'khc-dino-run-best';
const STEP_MS = 1000 / 60;

const readBest = (): number => {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0;
  } catch {
    return 0;
  }
};

const writeBest = (score: number): void => {
  try {
    localStorage.setItem(BEST_KEY, String(score));
  } catch {
    /* Best score simply does not persist when storage is unavailable. */
  }
};

const cssVar = (name: string, fallback: string): string =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

const isInteractive = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  !!target.closest('a[href], button, input, select, textarea, [contenteditable="true"]');

export function initDinoRun(root: ParentNode = document): DinoRunController | null {
  const canvasEl = root.querySelector<HTMLCanvasElement>('[data-dino-canvas]');
  if (!canvasEl) return null;
  if (canvasEl.dataset.dinoReady === 'true') return null;
  canvasEl.dataset.dinoReady = 'true';

  const maybeCtx = canvasEl.getContext('2d');
  if (!maybeCtx) {
    delete canvasEl.dataset.dinoReady;
    return null;
  }
  const canvas: HTMLCanvasElement = canvasEl;
  const ctx: CanvasRenderingContext2D = maybeCtx;

  const scoreEl = root.querySelector<HTMLElement>('[data-dino-score]');
  const bestEl = root.querySelector<HTMLElement>('[data-dino-best]');
  const speedEl = root.querySelector<HTMLElement>('[data-dino-speed]');
  const statusEl = root.querySelector<HTMLElement>('[data-dino-status]');
  const pauseBtn = root.querySelector<HTMLButtonElement>('[data-dino-pause]');
  const restartBtn = root.querySelector<HTMLButtonElement>('[data-dino-restart]');
  const jumpBtn = root.querySelector<HTMLButtonElement>('[data-dino-jump]');
  const duckBtn = root.querySelector<HTMLButtonElement>('[data-dino-duck]');
  const retryBtn = root.querySelector<HTMLButtonElement>('[data-dino-retry-seed]');
  const modeSelect = root.querySelector<HTMLSelectElement>('[data-dino-mode]');
  if (modeSelect && new URLSearchParams(location.search).get('mode') === 'practice') modeSelect.value = 'practice';
  const soundBtn = root.querySelector<HTMLButtonElement>('[data-dino-sound]');
  let soundEnabled = false;
  let audio: AudioContext | null = null;
  let shareMessage = '';
  try { soundEnabled = localStorage.getItem('khc-dino-sound') === 'on'; } catch {}
  function tone() {
    if (!soundEnabled) return;
    audio ??= new AudioContext();
    void audio.resume().catch(() => {});
    const oscillator = audio.createOscillator(); const gain = audio.createGain();
    oscillator.type = 'sine'; oscillator.frequency.setValueAtTime(420, audio.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(700, audio.currentTime + .12);
    gain.gain.setValueAtTime(.05, audio.currentTime); gain.gain.exponentialRampToValueAtTime(.001, audio.currentTime + .14);
    oscillator.connect(gain); gain.connect(audio.destination); oscillator.start(); oscillator.stop(audio.currentTime + .14);
  }
  const shareBtn = root.querySelector<HTMLButtonElement>('[data-dino-share]');
  const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
  let reducedMotion = motionQuery.matches;
  let visibleWidth = 960;

  const seedParam = new URLSearchParams(location.search).get('seed');
  const freshSeed = (): number =>
    seedParam != null ? Number(seedParam) >>> 0 : (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0;

  let seed = freshSeed();
  let rng: RNG = mulberry32(seed);
  const state = createGame(modeSelect?.value === 'practice' ? { startSpeed: 240, maxSpeed: 420, speedRamp: 4 } : {}, rng);
  let best = readBest();
  let colors = readColors();

  function readColors() {
    return {
      board: cssVar('--color-surface', '#ffffff'),
      ink: cssVar('--color-ink', '#141414'),
      muted: cssVar('--color-muted', '#6b6b6b'),
      rule: cssVar('--color-rule', '#e5e4df'),
      accent: cssVar('--color-accent', '#1a753f'),
      accentDark: cssVar('--color-accent-dark', '#13582f'),
      warmText: cssVar('--color-badge-warm-text', '#8a5a1a'),
      warmBg: cssVar('--color-badge-warm-bg', '#fbf3e4'),
      warmBorder: cssVar('--color-badge-warm-border', '#e3c79a'),
      onAccent: cssVar('--color-on-accent', '#ffffff'),
    };
  }

  const card = createGameCard(root, onPrimary);
  let raf = 0;
  let last = 0;
  let acc = 0;
  let paused = false;
  let endedAt = 0;
  let newBest = false;
  let duckReleaseTimer = 0;

  const ro = new ResizeObserver(() => resize());

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    // Show more or less of the track, never a stretched one.
    visibleWidth = Math.min(state.width, Math.max(480, state.height * (w / h)));
    ctx.setTransform((w * dpr) / visibleWidth, 0, 0, (h * dpr) / state.height, 0, 0);
    render();
  }

  function roundRect(x: number, y: number, w: number, h: number, r: number) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  interface DinoParticle {
    x: number;
    y: number;
    vx: number;
    vy: number;
    color: string;
    size: number;
    life: number;
    maxLife: number;
  }

  interface DinoPopup {
    x: number;
    y: number;
    text: string;
    color: string;
    life: number;
    maxLife: number;
  }

  const particles: DinoParticle[] = [];
  const popups: DinoPopup[] = [];
  let lastMilestone = 0;

  function render() {
    ctx.clearRect(0, 0, state.width, state.height);
    ctx.fillStyle = colors.board;
    ctx.fillRect(0, 0, state.width, state.height);
    drawBackground();
    for (const obstacle of state.obstacles) drawObstacle(obstacle);
    drawRunner();
    drawParticles();
    drawPopups();
  }

  function drawParticles() {
    for (const p of particles) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawPopups() {
    ctx.save();
    for (const p of popups) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.font = `bold 14px ${cssVar('--font-mono', 'monospace')}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.text, p.x, p.y);
    }
    ctx.restore();
  }

  function drawBackground() {
    const ground = state.groundY;
    ctx.save();
    const sky = ctx.createLinearGradient(0, 0, 0, ground);
    sky.addColorStop(0, colors.warmBg); sky.addColorStop(1, colors.board);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, state.width, ground);
    ctx.fillStyle = '#e9bb71'; ctx.globalAlpha = .45;
    ctx.beginPath(); ctx.arc(visibleWidth * .78, 80, 32, 0, Math.PI * 2); ctx.fill();
    // Ink-wash terrain layers scroll more slowly than the genomic track.
    for (let layer = 0; layer < 3; layer++) {
      ctx.globalAlpha = .08 + layer * .04; ctx.fillStyle = colors.accent;
      ctx.beginPath(); ctx.moveTo(0, ground);
      const scroll = reducedMotion ? 0 : state.distance * (.025 + layer * .035);
      for (let px = 0; px <= state.width + 24; px += 24) ctx.lineTo(px, ground - 40 - layer * 26 - Math.sin((px + scroll) / (90 + layer * 20)) * (18 + layer * 8));
      ctx.lineTo(state.width, ground); ctx.closePath(); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 1. High-Tech Genomic Double-Helix Track
    // Upper Rail (Phosphodiester Backbone)
    ctx.strokeStyle = colors.accent;
    ctx.lineWidth = 2.5;
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.moveTo(0, ground + 0.5);
    ctx.lineTo(state.width, ground + 0.5);
    ctx.stroke();

    // Lower Rail
    ctx.strokeStyle = colors.rule;
    ctx.lineWidth = 1.6;
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    ctx.moveTo(0, ground + 16.5);
    ctx.lineTo(state.width, ground + 16.5);
    ctx.stroke();

    // Scrolling Watson-Crick Base Pair Rungs & Letters
    const tickSpacing = 72;
    const offset = reducedMotion ? 0 : -((state.distance * 0.75) % tickSpacing);
    ctx.font = `bold 12px ${cssVar('--font-mono', 'monospace')}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const bases = ['A', 'C', 'G', 'T'];
    const baseColors = ['#10b981', '#38bdf8', '#f59e0b', '#a855f7'];

    for (let x = offset; x < state.width + tickSpacing; x += tickSpacing) {
      const idx = Math.abs(Math.floor((x + (reducedMotion ? 0 : state.distance)) / tickSpacing)) % 4;
      const bColor = baseColors[idx];

      // Vertical hydrogen bond rung
      ctx.globalAlpha = 0.7;
      ctx.strokeStyle = bColor;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x, ground + 2);
      ctx.lineTo(x, ground + 15);
      ctx.stroke();

      // Nucleotide marker node
      ctx.fillStyle = bColor;
      ctx.beginPath();
      ctx.arc(x, ground + 8.5, 2.5, 0, Math.PI * 2);
      ctx.fill();

      // Base letter below rail
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = bColor;
      ctx.fillText(bases[idx], x, ground + 28);
    }

    // 2. Parallax Gene Expression Wave in Deep Background
    ctx.globalAlpha = 0.15;
    ctx.strokeStyle = colors.accent;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    const waveOffset = reducedMotion ? 0 : (state.distance * 0.04) % 48;
    for (let x = -48; x <= state.width + 48; x += 12) {
      const y = 68 + Math.sin((x + waveOffset) / 28) * 12;
      if (x === -48) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawRunner() {
    const crouched = state.runner.ducking && state.runner.grounded;
    const airborne = !state.runner.grounded;
    const x = state.runner.x;
    const bottom = state.runner.y;
    const phase = reducedMotion ? 0 : state.distance * .12;
    const landing = !reducedMotion && state.runner.grounded ? Math.max(0, 1 - (state.elapsedMs - state.landedAt) / 100) : 0;
    ctx.save(); ctx.translate(x, bottom);
    ctx.scale(1 + landing * .07, 1 - landing * .08);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.fillStyle = colors.accent; ctx.strokeStyle = colors.accentDark; ctx.lineWidth = 2;
    // Connected, counterbalancing tail and feathered silhouette.
    ctx.beginPath(); ctx.moveTo(16, crouched ? -21 : -35);
    ctx.bezierCurveTo(-2, -36, -17, -33 + Math.sin(phase) * 3, -28, -23);
    ctx.bezierCurveTo(-7, -23, 3, -18, 19, -17); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(crouched ? 31 : 27, crouched ? -21 : -31, crouched ? 27 : 22, crouched ? 12 : 20, -.15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(crouched ? 43 : 39, crouched ? -26 : -37);
    ctx.lineTo(crouched ? 56 : 45, crouched ? -32 : -58); ctx.lineTo(crouched ? 66 : 56, crouched ? -29 : -52);
    ctx.lineTo(45, -20); ctx.closePath(); ctx.fill(); ctx.stroke();
    roundRect(crouched ? 50 : 39, crouched ? -41 : -65, 25, 21, 9); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#f5d49a'; ctx.beginPath(); ctx.ellipse(crouched ? 33 : 29, crouched ? -20 : -29, 13, crouched ? 6 : 12, -.15, 0, Math.PI * 2); ctx.fill();
    // Feather fans connect to the back, forelimb and tail; not detached armor plates.
    ctx.strokeStyle = colors.warmText; ctx.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      const fx = 11 + i * 5; const fy = crouched ? -28 : -43 - Math.sin(i / 4 * Math.PI) * 4;
      ctx.beginPath(); ctx.moveTo(fx, fy + 4); ctx.quadraticCurveTo(fx - 5, fy - 9, fx - 9, fy - 5); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(33, -31); ctx.lineTo(43, -24); ctx.lineTo(35, -18); ctx.stroke();
    ctx.fillStyle = '#fff9e8'; ctx.beginPath(); ctx.arc(crouched ? 66 : 55, crouched ? -33 : -57, 3.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#243b31'; ctx.beginPath(); ctx.arc(crouched ? 67 : 56, crouched ? -33 : -57, 1.8, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = colors.accentDark; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(crouched ? 66 : 54, crouched ? -24 : -48); ctx.lineTo(crouched ? 73 : 62, crouched ? -24 : -48); ctx.stroke();
    // Hip → knee → ankle → toes stay connected in running, airborne and duck poses.
    for (const sign of [-1, 1]) {
      const swing = airborne ? sign * 8 : Math.sin(phase + (sign < 0 ? Math.PI : 0)) * 8;
      const hip = 26 + sign * 6;
      const kneeX = crouched ? hip + 10 : hip + swing;
      const kneeY = crouched ? -10 : airborne ? -13 : -12;
      const footX = crouched ? hip + 14 : hip + swing * 1.5;
      const footY = airborne ? -5 - sign * 3 : -2;
      ctx.strokeStyle = sign < 0 ? colors.accentDark : colors.accent; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(hip, crouched ? -16 : -23); ctx.lineTo(kneeX, kneeY); ctx.lineTo(footX, footY); ctx.lineTo(footX + 8, footY); ctx.stroke();
    }
    ctx.restore();
  }

  function drawObstacle(obstacle: Obstacle) {
    if (obstacle.x < visibleWidth) {
      ctx.save(); ctx.fillStyle = colors.ink; ctx.font = 'bold 13px monospace'; ctx.textAlign = 'center';
      ctx.fillText(obstacle.kind === 'splice-arch' ? '↓ DUCK' : '↑ JUMP', obstacle.x + obstacle.width / 2, obstacle.y - 18); ctx.restore();
    }
    if (obstacle.kind === 'splice-arch') {
      // 1. Holographic GT-AG Splice-Junction Gateway Obstacle
      ctx.save();
      ctx.fillStyle = colors.ink;
      ctx.globalAlpha = 0.88;
      roundRect(obstacle.x, obstacle.y, obstacle.width, obstacle.height, 8);
      ctx.fill();

      // Splice gate pillar posts
      ctx.fillStyle = colors.accentDark;
      ctx.fillRect(obstacle.x + 6, obstacle.y + obstacle.height - 2, 7, 34);
      ctx.fillRect(obstacle.x + obstacle.width - 13, obstacle.y + obstacle.height - 2, 7, 34);

      // Glowing Intron Portal Bar (Amber-Gold)
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(obstacle.x + 10, obstacle.y + 7, obstacle.width - 20, 4);

      // Consensus base labels: 5' GT and 3' AG
      ctx.font = `bold 9px ${cssVar('--font-mono', 'monospace')}`;
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('GT', obstacle.x + 14, obstacle.y + 20);
      ctx.fillText('AG', obstacle.x + obstacle.width - 14, obstacle.y + 20);
      ctx.restore();
      return;
    }

    ctx.save();
    if (obstacle.kind === 'repeat-stack') {
      // 2. Tandem Repeat Microsatellite Monolith Obstacle
      ctx.fillStyle = colors.warmBg;
      ctx.strokeStyle = colors.warmBorder;
      ctx.lineWidth = 2;
      roundRect(obstacle.x, obstacle.y, obstacle.width, obstacle.height, 6);
      ctx.fill();
      ctx.stroke();

      // Horizontal STR base-pair bands
      ctx.fillStyle = colors.warmText;
      for (let y = obstacle.y + 8; y < obstacle.y + obstacle.height - 6; y += 12) {
        ctx.fillRect(obstacle.x + 6, y, obstacle.width - 12, 3.5);
      }
    } else {
      // 3. Genomic Variant Mutagen Block Obstacle
      ctx.fillStyle = colors.accentDark;
      ctx.strokeStyle = colors.accent;
      ctx.lineWidth = 2;
      roundRect(obstacle.x, obstacle.y, obstacle.width, obstacle.height, 6);
      ctx.fill();
      ctx.stroke();

      // Warning hazard stripes & core
      ctx.fillStyle = colors.onAccent;
      ctx.globalAlpha = 0.75;
      ctx.fillRect(obstacle.x + 6, obstacle.y + 8, obstacle.width - 12, 3.5);
      ctx.fillRect(obstacle.x + 6, obstacle.y + obstacle.height - 12, obstacle.width - 12, 3.5);

      // Central variant delta symbol
      ctx.font = `bold 10px ${cssVar('--font-mono', 'monospace')}`;
      ctx.fillStyle = '#fef08a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('VAR', obstacle.x + obstacle.width / 2, obstacle.y + obstacle.height / 2);
    }
    ctx.restore();
  }

  function statusMessage(): string {
    if (state.status === 'ready') return 'Ready when you are.';
    if (state.status === 'over') return `Run over · ${state.score} bp`;
    if (paused) return 'Paused';
    return 'Running';
  }

  function cardView(): CardView | null {
    if (state.status === 'playing' && !paused) return null;
    if (state.status === 'ready')
      return { state: 'ready', title: 'Ready to run?', detail: 'Jump the blocks. Duck the arches.', primary: 'Start' };
    if (state.status === 'playing')
      return { state: 'paused', title: 'Paused', detail: 'Resume when you are ready.', primary: 'Resume' };
    const { x, width } = playerHitbox(state);
    const hit = state.obstacles.find((o) => o.x < x + width + 8 && o.x + o.width > x - 8);
    return {
      state: 'over',
      title: newBest ? 'New best!' : 'Run over',
      detail: modeSelect?.value === 'practice' ? 'Practice runs are not ranked.' : '',
      primary: 'Play again',
      facts: [['Distance', `${state.score} bp`], ['Best', `${best} bp`]],
      tip: hit?.kind === 'splice-arch' ? 'Duck under an arch before it reaches you.' : 'Jump a block when it is about two strides away.',
    };
  }

  function updateHud() {
    setLabel(scoreEl, String(state.score));
    setLabel(bestEl, String(best));
    setLabel(speedEl, String(Math.round(state.speed)));
    card.show(cardView());
    const message = shareMessage || (modeSelect?.value === 'practice' ? 'Unranked practice · ' : '') + statusMessage();
    if (statusEl && statusEl.textContent !== message) statusEl.textContent = message;
    if (soundBtn) { setButtonLabel(soundBtn, soundEnabled ? 'Sound on' : 'Sound off'); soundBtn.setAttribute('aria-pressed', String(soundEnabled)); }
    if (pauseBtn) {
      pauseBtn.disabled = state.status !== 'playing';
      pauseBtn.dataset.active = paused ? 'true' : 'false';
      setButtonLabel(pauseBtn, paused ? 'Resume' : 'Pause');
    }
  }

  function tickOnce() {
    engineStep(state, rng, STEP_MS);
    if (modeSelect?.value !== 'practice' && state.score > best) {
      best = state.score;
      newBest = true;
      writeBest(best);
    }
    if (state.status !== 'playing') {
      paused = false;
      endedAt = performance.now();
    }

    const dt = STEP_MS / 1000;
    // Ground slide friction sparks while ducking
    if (!reducedMotion && state.status === 'playing' && state.runner.grounded && state.runner.ducking) {
      if (Math.random() < 0.45) {
        particles.push({
          x: state.runner.x + 25 + Math.random() * 25,
          y: state.runner.y - 2,
          vx: -(state.speed * 0.35 + Math.random() * 40),
          vy: -(Math.random() * 30 + 10),
          color: Math.random() < 0.5 ? '#fbbf24' : '#f59e0b',
          size: 1.5 + Math.random() * 1.5,
          life: 0.25,
          maxLife: 0.25,
        });
      }
    }

    // Milestone celebration every 100 bp
    const milestone = Math.floor(state.score / 100);
    if (milestone > lastMilestone && state.status === 'playing') {
      lastMilestone = milestone;
      popups.push({
        x: state.runner.x + 35,
        y: state.runner.y - 80,
        text: `${milestone * 100} BP MILESTONE!`,
        color: '#f59e0b',
        life: 1.2,
        maxLife: 1.2,
      });
      // Starburst particles
      const milestoneColors = ['#10b981', '#38bdf8', '#f59e0b', '#a855f7', '#fbbf24'];
      for (let i = 0; !reducedMotion && i < 18; i++) {
        const a = (i / 18) * Math.PI * 2;
        const sp = 40 + Math.random() * 80;
        particles.push({
          x: state.runner.x + 30,
          y: state.runner.y - 40,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp - 30,
          color: milestoneColors[i % milestoneColors.length],
          size: 2 + Math.random() * 2,
          life: 0.6,
          maxLife: 0.6,
        });
      }
    }

    // Update particles and popups
    for (const p of particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 200 * dt;
      p.life -= dt;
    }
    for (let i = particles.length - 1; i >= 0; i--) {
      if (particles[i].life <= 0) particles.splice(i, 1);
    }
    for (const p of popups) {
      p.y -= 25 * dt;
      p.life -= dt;
    }
    for (let i = popups.length - 1; i >= 0; i--) {
      if (popups[i].life <= 0) popups.splice(i, 1);
    }
  }

  function frame(ts: number) {
    raf = requestAnimationFrame(frame);
    if (paused) {
      last = ts;
      render();
      updateHud();
      return;
    }
    if (!last) last = ts;
    acc = Math.min(200, acc + Math.max(0, ts - last));
    last = ts;
    let guard = 0;
    while (acc >= STEP_MS && state.status === 'playing' && guard++ < 12) {
      acc -= STEP_MS;
      tickOnce();
    }
    render();
    updateHud();
  }

  function restart(startNow = true, sameSeed = false) {
    shareMessage = '';
    window.clearTimeout(duckReleaseTimer);
    duckReleaseTimer = 0;
    particles.length = 0;
    popups.length = 0;
    lastMilestone = 0;
    if (!sameSeed) seed = freshSeed();
    rng = mulberry32(seed);
    Object.assign(state, createGame(modeSelect?.value === 'practice' ? { startSpeed: 240, maxSpeed: 420, speedRamp: 4 } : {}, rng));
    paused = false;
    newBest = false;
    last = 0;
    acc = 0;
    if (startNow) {
      start(state);
      canvas.focus({ preventScroll: true });
    }
    render();
    updateHud();
  }

  function doJump() {
    if (state.status === 'over') return;
    if (paused) paused = false;
    shareMessage = '';
    if (jump(state)) tone();
    render();
    updateHud();
  }

  function doDuck() {
    if (state.status === 'over') return;
    if (paused) paused = false;
    duck(state);
    render();
    updateHud();
  }

  function doReleaseDuck() {
    releaseDuck(state);
    render();
    updateHud();
  }

  function togglePause() {
    if (state.status !== 'playing') return;
    paused = !paused;
    if (!paused) {
      last = 0;
      canvas.focus({ preventScroll: true });
    }
    updateHud();
  }

  function onPrimary() {
    if (state.status === 'playing') togglePause();
    else restart(true, state.status === 'ready');
  }

  function pulseDuck() {
    doDuck();
    window.clearTimeout(duckReleaseTimer);
    duckReleaseTimer = window.setTimeout(() => {
      doReleaseDuck();
      duckReleaseTimer = 0;
    }, 420);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (isInteractive(event.target)) return;
    const key = event.key.toLowerCase();
    if (state.status === 'over') {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      if (restartsRun(event, performance.now() - endedAt)) restart(true);
      return;
    }
    if (event.key === 'ArrowUp' || key === 'w' || event.key === ' ') {
      event.preventDefault();
      if (event.repeat) return;
      doJump();
    } else if (event.key === 'ArrowDown' || key === 's') {
      // Nothing to duck yet: before the run, Down still scrolls the page.
      if (state.status === 'ready') return;
      event.preventDefault();
      doDuck();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      onPrimary();
    } else if (key === 'p') {
      event.preventDefault();
      togglePause();
    }
  }

  function onKeyUp(event: KeyboardEvent) {
    if (isInteractive(event.target)) return;
    const key = event.key.toLowerCase();
    if (event.key === 'ArrowDown' || key === 's') {
      if (state.status !== 'playing') return;
      event.preventDefault();
      doReleaseDuck();
    }
  }

  let touchStart: { x: number; y: number } | null = null;
  function onTouchStart(event: TouchEvent) {
    const touch = event.changedTouches[0];
    touchStart = { x: touch.clientX, y: touch.clientY };
  }

  function onTouchMove(event: TouchEvent) {
    event.preventDefault();
  }

  function onTouchEnd(event: TouchEvent) {
    if (!touchStart) return;
    event.preventDefault();
    const touch = event.changedTouches[0];
    const dx = touch.clientX - touchStart.x;
    const dy = touch.clientY - touchStart.y;
    const adx = Math.abs(dx);
    const ady = Math.abs(dy);
    touchStart = null;
    if (Math.max(adx, ady) < 22 || dy < -24) {
      doJump();
    } else if (dy > 24 && ady > adx) {
      pulseDuck();
    }
  }

  const onCanvasClick = () => doJump();

  function onRestart() {
    restart(true);
  }

  function onDuckPointerDown(event: PointerEvent) {
    event.preventDefault();
    duckBtn?.setPointerCapture(event.pointerId);
    doDuck();
  }

  function onDuckPointerUp(event: PointerEvent) {
    if (duckBtn?.hasPointerCapture(event.pointerId)) duckBtn.releasePointerCapture(event.pointerId);
    doReleaseDuck();
  }

  function onDuckButtonKeyDown(event: KeyboardEvent) {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    doDuck();
  }

  function onDuckButtonKeyUp(event: KeyboardEvent) {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    doReleaseDuck();
  }

  function onTheme() {
    colors = readColors();
    render();
  }

  function onHide() {
    if (document.hidden && state.status === 'playing') {
      paused = true;
      releaseDuck(state); state.jumpBufferedMs = 0; acc = 0; touchStart = null;
      updateHud();
    }
  }

  function onBlur() {
    if (state.status === 'playing') {
      paused = true;
      releaseDuck(state); state.jumpBufferedMs = 0; acc = 0; touchStart = null;
      updateHud();
    }
  }

  const keySurface: EventTarget = canvas.closest('[data-game-root]') ?? window;
  keySurface.addEventListener('keydown', onKeyDown as EventListener);
  const onRetry = () => restart(true, true);
  const onMode = () => restart(false, true);
  const onCancel = () => { touchStart = null; doReleaseDuck(); };
  const onMotion = () => { reducedMotion = motionQuery.matches; if (reducedMotion) particles.length = 0; };
  const onShare = async () => {
    const url = new URL(`/games/dino-run/?seed=${seed}&mode=${modeSelect?.value === 'practice' ? 'practice' : 'ranked'}`, location.origin).href;
    const text = `Dino Run · ${state.score} points${modeSelect?.value === 'practice' ? ' (unranked practice)' : ''} · ${url}`;
    try { await navigator.clipboard.writeText(text); shareMessage = 'Seeded challenge copied'; } catch { shareMessage = `Challenge seed: ${seed} · ${url}`; }
    if (canvas.isConnected) updateHud();
  };
  const onSound = () => { soundEnabled = !soundEnabled; try { localStorage.setItem('khc-dino-sound', soundEnabled ? 'on' : 'off'); } catch {} updateHud(); };
  soundBtn?.addEventListener('click', onSound);
  retryBtn?.addEventListener('click', onRetry);
  modeSelect?.addEventListener('change', onMode);
  shareBtn?.addEventListener('click', onShare);
  motionQuery.addEventListener('change', onMotion);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('touchstart', onTouchStart, { passive: true });
  canvas.addEventListener('touchmove', onTouchMove, { passive: false });
  canvas.addEventListener('touchend', onTouchEnd, { passive: false });
  canvas.addEventListener('touchcancel', onCancel);
  canvas.addEventListener('click', onCanvasClick);
  pauseBtn?.addEventListener('click', togglePause);
  restartBtn?.addEventListener('click', onRestart);
  jumpBtn?.addEventListener('click', doJump);
  duckBtn?.addEventListener('pointerdown', onDuckPointerDown);
  duckBtn?.addEventListener('pointerup', onDuckPointerUp);
  duckBtn?.addEventListener('pointercancel', onDuckPointerUp);
  duckBtn?.addEventListener('pointerleave', onDuckPointerUp);
  duckBtn?.addEventListener('keydown', onDuckButtonKeyDown);
  duckBtn?.addEventListener('keyup', onDuckButtonKeyUp);
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('blur', onBlur);
  document.addEventListener('khc:theme-change', onTheme);
  ro.observe(canvas);

  resize();
  updateHud();
  raf = requestAnimationFrame(frame);

  window.__dinoRunInstances = (window.__dinoRunInstances ?? 0) + 1;
  window.__dinoRun = {
    state: () => state,
    status: () => state.status,
    score: () => state.score,
    best: () => best,
    jump: () => doJump(),
    duck: () => doDuck(),
    releaseDuck: () => doReleaseDuck(),
    restart: () => restart(true),
    pause: () => {
      paused = true;
      updateHud();
    },
    resume: () => {
      paused = false;
      last = 0;
      updateHud();
    },
    tick: (frames = 1) => {
      if (state.status === 'ready') start(state);
      for (let i = 0; i < frames && state.status === 'playing'; i++) tickOnce();
      render();
      updateHud();
    },
    isRunning: () => raf !== 0 && state.status === 'playing' && !paused,
  };

  function destroy() {
    cancelAnimationFrame(raf);
    soundBtn?.removeEventListener('click', onSound);
    void audio?.close().catch(() => {});
    raf = 0;
    card.destroy();
    window.clearTimeout(duckReleaseTimer);
    ro.disconnect();
    keySurface.removeEventListener('keydown', onKeyDown as EventListener);
    retryBtn?.removeEventListener('click', onRetry);
    modeSelect?.removeEventListener('change', onMode);
    shareBtn?.removeEventListener('click', onShare);
    motionQuery.removeEventListener('change', onMotion);
    window.removeEventListener('keyup', onKeyUp);
    canvas.removeEventListener('touchstart', onTouchStart);
    canvas.removeEventListener('touchmove', onTouchMove);
    canvas.removeEventListener('touchend', onTouchEnd);
    canvas.removeEventListener('touchcancel', onCancel);
    canvas.removeEventListener('click', onCanvasClick);
    pauseBtn?.removeEventListener('click', togglePause);
    restartBtn?.removeEventListener('click', onRestart);
    jumpBtn?.removeEventListener('click', doJump);
    duckBtn?.removeEventListener('pointerdown', onDuckPointerDown);
    duckBtn?.removeEventListener('pointerup', onDuckPointerUp);
    duckBtn?.removeEventListener('pointercancel', onDuckPointerUp);
    duckBtn?.removeEventListener('pointerleave', onDuckPointerUp);
    duckBtn?.removeEventListener('keydown', onDuckButtonKeyDown);
    duckBtn?.removeEventListener('keyup', onDuckButtonKeyUp);
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('khc:theme-change', onTheme);
    delete canvas.dataset.dinoReady;
    window.__dinoRunInstances = Math.max(0, (window.__dinoRunInstances ?? 1) - 1);
    if (window.__dinoRun && window.__dinoRunInstances === 0) delete window.__dinoRun;
  }

  return { destroy };
}
