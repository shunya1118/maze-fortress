import type { Cell, Field } from '../core/grid';

/** 盤外の装飾（洞窟と城の屋根・土台）に使う余白。単位はマス。 */
const MARGIN_TOP = 0.8;
const MARGIN_BOTTOM = 0.45;
const MARGIN_SIDE = 0.25;

/** 画面とマスの変換に必要な値。単位は渡された幅・高さと同じ。 */
export interface BoardLayout {
  readonly field: Field;
  readonly width: number;
  readonly height: number;
  readonly left: number;
  readonly top: number;
  readonly cellSize: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** 盤面全体と余白が収まる最大のマスを選び、中央に置く。 */
export function computeBoardLayout(field: Field, width: number, height: number): BoardLayout {
  const { cols, rows } = field;
  const totalRows = rows + MARGIN_TOP + MARGIN_BOTTOM;
  const cellSize = Math.max(
    1,
    Math.floor(Math.min(width / (cols + MARGIN_SIDE * 2), height / totalRows)),
  );
  return {
    field,
    width,
    height,
    left: Math.round((width - cellSize * cols) / 2),
    top: Math.round((height - cellSize * totalRows) / 2 + cellSize * MARGIN_TOP),
    cellSize,
  };
}

export function sameLayout(a: BoardLayout, b: BoardLayout): boolean {
  return a.field === b.field && a.width === b.width && a.height === b.height;
}

/** 画面上の点を含むマス。盤外の点には範囲外の座標を返すので、必要なら isInside で確かめる。 */
export function pointToCell(layout: BoardLayout, point: Point): Cell {
  const { x, y } = pointToGrid(layout, point);
  return { x: Math.floor(x), y: Math.floor(y) };
}

/** マスの大きさを1とした、盤面の左上からの位置。 */
export function pointToGrid(layout: BoardLayout, point: Point): Point {
  return { x: (point.x - layout.left) / layout.cellSize, y: (point.y - layout.top) / layout.cellSize };
}

export function cellCenter(layout: BoardLayout, cell: Cell): Point {
  return {
    x: layout.left + (cell.x + 0.5) * layout.cellSize,
    y: layout.top + (cell.y + 0.5) * layout.cellSize,
  };
}
