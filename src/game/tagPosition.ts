import type { Cell } from '../core/grid';
import { cellCenter, type BoardLayout } from './boardLayout';

/** ラベルの中心の高さ。なぞったマスの上、空きがなければ下。どちらにも出せなければ null で、列の横に出す。 */
export function tagRow(layout: BoardLayout, cells: readonly Cell[]): number | null {
  const { cellSize: s, height } = layout;
  const rows = cells.map((cell) => cellCenter(layout, cell).y);
  const above = Math.min(...rows) - s * 1.6;
  if (above > s * 0.5) return above;
  const below = Math.max(...rows) + s * 1.6;
  return below < height - s * 0.5 ? below : null;
}

/** 列の横に出すラベルの中心。広く空いている側に出し、画面の外へはみ出さない。 */
export function besideColumn(layout: BoardLayout, cells: readonly Cell[], tagWidth: number): { x: number; y: number } {
  const { cellSize: s, width } = layout;
  const first = cellCenter(layout, cells[0]!);
  const last = cellCenter(layout, cells.at(-1)!);
  const offset = s * 0.75 + tagWidth / 2;
  const x = first.x < width / 2
    ? Math.min(first.x + offset, width - tagWidth / 2) : Math.max(first.x - offset, tagWidth / 2);
  return { x, y: (first.y + last.y) / 2 };
}
