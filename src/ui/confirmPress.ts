import { PhaseGuard } from './phaseGuard';

/** 失うものがあるときだけ、同じものを2回押して確かめる。 */
export class ConfirmPress<T> {
  readonly #guard = new PhaseGuard();
  #asking: T | null = null;

  /** 1回押して、確認を待っているもの。 */
  get asking(): T | null {
    return this.#asking;
  }

  cancel(): void {
    this.#asking = null;
  }

  /** 進めてよければ true。確認が要らなければ1回で進む。 */
  press(target: T, needsConfirm: boolean, now: number): boolean {
    if (!needsConfirm) return true;
    if (this.#asking === target && this.#guard.accepts(now)) return true;
    // 確認を読まずに連打し続けた場合も、手が止まるまでは進めない。
    this.#asking = target;
    this.#guard.phaseChanged(now);
    return false;
  }
}
