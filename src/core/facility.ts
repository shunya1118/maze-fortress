export type FacilityKind = 'wall' | 'archer';

/** 置いた施設。キーはマス番号。どの種類も1マスを占有し、敵は通れない。 */
export type Facilities = ReadonlyMap<number, FacilityKind>;

export const FACILITY_COST: Readonly<Record<FacilityKind, number>> = { wall: 5, archer: 30 };
