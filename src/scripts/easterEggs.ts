/**
 * Universal Easter Eggs Hub.
 *
 * Coordinates keyword listening, Konami code sequence, custom events,
 * and lifecycle management for all website interactive secrets:
 * - ✂️ CRISPR-Cas9 Molecular Scissors
 * - 🌌 Zero-Gravity DOM Physics
 * - 📺 1988 NIH Supercomputer CRT Mode
 * - 🧬 Ribosome mRNA Translation Rush
 * - 🎹 DNA Polyphonic Synthesizer
 * - 🌧️ Matrix DNA Rain
 */
import { extras, stopExtras, type Phosphor } from './extras';

const KONAMI_CODE = [
  'ArrowUp',
  'ArrowUp',
  'ArrowDown',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ArrowLeft',
  'ArrowRight',
  'b',
  'a',
];

const KEYWORD_MAP: Record<string, () => unknown> = {
  motif: () => window.dispatchEvent(new CustomEvent('khc:toggle-motif-finale')),
  crispr: extras.crispr,
  cas9: extras.crispr,
  cut: extras.crispr,
  gravity: extras.zeroGravity,
  zerog: extras.zeroGravity,
  physics: extras.zeroGravity,
  antigravity: extras.zeroGravity,
  crt: () => extras.crt('amber'),
  retro: () => extras.crt('green'),
  '1988': () => extras.crt('amber'),
  fallout: () => extras.crt('green'),
  ribosome: extras.ribosome,
  splice: extras.ribosome,
  rush: extras.ribosome,
  synth: extras.synth,
  piano: extras.synth,
  music: extras.synth,
  chords: extras.synth,
  dna: extras.dnaRain,
  matrix: extras.dnaRain,
  rain: extras.dnaRain,
  helix: extras.dnaRain,
};

let charBuffer: string[] = [];
let konamiSequence: string[] = [];

function onGlobalKeyDown(e: KeyboardEvent) {
  // Ignore input if user is typing in form inputs
  const tag = (e.target as HTMLElement | null)?.tagName;
  const isInput =
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    (e.target as HTMLElement | null)?.isContentEditable;
  if (isInput) return;

  // 1. Keyword sequence detection
  if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
    charBuffer.push(e.key.toLowerCase());
    if (charBuffer.length > 25) charBuffer.shift();

    const typed = charBuffer.join('');
    for (const [kw, action] of Object.entries(KEYWORD_MAP)) {
      if (typed.endsWith(kw)) {
        charBuffer = [];
        konamiSequence = [];
        void action();
        return;
      }
    }
  }

  // 2. Konami code detection
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const expectedKey = KONAMI_CODE[konamiSequence.length];

  if (
    key === expectedKey ||
    (expectedKey && expectedKey.length === 1 && key === expectedKey.toLowerCase())
  ) {
    konamiSequence.push(expectedKey);
    if (konamiSequence.length === KONAMI_CODE.length) {
      konamiSequence = [];
      charBuffer = [];
      void extras.dnaRain();
    }
  } else {
    konamiSequence = key === KONAMI_CODE[0] ? [KONAMI_CODE[0]] : [];
  }
}

export function initEasterEggs(): () => void {
  const onCrispr = () => void extras.crispr();
  const onZeroG = () => void extras.zeroGravity();
  const onCrt = (e: CustomEvent<{ mode?: 'off' | Phosphor }>) =>
    void (e.detail?.mode === 'off' ? extras.crtOff() : extras.crt(e.detail?.mode || 'amber'));
  const onRibosome = () => void extras.ribosome();
  const onSynth = () => void extras.synth();
  const onDnaRain = () => void extras.dnaRain();

  window.addEventListener('keydown', onGlobalKeyDown);
  window.addEventListener('khc:start-crispr', onCrispr as EventListener);
  window.addEventListener('khc:start-zerog', onZeroG as EventListener);
  window.addEventListener('khc:start-crt', onCrt as EventListener);
  window.addEventListener('khc:start-ribosome', onRibosome as EventListener);
  window.addEventListener('khc:start-synth', onSynth as EventListener);
  window.addEventListener('khc:start-dna-rain', onDnaRain as EventListener);

  return () => {
    window.removeEventListener('keydown', onGlobalKeyDown);
    window.removeEventListener('khc:start-crispr', onCrispr as EventListener);
    window.removeEventListener('khc:start-zerog', onZeroG as EventListener);
    window.removeEventListener('khc:start-crt', onCrt as EventListener);
    window.removeEventListener('khc:start-ribosome', onRibosome as EventListener);
    window.removeEventListener('khc:start-synth', onSynth as EventListener);
    window.removeEventListener('khc:start-dna-rain', onDnaRain as EventListener);

    stopExtras();
  };
}
