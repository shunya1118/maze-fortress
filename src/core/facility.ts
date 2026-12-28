/** 報酬の手持ちだけを置ける壁。 */
export const SPECIAL_WALLS = ['thorn', 'ice', 'magic'] as const;
export type SpecialWall = (typeof SPECIAL_WALLS)[number];
export const TOWERS = ['archer', 'cannon', 'frost'] as const;
export type TowerKind = (typeof TOWERS)[number];
export type FacilityKind = 'wall' | TowerKind | SpecialWall;

/** 置いた施設。キーはマス番号。どの種類も1マスを占有し、敵は通れない。 */
export type Facilities = ReadonlyMap<number, FacilityKind>;

/** 1つ分の価格。null は資金では買えず、報酬の手持ちだけを置ける。 */
export const FACILITY_COST: Readonly<Record<FacilityKind, number | null>> = {
  wall: 5,
  archer: 30,
  cannon: 60,
  frost: 50,
  thorn: null,
  ice: null,
  magic: null,
};

export type FacilityCounts = Readonly<Record<FacilityKind, number>>;

export const NO_FACILITIES: FacilityCounts = { wall: 0, archer: 0, cannon: 0, frost: 0, thorn: 0, ice: 0, magic: 0 };

export function addCount(counts: FacilityCounts, kind: FacilityKind, amount: number): FacilityCounts {
  return { ...counts, [kind]: counts[kind] + amount };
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
