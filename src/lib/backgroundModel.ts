/** Pure preferences and shared coordinates used by the ambient scenes and their demos. */
export type BackgroundScene = 'diffusion' | 'cells' | 'morph' | 'off';
export type BackgroundMotion = 'ambient' | 'calm' | 'paused';
export interface BackgroundPreference {
  scene: BackgroundScene;
  motion: BackgroundMotion;
}
export const BACKGROUND_KEY = 'khc-background-v1';
export const SCENES = ['diffusion', 'cells', 'morph', 'off'] as const;
export const MOTIONS = ['ambient', 'calm', 'paused'] as const;
/**
 * What a visitor with no saved choice sees: dust behind the portrait on the homepage, and plain pages
 * everywhere else. The visible names live with the controls.
 */
export const DEFAULT_SCENE: BackgroundScene = 'diffusion';
/**
 * Which default a visitor has already been given. The site saves the default it applies, so a saved
 * scene alone cannot say whether anybody chose it. Each release that changes the default changes this
 * string, and moves the visitors who still have the old one, once:
 *
 * - before `sequence-function-1` the default was Cells, so a saved Cells moves;
 * - under `sequence-function-1` it was Sequence → Function, so that moves, and a saved Cells was
 *   picked by hand and stays.
 *
 * Off and the saved motion are never touched. SiteBackground.astro repeats this rule inline.
 */
export const BACKGROUND_DEFAULT_KEY = 'khc-background-default';
export const DEFAULT_SCENE_VERSION = 'diffusion-1';
const PREVIOUS_VERSION = 'sequence-function-1';

export function resolveBackground(
  raw: string | null,
  legacy: string | null,
  seenDefault: string | null
): BackgroundPreference {
  try {
    const value = JSON.parse(raw || 'null');
    if (value && MOTIONS.includes(value.motion)) {
      let scene: BackgroundScene = SCENES.includes(value.scene) ? value.scene : DEFAULT_SCENE;
      const untouched =
        seenDefault !== DEFAULT_SCENE_VERSION &&
        (scene === 'morph' || (scene === 'cells' && seenDefault !== PREVIOUS_VERSION));
      if (untouched) scene = DEFAULT_SCENE;
      return { scene, motion: value.motion };
    }
  } catch {
    /* Invalid or old storage falls back to the legacy preference. */
  }
  return {
    scene: legacy === 'off' ? 'off' : DEFAULT_SCENE,
    motion: legacy === 'calm' ? 'calm' : 'ambient',
  };
}

export function backgroundRouteAllowed(path: string): boolean {
  return !/^\/(?:lab|games|nn-lab|shorkie-lab|algorithms|terminal|chromatin|sonic-genome)(?:\/|$)/.test(
    path
  );
}

export interface Point {
  x: number;
  y: number;
}
