import { UNITS_PER_CELL, type Enemy, type EnemyKind } from '../core/battle';
import type { Cell } from '../core/grid';
import type { Point } from './boardLayout';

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

/** 押した位置に最も近い敵。reach より遠ければ null。同じ距離なら手前の敵を選ぶので、手前から順に渡す。長さの単位はマス。 */
export function nearestEnemy<T extends Point>(enemies: readonly T[], { x, y }: Point, reach: number): T | null {
  let best: T | null = null;
  let least = reach;
  for (const enemy of enemies) {
    const distance = Math.hypot(enemy.x - x, enemy.y - y);
    if (distance < least || (!best && distance === least)) [best, least] = [enemy, distance];
  }
  return best;
}

/** 歩くときの、跳ねる高さ（マス）、傾き（ラジアン）、1マスで繰り返す回数。種類ごとに変え、絵が小さくても見分けやすくする。 */
const GAIT: Readonly<Record<EnemyKind, { lift: number; tilt: number; pace: number }>> = {
  goblin: { lift: 0.18, tilt: 0.1, pace: 1 },
  wolf: { lift: 0.06, tilt: 0.07, pace: 1.5 },
  slime: { lift: 0.02, tilt: 0.12, pace: 2 },
  orc: { lift: 0.03, tilt: 0.09, pace: 1 },
  shaman: { lift: 0.22, tilt: 0.05, pace: 0.5 },
  duck: { lift: 0.03, tilt: 0.15, pace: 1.5 },
  duckling: { lift: 0.09, tilt: 0.12, pace: 2 },
  snail: { lift: 0, tilt: 0.04, pace: 1 },
  penguin: { lift: 0.04, tilt: 0.18, pace: 1.5 },
  bee: { lift: 0.14, tilt: 0.05, pace: 1 },
  weasel: { lift: 0.1, tilt: 0.1, pace: 1.5 },
  cygnet: { lift: 0.07, tilt: 0.12, pace: 2 },
  swan: { lift: 0.03, tilt: 0.05, pace: 0.5 },
  boar: { lift: 0.05, tilt: 0.04, pace: 1 },
  mole: { lift: 0.04, tilt: 0.08, pace: 0.5 },
};

/** 進んだ距離から求める、跳ねる高さと傾き。止まっている敵は動かない。phase は1マスで2πだけ進む。 */
export function gait(kind: EnemyKind, phase: number): { readonly lift: number; readonly tilt: number } {
  const { lift, tilt, pace } = GAIT[kind];
  return { lift: Math.abs(Math.sin(phase * pace)) * lift, tilt: Math.sin(phase * pace * 2) * tilt };
}

/** HPバーの、敵の中心からの高さと大きさ。単位はマス。 */
export const BAR = { y: -0.57, width: 0.6, height: 0.1 };
/** これより近いバーは、手前の1本だけにする。 */
const BAR_GAP = { x: 0.62, y: 0.5 };
/** 等間隔で進む列のバーが、小数の丸めの差で点滅しないようにする余裕。 */
const ROUNDING = 1e-6;
/** 顔の中心の高さと、縦の半分の長さ。 */
const FACE = { y: -0.1, half: 0.22 };

interface BarEnemy {
  readonly id: number;
  readonly kind: EnemyKind;
  /** 中心の位置。単位はマス。 */
  readonly x: number;
  readonly y: number;
  readonly hurt: boolean;
}

/**
 * HPバーを出す敵。手前の敵から順に渡す。
 * 密集すると何の敵か分からなくなるので、近いバーは手前の1本に絞り、違う種類の敵の顔に重なるものも出さない。
 * 塔が狙う先頭の敵のHPは分かるように、手前の1本は必ず出す。
 */
export function shownBars(enemies: readonly BarEnemy[]): ReadonlySet<number> {
  const shown: BarEnemy[] = [];
  for (const enemy of enemies) {
    if (!enemy.hurt) continue;
    const crowded = shown.some(({ x, y }) => Math.abs(x - enemy.x) < BAR_GAP.x - ROUNDING && Math.abs(y - enemy.y) < BAR_GAP.y - ROUNDING);
    const coversFace = enemies.some(({ kind, x, y }) => kind !== enemy.kind && Math.abs(x - enemy.x) < BAR.width - ROUNDING
      && Math.abs(enemy.y + BAR.y - (y + FACE.y)) < FACE.half + BAR.height / 2 - ROUNDING);
    if (shown.length === 0 || !(crowded || coversFace)) shown.push(enemy);
  }
  return new Set(shown.map(({ id }) => id));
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

  /** 押し戻されて滑っている割合。0から1へ進み、滑っていないときは0。 */
  blow(id: number): number {
    const enemy = this.#enemies.get(id);
    return enemy && enemy.from > 0 && enemy.age < PUSH_BACK_MS ? enemy.age / PUSH_BACK_MS : 0;
  }

  clear(): void {
    this.#enemies.clear();
  }
}
