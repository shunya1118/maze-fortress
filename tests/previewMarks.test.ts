import { describe, expect, it } from 'vitest';
import { applyAction, createGame, type Action, type GameState } from '../src/core/game';
import { cellIndex, type Cell } from '../src/core/grid';
import { previewMarks } from '../src/game/previewMarks';
import { CASTLE, ENTRANCE, at, buildAll, row } from './helpers';

const marksOf = (state: GameState, cells: readonly Cell[], action: Action) =>
  previewMarks(cells, applyAction(state, action)).map(({ mark }) => mark);
const wall = (cells: readonly Cell[]) => ({ type: 'build-line', facility: 'wall', cells }) as const;

describe('予告の印', () => {
  it('P2-3: なぞった列では、理由によらず飛ばすマスのすべてに✕を付ける', () => {
    const start = buildAll(createGame(), [at(2, 7)]);
    expect(marksOf(start, row(7, 0, 5), wall(row(7, 0, 5)))).toEqual(['ok', 'ok', 'cross', 'ok', 'ok', 'ok']);
    for (const fixed of [ENTRANCE, CASTLE]) {
      expect(marksOf(start, row(fixed.y, 3, 5), wall(row(fixed.y, 3, 5)))).toEqual(['ok', 'cross', 'ok']);
    }
    expect(marksOf(start, row(7, 1, 3), { type: 'remove-line', cells: row(7, 1, 3) })).toEqual(['cross', 'ok', 'cross']);
  });

  it('P2-3: ✕のマスは変わらず、ほかのマスは変わる', () => {
    const start = buildAll(createGame(), row(7, 3, 5));
    const cells = row(7, 0, 9);
    const result = applyAction(start, wall(cells));
    if (!result.ok) throw new Error(result.reason);
    for (const { cell, mark } of previewMarks(cells, result)) {
      const index = cellIndex(cell);
      expect(result.state.facilities.get(index) !== start.facilities.get(index)).toBe(mark === 'ok');
    }
  });

  it('P2-3: 1マスも操作できない列は、すべて✕にする', () => {
    const start = buildAll(createGame(), row(7, 3, 5));
    expect(marksOf(start, row(7, 3, 5), wall(row(7, 3, 5)))).toEqual(['cross', 'cross', 'cross']);
  });

  it('1マスのときは、施設の範囲を見られるように、直せる理由がある場合だけ✕を付ける', () => {
    const start = buildAll(createGame(), row(7, 0, 8));
    const single = (cell: Cell) => marksOf(start, [cell], { type: 'build', facility: 'wall', cell });
    expect([single(at(0, 7)), single(at(9, 7)), single(at(0, 0))]).toEqual([['outline'], ['cross'], ['ok']]);
  });
});
