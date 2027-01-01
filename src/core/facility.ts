import type { Perk } from './perk';

/** 報酬の手持ちだけを置ける壁。 */
export const SPECIAL_WALLS = ['thorn', 'ice', 'magic'] as const;
export type SpecialWall = (typeof SPECIAL_WALLS)[number];
/** 敵を攻撃し、資金で強化できる施設。豆の垣は、見た目は垣だが、安くて弱い塔として扱う。 */
export const TOWERS = ['pea', 'archer', 'cannon', 'frost'] as const;
export type TowerKind = (typeof TOWERS)[number];
export type FacilityKind = 'wall' | TowerKind | SpecialWall;

/** 置いた施設。キーはマス番号。どの種類も1マスを占有し、敵は通れない。 */
export type Facilities = ReadonlyMap<number, FacilityKind>;

/** 1つ分の、特徴のない庭での価格。null は資金では買えず、報酬の手持ちだけを置ける。 */
export const FACILITY_COST: Readonly<Record<FacilityKind, number | null>> = {
  wall: 5,
  pea: 10,
  archer: 30,
  cannon: 60,
  frost: 50,
  thorn: null,
  ice: null,
  magic: null,
};

/** その庭での価格。 */
export function facilityCost(kind: FacilityKind, perk?: Perk): number | null {
  return perk?.costs?.[kind] ?? FACILITY_COST[kind];
}

/** 塔の段階。建てたときは1。 */
export type TowerLevel = 1 | 2 | 3;
export const MAX_LEVEL = 3;

/** 強化した塔の段階。キーはマス番号。建てたままの塔は含めない。 */
export type Levels = ReadonlyMap<number, TowerLevel>;

export const NO_LEVELS: Levels = new Map();

/** 次の段階にする、特徴のない庭での価格。段階1から2、2から3の順。新しく建てるより割高にし、空きがあるうちは広げる方を得にする。 */
export const UPGRADE_COST: Readonly<Record<TowerKind, readonly [number, number]>> = {
  pea: [15, 30],
  archer: [60, 120],
  cannon: [90, 180],
  frost: [70, 140],
};

function upgradeCosts(kind: TowerKind, perk?: Perk): readonly number[] {
  // 画面に出す数字なので、5の倍数にそろえる。
  return UPGRADE_COST[kind].map((cost) => Math.round((cost * (perk?.upgradePercent ?? 100)) / 500) * 5);
}

/** 次の段階にする価格。最大なら null。 */
export function nextUpgradeCost(kind: TowerKind, level: TowerLevel, perk?: Perk): number | null {
  return upgradeCosts(kind, perk)[level - 1] ?? null;
}

/** その段階までの強化に使った資金の合計。 */
export function upgradeSpent(kind: TowerKind, level: TowerLevel, perk?: Perk): number {
  return upgradeCosts(kind, perk).slice(0, level - 1).reduce((sum, cost) => sum + cost, 0);
}

export type FacilityCounts = Readonly<Record<FacilityKind, number>>;

export const NO_FACILITIES: FacilityCounts = { wall: 0, pea: 0, archer: 0, cannon: 0, frost: 0, thorn: 0, ice: 0, magic: 0 };

export function addCount(counts: FacilityCounts, kind: FacilityKind, amount: number): FacilityCounts {
  return { ...counts, [kind]: counts[kind] + amount };
}

/** 置いてある current の上から、facility へ直接建て替えられるか。安い垣だけに限り、ほかの塔や特殊壁を誤って失わないようにする。 */
export function canRebuild(current: FacilityKind, facility: FacilityKind): boolean {
  if (current === 'wall') return facility !== 'wall';
  return current === 'pea' && facility !== 'wall' && facility !== 'pea';
}

export function isSpecialWall(kind: string): kind is SpecialWall {
  return (SPECIAL_WALLS as readonly string[]).includes(kind);
}

export function isTower(kind: string): kind is TowerKind {
  return (TOWERS as readonly string[]).includes(kind);
}

/** 手持ちと盤面を合わせた数。 */
export function ownedCount(facilities: Facilities, stock: FacilityCounts, kind: FacilityKind): number {
  return stock[kind] + [...facilities.values()].filter((placed) => placed === kind).length;
}

/** 手持ちか盤面にある特殊壁の種類。 */
export function ownedSpecialWalls(facilities: Facilities, stock: FacilityCounts): readonly SpecialWall[] {
  const placed = new Set(facilities.values());
  return SPECIAL_WALLS.filter((kind) => stock[kind] > 0 || placed.has(kind));
}
