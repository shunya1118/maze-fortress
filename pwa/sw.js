// 一度開いたら、次からは通信なしで起動できるようにする。ビルドのときに scripts/build-sw.mjs が2つの値を埋める。
const VERSION = '__VERSION__';
const FILES = ['__FILES__'];

// 同じ配信元の、別のパスにあるページの保存分を消さないように、置き場所ごとに名前を分ける。
const PREFIX = `maze-fortress:${self.registration.scope}:`;
const CACHE = PREFIX + VERSION;
const HOME = new URL('./', self.registration.scope).href;
const PAGE = new URL('./index.html', self.registration.scope).href;
/** 控えの中で、使い始めた順を書いておく名前。配信するファイルとは重ならない。 */
const TURN = new URL('./.turn', self.registration.scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    // 名前は中身で決まるので、完全な控えが残っている版へ戻すときは、そのまま使う。
    if (!(await isComplete(CACHE))) {
      const cache = await caches.open(CACHE);
      // 1つでも取れなければ何も書き換えずに失敗し、今の版を使い続ける。古い控えを混ぜないように、必ず取り直す。
      await cache.addAll(FILES.map((file) => new Request(new URL(file, self.registration.scope), { cache: 'reload' })));
    }
    // 待たずに替え、次に開いたときから新しい版にする。
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const others = (await caches.keys()).filter((name) => name.startsWith(PREFIX) && name !== CACHE);
    // 前の版のHTMLを受け取ったばかりの画面が、これからJSを読むことがあるので、直前に使っていた版は残す。
    // 切り戻すと作った順とは変わるので、使い始めた順を控えの中に書いておく。
    let previous = null;
    let latest = 0;
    for (const name of others) {
      const turn = await readTurn(name);
      if (turn > latest) [previous, latest] = [name, turn];
    }
    await (await caches.open(CACHE)).put(TURN, new Response(String(latest + 1)));
    await Promise.all(others.filter((name) => name !== previous).map((name) => caches.delete(name)));
  })());
});

/** この版のファイルがすべて控えにあるか。 */
async function isComplete(name) {
  const cache = await caches.open(name);
  const found = await Promise.all(FILES.map((file) => cache.match(new URL(file, self.registration.scope).href)));
  return found.every(Boolean);
}

/** 何番目に使い始めた版か。取り込みに失敗して、使われなかったものは 0。 */
async function readTurn(name) {
  const saved = await (await caches.open(name)).match(TURN);
  return saved ? Number(await saved.text()) : 0;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // ?seed= や ?stage= が付いていても、同じページを返す。
  const address = url.origin + url.pathname;
  const target = address === HOME ? PAGE : address;
  if (!target.startsWith(HOME)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    return (await cache.match(target)) ?? (await findPrevious(target)) ?? fetch(request);
  })());
});

/** 名前に中身の印が付くJSとCSSだけを、直前の版からも探す。HTMLなどは、必ず今の版から返す。 */
async function findPrevious(target) {
  if (!target.startsWith(`${HOME}assets/`)) return undefined;
  for (const name of await caches.keys()) {
    if (!name.startsWith(PREFIX) || name === CACHE) continue;
    const found = await (await caches.open(name)).match(target);
    if (found) return found;
  }
  return undefined;
}
