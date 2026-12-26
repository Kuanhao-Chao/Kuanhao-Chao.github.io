/** Which key holds which save, and how a save moves to a new version without being changed. */
import { decodeProgress, rulesVersion, type ArcadeGame } from './arcade';

export function arcadeStorageKeys(game: ArcadeGame) {
  const version = rulesVersion(game);
  return {
    progress: `khc-arcade-${game}-v${version}`,
    settings: `khc-arcade-${game}-settings-v${version}`,
  };
}

type Read = (key: string) => string | null;
type Write = (key: string, value: string) => boolean;

function classicSettings(value: Record<string, unknown>) {
  const clean: Record<string, unknown> = {};
  for (const key of ['sound', 'assist', 'toggle'])
    if (typeof value[key] === 'boolean') clean[key] = value[key];
  for (const [key, min, max] of [
    ['volume', 0, 1],
    ['palette', 0, 3],
    ['speed', 0.5, 1],
    ['sensitivity', 0.5, 2],
    ['deadZone', 4, 24],
  ] as const) {
    const n = value[key];
    if (
      typeof n === 'number' &&
      Number.isFinite(n) &&
      n >= min &&
      n <= max &&
      (key !== 'palette' || Number.isInteger(n))
    )
      clean[key] = n;
  }
  if (value.bindings && typeof value.bindings === 'object' && !Array.isArray(value.bindings)) {
    const bindings: Record<string, string> = {};
    for (const action of [
      'forward',
      'back',
      'left',
      'right',
      'turnLeft',
      'turnRight',
      'fire',
      'pulse',
    ]) {
      const key = (value.bindings as Record<string, unknown>)[action];
      if (typeof key !== 'string' || !key.length || key.length > 20) continue;
      const normalized = key.length === 1 ? key.toLowerCase() : key;
      if (!['Escape', 'Enter', 'Tab', 'p'].includes(normalized)) bindings[action] = normalized;
    }
    if (Object.keys(bindings).length) clean.bindings = bindings;
  }
  return clean;
}

/** When a game's rules change, its missions stay unlocked and its settings stay set. Records start
 * afresh, because old scores were made on other maps. The older save is only ever read.
 * Returns false when the browser would not store them (the adapter keeps a memory fallback). */
export function carrySaves(game: ArcadeGame, read: Read, write: Write): boolean {
  const version = rulesVersion(game),
    keys = arcadeStorageKeys(game);
  if (version <= 2) return true;
  try {
    let stored = true;
    if (read(keys.progress) === null) {
      const { cleared, unlocked } = decodeProgress(read(`khc-arcade-${game}-v${version - 1}`), version - 1);
      if (cleared.length) stored = write(keys.progress, JSON.stringify({ version, unlocked, cleared, records: {} }));
    }
    if (read(keys.settings) === null) {
      let old: unknown = null;
      try {
        old = JSON.parse(read(`khc-arcade-${game}-settings-v${version - 1}`) ?? 'null');
      } catch {}
      // The adapter checks every field as it reads them, so the object is copied as it is.
      if (old && typeof old === 'object' && !Array.isArray(old)) stored = write(keys.settings, JSON.stringify(old)) && stored;
    }
    return stored;
  } catch {
    return false;
  }
}

/** The best score from every version before this one. */
export function earlierBest(game: ArcadeGame, read: Read): number {
  const scores = [Number(read('khc-proofreader-best')) || 0];
  for (let version = 2; version < rulesVersion(game); version++)
    for (const record of Object.values(decodeProgress(read(`khc-arcade-${game}-v${version}`), version).records)) scores.push(record.score);
  const best = Math.max(...scores);
  return Number.isFinite(best) && best > 0 ? best : 0;
}

/** Jetpack Joyride left the shared arcade in December 2026. Its two older bests are read, never written. */
export function earlierJetpackBest(read: Read): number {
  const records = Object.values(decodeProgress(read('khc-arcade-jetpack-v2'), 2).records);
  return Math.max(0, Number(read('khc-jetpack-joyride-best')) || 0, ...records.map((record) => record.score));
}

/** Snake left it too. Its best came from its Classic and Motif Hunt runs, and from the first version. */
export function earlierSnakeBest(read: Read): number {
  const records = [2, 1].flatMap((version) => Object.values(decodeProgress(read(`khc-arcade-snake-v${version}`), version).records));
  return Math.max(0, Number(read('khc-snake-best')) || 0, ...records.map((record) => record.score));
}

/** Copy only into absent keys; never remove, overwrite or merge saves from either edition.
 * Returns false only when storage could not be read/written (the adapter keeps a memory fallback).
 */
export function copyClassicSaves(read: Read, write: Write): boolean {
  const keys = arcadeStorageKeys('proofreader-classic');
  let available = true;
  for (const kind of ['progress', 'settings'] as const) {
    try {
      if (read(keys[kind]) !== null) continue;
      const raw = read(
        kind === 'progress' ? 'khc-arcade-proofreader-v2' : 'khc-arcade-proofreader-settings-v2'
      );
      if (raw === null) continue;
      let value: unknown;
      try {
        value = JSON.parse(raw);
      } catch {
        continue;
      }
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
      const object = value as Record<string, unknown>;
      if (kind === 'progress' && object.version !== 2) continue;
      const clean = kind === 'progress' ? decodeProgress(raw, 2) : classicSettings(object);
      if (kind === 'settings' && !Object.keys(clean).length) continue;
      if (!write(keys[kind], JSON.stringify(clean))) available = false;
    } catch {
      available = false;
    }
  }
  return available;
}
