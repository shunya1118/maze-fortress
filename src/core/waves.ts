import { ENEMIES, type EnemyKind, type Spawn, type Wave } from './battle';

interface Group {
  readonly kind: EnemyKind;
  readonly count: number;
  readonly hp: number;
  /** 次の敵が出るまでの刻み数。24なら0.4秒。 */
  readonly interval: number;
}

/** 群れを順につなげ、敵ごとの出てくる刻みを決める。 */
export function createWave(...groups: readonly Group[]): Wave {
  const spawns: Spawn[] = [];
  let tick = 0;
  for (const { kind, count, hp, interval } of groups) {
    for (let n = 0; n < count; n++, tick += interval) spawns.push({ kind, hp, tick });
  }
  return { spawns };
}

/**
 * 短編で戦う5Wave。最後にボスが来る。数値は仮の値。オークは先頭で出て、後ろの敵に追い抜かれながら塔の攻撃を引き受ける。
 * スライムは短い間隔でまとまって出る。ウルフは最後に出て、前の敵を追い抜く。
 */
export const WAVES: readonly Wave[] = [
  createWave({ kind: 'goblin', count: 12, hp: 50, interval: 24 }),
  createWave(
    { kind: 'goblin', count: 12, hp: 100, interval: 20 },
    { kind: 'wolf', count: 6, hp: 80, interval: 20 },
  ),
  createWave(
    { kind: 'orc', count: 2, hp: 600, interval: 30 },
    { kind: 'goblin', count: 10, hp: 180, interval: 18 },
    { kind: 'slime', count: 12, hp: 60, interval: 14 },
    { kind: 'wolf', count: 8, hp: 140, interval: 18 },
  ),
  createWave(
    { kind: 'orc', count: 3, hp: 800, interval: 30 },
    { kind: 'goblin', count: 12, hp: 240, interval: 18 },
    { kind: 'slime', count: 14, hp: 80, interval: 14 },
    { kind: 'wolf', count: 10, hp: 190, interval: 18 },
  ),
  createWave(
    { kind: 'boar', count: 1, hp: 5000, interval: 120 },
    { kind: 'goblin', count: 8, hp: 280, interval: 18 },
    { kind: 'slime', count: 10, hp: 90, interval: 14 },
  ),
];

/** 後のステージの敵。数と順番はそのままに、ボス以外のHPを percent %にして、ボスを差し替える。 */
export function strongerWaves(percent: number, boss: Pick<Spawn, 'kind' | 'hp'>): readonly Wave[] {
  return WAVES.map(({ spawns }) => ({
    spawns: spawns.map((spawn) => (ENEMIES[spawn.kind].boss
      ? { ...spawn, ...boss }
      // 画面に出す数字なので、5の倍数にそろえる。
      : { ...spawn, hp: Math.round((spawn.hp * percent) / 500) * 5 })),
  }));
}

/** Waveをしのぐと得られる資金。 */
export const CLEAR_GOLD = 60;
