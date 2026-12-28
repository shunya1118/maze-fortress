import { describe, expect, it } from 'vitest';
import source from '../pwa/sw.js?raw';

const SCOPE = 'https://example.github.io/maze-fortress/';

/** 端末の保存領域と通信を差し替えて、サービスワーカーを動かす。 */
function device() {
  const stored = new Map<string, Map<string, string>>();
  const net = { online: true, files: new Map<string, string>(), requests: [] as string[] };
  const request = async (url: string) => {
    net.requests.push(url);
    const body = net.files.get(url);
    if (!net.online || body === undefined) throw new Error(`取れない: ${url}`);
    return body;
  };
  const caches = {
    open: async (name: string) => {
      if (!stored.has(name)) stored.set(name, new Map());
      const files = stored.get(name)!;
      return {
        addAll: async (list: { url: string }[]) => {
          const bodies = await Promise.all(list.map(({ url }) => request(url)));
          list.forEach(({ url }, i) => files.set(url, bodies[i]!));
        },
        // 使い始めた順だけは本物と同じ形で返し、ほかは比べやすいように中身をそのまま返す。
        match: async (url: string) => (url.endsWith('.turn') && files.has(url) ? new Response(files.get(url)) : files.get(url)),
        put: async (url: string, body: Response) => { files.set(url, await body.text()); },
      };
    },
    keys: async () => [...stored.keys()],
    delete: async (name: string) => stored.delete(name),
  };
  /** 1つの版を読み込み、準備と有効化まで進める。 */
  async function install(version: string, files: string[]) {
    const handlers: Record<string, (event: unknown) => void> = {};
    const self = {
      registration: { scope: SCOPE }, skipWaiting: async () => {},
      addEventListener: (type: string, handler: (event: unknown) => void) => { handlers[type] = handler; },
    };
    const code = source.replace("'__VERSION__'", JSON.stringify(version)).replace("['__FILES__']", JSON.stringify(files));
    new Function('self', 'caches', 'fetch', 'Request', code)(
      self, caches, ({ url }: { url: string }) => request(url), class { url: string; constructor(url: URL) { this.url = url.href; } },
    );
    const run = async (type: string) => {
      let work: Promise<unknown> = Promise.resolve();
      handlers[type]!({ waitUntil: (promise: Promise<unknown>) => { work = promise; } });
      await work;
    };
    await run('install');
    await run('activate');
    return (url: string, method = 'GET') => {
      let answer: Promise<unknown> | null = null;
      handlers.fetch!({ request: { url, method }, respondWith: (promise: Promise<unknown>) => { answer = promise; } });
      return answer as Promise<unknown> | null;
    };
  }
  const publish = (index: string, asset: string) => {
    net.files = new Map([[`${SCOPE}index.html`, index], [`${SCOPE}assets/${asset}.js`, asset]]);
    return ['index.html', `assets/${asset}.js`];
  };
  return { stored, net, install, publish };
}

describe('サービスワーカー', () => {
  it('一度開けば、通信なしでも、番号やステージの指定が付いていても起動できる', async () => {
    const { net, install, publish } = device();
    const get = await install('1', publish('page1', 'a'));
    net.online = false;
    for (const path of ['', 'index.html', '?seed=84', 'index.html?stage=rocks&seed=1']) expect(await get(SCOPE + path), path).toBe('page1');
    expect(await get(`${SCOPE}assets/a.js`)).toBe('a');
  });

  it('レビューP1-2: 前の版のHTMLを返した後に更新が終わっても、通信なしで前の版のJSを返す', async () => {
    const { stored, net, install, publish } = device();
    const other = 'maze-fortress:https://example.github.io/maze-fortress-dev/:1';
    stored.set(other, new Map([[`${SCOPE}assets/x.js`, 'x']]));
    const old = await install('1', publish('page1', 'a'));
    expect(await old(SCOPE)).toBe('page1');
    const get = await install('2', publish('page2', 'b'));
    net.online = false;
    expect(await get(`${SCOPE}assets/a.js`)).toBe('a');
    expect([await get(SCOPE), await get(`${SCOPE}assets/b.js`)]).toEqual(['page2', 'b']);
    // 別の場所の控えは使わない。
    await expect(get(`${SCOPE}assets/x.js`)).rejects.toThrow();
  });

  it('取り込みに失敗した版をはさんでも、直前まで使っていた版を残す', async () => {
    const { net, install, publish } = device();
    await install('1', publish('page1', 'a'));
    const files = publish('page2', 'b');
    net.files.delete(`${SCOPE}assets/b.js`);
    await expect(install('2', files)).rejects.toThrow();
    const get = await install('3', publish('page3', 'c'));
    net.online = false;
    expect([await get(SCOPE), await get(`${SCOPE}assets/a.js`)]).toEqual(['page3', 'a']);
  });

  it('新しい版に替えると直前より古い版だけを消し、同じ配信元のほかのページの保存分は残す', async () => {
    const { stored, install, publish } = device();
    stored.set('other-app', new Map());
    stored.set('maze-fortress:https://example.github.io/maze-fortress-dev/:1', new Map());
    await install('1', publish('page1', 'a'));
    await install('2', publish('page2', 'b'));
    const get = await install('3', publish('page3', 'c'));
    expect(await get(SCOPE)).toBe('page3');
    expect([...stored.keys()]).toEqual([
      'other-app', 'maze-fortress:https://example.github.io/maze-fortress-dev/:1', `maze-fortress:${SCOPE}:2`, `maze-fortress:${SCOPE}:3`,
    ]);
  });

  it('再レビューP2-2: 直前の版への切り戻しが通信に失敗しても、通信なしでどちらの版のファイルも返す', async () => {
    const { stored, net, install, publish } = device();
    const other = 'maze-fortress:https://example.github.io/maze-fortress-dev/:1';
    stored.set(other, new Map([['x', 'x']]));
    const first = publish('page1', 'a');
    await install('1', first);
    const second = await install('2', publish('page2', 'b'));
    publish('page1', 'a');
    net.files.delete(`${SCOPE}assets/a.js`);
    // 中身の同じ完全な控えがあるので、通信せずに切り戻せる。
    const back = await install('1', first).catch(() => null);
    net.online = false;
    expect([await second(SCOPE), await second(`${SCOPE}assets/a.js`)]).toEqual(['page2', 'a']);
    expect([await back?.(SCOPE), await back?.(`${SCOPE}assets/b.js`)]).toEqual(['page1', 'b']);
    expect(stored.get(other)).toEqual(new Map([['x', 'x']]));
  });

  it('控えの一部が欠けていて取り直しに失敗しても、残っているファイルは消さない', async () => {
    const { stored, net, install, publish } = device();
    const first = publish('page1', 'a');
    await install('1', first);
    const get = await install('2', publish('page2', 'b'));
    stored.get(`maze-fortress:${SCOPE}:1`)!.delete(`${SCOPE}index.html`);
    net.online = false;
    await expect(install('1', first)).rejects.toThrow();
    expect([await get(SCOPE), await get(`${SCOPE}assets/a.js`)]).toEqual(['page2', 'a']);
  });

  it('切り戻した後の更新では、作った順ではなく、直前に使っていた版を残す', async () => {
    const { net, install, publish } = device();
    const first = publish('page1', 'a');
    await install('1', first);
    await install('2', publish('page2', 'b'));
    publish('page1', 'a');
    await install('1', first);
    const get = await install('3', publish('page3', 'c'));
    net.online = false;
    expect([await get(SCOPE), await get(`${SCOPE}assets/a.js`)]).toEqual(['page3', 'a']);
    await expect(get(`${SCOPE}assets/b.js`)).rejects.toThrow();
  });

  it('新しい版の取り込みに失敗したら、前の版を残す', async () => {
    const { stored, net, install, publish } = device();
    const get = await install('1', publish('page1', 'a'));
    const files = publish('page2', 'b');
    net.files.delete(`${SCOPE}assets/b.js`);
    await expect(install('2', files)).rejects.toThrow();
    net.online = false;
    expect(stored.has(`maze-fortress:${SCOPE}:1`)).toBe(true);
    expect(await get(SCOPE)).toBe('page1');
  });

  it('控えにないものは通信し、ほかの場所と、読み取り以外には関わらない', async () => {
    const { net, install, publish } = device();
    const get = await install('1', publish('page1', 'a'));
    net.files.set(`${SCOPE}new.txt`, 'new');
    expect(await get(`${SCOPE}new.txt`)).toBe('new');
    expect([get('https://example.github.io/other/'), get('https://example.com/'), get(SCOPE, 'POST')]).toEqual([null, null, null]);
  });
});
