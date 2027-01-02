import { STORY_ORDER, type StoryId } from './stories';

/** この後ろにお話の名前を付ける。別のタブで見た分を上書きしないように、1つずつ分けて残す。 */
export const STORIES_KEY = 'maze-fortress.story.';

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

  /** 端末に残っているか。読めない端末では null。 */
  #saved(id: StoryId): boolean | null {
    try {
      return this.#store().getItem(STORIES_KEY + id) !== null;
    } catch {
      return null;
    }
  }

  /** 見直せるお話。庭の順に並べる。 */
  get seen(): readonly StoryId[] {
    return STORY_ORDER.filter((id) => this.#shown.has(id) || this.#saved(id));
  }

  /** まだ見ていないので、始まりに出すか。記録を読めない端末では、開くたびに出さないように、出さない。 */
  isNew(id: StoryId): boolean {
    return !this.#shown.has(id) && this.#saved(id) === false;
  }

  /** 飛ばしたときも、見たことにする。 */
  add(id: StoryId): void {
    this.#shown.add(id);
    try {
      this.#store().setItem(STORIES_KEY + id, 'seen');
    } catch {
      // 残せなくても、そのまま続ける。
    }
  }
}
