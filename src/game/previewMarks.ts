import type { ActionResult } from '../core/game';
import { cellIndex, type Cell } from '../core/grid';
import { previewReason } from '../ui/messages';

/** ok：操作できる、cross：操作できないので✕を出す、outline：枠だけを出す。 */
export type Mark = 'ok' | 'cross' | 'outline';

/** 予告するマスごとの印。なぞっているときは、飛ばすマスのすべてに✕を付ける。 */
export function previewMarks(cells: readonly Cell[], result: ActionResult): readonly { cell: Cell; mark: Mark }[] {
  const skipped = new Set(result.ok ? result.skipped?.map(({ cell }) => cellIndex(cell)) : cells.map(cellIndex));
  // 施設に乗せて範囲を見るだけのときは、✕で隠さない。
  const failed: Mark = cells.length > 1 || (!result.ok && previewReason(result.reason)) ? 'cross' : 'outline';
  return cells.map((cell) => ({ cell, mark: skipped.has(cellIndex(cell)) ? failed : 'ok' }));
}
