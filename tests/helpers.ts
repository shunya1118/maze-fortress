import { expect } from 'vitest';
import { applyAction, type Action, type GameState } from '../src/core/game';
import type { BlockedCells } from '../src/core/path';
import { CASTLE, COLS, ENTRANCE, ROWS, cellIndex, isInside, type Cell } from '../src/core/grid';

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
    expect(isInside(cell)).toBe(true);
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

/** テストを再現できるようにするための簡易な擬似乱数（mulberry32）。 */
export function seededRandom(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
