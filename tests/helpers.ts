import { expect } from 'vitest';
import { applyAction, type Action, type GameState } from '../src/core/game';
import type { BlockedCells } from '../src/core/path';
import { CASTLE_MAX_HP } from '../src/core/battle';
import { NO_FACILITIES } from '../src/core/facility';
import { BASE_STATS, type RewardSituation } from '../src/core/rewards';
import { OPEN_FIELD, cellIndex, isInside, type Cell } from '../src/core/grid';
import type { GameSession } from '../src/core/session';
import { STAGES } from '../src/core/stages';

/** 広さや入口などの指定がないテストで使う、何もない盤面。 */
export const { cols: COLS, rows: ROWS, entrance: ENTRANCE, castle: CASTLE } = OPEN_FIELD;

/** 弓塔だけを建て、無傷で最初のWaveを守り切ったときの、報酬の候補の条件。 */
export const ARCHER_ONLY: RewardSituation = {
  facilities: new Map([[0, 'archer']]), stock: NO_FACILITIES, stats: BASE_STATS, castleHp: CASTLE_MAX_HP,
};

export const at = (x: number, y: number): Cell => ({ x, y });

export function mustApply(state: GameState, action: Action): GameState {
  const result = applyAction(state, action);
  if (!result.ok) throw new Error(`拒否された: ${result.reason} ${JSON.stringify(action)}`);
  return result.state;
}

export function buildAll(state: GameState, cells: readonly Cell[]): GameState {
  return cells.reduce((current, cell) => mustApply(current, { type: 'build', facility: 'wall', cell }), state);
}

export const row = (y: number, fromX: number, toX: number): Cell[] =>
  Array.from({ length: toX - fromX + 1 }, (_, i) => at(fromX + i, y));

export function expectValidPath(path: readonly Cell[], walls: BlockedCells): void {
  expect(path[0]).toEqual(ENTRANCE);
  expect(path.at(-1)).toEqual(CASTLE);
  path.forEach((cell, i) => {
    expect(isInside(OPEN_FIELD, cell)).toBe(true);
    expect(walls.has(cellIndex(cell))).toBe(false);
    const next = path[i + 1];
    if (next) expect(Math.abs(cell.x - next.x) + Math.abs(cell.y - next.y)).toBe(1);
  });
}

/** 幅優先探索とは別の方法（距離の緩和を収束まで反復）で最短歩数を求める。 */
export function referenceDistance(walls: ReadonlySet<number>): number {
  const distance = Array.from({ length: ROWS }, () => Array<number>(COLS).fill(Infinity));
  distance[ENTRANCE.y]![ENTRANCE.x] = 0;
  for (let changed = true; changed; ) {
    changed = false;
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (walls.has(cellIndex(at(x, y)))) continue;
        const best = 1 + Math.min(
          distance[y - 1]?.[x] ?? Infinity,
          distance[y + 1]?.[x] ?? Infinity,
          distance[y]![x - 1] ?? Infinity,
          distance[y]![x + 1] ?? Infinity,
        );
        if (best < distance[y]![x]!) {
          distance[y]![x] = best;
          changed = true;
        }
      }
    }
  }
  return distance[CASTLE.y]![CASTLE.x]!;
}

export { seededRandom } from '../src/core/random';

/** クリアした後に、マップで次の庭を選ぶ。最後の庭の後は、最初の庭を選ぶ。 */
export function goNext(session: GameSession): void {
  session.selectStage(session.nextStage ?? STAGES[0]!);
}
