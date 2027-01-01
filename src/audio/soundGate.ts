import type { EffectName } from './effects';

/** 敵と塔の数だけ増える音。ほかの音は、混み合っていても必ず鳴らす。 */
const CROWD: ReadonlySet<EffectName> = new Set(['pea', 'archer', 'cannon', 'frost', 'kill']);
/** 増える音を同時に鳴らす数の上限。 */
export const MAX_CROWD = 8;
/** 同じ音を続けて鳴らすときに、最低でも空ける時間。単位は秒。 */
export const MIN_GAP = 0.07;

/** 同じ音の重なりと、同時に鳴る数を抑える。音割れと処理の遅れを防ぐ。 */
export class SoundGate {
  readonly #last = new Map<EffectName, number>();
  #ends: number[] = [];

  /** now は音の時計の時刻、seconds は音の長さ。鳴らしてよければ数に加える。 */
  accepts(name: EffectName, now: number, seconds: number): boolean {
    if (now - (this.#last.get(name) ?? -Infinity) < MIN_GAP) return false;
    if (CROWD.has(name)) {
      this.#ends = this.#ends.filter((end) => end > now);
      if (this.#ends.length >= MAX_CROWD) return false;
      this.#ends.push(now + seconds);
    }
    this.#last.set(name, now);
    return true;
  }
}
