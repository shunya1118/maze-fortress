import { TICKS_PER_SECOND } from './battle';

/** 画面が長く止まった後に、たまった分を一気に進めないための上限。 */
const MAX_TICKS_PER_FRAME = 15;
/** 「ミリ秒×毎秒の刻み数」で数えたときの1刻み。 */
const UNITS_PER_TICK = 1000;
/** 1000/60 などの割り切れない間隔を足したときの誤差で、1刻み遅れないようにする幅。 */
const ROUNDING = 1e-6;

/** 描画の経過時間を、固定刻みの回数に直す。 */
export class FixedStepClock {
  #pending = 0;
  #suspended = false;
  #skipNext = false;

  /** 次の刻みまでの進み具合。0以上1未満。描画の補間に使う。 */
  get fraction(): number {
    return this.#pending / UNITS_PER_TICK;
  }

  get suspended(): boolean {
    return this.#suspended;
  }

  /** 経過時間を加え、今回進める刻み数を返す。 */
  advance(elapsedMs: number): number {
    if (this.#suspended) return 0;
    if (this.takeSkip()) return 0;
    this.#pending += Math.max(0, elapsedMs) * TICKS_PER_SECOND;
    const ticks = Math.floor((this.#pending + ROUNDING) / UNITS_PER_TICK);
    this.#pending = Math.max(0, this.#pending - ticks * UNITS_PER_TICK);
    return Math.min(ticks, MAX_TICKS_PER_FRAME);
  }

  /**
   * 再開直後の1回なら true を返し、捨てる指定を使い切る。
   * 刻みを進めない間も毎回の更新で呼び、後の更新が捨てられないようにする。
   */
  takeSkip(): boolean {
    const skip = this.#skipNext;
    this.#skipNext = false;
    return skip;
  }

  suspend(): void {
    this.#suspended = true;
  }

  /** 再開する。直後の経過時間には止まっていた分が含まれうるので、1回だけ捨てる。 */
  resume(): void {
    if (!this.#suspended) return;
    this.#suspended = false;
    this.#skipNext = true;
  }

  /** 新しい戦闘のために、端数と「次の1回を捨てる」指定を消す。停止中かどうかは変えない。 */
  reset(): void {
    this.#pending = 0;
    this.#skipNext = false;
  }
}
