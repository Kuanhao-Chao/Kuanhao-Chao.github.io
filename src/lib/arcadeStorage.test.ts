import { describe, expect, it } from 'vitest';
import { arcadeStorageKeys, carrySaves, earlierBest, earlierJetpackBest, earlierSnakeBest } from './arcadeStorage';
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

describe('the two Proofreaders keep their saves apart', () => {
  it('gives each its own keys', () => {
    expect(arcadeStorageKeys('proofreader')).toEqual({
      progress: 'khc-arcade-proofreader-v4',
      settings: 'khc-arcade-proofreader-settings-v4',
    });
    expect(classic).toEqual({
      progress: 'khc-arcade-proofreader-classic-v3',
      settings: 'khc-arcade-proofreader-classic-settings-v3',
    });
  });
  const settings = JSON.stringify({ speed: 0.8, assist: true, bindings: { forward: 'i', pulse: 'f' } });
  const opened = { version: 3, cleared: progress.cleared, unlocked: progress.unlocked, records: {} };
  it('carries the opened missions of Classic over, from its own save first', () => {
    const own = { ...progress, cleared: [1, 2], unlocked: 3 };
    const s = storage({
      'khc-arcade-proofreader-classic-v2': JSON.stringify(own),
      'khc-arcade-proofreader-classic-settings-v2': settings,
      [oldProgressKey]: JSON.stringify(progress),
      [oldSettingsKey]: '{"speed":0.5}',
    });
    const original = new Map(s.data);
    expect(carrySaves('proofreader-classic', s.read, s.write)).toBe(true);
    expect(JSON.parse(s.read(classic.progress)!)).toEqual({ ...opened, cleared: [1, 2], unlocked: 3 });
    expect(JSON.parse(s.read(classic.settings)!)).toEqual(JSON.parse(settings));
    for (const [key, value] of original) expect(s.read(key)).toBe(value);
    expect(s.writes).toEqual([classic.progress, classic.settings]);
  });
  it('finds the save of somebody who last played before there were two games', () => {
    const s = storage({ [oldProgressKey]: JSON.stringify(progress), [oldSettingsKey]: settings, 'khc-arcade-proofreader-v3': 'not for Classic' });
    carrySaves('proofreader-classic', s.read, s.write);
    expect(JSON.parse(s.read(classic.progress)!)).toEqual(opened);
    expect(JSON.parse(s.read(classic.settings)!)).toEqual(JSON.parse(settings));
    expect(s.read('khc-arcade-proofreader-v3')).toBe('not for Classic');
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
  it('makes nothing up from a broken or empty save', () => {
    for (const raw of ['{', 'null', '[]', '3', '{"version":2}']) {
      const s = storage({ 'khc-arcade-proofreader-v3': raw, 'khc-arcade-proofreader-settings-v3': raw === '{"version":2}' ? 'null' : raw });
      expect(carrySaves('proofreader', s.read, s.write)).toBe(true);
      expect(s.writes, raw).toEqual([]);
    }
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
    // Classic was the first version of both, so it counts those scores too, but never a 3D one.
    expect(earlierBest('proofreader-classic', s.read)).toBe(120);
    s.data.set('khc-arcade-proofreader-classic-v2', JSON.stringify({ ...progress, records: { 'campaign:2:standard:standard': { score: 260, seconds: 9, medals: [true, false, false] } } }));
    expect(earlierBest('proofreader-classic', s.read)).toBe(260);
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
