import {
  FACILITY_COST, NO_FACILITIES, addCount, type Facilities, type FacilityCounts, type FacilityKind,
} from './facility';
import { CASTLE, ENTRANCE, cellIndex, isInside, sameCell, type Cell } from './grid';
import { findPath, stepCount } from './path';

export const INITIAL_GOLD = 200;

/** 取り消しとリセットで復元する単位。経路は施設から一意に決まるが、再計算を省くため一緒に持つ。 */
export interface Snapshot {
  readonly facilities: Facilities;
  readonly gold: number;
  readonly path: readonly Cell[];
  /** 報酬でもらい、まだ置いていない施設。資金より先に使う。 */
  readonly stock: FacilityCounts;
  /** 資金で買って置いている施設。撤去すると、この数までは資金で返す。 */
  readonly bought: FacilityCounts;
}

export interface GameState extends Snapshot {
  /** この建設を始めた時点の盤面。「リセット」で戻る先。 */
  readonly start: Snapshot;
  /** 直前の成功操作による歩数の変化。初期状態とリセット直後は null。 */
  readonly stepDelta: number | null;
  readonly history: readonly Snapshot[];
}

export type Action =
  | { readonly type: 'build'; readonly facility: FacilityKind; readonly cell: Cell }
  | { readonly type: 'remove'; readonly cell: Cell }
  | { readonly type: 'undo' }
  | { readonly type: 'reset' };

export type RejectReason =
  | 'outside'
  | 'entrance'
  | 'castle'
  | 'occupied'
  | 'empty'
  | 'insufficient-gold'
  | 'no-stock'
  | 'blocked'
  | 'no-history'
  | 'in-battle';

export type ActionResult =
  | { readonly ok: true; readonly state: GameState }
  | { readonly ok: false; readonly reason: RejectReason };

export function createGame(initialGold: number = INITIAL_GOLD): GameState {
  const facilities: Facilities = new Map<number, FacilityKind>();
  const path = findPath(facilities);
  if (!path) throw new Error('初期盤面に経路がありません');
  return startBuilding({ facilities, gold: initialGold, path, stock: NO_FACILITIES, bought: NO_FACILITIES });
}

/** 渡した盤面を起点に建設を始める。それ以前の操作は戻せない。 */
export function startBuilding({ facilities, gold, path, stock, bought }: Snapshot): GameState {
  const start: Snapshot = { facilities, gold, path, stock, bought };
  return { ...start, start, stepDelta: null, history: [] };
}

/**
 * 操作を適用した次の状態を返す純粋関数。渡された状態は変更しない。
 * 確定とプレビューの両方がこの関数を使うので、判定が食い違わない。
 */
export function applyAction(state: GameState, action: Action): ActionResult {
  switch (action.type) {
    case 'build':
      return build(state, action.facility, action.cell);
    case 'remove':
      return remove(state, action.cell);
    case 'undo':
      return undo(state);
    case 'reset':
      return { ok: true, state: startBuilding(state.start) };
  }
}

function build(state: GameState, facility: FacilityKind, cell: Cell): ActionResult {
  const reason = rejectFixedCell(cell);
  if (reason) return reject(reason);
  if (state.facilities.has(cellIndex(cell))) return reject('occupied');
  const facilities = new Map(state.facilities).set(cellIndex(cell), facility);
  const { gold, stock, bought } = state;
  if (stock[facility] > 0) {
    return commit(state, { facilities, gold, bought, stock: addCount(stock, facility, -1) });
  }
  const cost = FACILITY_COST[facility];
  if (cost === null) return reject('no-stock');
  if (gold < cost) return reject('insufficient-gold');
  return commit(state, { facilities, gold: gold - cost, stock, bought: addCount(bought, facility, 1) });
}

function remove(state: GameState, cell: Cell): ActionResult {
  const reason = rejectFixedCell(cell);
  if (reason) return reject(reason);
  const facility = state.facilities.get(cellIndex(cell));
  if (!facility) return reject('empty');

  const facilities = new Map(state.facilities);
  facilities.delete(cellIndex(cell));
  // 出撃前の組み替えを試しやすいように、買った分は全額、もらった分は手持ちに返す。
  const { gold, stock, bought } = state;
  const cost = FACILITY_COST[facility];
  return cost !== null && bought[facility] > 0
    ? commit(state, { facilities, gold: gold + cost, stock, bought: addCount(bought, facility, -1) })
    : commit(state, { facilities, gold, bought, stock: addCount(stock, facility, 1) });
}

function undo(state: GameState): ActionResult {
  const previous = state.history.at(-1);
  if (!previous) return reject('no-history');
  return {
    ok: true,
    state: {
      ...previous,
      start: state.start,
      stepDelta: stepCount(previous.path) - stepCount(state.path),
      history: state.history.slice(0, -1),
    },
  };
}

/** 候補盤面に経路があるときだけ、盤面・残高・手持ち・経路・履歴をまとめて更新する。 */
function commit(state: GameState, next: Omit<Snapshot, 'path'>): ActionResult {
  const path = findPath(next.facilities);
  if (!path) return reject('blocked');
  const snapshot: Snapshot = {
    facilities: state.facilities,
    gold: state.gold,
    path: state.path,
    stock: state.stock,
    bought: state.bought,
  };
  return {
    ok: true,
    state: {
      ...next,
      path,
      start: state.start,
      stepDelta: stepCount(path) - stepCount(state.path),
      history: [...state.history, snapshot],
    },
  };
}

function rejectFixedCell(cell: Cell): RejectReason | null {
  if (!isInside(cell)) return 'outside';
  if (sameCell(cell, ENTRANCE)) return 'entrance';
  if (sameCell(cell, CASTLE)) return 'castle';
  return null;
}

function reject(reason: RejectReason): ActionResult {
  return { ok: false, reason };
}
