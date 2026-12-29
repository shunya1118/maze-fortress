/** 画面の切り替え直後に、ボタンや盤面を受け付けない時間。 */
export const PHASE_GUARD_MS = 500;

/**
 * 建設と戦闘ではボタンが同じ場所で入れ替わる。連続タップの2回目が、
 * 新しく現れた別のボタンや盤面に当たるのを防ぐ。
 */
export class PhaseGuard {
  #changedAt = -Infinity;

  /** 画面が切り替わった時刻を記録する。accepts で無視したクリックでは呼ばない。 */
  phaseChanged(now: number): void {
    this.#changedAt = now;
  }

  accepts(now: number): boolean {
    return now - this.#changedAt >= PHASE_GUARD_MS;
  }

  /** accepts と違い、受け付けたかによらず、押すたびに待ち直す。続けて押している間は、いつまでも受け付けない。 */
  acceptsAfterPause(now: number): boolean {
    const accepted = this.accepts(now);
    this.#changedAt = now;
    return accepted;
  }
}
