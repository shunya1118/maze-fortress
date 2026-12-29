import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RunDatabase } from '../src/ui/runDatabase';
import type { StoredRun } from '../src/ui/savedRuns';

/** 取引の順番と、接続の遅れを操れるIndexedDBの代わり。 */
function fakeIndexedDB() {
  const data = new Map<string, unknown>();
  const log: string[] = [];
  /** 取引は、始めた順に1つずつ進む。 */
  let queue: Promise<void> = Promise.resolve();
  let stuck = false;
  const held: (() => void)[] = [];
  let holding = false;

  function transaction(mode: string) {
    const steps: (() => void)[] = [];
    let ended = false;
    const changes = new Map<string, unknown>();
    const request = (run: () => unknown) => {
      const made: { result?: unknown; onsuccess?: () => void } = {};
      steps.push(() => { made.result = run(); made.onsuccess?.(); });
      return made;
    };
    const self = {
      error: null, oncomplete: () => {}, onabort: () => {}, onerror: () => {},
      objectStore: () => ({
        get: (key: string) => request(() => structuredClone(changes.has(key) ? changes.get(key) : data.get(key))),
        put: (value: unknown, key: string) => request(() => { changes.set(key, structuredClone(value)); }),
        delete: (key: string) => request(() => { changes.set(key, undefined); }),
      }),
      abort: () => {
        if (ended) throw new Error('終わった取引');
        ended = true;
        log.push('abort');
        self.onabort();
      },
    };
    const blocked = stuck;
    log.push(mode);
    queue = queue.then(async () => {
      await Promise.resolve();
      // 応答しない取引は、取り消されるまで何も起こさない。
      if (blocked) return;
      while (steps.length && !ended) steps.shift()!();
      if (ended) return;
      ended = true;
      for (const [key, value] of changes) data.set(key, value);
      self.oncomplete();
    });
    return self;
  }

  return {
    log, data,
    hold: (on: boolean) => { holding = on; },
    /** 止めておいた接続を、始めた順につなぐ。 */
    release: () => { for (const connect of held.splice(0)) connect(); },
    stick: (on: boolean) => { stuck = on; },
    api: {
      open: () => {
        const request = { result: { transaction: (_: string, mode: string) => transaction(mode), close: () => {} }, onsuccess: () => {} };
        if (holding) held.push(() => request.onsuccess());
        else queueMicrotask(() => request.onsuccess());
        return request;
      },
    },
  };
}

describe('途中の状態のIndexedDB', () => {
  let fake: ReturnType<typeof fakeIndexedDB>;
  beforeEach(() => {
    vi.useFakeTimers();
    fake = fakeIndexedDB();
    vi.stubGlobal('indexedDB', fake.api);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  /** run の中身はここでは見ないので、見分けの付く印だけを入れる。 */
  const entry = (mark: string) => ({ lap: 1, run: mark }) as unknown as StoredRun;

  it('書いたものを読み戻し、後から書いたものに置き換える', async () => {
    const database = new RunDatabase();
    expect(await database.read()).toBeUndefined();
    await database.write(entry('a'));
    await new RunDatabase().write(entry('b'));
    expect(await database.read()).toEqual(entry('b'));
  });

  it('消すと、一度も書いていないときと同じになる', async () => {
    const database = new RunDatabase();
    await database.write(entry('a'));
    await database.clear();
    expect(await new RunDatabase().read()).toBeUndefined();
  });

  it('枠ごとに分けて置き、最後に書いた枠を同じ取引で残す。庭の枠は、前の版の続きをそのまま読む', async () => {
    fake.data.set('current', entry('前の版'));
    const [garden, long] = [new RunDatabase('garden'), new RunDatabase('long')];
    expect([await garden.read(), await long.read(), await garden.readLast()]).toEqual([entry('前の版'), undefined, undefined]);
    await long.write(entry('b'));
    expect([await garden.read(), await long.read(), await garden.readLast()]).toEqual([entry('前の版'), entry('b'), 'long']);
    await garden.write(entry('c'));
    expect(await long.readLast()).toBe('garden');
    expect(fake.log.filter((mode) => mode === 'readwrite')).toHaveLength(2);
    await garden.clear();
    expect([await garden.read(), await long.read(), await garden.readLast()]).toEqual([undefined, entry('b'), undefined]);
  });

  it('レビューP1-1: 期限の切れた書き込みは、後から接続できても取引を始めない', async () => {
    const [a, b] = [new RunDatabase(), new RunDatabase()];
    await b.read();
    fake.hold(true);
    const late = a.write(entry('A1'));
    const failed = expect(late).rejects.toThrow('応答がありません');
    await vi.advanceTimersByTimeAsync(4000);
    await failed;
    await b.write(entry('B2'));
    const count = fake.log.length;
    fake.release();
    await vi.advanceTimersByTimeAsync(100);
    expect(fake.log).toHaveLength(count);
    expect(await b.read()).toEqual(entry('B2'));
  });

  it('応答しない取引は期限で取り消し、つなぎ直して書く', async () => {
    const database = new RunDatabase();
    await database.read();
    fake.stick(true);
    const work = database.write(entry('a'));
    await vi.advanceTimersByTimeAsync(1000);
    fake.stick(false);
    await vi.advanceTimersByTimeAsync(1100);
    await work;
    expect(fake.log).toEqual(['readonly', 'readwrite', 'abort', 'readwrite']);
    expect(await database.read()).toEqual(entry('a'));
  });
});
