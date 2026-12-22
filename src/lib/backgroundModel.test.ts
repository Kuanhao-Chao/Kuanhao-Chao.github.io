import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BACKGROUND_DEFAULT_KEY,
  BACKGROUND_KEY,
  DEFAULT_SCENE,
  DEFAULT_SCENE_VERSION,
  SCENES,
  backgroundRouteAllowed,
  resolveBackground,
} from './backgroundModel';

// The flag once this release has run: whatever is saved from then on is a choice.
const SEEN = DEFAULT_SCENE_VERSION;
// The flag the previous release wrote, when Sequence → Function became the default.
const PREVIOUS = 'sequence-function-1';

describe('background preferences', () => {
  it('opens on Diffusion, and the older scenes stay selectable', () => {
    expect(DEFAULT_SCENE).toBe('diffusion');
    expect(SCENES).toEqual(expect.arrayContaining(['morph', 'cells', 'off']));
    expect(SCENES).toContain(DEFAULT_SCENE);
    expect(resolveBackground(null, null, null)).toEqual({ scene: 'diffusion', motion: 'ambient' });
    expect(resolveBackground(null, null, SEEN)).toEqual({ scene: 'diffusion', motion: 'ambient' });
  });
  it('migrates a retired Flow scene to the default while preserving saved Calm motion', () => {
    expect(resolveBackground('{"scene":"flow","motion":"calm"}', null, SEEN)).toEqual({
      scene: 'diffusion',
      motion: 'calm',
    });
  });
  it('migrates a retired Landscape scene to the default while preserving saved Paused motion', () => {
    expect(resolveBackground('{"scene":"landscape","motion":"paused"}', null, SEEN)).toEqual({
      scene: 'diffusion',
      motion: 'paused',
    });
  });
  it('prefers an unknown scene with valid Paused motion over the legacy Off choice', () => {
    expect(resolveBackground('{"scene":"future","motion":"paused"}', 'off', SEEN)).toEqual({
      scene: 'diffusion',
      motion: 'paused',
    });
  });
  it('validates saved choices and migrates legacy controls without importing Lab mode', () => {
    expect(resolveBackground(null, 'calm', SEEN)).toEqual({ scene: 'diffusion', motion: 'calm' });
    expect(resolveBackground('{broken', 'off', SEEN).scene).toBe('off');
    expect(resolveBackground('{"scene":"lab","motion":"fast"}', 'lab', SEEN)).toEqual({
      scene: 'diffusion',
      motion: 'ambient',
    });
    expect(resolveBackground('{"scene":"landscape","motion":"paused"}', 'off', SEEN)).toEqual({
      scene: 'diffusion',
      motion: 'paused',
    });
  });
  it('preserves every supported scene and motion combination once the default has applied', () => {
    for (const scene of ['diffusion', 'cells', 'morph', 'off']) {
      for (const motion of ['ambient', 'calm', 'paused']) {
        expect(resolveBackground(JSON.stringify({ scene, motion }), 'off', SEEN)).toEqual({
          scene,
          motion,
        });
      }
    }
  });
  it('uses legacy choices only when saved motion is invalid or storage is malformed', () => {
    expect(resolveBackground(null, 'off', SEEN)).toEqual({ scene: 'off', motion: 'ambient' });
    expect(resolveBackground('{broken', 'calm', SEEN)).toEqual({ scene: 'diffusion', motion: 'calm' });
    expect(resolveBackground('{"scene":"morph","motion":"fast"}', 'off', SEEN)).toEqual({
      scene: 'off',
      motion: 'ambient',
    });
    expect(resolveBackground('null', null, SEEN)).toEqual({ scene: 'diffusion', motion: 'ambient' });
  });
});

describe('moving visitors to the new default, once', () => {
  const saved = (scene: string, motion: string) => JSON.stringify({ scene, motion });
  const MOTION = ['ambient', 'calm', 'paused'];
  it('moves a saved Sequence → Function, which every visitor had by default, keeping the motion', () => {
    for (const motion of MOTION)
      for (const seen of [null, PREVIOUS])
        expect(resolveBackground(saved('morph', motion), null, seen)).toEqual({
          scene: 'diffusion',
          motion,
        });
  });
  it('keeps a Cells chosen while Sequence → Function was the default', () => {
    for (const motion of MOTION)
      expect(resolveBackground(saved('cells', motion), null, PREVIOUS)).toEqual({
        scene: 'cells',
        motion,
      });
  });
  it('moves a Cells saved before that, when it was the default itself', () => {
    for (const seen of [null, '', 'sequence-function-0'])
      expect(resolveBackground(saved('cells', 'calm'), null, seen)).toEqual({
        scene: 'diffusion',
        motion: 'calm',
      });
  });
  it('keeps anything chosen after the move', () => {
    for (const scene of ['morph', 'cells'])
      expect(resolveBackground(saved(scene, 'calm'), null, SEEN)).toEqual({ scene, motion: 'calm' });
  });
  it('never turns a background back on or restarts a paused one', () => {
    for (const seen of [null, PREVIOUS, SEEN]) {
      expect(resolveBackground(saved('off', 'calm'), null, seen).scene).toBe('off');
      expect(resolveBackground(saved('morph', 'paused'), null, seen).motion).toBe('paused');
    }
  });
  it('does not turn a legacy cell mode into Cells either way', () => {
    // The legacy key only ever recorded a motion (and Off); it never chose a scene.
    for (const seen of [null, SEEN])
      expect(resolveBackground(null, 'calm', seen)).toEqual({ scene: 'diffusion', motion: 'calm' });
  });
  it('names the flag key and version in one place', () => {
    expect(BACKGROUND_KEY).toBe('khc-background-v1');
    expect(BACKGROUND_DEFAULT_KEY).toBe('khc-background-default');
    expect(DEFAULT_SCENE_VERSION).toBe('diffusion-1');
  });
});

describe('the pre-hydration script and resolveBackground are one rule', () => {
  // An inline script cannot import, so SiteBackground.astro carries the rule written out by hand.
  // Run its own text against the pure function over every input that distinguishes them.
  const source = readFileSync('src/components/SiteBackground.astro', 'utf8');
  const script = /<script is:inline>([\s\S]*?)<\/script>/.exec(source)?.[1] ?? '';
  const runInline = (raw: string | null, legacy: string | null, seen: string | null) => {
    const store: Record<string, string | null> = {
      [BACKGROUND_KEY]: raw,
      'khc-cell-mode': legacy,
      [BACKGROUND_DEFAULT_KEY]: seen,
    };
    const dataset: Record<string, string> = {};
    new Function(
      'localStorage',
      'document',
      script
    )({ getItem: (key: string) => store[key] ?? null }, { documentElement: { dataset } });
    return { scene: dataset.backgroundScene, motion: dataset.backgroundMotion };
  };
  const raws = [
    null,
    '',
    '{broken',
    'null',
    '{"scene":"cells","motion":"ambient"}',
    '{"scene":"cells","motion":"calm"}',
    '{"scene":"cells","motion":"paused"}',
    '{"scene":"morph","motion":"calm"}',
    '{"scene":"morph","motion":"paused"}',
    '{"scene":"diffusion","motion":"calm"}',
    '{"scene":"division","motion":"paused"}',
    '{"scene":"off","motion":"paused"}',
    '{"scene":"flow","motion":"calm"}',
    '{"scene":"future","motion":"paused"}',
    '{"scene":"morph","motion":"fast"}',
    '{"scene":"cells"}',
  ];
  it('finds the script', () => {
    expect(script).toContain('khc-background-default');
    expect(script).toContain(DEFAULT_SCENE_VERSION);
  });
  it('agrees for every saved value, legacy mode and flag', () => {
    let cases = 0;
    for (const raw of raws)
      for (const legacy of [null, 'off', 'calm', 'ambient', 'lab'])
        for (const seen of [null, SEEN, PREVIOUS, 'sequence-function-0', '']) {
          expect(runInline(raw, legacy, seen), `${raw} / ${legacy} / ${seen}`).toEqual(
            resolveBackground(raw, legacy, seen)
          );
          cases += 1;
        }
    expect(cases).toBe(raws.length * 5 * 5);
  });
  it('never writes storage: initBackground persists, after hydration', () => {
    expect(script).not.toMatch(/setItem|removeItem/);
  });
});

describe('route policy', () => {
  it('keeps dedicated experiences independent without excluding ordinary articles', () => {
    for (const route of [
      '/lab/',
      '/games/snake/',
      '/nn-lab',
      '/shorkie-lab/genome/',
      '/terminal/',
      '/chromatin/',
      '/algorithms/',
    ])
      expect(backgroundRouteAllowed(route)).toBe(false);
    for (const route of [
      '/',
      '/posts/example/',
      '/deep_dives/statistical-genetics/',
      '/research/',
      '/laboratory-notes/',
    ])
      expect(backgroundRouteAllowed(route)).toBe(true);
  });
});
