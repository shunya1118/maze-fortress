import { createBattle, stepBattle, type BattleState } from './battle';
import type { FacilityKind } from './facility';
import { applyAction, type Action, type ActionResult, type GameState } from './game';
import type { Cell } from './grid';

/** 盤面をタップしたときの操作。施設の種類なら建設、remove なら撤去。 */
export type Tool = FacilityKind | 'remove';

export type SessionEvent =
  | { readonly type: 'tool' }
  | {
      readonly type: 'action';
      readonly before: GameState;
      /** 操作後の状態。拒否されたときは before と同じ。 */
      readonly after: GameState;
      readonly action: Action;
      readonly result: ActionResult;
    }
  /** 戦闘の開始、撃破・到達・決着、建設への復帰。 */
  | { readonly type: 'battle' };

/** 現在の状態と操作を持ち、盤面表示と操作パネルの両方に変化を知らせる。 */
export class GameSession {
  #state: GameState;
  #tool: Tool = 'wall';
  #battle: BattleState | null = null;
  readonly #listeners = new Set<(event: SessionEvent) => void>();

  constructor(state: GameState) {
    this.#state = state;
  }

  get state(): GameState {
    return this.#state;
  }

  get tool(): Tool {
    return this.#tool;
  }

  /** 戦闘中と結果表示中の状態。建設中は null。 */
  get battle(): BattleState | null {
    return this.#battle;
  }

  setTool(tool: Tool): void {
    this.#tool = tool;
    this.#emit({ type: 'tool' });
  }

  /** 確定せずに結果だけを調べる。 */
  preview(cell: Cell): ActionResult {
    return this.#evaluate(this.#cellAction(cell));
  }

  tapCell(cell: Cell): ActionResult {
    return this.dispatch(this.#cellAction(cell));
  }

  dispatch(action: Action): ActionResult {
    const before = this.#state;
    const result = this.#evaluate(action);
    if (result.ok) this.#state = result.state;
    this.#emit({ type: 'action', before, after: this.#state, action, result });
    return result;
  }

  /** 今の配置で出撃する。戦闘中や結果表示中は何もしない。 */
  startBattle(): void {
    if (this.#battle) return;
    this.#battle = createBattle(this.#state.facilities, this.#state.path);
    this.#emit({ type: 'battle' });
  }

  /** 戦闘を1刻み進める。 */
  tickBattle(): void {
    const before = this.#battle;
    if (!before || before.outcome !== 'fighting') return;
    const after = stepBattle(before);
    this.#battle = after;
    if (after.kills !== before.kills || after.leaks !== before.leaks || after.outcome !== before.outcome) {
      this.#emit({ type: 'battle' });
    }
  }

  /** 戦闘を終え、出撃前の配置・資金・履歴のまま建設に戻る。 */
  returnToBuild(): void {
    if (!this.#battle) return;
    this.#battle = null;
    this.#emit({ type: 'battle' });
  }

  subscribe(listener: (event: SessionEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** 戦闘中は配置を固定する。 */
  #evaluate(action: Action): ActionResult {
    return this.#battle ? { ok: false, reason: 'in-battle' } : applyAction(this.#state, action);
  }

  #cellAction(cell: Cell): Action {
    return this.#tool === 'remove'
      ? { type: 'remove', cell }
      : { type: 'build', facility: this.#tool, cell };
  }

  #emit(event: SessionEvent): void {
    for (const listener of this.#listeners) listener(event);
  }
}
