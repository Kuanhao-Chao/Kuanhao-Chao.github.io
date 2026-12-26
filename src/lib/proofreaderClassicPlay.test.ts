import { describe, expect, it } from 'vitest';
import { CAMPAIGNS, type RunOptions } from './arcade';
import { createGame, start, step, turnBy, type StepInput } from './proofreaderClassic';
import { driveProofreaderClassic } from '../../scripts/lib/proofreaderClassicAgent.mjs';

function play(options: RunOptions, seconds: number, pace = 4) {
  const game = createGame(options.seed, options);
  const input: StepInput = { forward: 0, strafe: 0, turn: 0, fire: false, pulse: false };
  start(game);
  return driveProofreaderClassic({
    seconds, pace,
    // Only the four things it uses.
    api: {
      state: () => game,
      turn: (angle: number) => turnBy(game, angle),
      setInput: (more: Partial<StepInput>) => Object.assign(input, more),
      tick: (count: number) => { for (let i = 0; i < count; i++) step(game, 1 / 120, input); },
    } as unknown as NonNullable<Window['__proofreaderClassic']>,
  });
}
const mission = (stage: number, difficulty: RunOptions['difficulty']): RunOptions =>
  ({ mode: 'campaign', stage, difficulty, seed: CAMPAIGNS['proofreader-classic'][stage - 1].seed });

describe('a scripted player that only turns, walks and fires', () => {
  for (const difficulty of ['standard', 'expert'] as const)
    it.each([1, 2, 3, 4, 5, 6])(`finishes mission %i on ${difficulty}`, (stage) => {
      // Slower and quicker hands. One of them has to manage it on Expert, and all of them on Standard.
      const runs = [3, 4, 6, 8, 12].map((pace) => play(mission(stage, difficulty), 400, pace));
      const won = runs.filter((run) => run.status === 'won').length;
      expect(won, JSON.stringify(runs)).toBeGreaterThanOrEqual(difficulty === 'standard' ? 5 : 1);
    }, 60_000);
});
