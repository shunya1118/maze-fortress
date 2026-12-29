import { restoreRun, type Run, type SavedRun } from '../core/savedRun';
import type { GameSession } from '../core/session';
import type { Turn } from './saveTurn';

/** 端末に残す1件。 */
export interface StoredRun {
  /** 何周目を遊んでいるか。 */
  readonly lap: number;
  /** 決着して続きがなければ null。 */
  readonly run: SavedRun | null;
}

/** 途中の状態を1件だけ置く場所。失敗を知らせた書き込みを、後から反映してはいけない。clear は、一度も遊んでいない状態に戻す。 */
export interface RunStore {
  read(): Promise<unknown>;
  write(entry: StoredRun): Promise<void>;
  clear(): Promise<void>;
}

export type LoadedRun =
  | { readonly ok: true; readonly saved: { readonly run: Run; readonly lap: number } | null }
  /** 読み取り自体の失敗。残っているかもしれない記録を消さないよう、続けて保存しない。 */
  | { readonly ok: false };

/** 順番が来ないまま、これだけ過ぎたら知らせる。1回の書き込みは、つなぎ直しても4秒で終わる。 */
const WAIT_MS = 5000;

/** 中身が同じかを比べるための文字列。 */
const contentOf = (stored: unknown): string => JSON.stringify(stored ?? null);

/** 遊んでいる途中の状態を端末に残す。 */
export class SavedRuns {
  readonly #store: RunStore;
  readonly #turn: Turn;
  /** このタブで最後に残そうとしたもの。 */
  #latest: StoredRun | null = null;
  /** #latest を書き終えたか。 */
  #written = true;
  /** 最後に読んだか、書けた、端末の中身。 */
  #seen = contentOf(null);
  /** 失敗を知らせたが、書けていたかもしれないもの。 */
  #tried: string | null = null;
  /** 端末に残っているはずの続き。 */
  #kept: SavedRun | null = null;
  #working: Promise<void> = Promise.resolve();
  #failed = false;
  #found = false;

  constructor(store: RunStore, turn: Turn) {
    this.#store = store;
    this.#turn = turn;
  }

  /** 読み取ったときに、記録が残っていたか。決着して続きがないときや、使えない記録のときも true。 */
  get found(): boolean {
    return this.#found;
  }

  /** 最後に読み取ったか、このタブで残した続き。続きがないときと、使えない記録のときは null。 */
  get kept(): SavedRun | null {
    return this.#kept;
  }

  /**
   * 端末の中身を使う。このタブで残そうとして書けていないものがあり、端末の中身が変わっていなければ、書けていない方を使う。
   * 変わっていれば、ほかのタブで後から遊んだ分なので、端末の方を使う。
   */
  async load(): Promise<LoadedRun> {
    try {
      let stored = await this.#store.read();
      const content = contentOf(stored);
      if (this.#latest && !this.#written && (content === this.#seen || content === this.#tried)) stored = this.#latest;
      else {
        this.#latest = null;
        this.#written = true;
      }
      this.#seen = content;
      this.#tried = null;
      this.#found = stored != null;
      const { run: saved, lap } = (stored ?? {}) as Partial<StoredRun>;
      const run = restoreRun(saved);
      const usable = run && Number.isSafeInteger(lap) && lap! > 0 ? { run, lap: lap! } : null;
      this.#kept = usable && saved!;
      return { ok: true, saved: usable };
    } catch {
      return { ok: false };
    }
  }

  /** 遊んでいる間に読み直す。このタブとほかのタブで、先に頼んだ書き込みが済んでから読む。 */
  async reload(): Promise<LoadedRun> {
    let loaded: LoadedRun = { ok: false };
    try {
      await this.#inTurn(async () => { loaded = await this.load(); });
    } catch {
      return { ok: false };
    }
    return loaded;
  }

  /** 建設の操作のたびと、場面が変わるたびに残す。防衛中は、出撃前の状態を残したままにする。lap は今の周を返す。ours は、今の庭をここに残すかを返す。 */
  follow(session: GameSession, lap: () => number, onFailure: () => void, ours: () => boolean = () => true): void {
    session.subscribe((event) => {
      const changed = event.type === 'scene' || event.type === 'battle' || (event.type === 'action' && event.result.ok);
      if (!changed || session.phase === 'battle' || !ours()) return;
      this.#latest = { lap: lap(), run: session.savedRun };
      this.#written = false;
      this.#kept = this.#latest.run;
      this.#working = this.#save(this.#latest, onFailure);
    });
  }

  /** 残した状態を消す。待っている書き込みはやめる。順番が来ないまま時間が過ぎたら失敗とし、後から消さない。 */
  async clear(): Promise<void> {
    this.#latest = null;
    this.#kept = null;
    await this.#inTurn(async () => {
      await this.#store.clear();
      this.#seen = contentOf(null);
      this.#tried = null;
    });
  }

  /** 順番が来たら work をする。来ないまま時間が過ぎたら失敗とし、後からは何もしない。 */
  async #inTurn(work: () => Promise<void>): Promise<void> {
    let expired = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waiting = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        expired = true;
        reject(new Error('順番が来ません'));
      }, WAIT_MS);
    });
    const turn = this.#turn(async () => {
      if (expired) return;
      clearTimeout(timer);
      await work();
    });
    try {
      await Promise.race([turn, waiting]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** 今までの変化を書き終えるまで待つ。 */
  async settled(): Promise<void> {
    await this.#working;
  }

  /** 操作した時に並ぶので、書き込みが遅れても、ほかのタブの後の操作より先に済む。 */
  async #save(entry: StoredRun, onFailure: () => void): Promise<void> {
    const fail = () => {
      // 失敗が続く間、操作のたびに同じ知らせを出さない。
      if (!this.#failed) onFailure();
      this.#failed = true;
    };
    const waiting = setTimeout(fail, WAIT_MS);
    try {
      await this.#turn(async () => {
        clearTimeout(waiting);
        // このタブで次の操作をしていたら、そちらの順番で書く。
        if (entry !== this.#latest) return;
        this.#tried = contentOf(entry);
        await this.#store.write(entry);
        this.#seen = this.#tried;
        this.#tried = null;
        if (entry === this.#latest) this.#written = true;
        this.#failed = false;
      });
    } catch {
      fail();
    } finally {
      clearTimeout(waiting);
    }
  }
}
