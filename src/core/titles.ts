import { ENEMIES, type BattleState } from './battle';
import type { Deeds } from './savedRun';

export type TitleId =
  | 'kills-100' | 'kills-500' | 'kills-2000' | 'kills-5000' | 'kills-10000' | 'bosses-10' | 'bosses-30'
  | 'gardens' | 'stars' | 'long-10' | 'long-20' | 'long-30' | 'no-spell' | 'no-upgrade' | 'no-leak';

/** 称号の進み具合を決める数。 */
export interface Achievements {
  /** 倒した敵の合計。ボスも含む。 */
  readonly kills: number;
  readonly bosses: number;
  /** クリアした庭の数。 */
  readonly gardens: number;
  /** 星3でクリアした庭の数。 */
  readonly stars: number;
  /** 長く続けるモードで守り切ったWaveの数の最高。 */
  readonly long: number;
}

export interface Title {
  readonly id: TitleId;
  readonly name: string;
  readonly condition: string;
  /** 数を重ねる称号の、数える対象と目標。1回の挑戦で決まる称号にはない。 */
  readonly goal?: { readonly of: keyof Achievements; readonly count: number; readonly unit: string };
}

export interface TitleGroup {
  readonly name: string;
  readonly titles: readonly Title[];
}

const counted = (of: keyof Achievements, unit: string, condition: (count: string) => string) =>
  (id: TitleId, count: number, name: string): Title => ({ id, name, condition: condition(count.toLocaleString('ja-JP')), goal: { of, count, unit } });
const kills = counted('kills', '体', (count) => `敵を合計${count}体倒す`);
const bosses = counted('bosses', '体', (count) => `ボスを合計${count}体倒す`);
const long = counted('long', 'Wave', (count) => `長い守りで${count}Waveを守り切る`);

/** 一覧に出す順。庭の称号の目標は、庭の数で決まる。名前と数値は仮。 */
export const titleGroups = (gardens: number): readonly TitleGroup[] => [
  {
    name: '倒した敵',
    titles: [
      kills('kills-100', 100, '見習い庭師'), kills('kills-500', 500, '畑の番人'), kills('kills-2000', 2000, '迷路づくりの名人'),
      kills('kills-5000', 5000, '庭園の守り手'), kills('kills-10000', 10000, '伝説の庭師'),
    ],
  },
  { name: 'ボス', titles: [bosses('bosses-10', 10, '大物キラー'), bosses('bosses-30', 30, 'ボスの天敵')] },
  {
    name: '庭',
    titles: [
      { id: 'gardens', name: '庭めぐりの達人', condition: 'すべての庭をクリアする', goal: { of: 'gardens', count: gardens, unit: 'つ' } },
      { id: 'stars', name: '満開の庭', condition: 'すべての庭を★★★でクリアする', goal: { of: 'stars', count: gardens, unit: 'つ' } },
    ],
  },
  { name: '長い守り', titles: [long('long-10', 10, '夜の見張り番'), long('long-20', 20, '灯台守'), long('long-30', 30, '夜明けの守護者')] },
  {
    name: '腕前（どの庭でもよい）',
    titles: [
      { id: 'no-spell', name: '魔法いらず', condition: '魔法を一度も使わずにクリアする' },
      { id: 'no-upgrade', name: '飾らない名工', condition: '塔を強化せずにクリアする（報酬の強化は使ってよい）' },
      { id: 'no-leak', name: 'すきま知らず', condition: '敵を1体も温室に着かせずにクリアする' },
    ],
  },
];

/** 数で決まる称号のうち、条件を満たしているもの。 */
export const reachedTitles = (groups: readonly TitleGroup[], achievements: Achievements): readonly TitleId[] =>
  groups.flatMap(({ titles }) => titles).filter(({ goal }) => goal && achievements[goal.of] >= goal.count).map(({ id }) => id);

/** 庭をクリアしたときの戦い方で決まる称号。 */
export const skillTitles = ({ cast, upgraded, leaked }: Deeds): readonly TitleId[] =>
  [...(cast ? [] : ['no-spell'] as const), ...(upgraded ? [] : ['no-upgrade'] as const), ...(leaked ? [] : ['no-leak'] as const)];

/** この刻みに倒したボスの数。 */
export const fallenBosses = ({ fallen, wave }: Pick<BattleState, 'fallen' | 'wave'>): number =>
  fallen.filter(({ id }) => ENEMIES[wave.spawns[id]!.kind].boss).length;
