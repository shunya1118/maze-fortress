/** 頼まれた順に、1つずつ仕事をする。前の仕事が失敗しても、次へ進む。 */
export type Turn = (work: () => Promise<void>) => Promise<void>;

const NAME = 'maze-fortress.run';

/**
 * 同じ配信元のすべてのタブで、頼んだ順に1つずつ書く。時計には頼らない。
 * ブラウザの順番待ちを使えないとき（HTTPSでもlocalhostでもない開発中のページなど）は、このタブの中だけで並べる。
 */
export function tabTurn(locks: LockManager | undefined = navigator.locks): Turn {
  if (!locks) return createQueue();
  return async (work) => { await locks.request(NAME, work); };
}

export function createQueue(): Turn {
  let last: Promise<unknown> = Promise.resolve();
  return (work) => {
    const turn = last.then(work);
    last = turn.catch(() => {});
    return turn;
  };
}
