import { describe, expect, it } from 'vitest';
import { INK, NONE, enemySprite, glyph, itemSprite, toolSprite, type EnemyLook, type Sprite } from './proofreaderClassicSprites';

const KINDS = ['substitution', 'insertion', 'deletion', 'repeat', 'guardian'] as const;
const pose = (kind: EnemyLook['kind'], more: Partial<EnemyLook> = {}): Sprite =>
  enemySprite({ kind, mode: 'hunt', small: false, beat: 0, health: 1, phase: 1, ...more });
const filled = (sprite: Sprite) => sprite.data.reduce((sum, value) => sum + Number(value !== NONE), 0);
/** How much two outlines overlap when both are stretched to one size. 1 is the same outline. */
function overlap(a: Sprite, b: Sprite) {
  const n = 48;
  let both = 0, either = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const at = (s: Sprite) => s.data[Math.floor((y * s.height) / n) * s.width + Math.floor((x * s.width) / n)] !== NONE;
    both += Number(at(a) && at(b));
    either += Number(at(a) || at(b));
  }
  return both / either;
}
const differs = (a: Sprite, b: Sprite) => a.data.reduce((sum, value, i) => sum + Number(value !== b.data[i]), 0) / filled(a);

describe('the enemies', () => {
  it('can be told apart by their outline alone, without colour', () => {
    for (const a of KINDS) for (const b of KINDS) if (a < b) expect(overlap(pose(a), pose(b)), `${a} and ${b}`).toBeLessThan(0.8);
  });
  it('stand on the floor inside their own square, with a dark line all round', () => {
    for (const kind of KINDS) {
      const sprite = pose(kind), { width, height, data } = sprite;
      expect(data.slice((height - 1) * width).some((value) => value !== NONE), kind).toBe(true);
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const value = data[y * width + x];
        const edge = !x || !y || x === width - 1 || y === height - 1 || [1, -1, width, -width].some((d) => data[y * width + x + d] === NONE);
        if (value !== NONE && edge) expect(value, `${kind} at ${x},${y}`).toBe(INK);
      }
    }
  });
  it('show what they are about to do', () => {
    expect(differs(pose('substitution'), pose('substitution', { mode: 'windup' }))).toBeGreaterThan(0.08);
    expect(differs(pose('insertion'), pose('insertion', { mode: 'windup' }))).toBeGreaterThan(0.15);
    expect(differs(pose('insertion'), pose('insertion', { mode: 'stunned' }))).toBeGreaterThan(0.08);
    expect(differs(pose('deletion'), pose('deletion', { mode: 'windup' }))).toBeGreaterThan(0.12);
    expect(differs(pose('guardian'), pose('guardian', { mode: 'rest' }))).toBeGreaterThan(0.08);
    expect(differs(pose('repeat'), pose('repeat', { mode: 'windup' }))).toBeGreaterThan(0.05);
  });
  it('move their feet, and repeat the same steps', () => {
    for (const kind of ['substitution', 'insertion', 'repeat', 'guardian'] as const) {
      expect(differs(pose(kind, { beat: 0 }), pose(kind, { beat: 1 })), kind).toBeGreaterThan(0.02);
      expect(pose(kind, { beat: 4 }).data).toEqual(pose(kind, { beat: 0 }).data);
    }
  });
  it('a repeat is made of two small ones side by side', () => {
    const [whole, half] = [pose('repeat'), pose('repeat', { small: true })];
    expect(whole.width).toBeGreaterThan(half.width * 1.5);
    expect(whole.height).toBe(half.height);
  });
});

describe('the things to find', () => {
  it('writes the letter of every base differently', () => {
    const letters = [...'ACGT123'].map((letter) => glyph(letter).join('/'));
    expect(new Set(letters).size).toBe(7);
    for (const letter of 'ACGT123') expect(glyph(letter)).toHaveLength(7);
  });
  it('draws each kind in its own way, and a console that is on differently from one that is off', () => {
    const all = [itemSprite('charge', 'A'), itemSprite('charge', 'G'), itemSprite('health'), itemSprite('console'), itemSprite('console-on'), itemSprite('packet', 'A'), itemSprite('packet', 'T'), itemSprite('exit'), itemSprite('exit-open'), itemSprite('shell')];
    expect(new Set(all.map((sprite) => sprite.data.join())).size).toBe(all.length);
    for (const sprite of all) expect(filled(sprite)).toBeGreaterThan(10);
  });
  it('closes the tool on a shot and opens it again', () => {
    expect(differs(toolSprite(0, 1), toolSprite(1, 1))).toBeGreaterThan(0.03);
    expect(differs(toolSprite(0, 1), toolSprite(0, 0.2))).toBeGreaterThan(0.001);
  });
});
