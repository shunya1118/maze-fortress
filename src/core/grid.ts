import type { Perk } from './perk';

export interface Cell {
  readonly x: number;
  readonly y: number;
}

/** 盤面の最大の広さ。スマホの縦画面で押せる大きさを保つための上限。 */
export const MAX_COLS = 10;
export const MAX_ROWS = 16;

/** ステージごとの地形。建設や戦闘では変わらない。 */
export interface Field {
  readonly cols: number;
  readonly rows: number;
  readonly entrance: Cell;
  readonly castle: Cell;
  /** 最初からある岩のマス番号。敵は通れず、撤去も建て替えもできない。 */
  readonly rocks: ReadonlySet<number>;
  /** rocks のうち、絵と名前が池になるマス番号。ルールは岩と同じ。 */
  readonly ponds?: ReadonlySet<number>;
  /** 花壇のマス番号。敵は通れるが、何も置けない。 */
  readonly beds: ReadonlySet<number>;
  /** 地形と一緒に決まっている、庭の特徴。 */
  readonly perk?: Perk;
}

/** 何もない、最大の広さの盤面。 */
export const OPEN_FIELD: Field = {
  cols: MAX_COLS, rows: MAX_ROWS, entrance: { x: 4, y: 0 }, castle: { x: 4, y: 15 }, rocks: new Set(), beds: new Set(),
};

export function sameCell(a: Cell, b: Cell): boolean {
  return a.x === b.x && a.y === b.y;
}

export function isInside({ cols, rows }: Field, { x, y }: Cell): boolean {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && x < cols && y >= 0 && y < rows;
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

/** 盤内のセルを一意な番号にする。番号は盤面の広さによらない。盤外のセルには使わない。 */
export function cellIndex({ x, y }: Cell): number {
  return y * MAX_COLS + x;
}

export function cellAt(index: number): Cell {
  return { x: index % MAX_COLS, y: Math.floor(index / MAX_COLS) };
}
