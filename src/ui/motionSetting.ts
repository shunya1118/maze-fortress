export const MOTION_KEY = 'maze-fortress.motion';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** system：端末の設定に合わせる、reduce：減らす、full：減らさない。 */
export type MotionChoice = 'system' | 'reduce' | 'full';

const CHOICES: readonly MotionChoice[] = ['system', 'reduce', 'full'];

/** 演出を減らすかどうか。描画と画面の両方が、ここだけを見る。 */
export class MotionSetting {
  readonly #store: () => Store;
  readonly #system: Pick<MediaQueryList, 'matches'>;
  #choice: MotionChoice = 'system';

  /** store は、使えない端末では呼ぶだけで例外になる。system は、端末の「動きを減らす」設定。 */
  constructor(store: () => Store, system: Pick<MediaQueryList, 'matches'>) {
    this.#store = store;
    this.#system = system;
    try {
      const saved = store().getItem(MOTION_KEY);
      this.#choice = CHOICES.find((choice) => choice === saved) ?? 'system';
    } catch {
      // 読めないときは、端末の設定に合わせる。
    }
  }

  get choice(): MotionChoice {
    return this.#choice;
  }

  /** 遊んでいる途中で端末の設定が変わっても合うように、毎回求める。 */
  get reduced(): boolean {
    return this.#choice === 'system' ? this.#system.matches : this.#choice === 'reduce';
  }

  /** すぐに効かせ、端末に残せたかを返す。残せなくても、開いている間は効く。 */
  choose(choice: MotionChoice): boolean {
    this.#choice = choice;
    try {
      this.#store().setItem(MOTION_KEY, choice);
      return true;
    } catch {
      return false;
    }
  }
}
