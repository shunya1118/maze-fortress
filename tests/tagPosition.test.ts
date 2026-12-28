import { describe, expect, it } from 'vitest';
import { OPEN_FIELD } from '../src/core/grid';
import { cellCenter, computeBoardLayout } from '../src/game/boardLayout';
import { besideColumn, tagRow } from '../src/game/tagPosition';
import { COLS, ROWS, at, row } from './helpers';

const column = (x: number, up = false) => {
  const cells = Array.from({ length: ROWS }, (_, y) => at(x, y));
  return up ? cells.reverse() : cells;
};

describe('予告のラベルの位置', () => {
  it('横の列は上に、上端の列は下に出し、縦いっぱいの列は横に回す', () => {
    const layout = computeBoardLayout(OPEN_FIELD, 390, 697);
    const y = (n: number) => cellCenter(layout, at(0, n)).y;
    expect(tagRow(layout, row(7, 0, 9))).toBeCloseTo(y(7) - layout.cellSize * 1.6);
    expect(tagRow(layout, row(0, 0, 9))).toBeCloseTo(y(0) + layout.cellSize * 1.6);
    expect(tagRow(layout, column(5))).toBeNull();
  });

  // 盤面の画像の大きさ。画面では 390×844、375×667、320×568 にあたる。
  it.each([[390, 697], [375, 520], [320, 421]])('P2-4: %d×%dでは、縦の列に重ならず、画面からもはみ出さない', (width, height) => {
    const layout = computeBoardLayout(OPEN_FIELD, width, height);
    const tagWidth = layout.cellSize * 4;
    for (let x = 0; x < COLS; x++) {
      const center = cellCenter(layout, at(x, 0)).x;
      const position = besideColumn(layout, column(x), tagWidth);
      expect(besideColumn(layout, column(x, true), tagWidth)).toEqual(position);
      expect(position.x - tagWidth / 2).toBeGreaterThanOrEqual(0);
      expect(position.x + tagWidth / 2).toBeLessThanOrEqual(width);
      expect(Math.abs(position.x - center) - tagWidth / 2).toBeGreaterThan(layout.cellSize / 2);
    }
  });
});
