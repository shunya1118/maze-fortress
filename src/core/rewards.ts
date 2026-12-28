import { ARCHER, METEOR } from './battle';
import type { BattleStats } from './battle';
import type { FacilityKind, SpecialWall } from './facility';
import { seededRandom } from './random';

export type RewardId = SpecialWall | 'wall' | 'archer-damage' | 'archer-range' | 'meteor-damage';

/** 施設の支給か、戦闘の能力の強化。 */
export type Reward =
  | { readonly type: 'supply'; readonly facility: FacilityKind; readonly amount: number }
  | { readonly type: 'upgrade'; readonly stat: keyof BattleStats; readonly amount: number };

/** 数値は仮の値。 */
export const REWARDS: Readonly<Record<RewardId, Reward>> = {
  thorn: { type: 'supply', facility: 'thorn', amount: 3 },
  ice: { type: 'supply', facility: 'ice', amount: 3 },
  magic: { type: 'supply', facility: 'magic', amount: 2 },
  wall: { type: 'supply', facility: 'wall', amount: 15 },
  'archer-damage': { type: 'upgrade', stat: 'archerDamage', amount: 3 },
  'archer-range': { type: 'upgrade', stat: 'archerRange', amount: 0.5 },
  'meteor-damage': { type: 'upgrade', stat: 'meteorDamage', amount: 30 },
};

export const REWARD_CHOICES = 3;

export const BASE_STATS: BattleStats = {
  archerDamage: ARCHER.damage,
  archerRange: ARCHER.range,
  meteorDamage: METEOR.damage,
};

/**
 * Waveを守り切ったときに出す候補。互いに異なる3つを選ぶ。
 * シードとWaveと、上限に達して除いた報酬だけで決まり、戦い方や操作の回数では変わらない。
 */
export function rewardOffers(seed: number, waveIndex: number, excluded: readonly RewardId[] = []): readonly RewardId[] {
  const random = seededRandom(seed + (waveIndex + 1) * 7919);
  const pool = (Object.keys(REWARDS) as RewardId[]).filter((id) => !excluded.includes(id));
  return Array.from({ length: REWARD_CHOICES }, () => pool.splice(Math.floor(random() * pool.length), 1)[0]!);
}
