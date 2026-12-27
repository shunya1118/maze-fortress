import { UNITS_PER_CELL, type Enemy } from '../core/battle';
import type { Cell } from '../core/grid';

/** 手前に描く順。塔が狙う順と同じく、城に近い敵、同じ位置なら先に出た敵を手前にする。 */
export function drawOrder(enemies: readonly Enemy[]): readonly Enemy[] {
  return [...enemies].sort((a, b) => b.progress - a.progress || a.id - b.id);
}

/**
 * 左を向くか。縦に進む間は、最後に横へ進んだときの向きを保つ。
 * 絵を作り直しても変わらないように、前の表示ではなく経路から求める。
 */
export function facesLeft(path: readonly Cell[], progress: number): boolean {
  for (let step = Math.min(Math.floor(progress / UNITS_PER_CELL), path.length - 2); step >= 0; step--) {
    const dx = path[step + 1]!.x - path[step]!.x;
    if (dx !== 0) return dx < 0;
  }
  return false;
}
