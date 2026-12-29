import type { GameSession } from '../core/session';
import { LONG_STAGE } from '../core/stages';

export const WAVES_KEY = 'maze-fortress.long.waves';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** 長く続けるモードで、いくつのWaveを守り切ったかの記録。 */
export interface WavesRecord {
  /** 今の挑戦で守り切った数。 */
  readonly waves: number;
  /** 今回も含めた最高。 */
  readonly best: number;
  /** 端末に残っているか。残せなくても、開いている間は覚えておく。 */
  readonly saved: boolean;
}

/** 長く続けるモードで守り切ったWaveの数の最高を、端末に残す。 */
export class SavedWaves {
  readonly #store: () => Store;
  /** このタブで出した最高。保存できなかったときも出し、次に守り切ったときに書き直す。 */
  #own = 0;
  #latest: WavesRecord | null = null;

  /** store は、使えない端末では呼ぶだけで例外になる。 */
  constructor(store: () => Store) {
    this.#store = store;
  }

  /** 決着の画面に出す結果。決着していないとき、ほかの庭のとき、記録しないときは null。 */
  get latest(): WavesRecord | null {
    return this.#latest;
  }

  /** 別のタブで伸びた記録も出せるように、毎回読み直す。まだなければ null。 */
  best(): number | null {
    let stored = 0;
    try {
      stored = this.#read();
    } catch {
      // 読めないときは、このタブで出した分だけを使う。
    }
    return Math.max(stored, this.#own) || null;
  }

  /** 途中で閉じても残るように、1つ守り切るたびに、最高を超えていれば書く。 */
  follow(session: GameSession): void {
    session.subscribe((event) => {
      if (event.type === 'scene') this.#latest = null;
      if (event.type !== 'battle' || !session.isLong || session.phase === 'battle') return;
      const waves = session.battle?.outcome === 'victory' ? session.waveNumber : session.waveNumber - 1;
      const record = this.#record(waves);
      if (session.phase === 'result') this.#latest = record;
    });
  }

  #record(waves: number): WavesRecord {
    this.#own = Math.max(this.#own, waves);
    try {
      const stored = this.#read();
      this.#own = Math.max(this.#own, stored);
      if (this.#own > stored) this.#store().setItem(WAVES_KEY, String(this.#own));
      return { waves, best: this.#own, saved: true };
    } catch {
      // 今の記録を確かめられないときは、低い値で上書きしないように書かない。
      return { waves, best: this.#own, saved: false };
    }
  }

  /** 記録がない、壊れているときは0。読み取り自体の失敗は例外のまま返し、「記録なし」と区別する。 */
  #read(): number {
    const value = this.#store().getItem(WAVES_KEY) ?? '';
    const waves = /^[1-9]\d*$/.test(value) ? Number(value) : 0;
    return waves <= LONG_STAGE.waves.length ? waves : 0;
  }
}
