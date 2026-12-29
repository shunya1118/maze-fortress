import type { GameSession } from '../core/session';
import { STAGES, type Stage } from '../core/stages';

export const STAGE_KEY = 'maze-fortress.stage';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** 何周目の、どのステージか。最後のステージをクリアすると次の周に入る。 */
export interface Position {
  readonly lap: number;
  readonly stage: Stage;
}

const START: Position = { lap: 1, stage: STAGES[0]! };

/** 進んだステージを端末に残す。保存を使えない設定の端末でも、開いている間は遊べるようにする。 */
export class SavedStage {
  readonly #store: () => Store;
  /** 今遊んでいる周。 */
  #lap = START.lap;
  /** このタブで進んだところ。保存できなかったときも、開いている間は次の庭を選べるようにする。 */
  #own = START;

  /** store は、使えない端末では呼ぶだけで例外になる。 */
  constructor(store: () => Store) {
    this.#store = store;
  }

  /** 前回までに進んだステージ。記録がない、読めない、知らない名前のときは最初のステージ。 */
  load(): Stage {
    try {
      const { lap, stage } = this.#read();
      this.#lap = lap;
      return stage;
    } catch {
      return START.stage;
    }
  }

  /** これまでに進んだところ。別のタブで進んだ分も分かるように、毎回読み直す。 */
  get reached(): Position {
    try {
      const stored = this.#read();
      return isAhead(stored, this.#own) ? stored : this.#own;
    } catch {
      return this.#own;
    }
  }

  get lap(): number {
    return this.#lap;
  }

  /** 途中の状態から続けるときに、その周と庭を引き継ぐ。記録の書き込みに失敗していても、遊んでいた周を正しく数え、その庭までを選べるようにする。 */
  resume(position: Position): void {
    this.#lap = position.lap;
    if (isAhead(position, this.#own)) this.#own = position;
  }

  /** クリアするたびに、次のステージを残す。長く続けるモードでは進まない。決着の画面で閉じても、次に開いたときは次のステージから始まる。 */
  follow(session: GameSession): void {
    let cleared = false;
    session.subscribe((event) => {
      if (session.cleared && !cleared && !session.isLong) {
        this.#save(session.nextStage ? { lap: this.#lap, stage: session.nextStage } : { lap: this.#lap + 1, stage: START.stage });
      }
      cleared = session.cleared;
      if (event.type === 'scene' && event.change === 'stage' && session.stage === START.stage) this.#lap++;
      // 選んだときは周を進めない。全部をクリアした後に選んだら、進んだところと同じ周で数える。
      if (event.type === 'scene' && event.change === 'select') this.#lap = Math.max(this.#lap, this.reached.lap);
    });
  }

  /** 記録より先へ進んだときだけ書く。複数のタブで遊んでも、記録が戻らない。 */
  #save(next: Position): void {
    if (isAhead(next, this.#own)) this.#own = next;
    try {
      if (!isAhead(next, this.#read())) return;
      this.#store().setItem(STAGE_KEY, `${next.lap}:${next.stage.id}`);
    } catch {
      // 今の記録を確かめられないときは書かない。保存できなくても、そのまま続ける。
    }
  }

  /** 記録がない、壊れているときは最初から。読み取り自体の失敗は例外のまま返し、「記録なし」と区別する。 */
  #read(): Position {
    const [, digits, id] = /^([1-9]\d*):(.+)$/.exec(this.#store().getItem(STAGE_KEY) ?? '') ?? [];
    const lap = Number(digits);
    const stage = STAGES.find((candidate) => candidate.id === id);
    return stage && Number.isSafeInteger(lap) ? { lap, stage } : START;
  }
}

function isAhead(a: Position, b: Position): boolean {
  return a.lap === b.lap ? STAGES.indexOf(a.stage) > STAGES.indexOf(b.stage) : a.lap > b.lap;
}
