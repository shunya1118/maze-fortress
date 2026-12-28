import { describe, expect, it } from 'vitest';
import { WAVES } from '../src/core/waves';
import { ENEMY_ORDER, describeEnemies, describePace } from '../src/ui/enemyGuide';

const find = (wave: number, kind: string) => describeEnemies(WAVES[wave - 1]!).find((info) => info.kind === kind)!;

describe('敵の情報', () => {
  it('Waveに出る種類だけを、ボスを先頭にして数とHPと一緒に並べる', () => {
    expect(WAVES.map((wave) => describeEnemies(wave).map(({ name, count, hp }) => [name, count, hp]))).toEqual([
      [['ゴブリン', 12, 50]],
      [['ゴブリン', 12, 100], ['ウルフ', 6, 80]],
      [['ゴブリン', 10, 180], ['ウルフ', 8, 140], ['スライム', 12, 60], ['オーク', 2, 600]],
      [['ゴブリン', 12, 240], ['ウルフ', 10, 190], ['スライム', 14, 80], ['オーク', 3, 800]],
      [['鎧イノシシ', 1, 5000], ['ゴブリン', 8, 280], ['スライム', 10, 90]],
    ]);
  });

  it('数を合わせると、Waveの全体と一致する', () => {
    for (const wave of WAVES) {
      expect(describeEnemies(wave).reduce((sum, { count }) => sum + count, 0)).toBe(wave.spawns.length);
    }
  });

  it('同じWaveの同じ種類はHPがそろっていて、1つの数字で表せる', () => {
    for (const { spawns } of WAVES) {
      for (const kind of ENEMY_ORDER) {
        expect(new Set(spawns.filter((spawn) => spawn.kind === kind).map(({ hp }) => hp)).size).toBeLessThanOrEqual(1);
      }
    }
  });

  it('速さはゴブリンを基準に3段階で示し、ボスには突進中の速さも書く', () => {
    expect([find(1, 'goblin'), find(2, 'wolf'), find(3, 'slime'), find(3, 'orc'), find(5, 'boar')].map(describePace)).toEqual([
      '普通（毎秒1マス）', '速い（毎秒1.6マス）', '遅い（毎秒0.8マス）', '遅い（毎秒0.7マス）', '遅い（毎秒0.5マス、突進中は1）',
    ]);
  });

  it('城へのダメージは仕様の値と同じ', () => {
    expect([find(1, 'goblin'), find(2, 'wolf'), find(3, 'slime'), find(3, 'orc'), find(5, 'boar')].map(({ damage }) => damage))
      .toEqual([2, 2, 1, 4, 10]);
  });
});
