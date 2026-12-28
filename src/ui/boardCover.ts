import { PHASE_GUARD_MS } from './phaseGuard';

/** 盤面の上に説明や一覧が重なっている間と、閉じた直後の扱い。盤面に1つだけ作り、重ねる画面のすべてで共有する。 */
export class BoardCover {
  readonly #board: { readonly classList: Pick<DOMTokenList, 'add' | 'remove'> };
  readonly #listeners = new Set<() => void>();
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(board: { readonly classList: Pick<DOMTokenList, 'add' | 'remove'> }) {
    this.#board = board;
  }

  /** 盤面が隠れたときに呼ばれる。押している途中の操作を取り消すために使う。 */
  onCover(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  cover(): void {
    clearTimeout(this.#timer);
    this.#board.classList.remove('guarded');
    for (const listener of this.#listeners) listener();
  }

  /** 最後に閉じてから一定の時間は、盤面を押せないようにする。 */
  uncover(): void {
    clearTimeout(this.#timer);
    this.#board.classList.add('guarded');
    this.#timer = setTimeout(() => this.#board.classList.remove('guarded'), PHASE_GUARD_MS);
  }
}
