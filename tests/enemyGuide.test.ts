import { describe, expect, it } from 'vitest';
import { ENEMIES, TICKS_PER_SECOND, spawnOf } from '../src/core/battle';
import { STAGES } from '../src/core/stages';
import { WAVES, createWave } from '../src/core/waves';
import { ENEMY_ORDER, describeEnemies, describePace } from '../src/ui/enemyGuide';

const find = (wave: number, kind: string) => describeEnemies(WAVES[wave - 1]!).find((info) => info.kind === kind)!;

describe('敵の情報', () => {
  it('Waveに出る種類だけを、ボスを先頭にして数とHPと一緒に並べる', () => {
    expect(WAVES.map((wave) => describeEnemies(wave).map(({ name, count, hp }) => [name, count, hp]))).toEqual([
      [['ウサギ', 12, 50]],
      [['ウサギ', 12, 100], ['キツネ', 6, 80]],
      [['ウサギ', 10, 180], ['キツネ', 8, 140], ['ハリネズミ', 12, 60], ['クマ', 2, 600]],
      [['ウサギ', 12, 240], ['キツネ', 10, 190], ['ハリネズミ', 14, 80], ['クマ', 3, 800]],
      [['鍋イノシシ', 1, 5000], ['ウサギ', 8, 280], ['ハリネズミ', 10, 90]],
    ]);
  });

  it('数を合わせると、Waveの全体と一致する', () => {
    for (const wave of WAVES) {
      expect(describeEnemies(wave).reduce((sum, { count }) => sum + count, 0)).toBe(wave.spawns.length);
    }
  });

  it('同じWaveの同じ種類はHPがそろっていて、1つの数字で表せる', () => {
    for (const { spawns } of [WAVES, ...STAGES.map(({ waves }) => waves)].flat()) {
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

  it('モグラは突進しないので、突進中の速さを書かない。特徴の秒数は計算と同じ', () => {
    const [mole] = describeEnemies(STAGES.find(({ id }) => id === 'center')!.waves[4]!);
    expect([mole!.name, mole!.boss, mole!.damage, describePace(mole!)]).toEqual(['モグラ', true, 10, '遅い（毎秒0.6マス）']);
    const { walk, dig } = ENEMIES.mole.boss!.burrow!;
    expect(mole!.feature).toContain(`${walk / TICKS_PER_SECOND}秒歩いて${dig / TICKS_PER_SECOND}秒潜る`);
  });

  it('カエルの説明の秒数、範囲、回復量は、計算に使う値と同じ', () => {
    const frog = describeEnemies(STAGES.find(({ id }) => id === 'beds')!.waves[2]!).find(({ kind }) => kind === 'shaman')!;
    const { radius, amount, interval } = ENEMIES.shaman.heal!;
    expect([frog.name, frog.boss, frog.count, frog.damage, describePace(frog)]).toEqual(['カエル', false, 2, 2, '普通（毎秒1マス）']);
    expect(frog.feature).toContain(`${interval / TICKS_PER_SECOND}秒ごとに、周り${radius}マスの敵のHPを${amount}回復`);
  });

  it('カモの説明には、分かれた子ガモのHPと速さも入れる。数と値は計算と同じ', () => {
    const wave = createWave({ kind: 'duck', count: 4, hp: 250, interval: 30 });
    const [duck, ...rest] = describeEnemies(wave);
    expect(rest).toEqual([]);
    expect([duck!.name, duck!.count, duck!.damage, describePace(duck!)]).toEqual(['カモ', 4, 3, '遅い（毎秒0.8マス）']);
    const young = duck!.brood!;
    expect([young.name, young.count, young.hp, young.damage, describePace(young)]).toEqual(['子ガモ', 3, 65, 1, '速い（毎秒1.4マス）']);
    expect(duck!.feature).toContain(`子ガモ${ENEMIES.duck.brood!.count}羽`);
    expect(spawnOf(wave, wave.spawns.length)).toEqual({ kind: 'duckling', hp: young.hp });
  });

  it('庭だけの敵の説明の数と速さは、計算に使う値と同じ', () => {
    const infoOf = (id: string, kind: string) => describeEnemies(STAGES.find((stage) => stage.id === id)!.waves[3]!).find((info) => info.kind === kind)!;
    const [snail, penguin, bee, weasel] = [infoOf('uturn', 'snail'), infoOf('lane', 'penguin'), infoOf('meadow', 'bee'), infoOf('rocks', 'weasel')];
    expect([snail, penguin, bee, weasel].map(describePace)).toEqual([
      '遅い（毎秒0.6マス）', '遅い（毎秒0.9マス、滑走中は2.2）', '速い（毎秒1.2マス、花壇は2.4）', '速い（毎秒1.4マス）',
    ]);
    expect(snail.feature).toContain(`ダメージを${ENEMIES.snail.armor}減らす`);
    expect(penguin.feature).toContain(`${ENEMIES.penguin.slide!.steps}マス`);
    expect(['uturn', 'lane', 'meadow', 'rocks'].map((id) => describeEnemies(STAGES.find((stage) => stage.id === id)!.waves[3]!)[0]!.kind)).toEqual(['snail', 'penguin', 'bee', 'weasel']);
    expect(bee.feature).toContain(`${ENEMIES.bee.bedSpeed! / ENEMIES.bee.speed}倍`);
  });

  it('ハクチョウの説明には、呼ぶ子の合計、HP、速さも入れる。数と値は計算と同じ', () => {
    const [swan] = describeEnemies(STAGES.find(({ id }) => id === 'pond')!.waves[4]!);
    const { at, count } = ENEMIES.swan.boss!.call!;
    expect([swan!.name, swan!.boss, describePace(swan!)]).toEqual(['ハクチョウ', true, '遅い（毎秒0.5マス）']);
    expect([swan!.brood!.name, swan!.brood!.count, swan!.brood!.hp, describePace(swan!.brood!)]).toEqual(['子ハクチョウ', at.length * count, 255, '速い（毎秒1.2マス）']);
    expect([at, swan!.feature.includes(`${count}羽ずつ`)]).toEqual([[75, 50, 25], true]);
  });

  it('城へのダメージは仕様の値と同じ', () => {
    expect([find(1, 'goblin'), find(2, 'wolf'), find(3, 'slime'), find(3, 'orc'), find(5, 'boar')].map(({ damage }) => damage))
      .toEqual([2, 2, 1, 4, 10]);
  });
});
