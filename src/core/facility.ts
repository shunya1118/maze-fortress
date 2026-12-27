export type FacilityKind = 'wall' | 'archer' | 'thorn';

/** 置いた施設。キーはマス番号。どの種類も1マスを占有し、敵は通れない。 */
export type Facilities = ReadonlyMap<number, FacilityKind>;

/** 1つ分の価格。null は資金では買えず、報酬の手持ちだけを置ける。 */
export const FACILITY_COST: Readonly<Record<FacilityKind, number | null>> = {
  wall: 5,
  archer: 30,
  thorn: null,
};

export type FacilityCounts = Readonly<Record<FacilityKind, number>>;

export const NO_FACILITIES: FacilityCounts = { wall: 0, archer: 0, thorn: 0 };

export function addCount(counts: FacilityCounts, kind: FacilityKind, amount: number): FacilityCounts {
  return { ...counts, [kind]: counts[kind] + amount };
}
