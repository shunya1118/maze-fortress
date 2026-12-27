import { CASTLE, ENTRANCE, cellIndex, isInside, sameCell, type Cell } from './grid';
import { findPath, stepCount } from './path';

export const INITIAL_GOLD = 200;
export const WALL_COST = 5;

/** 取り消しで復元する単位。経路は壁から一意に決まるが、再計算を省くため一緒に持つ。 */
interface Snapshot {
  readonly walls: ReadonlySet<number>;
  readonly gold: number;
  readonly path: readonly Cell[];
}

export interface GameState extends Snapshot {
  readonly initialGold: number;
  /** 直前の成功操作による歩数の変化。初期状態とリセット直後は null。 */
  readonly stepDelta: number | null;
  readonly history: readonly Snapshot[];
}

export type Action =
  | { readonly type: 'build'; readonly cell: Cell }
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
  | 'blocked'
  | 'no-history';

export type ActionResult =
  | { readonly ok: true; readonly state: GameState }
  | { readonly ok: false; readonly reason: RejectReason };

export function createGame(initialGold: number = INITIAL_GOLD): GameState {
  const walls: ReadonlySet<number> = new Set<number>();
  const path = findPath(walls);
  if (!path) throw new Error('初期盤面に経路がありません');
  return { walls, gold: initialGold, path, initialGold, stepDelta: null, history: [] };
}

/**
 * 操作を適用した次の状態を返す純粋関数。渡された状態は変更しない。
 * 確定とプレビューの両方がこの関数を使うので、判定が食い違わない。
 */
export function applyAction(state: GameState, action: Action): ActionResult {
  switch (action.type) {
    case 'build':
      return build(state, action.cell);
    case 'remove':
      return remove(state, action.cell);
    case 'undo':
      return undo(state);
    case 'reset':
      return { ok: true, state: createGame(state.initialGold) };
  }
}

function build(state: GameState, cell: Cell): ActionResult {
  const reason = rejectFixedCell(cell);
  if (reason) return reject(reason);
  if (state.walls.has(cellIndex(cell))) return reject('occupied');
  if (state.gold < WALL_COST) return reject('insufficient-gold');

  const walls = new Set(state.walls).add(cellIndex(cell));
  return commit(state, walls, state.gold - WALL_COST);
}

function remove(state: GameState, cell: Cell): ActionResult {
  const reason = rejectFixedCell(cell);
  if (reason) return reject(reason);
  if (!state.walls.has(cellIndex(cell))) return reject('empty');

  const walls = new Set(state.walls);
  walls.delete(cellIndex(cell));
  return commit(state, walls, state.gold + WALL_COST);
}

function undo(state: GameState): ActionResult {
  const previous = state.history.at(-1);
  if (!previous) return reject('no-history');
  return {
    ok: true,
    state: {
      ...previous,
      initialGold: state.initialGold,
      stepDelta: stepCount(previous.path) - stepCount(state.path),
      history: state.history.slice(0, -1),
    },
  };
}

/** 候補盤面に経路があるときだけ、盤面・残高・経路・履歴をまとめて更新する。 */
function commit(state: GameState, walls: ReadonlySet<number>, gold: number): ActionResult {
  const path = findPath(walls);
  if (!path) return reject('blocked');
  const snapshot: Snapshot = { walls: state.walls, gold: state.gold, path: state.path };
  return {
    ok: true,
    state: {
      walls,
      gold,
      path,
      initialGold: state.initialGold,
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
