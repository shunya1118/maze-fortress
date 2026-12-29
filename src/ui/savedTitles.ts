import type { GameSession } from '../core/session';
import { fallenBosses, reachedTitles, skillTitles, titleGroups, type Achievements, type Title, type TitleGroup, type TitleId } from '../core/titles';

export const TITLES_KEY = 'maze-fortress.titles';

type Store = Pick<Storage, 'getItem' | 'setItem'>;
/** 庭と長く続けるモードの、残っている記録から分かる数。 */
export type RecordCounts = Pick<Achievements, 'gardens' | 'stars' | 'long'>;

/** 端末に残す形。 */
interface Saved {
  readonly kills: number;
  readonly bosses: number;
  /** もらった称号。庭が増えて条件が変わっても、取り消さない。知らない版の称号も消さずに残す。 */
  readonly earned: readonly string[];
  /** もらってから、まだ一覧で見ていないもの。 */
  readonly fresh: readonly string[];
}

/** 一覧に出すもの。 */
export interface TitleBook {
  readonly groups: readonly TitleGroup[];
  readonly achievements: Achievements;
  readonly earned: ReadonlySet<string>;
  readonly fresh: ReadonlySet<string>;
}

const EMPTY: Saved = { kills: 0, bosses: 0, earned: [], fresh: [] };
const NO_COUNT = { kills: 0, bosses: 0 };

const union = (...lists: readonly (readonly string[])[]): readonly string[] => [...new Set(lists.flat())];

/** 倒した敵の合計と、もらった称号を、端末に残す。 */
export class SavedTitles {
  readonly #store: () => Store;
  readonly #counts: () => RecordCounts;
  readonly #groups: readonly TitleGroup[];
  /** 最後に読めた、端末の中身。 */
  #seen = EMPTY;
  /** 端末にまだ書けていない分。次に書けたときに足す。 */
  #pending = NO_COUNT;
  #earned: readonly string[] = [];
  #fresh: readonly string[] = [];
  #latest: readonly Title[] = [];
  #following = false;

  /** store は、使えない端末では呼ぶだけで例外になる。counts は、今の庭と長く続けるモードの記録。 */
  constructor(store: () => Store, counts: () => RecordCounts, gardens: number) {
    this.#store = store;
    this.#counts = counts;
    this.#groups = titleGroups(gardens);
  }

  /** 今の決着でもらった称号。決着と報酬選びの画面に出す。 */
  get latest(): readonly Title[] {
    return this.#latest;
  }

  /** 一覧に出すもの。別のタブの分と合わせて目標に届いていたら、ここで称号を渡す。 */
  book(): TitleBook {
    if (this.#following) this.#add(NO_COUNT, []);
    return this.#look();
  }

  /** 別のタブで増えた分も入るように、毎回読み直す。 */
  #look(): TitleBook {
    try {
      this.#seen = this.#read();
    } catch {
      // 読めないときは、最後に読めた分と、このタブの分を出す。
    }
    return {
      groups: this.#groups, achievements: this.#achievements(this.#seen),
      earned: new Set(union(this.#seen.earned, this.#earned)), fresh: new Set(union(this.#seen.fresh, this.#fresh)),
    };
  }

  /** 一覧で見たので、新しい印を消す。記録しない開き方では、何も変えない。 */
  markSeen(): void {
    if (!this.#following) return;
    this.#fresh = [];
    this.#write((saved) => ({ ...saved, fresh: [] }));
  }

  /**
   * Waveが決着するたびに、倒した数を足して称号を確かめる。庭と長く続けるモードの記録より後に呼ぶ。
   * 防衛中に閉じたWaveは、続きから同じWaveをやり直すので数えない。負けたWaveは数える。
   */
  follow(session: GameSession): void {
    this.#following = true;
    // 前の版までの記録で、すでに条件を満たしている称号を渡す。
    this.#add(NO_COUNT, []);
    let bosses = 0;
    session.subscribe((event) => {
      if (event.type === 'scene') {
        bosses = 0;
        this.#latest = [];
      }
      const { battle } = session;
      if (event.type !== 'battle' || !battle) return;
      bosses += fallenBosses(battle);
      if (session.phase === 'battle') return;
      const skilled = session.cleared && !session.isLong;
      this.#latest = this.#add({ kills: battle.kills, bosses }, skilled ? skillTitles(session.deeds) : []);
    });
  }

  /** 数を足し、新しくもらった称号を返す。 */
  #add(count: typeof NO_COUNT, skills: readonly TitleId[]): readonly Title[] {
    this.#pending = { kills: this.#pending.kills + count.kills, bosses: this.#pending.bosses + count.bosses };
    const { earned: before, achievements } = this.#look();
    const added = union(reachedTitles(this.#groups, achievements), skills).filter((id) => !before.has(id));
    this.#earned = union(this.#earned, added);
    this.#fresh = union(this.#fresh, added);
    if (added.length || this.#pending.kills || this.#pending.bosses) this.#write((saved) => saved);
    return this.#groups.flatMap(({ titles }) => titles).filter(({ id }) => added.includes(id));
  }

  /** 読んだ中身に、このタブで書けていない分をまとめて足して書く。読めないときは、少ない値で上書きしないように書かない。 */
  #write(change: (saved: Saved) => Saved): void {
    try {
      const saved = change(this.#read());
      const next: Saved = {
        kills: saved.kills + this.#pending.kills, bosses: saved.bosses + this.#pending.bosses,
        earned: union(saved.earned, this.#earned), fresh: union(saved.fresh, this.#fresh),
      };
      this.#store().setItem(TITLES_KEY, JSON.stringify(next));
      this.#seen = next;
      this.#pending = NO_COUNT;
      // 端末に移した印は、別のタブの一覧で見たら消えるようにする。
      this.#fresh = [];
    } catch {
      // 書けなかった分は、開いている間は覚えておく。
    }
  }

  #achievements({ kills, bosses }: Saved): Achievements {
    return { kills: kills + this.#pending.kills, bosses: bosses + this.#pending.bosses, ...this.#counts() };
  }

  /** 記録がない、壊れているときは最初の値。読み取り自体の失敗は例外のまま返す。 */
  #read(): Saved {
    const text = this.#store().getItem(TITLES_KEY);
    let value: Partial<Saved> | null = null;
    try {
      value = JSON.parse(text ?? 'null') as Partial<Saved> | null;
    } catch {
      // 壊れた記録は使わない。
    }
    const count = (number: unknown) => (Number.isSafeInteger(number) && (number as number) > 0 ? number as number : 0);
    const list = (ids: unknown) => (Array.isArray(ids) ? union(ids.filter((id): id is string => typeof id === 'string')) : []);
    return { kills: count(value?.kills), bosses: count(value?.bosses), earned: list(value?.earned), fresh: list(value?.fresh) };
  }
}
