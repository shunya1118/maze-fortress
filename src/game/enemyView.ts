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

/** 押し戻された敵が、元の場所から戻った先まで滑る時間。 */
export const PUSH_BACK_MS = 350;

/**
 * 押し戻された敵の見た目の位置。計算では一瞬で戻るので、どこへ行ったか追えるように、道に沿って滑らせる。
 * 計算の位置が前より入口側なら、押し戻されたとみなす。
 */
export class PushBack {
  readonly #enemies = new Map<number, { progress: number; from: number; age: number }>();

  /** 描くたびに1回呼ぶ。elapsedMs に Infinity を渡すと、滑らせずに移す。 */
  update(enemies: readonly Enemy[], elapsedMs: number): void {
    const alive = new Set(enemies.map(({ id }) => id));
    for (const id of this.#enemies.keys()) if (!alive.has(id)) this.#enemies.delete(id);
    for (const { id, progress } of enemies) {
      const last = this.#enemies.get(id);
      const pushed = last ? Math.max(0, last.progress - progress) : 0;
      // 滑っている途中でまた押し戻されたら、今見えている場所から滑り直す。
      const from = pushed > 0 ? this.offset(id) + pushed : last?.from ?? 0;
      const age = pushed > 0 ? 0 : last?.age ?? PUSH_BACK_MS;
      this.#enemies.set(id, { progress, from, age: Math.min(PUSH_BACK_MS, age + elapsedMs) });
    }
  }

  /** 計算の位置から、見た目の位置までの道のり。 */
  offset(id: number): number {
    const enemy = this.#enemies.get(id);
    return enemy ? enemy.from * (1 - enemy.age / PUSH_BACK_MS) : 0;
  }

  clear(): void {
    this.#enemies.clear();
  }
}
