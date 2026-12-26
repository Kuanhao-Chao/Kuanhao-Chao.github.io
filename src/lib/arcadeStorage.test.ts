import { describe, expect, it } from 'vitest';
import { arcadeStorageKeys, carrySaves, copyClassicSaves, earlierBest, earlierJetpackBest, earlierSnakeBest } from './arcadeStorage';
import { emptyProgress, recordResult, type RunOptions } from './arcade';

const run: RunOptions = { mode: 'campaign', stage: 1, difficulty: 'standard', seed: 2101 };
const progress = recordResult(emptyProgress(2), run, {
  won: true,
  score: 120,
  seconds: 25,
  medals: [true, true, false],
  detail: 'Clear',
});
const oldProgressKey = 'khc-arcade-proofreader-v2';
const oldSettingsKey = 'khc-arcade-proofreader-settings-v2';
const classic = arcadeStorageKeys('proofreader-classic');

function storage(entries: Record<string, string> = {}) {
  const data = new Map(Object.entries(entries));
  const writes: string[] = [];
  return {
    data,
    writes,
    read: (key: string) => data.get(key) ?? null,
    write: (key: string, value: string) => {
      writes.push(key);
      data.set(key, value);
      return true;
    },
  };
}

describe('Proofreader edition save isolation', () => {
  it('retains the existing 3D keys and gives Classic its own v2 keys', () => {
    expect(arcadeStorageKeys('proofreader')).toEqual({
      progress: 'khc-arcade-proofreader-v4',
      settings: 'khc-arcade-proofreader-settings-v4',
    });
    expect(classic).toEqual({
      progress: 'khc-arcade-proofreader-classic-v2',
      settings: 'khc-arcade-proofreader-classic-settings-v2',
    });
  });
  it('copies validated original-v2 progress once, without changing any source or 3D data', () => {
    const old = JSON.stringify({ ...progress, unlocked: 99 });
    const s = storage({
      [oldProgressKey]: old,
      [oldSettingsKey]: JSON.stringify({
        sound: false,
        palette: 0,
        speed: 0.8,
        assist: true,
        toggle: true,
        sensitivity: 1.2,
        deadZone: 12,
        bindings: { forward: 'i', pulse: 'f' },
      }),
      'khc-arcade-proofreader-v3': '3D records must be untouched',
      'khc-arcade-proofreader-settings-v3': '3D settings must be untouched',
    });
    const original = new Map(s.data);
    expect(copyClassicSaves(s.read, s.write)).toBe(true);
    expect(JSON.parse(s.read(classic.progress)!)).toEqual(progress);
    expect(JSON.parse(s.read(classic.settings)!)).toMatchObject({
      speed: 0.8,
      assist: true,
      bindings: { forward: 'i', pulse: 'f' },
    });
    for (const [key, value] of original) expect(s.read(key)).toBe(value);
    expect(s.writes).toEqual([classic.progress, classic.settings]);
    copyClassicSaves(s.read, s.write);
    expect(s.writes).toHaveLength(2);
  });
  it('never overwrites existing Classic keys, even if they are invalid', () => {
    const s = storage({
      [classic.progress]: '{',
      [classic.settings]: 'null',
      [oldProgressKey]: JSON.stringify(progress),
      [oldSettingsKey]: '{"sound":true}',
    });
    copyClassicSaves(s.read, s.write);
    expect(s.writes).toEqual([]);
    expect(s.read(classic.progress)).toBe('{');
    expect(s.read(classic.settings)).toBe('null');
  });
  it('rejects malformed and wrong-edition data without manufacturing records', () => {
    for (const raw of ['{', 'null', '[]', '3', '{"version":1}', '{"version":3}']) {
      const s = storage({ [oldProgressKey]: raw, [oldSettingsKey]: raw });
      expect(copyClassicSaves(s.read, s.write)).toBe(true);
      expect(s.writes).toEqual([]);
    }
    const s = storage({ 'khc-arcade-proofreader-v3': JSON.stringify({ ...progress, version: 3 }) });
    copyClassicSaves(s.read, s.write);
    expect(s.writes).toEqual([]);
  });
  it('filters unknown, invalid, reserved, and 3D-only settings', () => {
    const s = storage({
      [oldSettingsKey]: JSON.stringify({
        sound: true,
        volume: 0.4,
        speed: 0.2,
        palette: 1.5,
        sensitivity: '2',
        deadZone: 999,
        graphics: 'high',
        fov: 95,
        bindings: { fire: ' ', pulse: 'P', forward: 'I', jump: 'j', turnRight: '' },
      }),
    });
    copyClassicSaves(s.read, s.write);
    expect(JSON.parse(s.read(classic.settings)!)).toEqual({
      sound: true,
      volume: 0.4,
      bindings: { fire: ' ', forward: 'i' },
    });
  });
  it('handles missing or denied storage and reports unsuccessful copies', () => {
    const empty = storage();
    expect(copyClassicSaves(empty.read, empty.write)).toBe(true);
    expect(empty.writes).toEqual([]);
    expect(
      copyClassicSaves(
        () => {
          throw new Error('denied');
        },
        () => false
      )
    ).toBe(false);
    const s = storage({ [oldProgressKey]: JSON.stringify(progress) });
    expect(copyClassicSaves(s.read, () => false)).toBe(false);
    expect(s.read(oldProgressKey)).toBe(JSON.stringify(progress));
  });
});

describe('a new rules version keeps what the player earned', () => {
  const v3 = JSON.stringify({ ...progress, version: 3, cleared: [1, 2, 3], unlocked: 4, records: { 'campaign:3:expert:standard': { score: 900, seconds: 70, medals: [true, false, true] } } });
  const settings = '{"fov":90,"graphics":"low","bindings":{"fire":"f"}}';

  it('keeps missions unlocked and settings, and starts records afresh', () => {
    const s = storage({ 'khc-arcade-proofreader-v3': v3, 'khc-arcade-proofreader-settings-v3': settings });
    const original = new Map(s.data);
    expect(carrySaves('proofreader', s.read, s.write)).toBe(true);
    expect(JSON.parse(s.read('khc-arcade-proofreader-v4')!)).toEqual({ version: 4, cleared: [1, 2, 3], unlocked: 4, records: {} });
    expect(JSON.parse(s.read('khc-arcade-proofreader-settings-v4')!)).toEqual(JSON.parse(settings));
    for (const [key, value] of original) expect(s.read(key)).toBe(value);
    carrySaves('proofreader', s.read, s.write);
    expect(s.writes).toHaveLength(2);
  });
  it('never touches a save that already belongs to these rules', () => {
    const s = storage({ 'khc-arcade-proofreader-v3': v3, 'khc-arcade-proofreader-v4': '{', 'khc-arcade-proofreader-settings-v3': settings, 'khc-arcade-proofreader-settings-v4': '{}' });
    carrySaves('proofreader', s.read, s.write);
    expect(s.writes).toEqual([]);
  });
  it('makes nothing up from a broken or empty save, and does nothing for games that did not change', () => {
    for (const raw of ['{', 'null', '[]', '3', '{"version":2}']) {
      const s = storage({ 'khc-arcade-proofreader-v3': raw, 'khc-arcade-proofreader-settings-v3': raw === '{"version":2}' ? 'null' : raw });
      expect(carrySaves('proofreader', s.read, s.write)).toBe(true);
      expect(s.writes, raw).toEqual([]);
    }
    const same = storage({ 'khc-arcade-proofreader-classic-v1': v3 });
    carrySaves('proofreader-classic', same.read, same.write);
    expect(same.writes).toEqual([]);
  });
  it('says so when the browser will not store anything', () => {
    const s = storage({ 'khc-arcade-proofreader-v3': v3 });
    expect(carrySaves('proofreader', s.read, () => false)).toBe(false);
    expect(carrySaves('proofreader', () => { throw new Error('denied'); }, s.write)).toBe(false);
  });
  it('remembers the best score of every earlier version, but never the current one', () => {
    const s = storage({
      'khc-proofreader-best': '40',
      [oldProgressKey]: JSON.stringify(progress),
      'khc-arcade-proofreader-v3': v3,
      'khc-arcade-proofreader-v4': JSON.stringify({ ...JSON.parse(v3), version: 4, records: { 'classic:1:standard:standard': { score: 5000, seconds: 9, medals: [false, false, false] } } }),
    });
    expect(earlierBest('proofreader', s.read)).toBe(900);
    s.data.delete('khc-arcade-proofreader-v3');
    expect(earlierBest('proofreader', s.read)).toBe(120);
    expect(earlierBest('proofreader-classic', s.read)).toBe(40);
    expect(earlierBest('proofreader', storage({ 'khc-proofreader-best': 'x' }).read)).toBe(0);
  });
  it('finds the best of both games Jetpack Joyride has been', () => {
    const run = (score: number) => ({ score, seconds: 9, medals: [true, false, false] });
    const records = { 'classic:1:standard:standard': run(300), 'campaign:2:standard:standard': run(820) };
    const saved = JSON.stringify({ version: 2, unlocked: 2, cleared: [1], records });
    expect(earlierJetpackBest(storage({ 'khc-jetpack-joyride-best': '500', 'khc-arcade-jetpack-v2': saved }).read)).toBe(820);
    expect(earlierJetpackBest(storage({ 'khc-jetpack-joyride-best': '900', 'khc-arcade-jetpack-v2': saved }).read)).toBe(900);
    expect(earlierJetpackBest(storage({ 'khc-jetpack-joyride-best': 'x' }).read)).toBe(0);
  });
  it('finds the best of every earlier Snake, Motif Hunt included', () => {
    const run = (score: number) => ({ score, seconds: 9, medals: [true, false, false] });
    const saved = (version: number, key: string, score: number) => JSON.stringify({ version, unlocked: 1, cleared: [], records: { [`${key}:1:standard:standard`]: run(score) } });
    const old = { 'khc-snake-best': '31', 'khc-arcade-snake-v1': saved(1, 'classic', 44), 'khc-arcade-snake-v2': saved(2, 'motif', 58) };
    const s = storage(old);
    expect(earlierSnakeBest(s.read)).toBe(58);
    expect(s.writes).toEqual([]);
    expect(earlierSnakeBest(storage({ ...old, 'khc-snake-best': '99' }).read)).toBe(99);
    expect(earlierSnakeBest(storage({ 'khc-snake-best': 'x', 'khc-arcade-snake-v2': '{' }).read)).toBe(0);
  });
});
