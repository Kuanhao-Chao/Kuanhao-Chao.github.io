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

/** Saves of the version before. Both Proofreaders were one game until its version 2. */
const olderKeys = (game: ArcadeGame, kind: '' | 'settings-', version: number) => [
  `khc-arcade-${game}-${kind}v${version}`,
  ...(game === 'proofreader-classic' && version === 2 ? [`khc-arcade-proofreader-${kind}v2`] : []),
];
const firstOf = (keys: string[], read: Read) => keys.map(read).find((value) => value !== null) ?? null;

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
      const { cleared, unlocked } = decodeProgress(firstOf(olderKeys(game, '', version - 1), read), version - 1);
      if (cleared.length) stored = write(keys.progress, JSON.stringify({ version, unlocked, cleared, records: {} }));
    }
    if (read(keys.settings) === null) {
      let old: unknown = null;
      try {
        old = JSON.parse(firstOf(olderKeys(game, 'settings-', version - 1), read) ?? 'null');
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
    for (const key of olderKeys(game, '', version))
      for (const record of Object.values(decodeProgress(read(key), version).records)) scores.push(record.score);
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
