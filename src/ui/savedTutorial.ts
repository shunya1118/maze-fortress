export const TUTORIAL_KEY = 'maze-fortress.tutorial';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** new：まだ案内していない、active：案内の途中、done：終えたか飛ばした、unknown：端末の記録を読めない。 */
export type TutorialRecord = 'new' | 'active' | 'done' | 'unknown';

/** 遊び方の案内を、もう終えたかを端末に残す。 */
export class SavedTutorial {
  readonly #store: () => Store;

  /** store は、使えない端末では呼ぶだけで例外になる。 */
  constructor(store: () => Store) {
    this.#store = store;
  }

  load(): TutorialRecord {
    try {
      const value = this.#store().getItem(TUTORIAL_KEY);
      // 知らない値は、繰り返し始めないように終えたものとみなす。
      return value === null ? 'new' : value === 'active' ? 'active' : 'done';
    } catch {
      return 'unknown';
    }
  }

  save(record: 'active' | 'done'): void {
    try {
      this.#store().setItem(TUTORIAL_KEY, record);
    } catch {
      // 残せなくても、そのまま続ける。
    }
  }
}
