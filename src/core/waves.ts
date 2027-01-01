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
/** 足が遅いので、重ならないようにほかの敵より空ける。 */
const SNAIL_INTERVAL = 50;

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

/** Wave 4か5で、広い庭の敵の代わりに出す、その庭だけの敵。percent は、替える前のHPに対する割合（%）。 */
export type Locals = Partial<Readonly<Record<EnemyKind, { readonly kind: EnemyKind; readonly percent: number }>>>;

/** 庭ごとに変えるWave 1〜3の敵。出てくる順に、種類、数、HPを並べる。間隔は省くと種類とWaveで決まる。 */
type Line = readonly (readonly [kind: EnemyKind, count: number, hp: number, interval?: number])[];
export type Opening = readonly [Line, Line, Line];

/** 始めのWaveほど間を空ける。 */
const OPENING_INTERVAL = [24, 20, 18] as const;

function openingWave(line: Line, index: number): Wave {
  const intervalOf = (kind: EnemyKind) => (
    kind === 'duck' ? DUCK_INTERVAL : kind === 'snail' ? SNAIL_INTERVAL : kind === 'orc' ? 30 : kind === 'slime' ? (index === 0 ? 16 : 14) : OPENING_INTERVAL[index]!);
  return createWave(...line.map(([kind, count, hp, interval = intervalOf(kind)]) => ({ kind, count, hp, interval })));
}

/**
 * 後のステージの敵。Wave 1〜3は庭ごとに決め、Wave 4と5は広い庭の数と順番のまま、ボス以外のHPを percent %にして、ボスを差し替える。
 * guest が shaman なら、Wave 4に回復する敵を2体加える。duck なら、Wave 4と5のゴブリンのうち、後ろの4体を分かれる敵に替える。
 * locals に書いた種類は、数と順番を変えずに、その庭だけの敵に替える。
 * 両方を出すと1Waveが6種類になり、「次の敵」のボタンに収まりにくいので、片方だけにする。
 */
export function strongerWaves(
  opening: Opening, percent: number | readonly [number, number], boss: Pick<Spawn, 'kind' | 'hp'>, guest: 'shaman' | 'duck' | null = null,
  locals: readonly [Locals, Locals] = [{}, {}],
): readonly Wave[] {
  const percents = typeof percent === 'number' ? [percent, percent] : percent;
  const later = GROUPS.slice(opening.length).map((groups, n) => createWave(...withGuest(groups, guest, n === 0).map((group) => replaced(group, locals[n]!)).map((group) => (
    ENEMIES[group.kind].boss
      ? { ...group, ...boss }
      // 画面に出す数字なので、5の倍数にそろえる。
      : { ...group, hp: Math.round((group.hp * percents[n]!) / 500) * 5 }))));
  return [...opening.map(openingWave), ...later];
}

function replaced(group: Group, locals: Locals): Group {
  const local = locals[group.kind];
  if (!local) return group;
  const { kind, percent } = local;
  return { ...group, kind, hp: (group.hp * percent) / 100, interval: kind === 'snail' ? SNAIL_INTERVAL : group.interval };
}

/** ボスのWaveには、回復する敵を加えない。 */
function withGuest(groups: readonly Group[], guest: 'shaman' | 'duck' | null, beforeBoss: boolean): readonly Group[] {
  if (guest === 'duck') return withDucks(groups);
  return guest === 'shaman' && beforeBoss ? withShamans(groups) : groups;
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

/** 回復する敵の、割合を掛ける前のHP。 */
const SHAMAN_HP = 140;

/** ゴブリンの列を半分に分け、それぞれの後ろに回復する敵を1体ずつ付ける。同じ速さなので、列に付いたまま進む。 */
function withShamans(groups: readonly Group[]): readonly Group[] {
  return groups.flatMap((group) => {
    if (group.kind !== 'goblin') return [group];
    const half = { ...group, count: group.count / 2 };
    const shaman: Group = { kind: 'shaman', count: 1, hp: SHAMAN_HP, interval: group.interval };
    return [half, shaman, half, shaman];
  });
}

/** Waveをしのぐと得られる資金。 */
export const CLEAR_GOLD = 60;
