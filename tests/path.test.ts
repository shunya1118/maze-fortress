import { describe, expect, it } from 'vitest';
import { OPEN_FIELD, cellIndex } from '../src/core/grid';
import { findPath, stepCount } from '../src/core/path';
import { COLS, ROWS, at, expectValidPath, referenceDistance, row, seededRandom } from './helpers';

const wallSet = (cells: { x: number; y: number }[]) => new Set(cells.map(cellIndex));

describe('findPath', () => {
  it('障害物がなければ入口から城まで直進する', () => {
    const path = findPath(OPEN_FIELD, new Set());
    expect(path).toEqual(Array.from({ length: 16 }, (_, y) => at(4, y)));
  });

  it('同じ距離なら右側を通る', () => {
    const path = findPath(OPEN_FIELD, wallSet([at(4, 7)]))!;
    expect(stepCount(path)).toBe(17);
    expect(path).toContainEqual(at(5, 7));
    expect(path).not.toContainEqual(at(3, 7));
  });

  it('左の方が短ければ左側を通る', () => {
    const path = findPath(OPEN_FIELD, wallSet(row(7, 4, 9)))!;
    expect(stepCount(path)).toBe(17);
    expect(path).toContainEqual(at(3, 7));
  });

  it('上へ戻る必要がある迷路でも経路を見つける', () => {
    const walls = wallSet([at(5, 0), at(5, 1), ...row(3, 0, 6), at(7, 1), at(7, 2), at(7, 3)]);
    const path = findPath(OPEN_FIELD, walls)!;
    expectValidPath(path, walls);
    expect(stepCount(path)).toBe(referenceDistance(walls));
    const start = path.findIndex((cell) => cell.x === 6 && cell.y === 2);
    expect(path.slice(start, start + 3)).toEqual([at(6, 2), at(6, 1), at(6, 0)]);
  });

  it('経路がなければ null を返す', () => {
    expect(findPath(OPEN_FIELD, wallSet(row(7, 0, 9)))).toBeNull();
  });

  it('ランダムな500盤面で、独立に求めた最短歩数と一致する', () => {
    const random = seededRandom(20240607);
    let reachable = 0;
    let unreachable = 0;
    for (let n = 0; n < 500; n++) {
      const density = random() * 0.5;
      const walls = new Set<number>();
      for (let i = 0; i < COLS * ROWS; i++) if (random() < density) walls.add(i);
      walls.delete(cellIndex(at(4, 0)));
      walls.delete(cellIndex(at(4, 15)));

      const path = findPath(OPEN_FIELD, walls);
      const expected = referenceDistance(walls);
      if (path) {
        reachable++;
        expectValidPath(path, walls);
        expect(stepCount(path)).toBe(expected);
      } else {
        unreachable++;
        expect(expected).toBe(Infinity);
      }
    }
    // 片方の結果だけに偏ると検証にならない。
    expect(reachable).toBeGreaterThan(50);
    expect(unreachable).toBeGreaterThan(50);
  });
});
