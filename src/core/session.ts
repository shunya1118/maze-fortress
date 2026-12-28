import {
  CASTLE_MAX_HP, INITIAL_MANA, MAGIC, MANA_UNITS, SPELLS, castSpell, createBattle, isCharging, stepBattle,
  type BattleState, type BattleStats, type Cast, type CastResult, type Shot, type SpellKind,
} from './battle';
import { FixedStepClock } from './clock';
import { addCount, isSpecialWall, ownedCount, type FacilityKind } from './facility';
import { applyAction, createGame, startBuilding, type Action, type ActionResult, type GameState } from './game';
import type { Cell } from './grid';
import { nextSeed } from './random';
import { BASE_STATS, REWARDS, rewardOffers, type RewardId } from './rewards';
import { DEFAULT_STAGE, type Stage, type StageId } from './stages';
import { CLEAR_GOLD } from './waves';

/** 盤面をタップしたときの操作。施設の種類なら建設、remove なら撤去。 */
export type Tool = FacilityKind | 'remove';
export type Speed = 1 | 2;
/** build：建設中、battle：戦闘中、reward：守り切った後の報酬選び、result：最後の勝敗の表示。 */
export type Phase = 'build' | 'battle' | 'reward' | 'result';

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
  /** 出撃、最初からのやり直し、別のステージ、次のWaveの建設。盤面ごと表示を切り替える。 */
  | { readonly type: 'scene'; readonly change: 'start' | 'retry' | 'stage' }
  | { readonly type: 'scene'; readonly change: 'next'; readonly reward: RewardId }
  /** 撃破・到達・決着・ボスの突進。 */
  | { readonly type: 'battle' }
  /** 停止・倍速・魔法の選択。 */
  | { readonly type: 'control' }
  | { readonly type: 'cast'; readonly kind: SpellKind; readonly cell: Cell | null; readonly result: CastResult }
  /** MPの数値だけが変わった。 */
  | { readonly type: 'mana' };

/** Waveの間で持ち越すもの。 */
interface Progress {
  readonly waveIndex: number;
  readonly castleHp: number;
  readonly mana: number;
  /** 報酬で伸ばした能力。 */
  readonly stats: BattleStats;
}

/** 1回の更新で起きたこと。演出を戦闘の時間に合わせるために使う。 */
export interface BattleUpdate {
  readonly shots: readonly Shot[];
  readonly blasts: readonly Cast[];
  /** 演出を進める時間。倍速なら2倍、停止中と復帰直後は0。 */
  readonly elapsedMs: number;
}

const NEW_RUN: Progress = { waveIndex: 0, castleHp: CASTLE_MAX_HP, mana: INITIAL_MANA, stats: BASE_STATS };

/** 全Waveの進行と操作を持ち、盤面表示と操作パネルの両方に変化を知らせる。 */
export class GameSession {
  #state: GameState;
  #tool: Tool = 'wall';
  #progress = NEW_RUN;
  /** 今の挑戦の乱数シード。報酬の候補を決める。 */
  #seed: number;
  /** 今の番号で出撃したか。使っていない番号は飛ばさない。 */
  #seedUsed = false;
  #battle: BattleState | null = null;
  /** Wave 1に出撃したときの盤面。やり直すとここに戻る。 */
  #firstSortie: GameState | null = null;
  #paused = false;
  #speed: Speed = 1;
  #aiming: SpellKind | null = null;
  #stage: Stage;
  /** ステージごとの、守り切ったときの城のHPの最高。 */
  readonly #records = new Map<StageId, number>();
  readonly #clock = new FixedStepClock();
  readonly #listeners = new Set<(event: SessionEvent) => void>();

  /** state は stage の盤面で始めた状態。 */
  constructor(state: GameState, seed = 0, stage: Stage = DEFAULT_STAGE) {
    this.#stage = stage;
    this.#state = state;
    this.#seed = seed;
  }

  get state(): GameState {
    return this.#state;
  }

  get stage(): Stage {
    return this.#stage;
  }

  /** 守り切ったときの城のHPの最高。まだなら undefined。 */
  recordOf(id: StageId): number | undefined {
    return this.#records.get(id);
  }

  /** やり直すと失うものがあるか。別のステージへ移る前に確かめる。 */
  get inProgress(): boolean {
    return this.phase !== 'result' && (this.waveNumber > 1 || this.#battle !== null || this.#state.history.length > 0);
  }

  get tool(): Tool {
    return this.#tool;
  }

  /** 戦闘中と結果表示中の状態。建設中は null。 */
  get battle(): BattleState | null {
    return this.#battle;
  }

  get phase(): Phase {
    if (!this.#battle) return 'build';
    if (this.#battle.outcome === 'fighting') return 'battle';
    return this.#battle.outcome === 'victory' && !this.isLastWave ? 'reward' : 'result';
  }

  /** 1から数えたWaveの番号。 */
  get waveNumber(): number {
    return this.#progress.waveIndex + 1;
  }

  get isLastWave(): boolean {
    return this.waveNumber === this.#stage.waves.length;
  }

  get wave() {
    return this.#stage.waves[this.#progress.waveIndex]!;
  }

  get seed(): number {
    return this.#seed;
  }

  get stats(): BattleStats {
    return this.#progress.stats;
  }

  /** 報酬の候補。報酬選びの間だけ中身がある。 */
  get offers(): readonly RewardId[] {
    if (this.phase !== 'reward') return [];
    // 効く数の上限まで持っている魔力の壁は、もらっても役に立たないので出さない。
    const full = ownedCount(this.#state.facilities, this.#state.stock, 'magic') >= MAGIC.limit;
    return rewardOffers(this.#seed, this.#progress.waveIndex, full ? ['magic'] : []);
  }

  get castleHp(): number {
    return (this.#battle ?? this.#progress).castleHp;
  }

  /** 画面に出すMP。端数は切り捨てる。 */
  get mana(): number {
    return Math.floor((this.#battle ?? this.#progress).mana / MANA_UNITS);
  }

  /** 今の戦闘で得た資金。次のWaveの建設で使える。 */
  get earnedGold(): number {
    if (!this.#battle) return 0;
    const clear = this.#battle.outcome === 'victory' ? CLEAR_GOLD : 0;
    return this.#battle.bounty + clear;
  }

  /** ボスが突進しているか。 */
  get charging(): boolean {
    const battle = this.#battle;
    return battle !== null && battle.enemies.some((enemy) => isCharging(battle.wave, enemy));
  }

  get paused(): boolean {
    return this.#paused;
  }

  get speed(): Speed {
    return this.#speed;
  }

  /** 目標を選んでいる魔法。選んでいなければ null。 */
  get aiming(): SpellKind | null {
    return this.#aiming;
  }

  /** 次の刻みまでの進み具合。描画の補間に使う。 */
  get fraction(): number {
    return this.phase === 'battle' ? this.#clock.fraction : 0;
  }

  setTool(tool: Tool): void {
    this.#tool = tool;
    this.#emit({ type: 'tool' });
  }

  /** 確定せずに結果だけを調べる。2マス以上なら、なぞったときの結果を返す。 */
  preview(...cells: readonly Cell[]): ActionResult {
    return this.#evaluate(this.#cellsAction(cells));
  }

  /** 盤面のタップ。魔法の目標を選んでいるときは、そこへ使う。 */
  tapCell(cell: Cell): void {
    if (this.#aiming) this.#castAt(this.#aiming, cell);
    else this.dispatch(this.#cellsAction([cell]));
  }

  /** なぞったマスにまとめて建設、または撤去する。魔法には使わない。 */
  traceCells(cells: readonly Cell[]): void {
    this.dispatch(this.#cellsAction(cells));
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
    if (this.#progress.waveIndex === 0) this.#firstSortie = this.#state;
    this.#seedUsed = true;
    const { castleHp, mana, stats } = this.#progress;
    const { field } = this.#state;
    this.#enter({ type: 'scene', change: 'start' }, this.#progress, this.#state, createBattle(
      this.#state.facilities, this.#state.path, { field, stats, wave: this.wave, castleHp, mana },
    ));
  }

  /**
   * 報酬を1つ受け取り、資金と一緒に次のWaveの建設へ進む。HPとMPは持ち越す。
   * 候補にないものは受け取れず、受け取ると場面が変わるので、1回のWaveで1つだけになる。
   */
  chooseReward(id: RewardId): void {
    const battle = this.#battle;
    if (!battle || !this.offers.includes(id)) return;
    const reward = REWARDS[id];
    const { castleHp, mana } = battle;
    const gold = this.#state.gold + this.earnedGold;
    let { stock } = this.#state;
    let { stats } = this.#progress;
    if (reward.type === 'supply') stock = addCount(stock, reward.facility, reward.amount);
    else stats = { ...stats, [reward.stat]: stats[reward.stat] + reward.amount };

    // 置き切った特殊壁を選んだままにせず、もらった方をすぐ置けるようにする。
    if (isSpecialWall(id) && isSpecialWall(this.#tool)) this.#tool = id;
    const progress = { waveIndex: this.#progress.waveIndex + 1, castleHp, mana, stats };
    this.#enter({ type: 'scene', change: 'next', reward: id }, progress, startBuilding({ ...this.#state, gold, stock }), null);
  }

  /** Wave 1に戻る。出撃したときの配置と履歴だけを残し、戦闘の状態と報酬は引き継がない。 */
  retry(): void {
    if (!this.#firstSortie) return;
    // 誤って進行を失わないように、戦闘中は停止してからだけ受け付ける。
    if (this.phase === 'battle' && !this.#paused) return;
    this.#renewSeed();
    // 特殊壁は報酬の手持ちだけなので、最初のWaveでは選べない。
    if (isSpecialWall(this.#tool)) this.#tool = 'wall';
    this.#enter({ type: 'scene', change: 'retry' }, NEW_RUN, this.#firstSortie, null);
  }

  /** ステージを選んで最初から始める。前のステージの配置、資金、報酬は持ち越さない。戦闘中は受け付けない。 */
  enterStage(stage: Stage): void {
    if (this.phase !== 'build' && this.phase !== 'result') return;
    this.#stage = stage;
    this.#renewSeed();
    this.#firstSortie = null;
    if (isSpecialWall(this.#tool)) this.#tool = 'wall';
    this.#enter({ type: 'scene', change: 'stage' }, NEW_RUN, createGame(stage.gold, stage.field), null);
  }

  /** 次の挑戦の番号にする。まだ出撃していなければ、URLで指定した番号も含めてそのまま使う。 */
  #renewSeed(): void {
    if (this.#seedUsed) this.#seed = nextSeed(this.#seed);
    this.#seedUsed = false;
  }

  togglePause(): void {
    if (this.phase !== 'battle') return;
    this.#paused = !this.#paused;
    this.#emit({ type: 'control' });
  }

  /** 倍速は好みの設定なので、Waveをまたいでも保つ。 */
  toggleSpeed(): void {
    this.#speed = this.#speed === 1 ? 2 : 1;
    this.#emit({ type: 'control' });
  }

  /** 魔法の目標選びを始める。同じ魔法でもう一度呼ぶとMPを使わずにやめ、別の魔法なら持ち替える。 */
  toggleAim(kind: SpellKind): void {
    const battle = this.#battle;
    if (battle?.outcome !== 'fighting') return;
    if (this.#aiming !== kind && !this.canCast(kind)) {
      this.#emit({ type: 'cast', kind, cell: null, result: { ok: false, reason: 'insufficient-mana' } });
      return;
    }
    this.#aiming = this.#aiming === kind ? null : kind;
    this.#emit({ type: 'control' });
  }

  canCast(kind: SpellKind): boolean {
    return this.#battle !== null && this.#battle.mana >= SPELLS[kind].cost;
  }

  /** 経過時間を固定刻みに直して戦闘を進め、その間の塔の攻撃と魔法を返す。停止中は進まない。 */
  advance(elapsedMs: number): BattleUpdate {
    const shots: Shot[] = [];
    const blasts: Cast[] = [];
    // 停止中も先に確かめる。後回しにすると、手動で再開した後の時間を捨ててしまう。
    const skipped = this.#clock.takeSkip();
    if (skipped || this.#paused || this.suspended) return { shots, blasts, elapsedMs: 0 };

    const scaled = elapsedMs * this.#speed;
    if (this.phase === 'battle') {
      for (let ticks = this.#clock.advance(scaled); ticks > 0; ticks--) {
        this.tickBattle();
        shots.push(...this.#battle!.shots);
        blasts.push(...this.#battle!.blasts);
        if (this.phase !== 'battle') break;
      }
    }
    return { shots, blasts, elapsedMs: scaled };
  }

  /** 戦闘を1刻み進める。 */
  tickBattle(): void {
    const before = this.#battle;
    const { charging } = this;
    if (!before || before.outcome !== 'fighting' || this.#paused || this.suspended) return;
    const after = stepBattle(before);
    this.#battle = after;
    if (after.outcome !== 'fighting') this.#aiming = null;
    if (after.outcome === 'victory' && this.isLastWave) {
      this.#records.set(this.#stage.id, Math.max(after.castleHp, this.#records.get(this.#stage.id) ?? 0));
    }
    if (after.kills !== before.kills || after.leaks !== before.leaks || after.outcome !== before.outcome || charging !== this.charging) {
      this.#emit({ type: 'battle' });
    } else if (Math.floor(after.mana / MANA_UNITS) !== Math.floor(before.mana / MANA_UNITS)) {
      this.#emit({ type: 'mana' });
    }
  }

  /** 画面が隠れている間は進めない。プレイヤーが選んだ停止とは別に扱う。 */
  suspend(): void {
    this.#clock.suspend();
  }

  resume(): void {
    this.#clock.resume();
  }

  get suspended(): boolean {
    return this.#clock.suspended;
  }

  subscribe(listener: (event: SessionEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** 場面を切り替える。前の戦闘の停止・目標選び・時計の端数は残さない。 */
  #enter(
    event: Extract<SessionEvent, { type: 'scene' }>, progress: Progress, state: GameState, battle: BattleState | null,
  ): void {
    this.#progress = progress;
    this.#state = state;
    this.#battle = battle;
    this.#paused = false;
    this.#aiming = null;
    this.#clock.reset();
    this.#emit(event);
  }

  #castAt(kind: SpellKind, cell: Cell): void {
    if (!this.#battle) return;
    const result = castSpell(this.#battle, kind, cell);
    if (result.ok) {
      this.#battle = result.state;
      this.#aiming = null;
    }
    this.#emit({ type: 'cast', kind, cell, result });
  }

  /** 戦闘中は配置を固定する。 */
  #evaluate(action: Action): ActionResult {
    return this.#battle ? { ok: false, reason: 'in-battle' } : applyAction(this.#state, action);
  }

  #cellsAction(cells: readonly Cell[]): Action {
    const tool = this.#tool;
    const [cell] = cells;
    if (cell && cells.length === 1) return tool === 'remove' ? { type: 'remove', cell } : { type: 'build', facility: tool, cell };
    return tool === 'remove' ? { type: 'remove-line', cells } : { type: 'build-line', facility: tool, cells };
  }

  #emit(event: SessionEvent): void {
    for (const listener of this.#listeners) listener(event);
  }
}
