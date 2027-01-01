import {
  NO_FACILITIES, NO_LEVELS, addCount, canRebuild, facilityCost, isTower, nextUpgradeCost, upgradeSpent,
  type Facilities, type FacilityCounts, type FacilityKind, type Levels, type TowerLevel,
} from './facility';
import { OPEN_FIELD, cellIndex, isInside, sameCell, type Cell, type Field } from './grid';
import { findPath, stepCount } from './path';

export const INITIAL_GOLD = 200;

/** 取り消しとリセットで復元する単位。経路は施設から一意に決まるが、再計算を省くため一緒に持つ。 */
export interface Snapshot {
  readonly facilities: Facilities;
  readonly levels: Levels;
  readonly gold: number;
  readonly path: readonly Cell[];
  /** 報酬でもらい、まだ置いていない施設。資金より先に使う。 */
  readonly stock: FacilityCounts;
  /** 資金で買って置いている施設。撤去すると、この数までは資金で返す。 */
  readonly bought: FacilityCounts;
}

export interface GameState extends Snapshot {
  readonly field: Field;
  /** この建設を始めた時点の盤面。「リセット」で戻る先。 */
  readonly start: Snapshot;
  /** 直前の成功操作による歩数の変化。初期状態とリセット直後は null。 */
  readonly stepDelta: number | null;
  readonly history: readonly Snapshot[];
}

export type Action =
  | { readonly type: 'build'; readonly facility: FacilityKind; readonly cell: Cell }
  | { readonly type: 'remove'; readonly cell: Cell }
  /** なぞったマスへの操作。1マスずつ順に行ったのと同じ結果を、1回の操作として扱う。 */
  | { readonly type: 'build-line'; readonly facility: FacilityKind; readonly cells: readonly Cell[] }
  | { readonly type: 'remove-line'; readonly cells: readonly Cell[] }
  /** 塔を1段階だけ強化する。 */
  | { readonly type: 'upgrade'; readonly cell: Cell }
  | { readonly type: 'upgrade-line'; readonly cells: readonly Cell[] }
  | { readonly type: 'undo' }
  | { readonly type: 'reset' };

export type RejectReason =
  | 'outside'
  | 'entrance'
  | 'castle'
  | 'rock'
  | 'pond'
  | 'bed'
  | 'occupied'
  | 'empty'
  | 'not-tower'
  | 'max-level'
  | 'insufficient-gold'
  | 'no-stock'
  | 'blocked'
  | 'no-history'
  | 'in-battle';

/** なぞったマスのうち、操作できずに飛ばしたもの。 */
export interface Skip {
  readonly cell: Cell;
  readonly reason: RejectReason;
}

export type ActionResult =
  | { readonly ok: true; readonly state: GameState; readonly skipped?: readonly Skip[] }
  | { readonly ok: false; readonly reason: RejectReason };

export function createGame(initialGold: number = INITIAL_GOLD, field: Field = OPEN_FIELD): GameState {
  const facilities: Facilities = new Map<number, FacilityKind>();
  const path = findPath(field, facilities);
  if (!path) throw new Error('初期盤面に経路がありません');
  return startBuilding({ field, facilities, levels: NO_LEVELS, gold: initialGold, path, stock: { ...NO_FACILITIES, ...field.perk?.stock }, bought: NO_FACILITIES });
}

/** 渡した盤面を起点に建設を始める。それ以前の操作は戻せない。 */
export function startBuilding({ field, facilities, levels, gold, path, stock, bought }: Snapshot & Pick<GameState, 'field'>): GameState {
  const start: Snapshot = { facilities, levels, gold, path, stock, bought };
  return { field, ...start, start, stepDelta: null, history: [] };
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
    case 'build-line':
      return applyLine(state, action.cells, (current, cell) => build(current, action.facility, cell));
    case 'remove-line':
      return applyLine(state, action.cells, remove);
    case 'upgrade':
      return upgrade(state, action.cell);
    case 'upgrade-line':
      return applyLine(state, action.cells, upgrade);
    case 'undo':
      return undo(state);
    case 'reset':
      return { ok: true, state: startBuilding({ field: state.field, ...state.start }) };
  }
}

/**
 * 資金か手持ちで、1つでも置けるか。封鎖など、マスごとの条件は見ない。
 * 石壁や豆の垣を建て替えるときはその分が先に返るので、最も多く返るもので数える。
 */
export function canAfford(state: GameState, facility: FacilityKind): boolean {
  if (state.stock[facility] > 0) return true;
  const cost = facilityCost(facility, state.field.perk);
  if (cost === null) return false;
  const golds = [...state.facilities].flatMap(([index, kind]) => (canRebuild(kind, facility) ? [refund(state, index, kind).gold] : []));
  return Math.max(state.gold, ...golds) >= cost;
}

/** 盤面の塔を次の段階にする価格のうち、最も安いもの。強化できる塔がなければ null。 */
export function cheapestUpgrade({ facilities, levels, field }: GameState): number | null {
  const costs = [...facilities].flatMap(([index, kind]) => (
    isTower(kind) ? nextUpgradeCost(kind, levels.get(index) ?? 1, field.perk) ?? [] : []));
  return costs.length > 0 ? Math.min(...costs) : null;
}

function build(state: GameState, facility: FacilityKind, cell: Cell): ActionResult {
  const reason = rejectFixedCell(state.field, cell);
  if (reason) return reject(reason);
  if (state.field.beds.has(cellIndex(cell))) return reject('bed');
  const current = state.facilities.get(cellIndex(cell));
  // 石壁と豆の垣だけは、塔や特殊壁へ直接建て替えられる。ほかは撤去してから置く。
  if (current && !canRebuild(current, facility)) return reject('occupied');
  const facilities = new Map(state.facilities).set(cellIndex(cell), facility);
  const { gold, stock, bought, levels } = current ? refund(state, cellIndex(cell), current) : state;
  if (stock[facility] > 0) {
    return commit(state, { facilities, levels, gold, bought, stock: addCount(stock, facility, -1) });
  }
  const cost = facilityCost(facility, state.field.perk);
  if (cost === null) return reject('no-stock');
  if (gold < cost) return reject('insufficient-gold');
  return commit(state, { facilities, levels, gold: gold - cost, stock, bought: addCount(bought, facility, 1) });
}

function remove(state: GameState, cell: Cell): ActionResult {
  const reason = rejectFixedCell(state.field, cell);
  if (reason) return reject(reason);
  const facility = state.facilities.get(cellIndex(cell));
  if (!facility) return reject(state.field.beds.has(cellIndex(cell)) ? 'bed' : 'empty');

  const facilities = new Map(state.facilities);
  facilities.delete(cellIndex(cell));
  return commit(state, { facilities, ...refund(state, cellIndex(cell), facility) });
}

function upgrade(state: GameState, cell: Cell): ActionResult {
  const reason = rejectFixedCell(state.field, cell);
  if (reason) return reject(reason);
  const index = cellIndex(cell);
  const facility = state.facilities.get(index);
  if (!facility || !isTower(facility)) return reject('not-tower');
  const level = state.levels.get(index) ?? 1;
  const cost = nextUpgradeCost(facility, level, state.field.perk);
  if (cost === null) return reject('max-level');
  if (state.gold < cost) return reject('insufficient-gold');
  const { facilities, gold, stock, bought } = state;
  const levels = new Map(state.levels).set(index, (level + 1) as TowerLevel);
  return commit(state, { facilities, levels, gold: gold - cost, stock, bought });
}

/** 出撃前の組み替えを試しやすいように、買った分は全額、もらった分は手持ちに返す。強化はいつも資金で払うので、使った分を資金で返す。 */
function refund(
  { gold, stock, bought, levels, field }: GameState, index: number, facility: FacilityKind,
): Pick<Snapshot, 'gold' | 'stock' | 'bought' | 'levels'> {
  const spent = isTower(facility) ? upgradeSpent(facility, levels.get(index) ?? 1, field.perk) : 0;
  const left = new Map(levels);
  left.delete(index);
  const cost = facilityCost(facility, field.perk);
  return cost !== null && bought[facility] > 0
    ? { gold: gold + spent + cost, levels: left, stock, bought: addCount(bought, facility, -1) }
    : { gold: gold + spent, levels: left, bought, stock: addCount(stock, facility, 1) };
}

/** 直す必要のある理由を先に並べる。1つも操作できなかったときに、どれを伝えるかを決める。 */
const REASON_PRIORITY: readonly RejectReason[] = ['blocked', 'insufficient-gold', 'no-stock', 'max-level'];

/** できないマスは飛ばして順に行い、履歴には1件だけ残す。 */
function applyLine(
  state: GameState, cells: readonly Cell[], apply: (state: GameState, cell: Cell) => ActionResult,
): ActionResult {
  let current = state;
  const skipped: Skip[] = [];
  for (const cell of cells) {
    const result = apply(current, cell);
    if (result.ok) current = result.state;
    else skipped.push({ cell, reason: result.reason });
  }
  if (current === state) {
    const reasons = skipped.map(({ reason }) => reason);
    return reject(REASON_PRIORITY.find((reason) => reasons.includes(reason)) ?? reasons[0] ?? 'outside');
  }
  return {
    ok: true,
    state: {
      ...current,
      stepDelta: stepCount(current.path) - stepCount(state.path),
      // 最初の1マスで残した、なぞる前の盤面までで止める。
      history: current.history.slice(0, state.history.length + 1),
    },
    skipped,
  };
}

function undo(state: GameState): ActionResult {
  const previous = state.history.at(-1);
  if (!previous) return reject('no-history');
  return {
    ok: true,
    state: {
      ...previous,
      field: state.field,
      start: state.start,
      stepDelta: stepCount(previous.path) - stepCount(state.path),
      history: state.history.slice(0, -1),
    },
  };
}

/** 候補盤面に経路があるときだけ、盤面・残高・手持ち・経路・履歴をまとめて更新する。 */
function commit(state: GameState, next: Omit<Snapshot, 'path'>): ActionResult {
  const path = findPath(state.field, next.facilities);
  if (!path) return reject('blocked');
  const snapshot: Snapshot = {
    facilities: state.facilities,
    levels: state.levels,
    gold: state.gold,
    path: state.path,
    stock: state.stock,
    bought: state.bought,
  };
  return {
    ok: true,
    state: {
      ...next,
      field: state.field,
      path,
      start: state.start,
      stepDelta: stepCount(path) - stepCount(state.path),
      history: [...state.history, snapshot],
    },
  };
}

function rejectFixedCell(field: Field, cell: Cell): RejectReason | null {
  if (!isInside(field, cell)) return 'outside';
  if (sameCell(cell, field.entrance)) return 'entrance';
  if (sameCell(cell, field.castle)) return 'castle';
  if (field.rocks.has(cellIndex(cell))) return field.ponds?.has(cellIndex(cell)) ? 'pond' : 'rock';
  return null;
}

/** 施設を置いてよいマスか。すでに施設があるかと、封鎖になるかは見ない。 */
export function canPlace(field: Field, cell: Cell): boolean {
  return rejectFixedCell(field, cell) === null && !field.beds.has(cellIndex(cell));
}

function reject(reason: RejectReason): ActionResult {
  return { ok: false, reason };
}
