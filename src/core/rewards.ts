import { ARCHER, CANNON, CASTLE_MAX_HP, FROST, MAGIC, METEOR } from './battle';
import type { BattleStats } from './battle';
import { ownedCount, type Facilities, type FacilityCounts, type FacilityKind, type SpecialWall, type TowerKind } from './facility';
import type { Perk } from './perk';
import { seededRandom } from './random';

export type RewardId = SpecialWall | 'wall'
  | 'archer-damage' | 'archer-range' | 'cannon-damage' | 'frost-duration' | 'meteor-damage' | 'castle-repair';

/** 能力の強化。limit 回まで受け取れる。 */
export interface Upgrade {
  readonly type: 'upgrade';
  readonly stat: keyof BattleStats;
  readonly amount: number;
  readonly limit: number;
  /** 効く塔。塔に関わらない強化にはない。 */
  readonly tower?: TowerKind;
}

/** 施設の支給、戦闘の能力の強化、城のHPの回復のどれか。 */
export type Reward =
  | { readonly type: 'supply'; readonly facility: FacilityKind; readonly amount: number }
  | Upgrade
  | { readonly type: 'repair'; readonly amount: number };

/** 数値は仮の値。 */
export const REWARDS: Readonly<Record<RewardId, Reward>> = {
  thorn: { type: 'supply', facility: 'thorn', amount: 3 },
  ice: { type: 'supply', facility: 'ice', amount: 3 },
  magic: { type: 'supply', facility: 'magic', amount: 2 },
  wall: { type: 'supply', facility: 'wall', amount: 15 },
  'archer-damage': { type: 'upgrade', stat: 'archerDamage', amount: 3, limit: 3, tower: 'archer' },
  'archer-range': { type: 'upgrade', stat: 'archerRange', amount: 0.5, limit: 2, tower: 'archer' },
  'cannon-damage': { type: 'upgrade', stat: 'cannonDamage', amount: 5, limit: 3, tower: 'cannon' },
  // 60刻みで1秒。
  'frost-duration': { type: 'upgrade', stat: 'frostDuration', amount: 60, limit: 2, tower: 'frost' },
  'meteor-damage': { type: 'upgrade', stat: 'meteorDamage', amount: METEOR.upgrade, limit: 2 },
  'castle-repair': { type: 'repair', amount: 5 },
};

export const REWARD_CHOICES = 3;

export const BASE_STATS: BattleStats = {
  archerDamage: ARCHER.damage,
  archerRange: ARCHER.range,
  cannonDamage: CANNON.damage,
  frostDuration: FROST.duration,
  meteorDamage: METEOR.damage,
};

/** その庭で、何も強化していないときの能力。 */
export function baseStats(perk?: Perk): BattleStats {
  return perk?.archerRange ? { ...BASE_STATS, archerRange: BASE_STATS.archerRange + perk.archerRange } : BASE_STATS;
}

/** 候補を決めるときの、守り切った時点の状態。どれも途中保存に残る。 */
export interface RewardSituation {
  readonly facilities: Facilities;
  readonly stock: FacilityCounts;
  readonly stats: BattleStats;
  readonly castleHp: number;
  readonly perk?: Perk | undefined;
}

/** その庭で、上限まで強化した能力の値。 */
export function upgradeLimit({ stat, amount, limit }: Upgrade, perk?: Perk): number {
  return baseStats(perk)[stat] + amount * limit;
}

export function repairedHp(castleHp: number, amount: number): number {
  return Math.min(CASTLE_MAX_HP, castleHp + amount);
}

/** 受け取ると役に立つか。上限がなかった版の記録では、強化が上限を超えていることがある。 */
function isUseful(id: RewardId, { facilities, stock, stats, castleHp, perk }: RewardSituation): boolean {
  const reward = REWARDS[id];
  if (reward.type === 'repair') return castleHp < CASTLE_MAX_HP;
  if (reward.type === 'upgrade') return stats[reward.stat] < upgradeLimit(reward, perk);
  // 効く数の上限まで持っている魔力の壁は、もらっても役に立たない。
  return reward.facility !== 'magic' || ownedCount(facilities, stock, 'magic') < MAGIC.limit;
}

/** 1基も持っていない塔の強化か。 */
function isForMissingTower(id: RewardId, { facilities, stock }: RewardSituation): boolean {
  const reward = REWARDS[id];
  return reward.type === 'upgrade' && reward.tower !== undefined && ownedCount(facilities, stock, reward.tower) === 0;
}

/**
 * Waveを守り切ったときに出す候補。互いに異なる3つを選ぶ。
 * シードとWaveで決まる順番に見て、役に立たないものと、持っていない塔の強化の2つ目からを飛ばす。
 * 棘、氷、石壁はいつも残るので、3つに足りなくなることはない。
 */
export function rewardOffers(seed: number, waveIndex: number, situation: RewardSituation): readonly RewardId[] {
  const random = seededRandom(seed + (waveIndex + 1) * 7919);
  const pool = Object.keys(REWARDS) as RewardId[];
  const offers: RewardId[] = [];
  let missingTower = false;
  while (offers.length < REWARD_CHOICES && pool.length > 0) {
    const id = pool.splice(Math.floor(random() * pool.length), 1)[0]!;
    if (!isUseful(id, situation)) continue;
    if (isForMissingTower(id, situation)) {
      if (missingTower) continue;
      missingTower = true;
    }
    offers.push(id);
  }
  return offers;
}
