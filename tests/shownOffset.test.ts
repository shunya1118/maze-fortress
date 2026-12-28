import { describe, expect, it } from 'vitest';
import { OPEN_FIELD } from '../src/core/grid';
import { cellCenter, computeBoardLayout, pointToCell } from '../src/game/boardLayout';
import { ShownOffset } from '../src/game/shownOffset';
import { at } from './helpers';

describe('揺れている盤面のタップ（魔法の演出 P2-2）', () => {
  const layout = computeBoardLayout(OPEN_FIELD, 1170, 2091);
  const border = cellCenter(layout, at(4, 5)).y + layout.cellSize / 2;
  const x = cellCenter(layout, at(4, 5)).x;
  /** 盤面が7.4画素だけ上にずれて見えている。 */
  const shaken = { x: 0, y: 7.4 };
  const still = { x: 0, y: 0 };
  const cellAt = (offset: ShownOffset, id: number, y: number, scroll: { x: number; y: number }) =>
    pointToCell(layout, offset.toBoard(id, { x, y }, scroll));

  it('境界の上下で、見えているマスを返す', () => {
    const offset = new ShownOffset();
    expect(cellAt(offset, 1, border - 3, shaken)).toEqual(at(4, 6));
    expect(cellAt(offset, 1, border - 9, shaken)).toEqual(at(4, 5));
    expect(cellAt(offset, 1, border - 3, still)).toEqual(at(4, 5));
  });

  it('押している間に揺れが戻っても、押したときのマスのまま。離せば今のずれに従う', () => {
    const offset = new ShownOffset();
    offset.press(1, shaken);
    expect(cellAt(offset, 1, border - 3, still)).toEqual(at(4, 6));
    // 別の指は、その指を置いたときのずれに従う。
    expect(cellAt(offset, 2, border - 3, still)).toEqual(at(4, 5));
    offset.release(1);
    expect(cellAt(offset, 1, border - 3, still)).toEqual(at(4, 5));
    offset.press(1, shaken);
    offset.clear();
    expect(cellAt(offset, 1, border - 3, still)).toEqual(at(4, 5));
  });
});
