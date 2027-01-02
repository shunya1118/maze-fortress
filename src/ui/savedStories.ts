import { STORY_ORDER, type StoryId } from './stories';

export const STORIES_KEY = 'maze-fortress.stories';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** 見たお話を端末に残す。 */
export class SavedStories {
  readonly #store: () => Store;
  /** この画面で見たもの。端末に残せなくても、開いている間は繰り返さない。 */
  readonly #shown = new Set<StoryId>();

  /** store は、使えない端末では呼ぶだけで例外になる。 */
  constructor(store: () => Store) {
    this.#store = store;
  }

  /** 見たお話。読めない端末では null。 */
  #load(): readonly string[] | null {
    try {
      return (this.#store().getItem(STORIES_KEY) ?? '').split(',');
    } catch {
      return null;
    }
  }

  /** 見直せるお話。庭の順に並べる。 */
  get seen(): readonly StoryId[] {
    const saved = this.#load() ?? [];
    return STORY_ORDER.filter((id) => this.#shown.has(id) || saved.includes(id));
  }

  /** まだ見ていないので、始まりに出すか。記録を読めない端末では、開くたびに出さないように、出さない。 */
  isNew(id: StoryId): boolean {
    const saved = this.#load();
    return saved !== null && !this.#shown.has(id) && !saved.includes(id);
  }

  /** 飛ばしたときも、見たことにする。別のタブで見た分も残す。 */
  add(id: StoryId): void {
    this.#shown.add(id);
    try {
      this.#store().setItem(STORIES_KEY, this.seen.join(','));
    } catch {
      // 残せなくても、そのまま続ける。
    }
  }
}
