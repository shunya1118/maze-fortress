import { cellAt, cellIndex, isInside, sameCell, type Cell, type Field } from './grid';

/** 通行できないマスの集まり。壁の Set も施設の Map も渡せる。 */
export type BlockedCells = Pick<ReadonlySet<number>, 'has'>;

/** 探索順は仕様で固定（下、右、左、上）。同距離の経路の選ばれ方がこれで決まる。 */
const DIRECTIONS: readonly Cell[] = [
  { x: 0, y: 1 },
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: -1 },
];

/**
 * 入口から城までの最短経路を幅優先探索で1本返す。両端を含む。
 * 岩と blocked のマスは通れない。到達できない場合は null。
 */
export function findPath(field: Field, blocked: BlockedCells): readonly Cell[] | null {
  const start = cellIndex(field.entrance);
  const parents = new Map<number, number | null>([[start, null]]);
  const queue: number[] = [start];

  // for...of は走査中に追加された要素も順に処理する。
  for (const current of queue) {
    const cell = cellAt(current);
    if (sameCell(cell, field.castle)) return tracePath(parents, current);

    for (const direction of DIRECTIONS) {
      const next = { x: cell.x + direction.x, y: cell.y + direction.y };
      if (!isInside(field, next)) continue;
      const index = cellIndex(next);
      if (blocked.has(index) || field.rocks.has(index) || parents.has(index)) continue;
      parents.set(index, current);
      queue.push(index);
    }
  }
  return null;
}

function tracePath(parents: ReadonlyMap<number, number | null>, goal: number): readonly Cell[] {
  const path: Cell[] = [];
  let current: number | null | undefined = goal;
  while (current != null) {
    path.push(cellAt(current));
    current = parents.get(current);
  }
  return path.reverse();
}

/** 歩数は始点を除いたマス数。 */
export function stepCount(path: readonly Cell[]): number {
  return path.length - 1;
}
