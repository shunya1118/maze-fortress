import { describe, expect, it } from 'vitest';
import { SPELLS, type SpellKind } from '../src/core/battle';
import { PUSH_BACK_MS } from '../src/game/enemyView';
import { FALL_MS, SPELL_MS, spellFrame, windTrail } from '../src/game/spellEffect';
import { at } from './helpers';

const KINDS = Object.keys(SPELLS) as SpellKind[];
const ages = (kind: SpellKind) => Array.from({ length: 60 }, (_, i) => (SPELL_MS[kind] * i) / 60);

describe('魔法の演出の時間', () => {
  it.each(KINDS)('%s は、範囲の円が効果の範囲を超えず、最後は薄くなって消える', (kind) => {
    for (const moving of [true, false]) {
      const radii = ages(kind).flatMap((age) => spellFrame(kind, age, moving).ring?.radius ?? []);
      expect(Math.max(...radii)).toBeCloseTo(SPELLS[kind].radius);
      for (const { alpha } of spellFrame(kind, SPELL_MS[kind] - 1, moving).stamps) expect(alpha).toBeLessThan(0.05);
    }
  });

  it.each(KINDS)('%s は、動きを減らす設定では揺れず、動かず、薄くなるだけ', (kind) => {
    const placed = ages(kind).map((age) => spellFrame(kind, age, false, () => at(1, 1)));
    const places = placed.filter(({ stamps }) => stamps.length === placed[0]!.stamps.length)
      .map(({ stamps }) => stamps.map(({ x, y, scale, turn }) => [x, y, scale, turn]));
    for (const place of places) expect(place).toEqual(places[0]);
    for (const { shake, shade } of placed) expect([shake.x, shake.y, shade]).toEqual([0, 0, 0]);
    expect(placed.flatMap(({ stamps }) => stamps).some(({ piece }) => piece === 'melon')).toBe(false);
  });

  it('スイカは狙ったマスへ落ち、着くと割れて、果汁だけが後に残る', () => {
    const falling = spellFrame('meteor', FALL_MS - 0.01, true);
    expect(falling.stamps.map(({ piece }) => piece)).toEqual(['melon']);
    expect(falling.stamps[0]!.y).toBeCloseTo(0, 1);
    expect(falling.ring).toBeNull();
    const pieces = (age: number) => new Set(spellFrame('meteor', age, true).stamps.map(({ piece }) => piece));
    expect(pieces(FALL_MS)).toEqual(new Set(['juice', 'slice']));
    expect(pieces(1500)).toEqual(new Set(['juice']));
  });
});

describe('スイカの落ち始め（魔法の演出 P2-7）', () => {
  it.each([[1, '等速'], [2, '2倍速']])('盤面の上端でも、割れる前にスイカの大半が見えるコマがある（%i倍）', (speed) => {
    // 入口のマスの中心から画面の上端まで、およそ1.3マス。
    const headroom = 1.3;
    const seen = Array.from({ length: 20 }, (_, i) => (i + 1) * 16.7 * speed).filter((age) => age < FALL_MS)
      .map((age) => spellFrame('meteor', age, true, undefined, headroom).stamps[0]!.y + headroom);
    expect(seen.length).toBeGreaterThanOrEqual(3);
    // 上端より下に中心があれば、半分以上が見えている。
    for (const y of seen) expect(y).toBeGreaterThan(0.2);
  });

  it('余裕があれば、これまでどおり高い所から落とす', () => {
    expect(spellFrame('meteor', 0, true, undefined, 9).stamps[0]!.y).toBeCloseTo(-4.5);
  });
});

describe('つむじ風の道', () => {
  const path = [at(0, 0), at(0, 1), at(0, 2), at(0, 3), at(1, 3), at(2, 3), at(3, 3), at(4, 3)];

  it('いちばん近い道から、敵と同じ時間で5歩戻る。入口より手前へは行かない', () => {
    const wind = windTrail(path, at(4, 4));
    expect(wind(0)).toEqual({ x: 0, y: -1 });
    expect(wind(PUSH_BACK_MS)).toEqual({ x: -4, y: -2 });
    expect(wind(PUSH_BACK_MS * 2)).toEqual(wind(PUSH_BACK_MS));
    expect(windTrail(path, at(0, 2))(PUSH_BACK_MS)).toEqual({ x: 0, y: -2 });
  });

  it('範囲に道がなければ、その場で回る', () => {
    expect(windTrail(path, at(4, 9))(100)).toEqual({ x: 0, y: 0 });
  });
});
