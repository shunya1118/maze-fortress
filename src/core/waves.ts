import { ENEMIES, type EnemyKind, type Spawn, type Wave } from './battle';

export interface Group {
  readonly kind: EnemyKind;
  readonly count: number;
  readonly hp: number;
  /** 次の敵が出るまでの刻み数。24なら0.4秒。 */
  readonly interval: number;
}

/** 分かれる敵が出る間隔。背中の子が隠れないように、ほかの敵より空ける。 */
export const DUCK_INTERVAL = 45;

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
const GROUPS: readonly (readonly Group[])[] = [
  [{ kind: 'goblin', count: 12, hp: 50, interval: 24 }],
  [
    { kind: 'goblin', count: 12, hp: 100, interval: 20 },
    { kind: 'wolf', count: 6, hp: 80, interval: 20 },
  ],
  [
    { kind: 'orc', count: 2, hp: 600, interval: 30 },
    { kind: 'goblin', count: 10, hp: 180, interval: 18 },
    { kind: 'slime', count: 12, hp: 60, interval: 14 },
    { kind: 'wolf', count: 8, hp: 140, interval: 18 },
  ],
  [
    { kind: 'orc', count: 3, hp: 800, interval: 30 },
    { kind: 'goblin', count: 12, hp: 240, interval: 18 },
    { kind: 'slime', count: 14, hp: 80, interval: 14 },
    { kind: 'wolf', count: 10, hp: 190, interval: 18 },
  ],
  [
    { kind: 'boar', count: 1, hp: 5000, interval: 120 },
    { kind: 'goblin', count: 8, hp: 280, interval: 18 },
    { kind: 'slime', count: 10, hp: 90, interval: 14 },
  ],
];

export const WAVES: readonly Wave[] = GROUPS.map((groups) => createWave(...groups));

/**
 * 後のステージの敵。数と順番はそのままに、ボス以外のHPを percent %にして、ボスを差し替える。percent はWaveごとに分けてもよい。
 * guest が shaman なら、Wave 3と4に回復する敵を2体ずつ加える。duck なら、Wave 3〜5のゴブリンのうち、後ろの4体を分かれる敵に替える。
 * 両方を出すと1Waveが6種類になり、「次の敵」のボタンに収まりにくいので、片方だけにする。
 */
export function strongerWaves(
  percent: number | readonly number[], boss: Pick<Spawn, 'kind' | 'hp'>, guest: 'shaman' | 'duck' | null = null,
): readonly Wave[] {
  const percentOf = (index: number) => (typeof percent === 'number' ? percent : percent[index]!);
  return GROUPS.map((groups, index) => createWave(...withGuest(groups, guest, index).map((group) => (
    ENEMIES[group.kind].boss
      ? { ...group, ...boss }
      // 画面に出す数字なので、5の倍数にそろえる。
      : { ...group, hp: Math.round((group.hp * percentOf(index)) / 500) * 5 }))));
}

function withGuest(groups: readonly Group[], guest: 'shaman' | 'duck' | null, index: number): readonly Group[] {
  if (guest === 'shaman') return withShamans(groups, SHAMAN_HP[index]);
  return guest === 'duck' && index >= 2 ? withDucks(groups) : groups;
}

const DUCKS = 4;
/** 子の分と合わせて、ゴブリン1体とほぼ同じHPになる割合（%）。 */
const DUCK_PERCENT = 60;

/** ゴブリンの列の、後ろの4体を分かれる敵に替える。 */
function withDucks(groups: readonly Group[]): readonly Group[] {
  return groups.flatMap((group) => (group.kind !== 'goblin' ? [group] : [
    { ...group, count: group.count - DUCKS },
    { kind: 'duck', count: DUCKS, hp: (group.hp * DUCK_PERCENT) / 100, interval: DUCK_INTERVAL } as const,
  ]));
}

/** 回復する敵の、割合を掛ける前のHP。ないWaveには出ない。 */
const SHAMAN_HP: readonly (number | undefined)[] = [undefined, undefined, 90, 140];

/** ゴブリンの列を半分に分け、それぞれの後ろに回復する敵を1体ずつ付ける。同じ速さなので、列に付いたまま進む。 */
function withShamans(groups: readonly Group[], hp: number | undefined): readonly Group[] {
  if (hp === undefined) return groups;
  return groups.flatMap((group) => {
    if (group.kind !== 'goblin') return [group];
    const half = { ...group, count: group.count / 2 };
    const shaman: Group = { kind: 'shaman', count: 1, hp, interval: group.interval };
    return [half, shaman, half, shaman];
  });
}

/** Waveをしのぐと得られる資金。 */
export const CLEAR_GOLD = 60;
