/**
 * The hidden extras (CRISPR scissors, zero gravity, the CRT screen, …), each downloaded the first
 * time it is started. Both ways in use this list: typed keywords (`easterEggs.ts`) and the command
 * palette.
 */
export type Phosphor = 'amber' | 'green' | 'cyan';

/** How to stop what has been started, so that leaving a page downloads nothing. */
const stops = new Set<() => void>();
const started = (stop: () => void) => void stops.add(stop);

export const extras = {
  async crispr() {
    const { startCrisprMode, stopCrisprMode } = await import('./crisprMode');
    started(stopCrisprMode);
    startCrisprMode();
  },
  async zeroGravity() {
    const { startZeroGravity, stopZeroGravity } = await import('./domPhysics');
    started(stopZeroGravity);
    startZeroGravity();
  },
  async crt(phosphor: Phosphor = 'amber') {
    const { startCrtMode, stopCrtMode } = await import('./retroCrt');
    started(stopCrtMode);
    startCrtMode(phosphor);
  },
  async crtOff() {
    const { stopCrtMode } = await import('./retroCrt');
    stopCrtMode();
  },
  async ribosome() {
    const { openRibosomeGame, closeRibosomeGame } = await import('./ribosomeGameVisualizer');
    started(closeRibosomeGame);
    openRibosomeGame();
  },
  async synth() {
    const { startDnaSynth, stopDnaSynth } = await import('./dnaSynth');
    started(stopDnaSynth);
    startDnaSynth();
  },
  async dnaRain() {
    const { startDnaRain } = await import('./dnaRain');
    startDnaRain();
  },
};

export function stopExtras(): void {
  for (const stop of stops) stop();
  stops.clear();
}
