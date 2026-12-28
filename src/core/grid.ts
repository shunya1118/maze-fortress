export interface Cell {
  readonly x: number;
  readonly y: number;
}

export const COLS = 10;
export const ROWS = 16;
export const ENTRANCE: Cell = { x: 4, y: 0 };
export const CASTLE: Cell = { x: 4, y: 15 };

export function sameCell(a: Cell, b: Cell): boolean {
  return a.x === b.x && a.y === b.y;
}

export function isInside({ x, y }: Cell): boolean {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && x < COLS && y >= 0 && y < ROWS;
}

/** from から to の方へまっすぐ並ぶマス。縦と横のうち、離れている方に伸ばす。同じだけ離れていれば横にする。 */
export function lineCells(from: Cell, to: Cell): readonly Cell[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  const length = Math.abs(horizontal ? dx : dy);
  return Array.from({ length: length + 1 }, (_, i) => (horizontal
    ? { x: from.x + Math.sign(dx) * i, y: from.y }
    : { x: from.x, y: from.y + Math.sign(dy) * i }));
}

/** 盤内のセルを一意な番号にする。盤外のセルには使わない。 */
export function cellIndex({ x, y }: Cell): number {
  return y * COLS + x;
}

export function cellAt(index: number): Cell {
  return { x: index % COLS, y: Math.floor(index / COLS) };
}
