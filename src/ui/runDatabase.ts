import type { SlotId } from './runSlots';
import type { RunStore, StoredRun } from './savedRuns';

/** 同じ配信元の別のページと重ならない名前にする。 */
const DATABASE = 'maze-fortress';
const TABLE = 'run';
/** 枠ごとの置き場所。庭の枠は、枠を分ける前の版と同じ名前にして、残っている続きをそのまま使う。 */
const KEYS: Readonly<Record<SlotId, string>> = { garden: 'current', long: 'long' };
/** 最後に残した枠。 */
const LAST = 'last';
/** 応答が返らない端末で、起動や保存を待ち続けないための上限。 */
const TIMEOUT_MS = 2000;

/** 1回の試み。期限が切れたら、後から接続できても何もしない。 */
interface Attempt {
  expired: boolean;
  transaction: IDBTransaction | null;
}

/** 途中の状態を、枠ごとに1件だけ置くIndexedDB。 */
export class RunDatabase implements RunStore {
  readonly #slot: SlotId;
  #connection: Promise<IDBDatabase> | null = null;

  constructor(slot: SlotId = 'garden') {
    this.#slot = slot;
  }

  read(): Promise<unknown> {
    return this.#get(KEYS[this.#slot]);
  }

  /** 最後に残した枠。どの枠から呼んでも同じ。 */
  readLast(): Promise<unknown> {
    return this.#get(LAST);
  }

  #get(key: string): Promise<unknown> {
    return this.#request('readonly', (table, done) => {
      const request = table.get(key);
      request.onsuccess = () => done(request.result);
    });
  }

  write(entry: StoredRun): Promise<void> {
    return this.#request('readwrite', (table) => {
      // 続きと最後の枠が食い違わないように、1つの取引で書く。
      table.put(entry, KEYS[this.#slot]);
      table.put(this.#slot, LAST);
    });
  }

  clear(): Promise<void> {
    return this.#request('readwrite', (table) => {
      table.delete(KEYS[this.#slot]);
      table.delete(LAST);
    });
  }

  /** 裏に回っている間に接続が切れることがあるので、失敗したら1回だけつなぎ直す。 */
  async #request<T>(mode: IDBTransactionMode, start: (table: IDBObjectStore, done: (result: T) => void) => void): Promise<T> {
    try {
      return await this.#attempt(mode, start);
    } catch {
      this.#connection?.then((database) => database.close(), () => {});
      this.#connection = null;
      return this.#attempt(mode, start);
    }
  }

  #attempt<T>(mode: IDBTransactionMode, start: (table: IDBObjectStore, done: (result: T) => void) => void): Promise<T> {
    const attempt: Attempt = { expired: false, transaction: null };
    return withTimeout(attempt, (async () => {
      const database = await (this.#connection ??= open());
      if (attempt.expired) throw new Error('期限が切れています');
      return new Promise<T>((resolve, reject) => {
        const transaction = database.transaction(TABLE, mode);
        attempt.transaction = transaction;
        let result: T;
        start(transaction.objectStore(TABLE), (value) => { result = value; });
        // 書き込みは、確定してから終わったとみなす。
        transaction.oncomplete = () => resolve(result);
        transaction.onabort = () => reject(transaction.error);
        transaction.onerror = () => reject(transaction.error);
      });
    })());
  }
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(TABLE);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      // 新しい版を開いた別のタブが、形を変えるのを妨げない。
      database.onversionchange = () => database.close();
      resolve(database);
    };
  });
}

function withTimeout<T>(attempt: Attempt, work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      attempt.expired = true;
      reject(new Error('応答がありません'));
      try {
        attempt.transaction?.abort();
      } catch {
        // すでに確定へ進んだ取引は取り消せない。取引は始めた順に確定するので、後の書き込みを上書きすることはない。
      }
    }, TIMEOUT_MS);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}
