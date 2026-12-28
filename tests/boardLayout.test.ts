import { describe, expect, it } from 'vitest';
import { OPEN_FIELD, isInside } from '../src/core/grid';
import { cellCenter, computeBoardLayout, pointToCell } from '../src/game/boardLayout';
import { COLS, ROWS, at } from './helpers';

// 盤面領域の大きさ。CSS px、高解像度の実ピクセル、横長、極小を含む。
const SIZES = [[375, 520], [390, 690], [1170, 2070], [750, 1040], [800, 300], [120, 90]] as const;

describe.each(SIZES)('盤面領域 %i×%i', (width, height) => {
  const layout = computeBoardLayout(OPEN_FIELD, width, height);
  const { left, top, cellSize } = layout;
  const right = left + cellSize * COLS;
  const bottom = top + cellSize * ROWS;

  it('盤面が領域内に収まる', () => {
    expect(left).toBeGreaterThanOrEqual(0);
    expect(top).toBeGreaterThanOrEqual(0);
    expect(right).toBeLessThanOrEqual(width);
    expect(bottom).toBeLessThanOrEqual(height);
  });

  it('全マスの中心と四隅付近が同じマスに変換される', () => {
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const center = cellCenter(layout, at(x, y));
        const reach = cellSize / 2 - 0.01;
        for (const [dx, dy] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
          const point = { x: center.x + dx * reach, y: center.y + dy * reach };
          expect(pointToCell(layout, point)).toEqual(at(x, y));
        }
      }
    }
  });

  it('盤面の縁のすぐ外は盤外になる', () => {
    const middle = { x: (left + right) / 2, y: (top + bottom) / 2 };
    expect(isInside(OPEN_FIELD, pointToCell(layout, { x: left - 0.01, y: middle.y }))).toBe(false);
    expect(isInside(OPEN_FIELD, pointToCell(layout, { x: right, y: middle.y }))).toBe(false);
    expect(isInside(OPEN_FIELD, pointToCell(layout, { x: middle.x, y: top - 0.01 }))).toBe(false);
    expect(isInside(OPEN_FIELD, pointToCell(layout, { x: middle.x, y: bottom }))).toBe(false);
  });
});
