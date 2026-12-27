import { applyAction, type Action, type ActionResult, type GameState } from './game';
import type { Cell } from './grid';

export type BuildMode = 'build' | 'remove';

export interface SessionEvent {
  readonly before: GameState;
  /** 操作後の状態。拒否されたときは before と同じ。 */
  readonly after: GameState;
  readonly mode: BuildMode;
  /** モード切り替えだけの通知では null。 */
  readonly outcome: { readonly action: Action; readonly result: ActionResult } | null;
}

/** 現在の状態と操作モードを持ち、盤面表示と操作パネルの両方に変化を知らせる。 */
export class GameSession {
  #state: GameState;
  #mode: BuildMode = 'build';
  readonly #listeners = new Set<(event: SessionEvent) => void>();

  constructor(state: GameState) {
    this.#state = state;
  }

  get state(): GameState {
    return this.#state;
  }

  get mode(): BuildMode {
    return this.#mode;
  }

  setMode(mode: BuildMode): void {
    this.#mode = mode;
    this.#emit({ before: this.#state, after: this.#state, mode, outcome: null });
  }

  /** 確定せずに結果だけを調べる。 */
  preview(cell: Cell): ActionResult {
    return applyAction(this.#state, { type: this.#mode, cell });
  }

  tapCell(cell: Cell): ActionResult {
    return this.dispatch({ type: this.#mode, cell });
  }

  dispatch(action: Action): ActionResult {
    const before = this.#state;
    const result = applyAction(before, action);
    if (result.ok) this.#state = result.state;
    this.#emit({ before, after: this.#state, mode: this.#mode, outcome: { action, result } });
    return result;
  }

  subscribe(listener: (event: SessionEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #emit(event: SessionEvent): void {
    for (const listener of this.#listeners) listener(event);
  }
}
