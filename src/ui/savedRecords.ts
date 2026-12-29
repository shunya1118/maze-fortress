import { CASTLE_MAX_HP } from '../core/battle';
import type { GameSession } from '../core/session';
import type { StageId } from '../core/stages';

/** 庭ごとに分けて残す。1つが壊れても、別のタブが別の庭を書いても、ほかの庭の記録に影響しない。 */
export const RECORD_KEY = 'maze-fortress.best.';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** クリアしたときの、温室の残りHPと記録の関係。 */
export interface ClearRecord {
  readonly hp: number;
  /** 今回より前の最高。初めてなら null。 */
  readonly previous: number | null;
  /** 端末に残っているか。残せなくても、開いている間は覚えておく。 */
  readonly saved: boolean;
}

/** 庭ごとの、クリアしたときの温室の残りHPの最高。 */
export class SavedRecords {
  readonly #store: () => Store;
  /** このタブで出した最高。保存できなかったときも一覧に出し、次に同じ庭をクリアしたときに書き直す。 */
  readonly #own = new Map<StageId, number>();
  #latest: ClearRecord | null = null;

  /** store は、使えない端末では呼ぶだけで例外になる。 */
  constructor(store: () => Store) {
    this.#store = store;
  }

  /** 決着の画面に出す、今のクリアの結果。クリアしていないときと、記録しないときは null。 */
  get latest(): ClearRecord | null {
    return this.#latest;
  }

  /** 別のタブで伸びた記録も出せるように、毎回読み直す。 */
  best(id: StageId): number | null {
    let stored = 0;
    try {
      stored = this.#read(id);
    } catch {
      // 読めないときは、このタブで出した分だけを使う。
    }
    return Math.max(stored, this.#own.get(id) ?? 0) || null;
  }

  /** クリアするたびに、最高を超えていれば残す。長く続けるモードの記録は SavedWaves が受け持つ。 */
  follow(session: GameSession): void {
    let cleared = false;
    session.subscribe(() => {
      if (session.cleared && !cleared && !session.isLong) this.#latest = this.#record(session.stage.id, session.castleHp);
      if (!session.cleared) this.#latest = null;
      cleared = session.cleared;
    });
  }

  /** 比べる相手と、書くかどうかを、同じ1つの値から決める。別々に読むと、片方だけの失敗で結果が食い違う。 */
  #record(id: StageId, hp: number): ClearRecord {
    let previous = this.#own.get(id) ?? 0;
    let saved = false;
    try {
      const stored = this.#readTwice(id);
      previous = Math.max(previous, stored);
      const best = Math.max(hp, previous);
      if (best > stored) this.#store().setItem(RECORD_KEY + id, String(best));
      saved = true;
    } catch {
      // 今の記録を確かめられないときは、低い値で上書きしないように書かない。
    }
    this.#own.set(id, Math.max(hp, previous));
    return { hp, previous: previous || null, saved };
  }

  /** 一時的な失敗なら、もう一度だけ読む。続けて失敗したら例外のまま返す。 */
  #readTwice(id: StageId): number {
    try {
      return this.#read(id);
    } catch {
      return this.#read(id);
    }
  }

  /** 記録がない、壊れているときは0。読み取り自体の失敗は例外のまま返し、「記録なし」と区別する。 */
  #read(id: StageId): number {
    const value = this.#store().getItem(RECORD_KEY + id) ?? '';
    const hp = /^[1-9]\d*$/.test(value) ? Number(value) : 0;
    return hp <= CASTLE_MAX_HP ? hp : 0;
  }
}
