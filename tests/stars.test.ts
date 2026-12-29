import { describe, expect, it } from 'vitest';
import { CASTLE_MAX_HP, ENEMIES } from '../src/core/battle';
import { STAR_HP, starsOf } from '../src/core/stars';
import { STAR_RULE, starMarks } from '../src/ui/messages';

describe('クリアの星', () => {
  it('記録に残る1〜20のどのHPからも、1〜3の星が決まる', () => {
    const stars = Array.from({ length: CASTLE_MAX_HP }, (_, i) => starsOf(i + 1));
    expect(stars).toEqual([...Array<number>(9).fill(1), ...Array<number>(8).fill(2), 3, 3, 3]);
  });

  it('ウサギ1体なら星3、ボス1体なら星2に届く', () => {
    expect(starsOf(CASTLE_MAX_HP - ENEMIES.goblin.damage)).toBe(3);
    expect(starsOf(CASTLE_MAX_HP - ENEMIES.boar.damage)).toBe(2);
    expect(starsOf(CASTLE_MAX_HP - ENEMIES.mole.damage)).toBe(2);
  });

  it('星の数は形でも分かり、条件の文は判定と同じ値を出す', () => {
    expect([starMarks(1), starMarks(2), starMarks(3)]).toEqual(['★☆☆', '★★☆', '★★★']);
    expect(STAR_RULE).toBe(`温室の残りHPが${STAR_HP[2]}以上で★★☆、${STAR_HP[3]}以上で★★★`);
  });
});
