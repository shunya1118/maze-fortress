import {
  CASTLE_MAX_HP, INITIAL_MANA, MANA_UNITS, castSpell, createBattle, effectRange, enemyStatuses, isBurrowed, isCalling, isCharging, spellManaOf, stepBattle,
  type BattleState, type BattleStats, type Cast, type CastResult, type Defeat, type Enemy, type Heal, type Shot, type SpellKind,
} from './battle';
import { FixedStepClock } from './clock';
import { addCount, isSpecialWall, type FacilityKind } from './facility';
import { applyAction, createGame, startBuilding, type Action, type ActionResult, type GameState } from './game';
import { cellIndex, isInside, sameCell, type Cell } from './grid';
import { nextSeed } from './random';
import { REWARDS, baseStats, repairedHp, rewardOffers, type RewardId } from './rewards';
import { saveRun, type Deeds, type Progress, type Run, type SavedRun } from './savedRun';
import { DEFAULT_STAGE, LONG_STAGE, STAGES, type Stage } from './stages';
import { CLEAR_GOLD } from './waves';

/** 盤面をタップしたときの操作。施設の種類なら建設、upgrade なら塔の強化、remove なら撤去。 */
export type Tool = FacilityKind | 'upgrade' | 'remove';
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
  /** 出撃、最初からのやり直し、次のステージ、選んだステージ、残しておいた続き、次のWaveの建設。盤面ごと表示を切り替える。 */
  | { readonly type: 'scene'; readonly change: 'start' | 'retry' | 'select' | 'resume' }
  | { readonly type: 'scene'; readonly change: 'next'; readonly reward: RewardId }
  /** 撃破・到達・決着・ボスの突進。 */
  | { readonly type: 'battle' }
  /** 停止・倍速・魔法の選択。 */
  | { readonly type: 'control' }
  /** 防衛中に、範囲を見る施設か、様子を見る敵を選んだ、替えた、やめた。 */
  | { readonly type: 'inspect' }
  /** 様子を見ている敵の、HPか状態だけが変わった。 */
  | { readonly type: 'watch' }
  | { readonly type: 'cast'; readonly kind: SpellKind; readonly cell: Cell | null; readonly result: CastResult }
  /** MPの数値だけが変わった。 */
  | { readonly type: 'mana' };

/** 1回の更新で起きたこと。演出を戦闘の時間に合わせるために使う。 */
export interface BattleUpdate {
  readonly shots: readonly Shot[];
  readonly blasts: readonly Cast[];
  readonly fallen: readonly Defeat[];
  readonly heals: readonly Heal[];
  /** 演出を進める時間。倍速なら2倍、停止中と復帰直後は0。 */
  readonly elapsedMs: number;
}

const NEW_DEEDS: Deeds = { cast: false, upgraded: false, leaked: false };
/** 戦い方が分からない、古い記録の続き。していないとは言えないので、すべてしたとみなす。 */
const UNKNOWN_DEEDS: Deeds = { cast: true, upgraded: true, leaked: true };
const newRun = ({ field }: GameState): Progress => (
  { waveIndex: 0, castleHp: CASTLE_MAX_HP, mana: INITIAL_MANA, stats: baseStats(field.perk), deeds: NEW_DEEDS });

/** 全Waveの進行と操作を持ち、盤面表示と操作パネルの両方に変化を知らせる。 */
export class GameSession {
  #state: GameState;
  #tool: Tool = 'wall';
  #progress: Progress;
  /** 今の挑戦の乱数シード。報酬の候補を決める。 */
  #seed: number;
  #battle: BattleState | null = null;
  /** #battle で魔法を使ったか。 */
  #cast = false;
  /** Wave 1に出撃したときの盤面。やり直すとここに戻る。 */
  #firstSortie: GameState | null = null;
  #paused = false;
  #speed: Speed = 1;
  #aiming: SpellKind | null = null;
  #inspected: Cell | null = null;
  /** 様子を見ている敵の番号。#inspected とは、どちらか一方だけを持つ。 */
  #watched: number | null = null;
  #stage: Stage;
  readonly #clock = new FixedStepClock();
  readonly #listeners = new Set<(event: SessionEvent) => void>();

  /** state は stage の盤面で始めた状態。 */
  constructor(state: GameState, seed = 0, stage: Stage = DEFAULT_STAGE) {
    this.#stage = stage;
    this.#state = state;
    this.#progress = newRun(state);
    this.#seed = seed;
  }

  /** 途中の状態から続ける。停止、倍速、選んでいた操作は最初の設定に戻る。 */
  static resume(run: Run): GameSession {
    const session = new GameSession(run.state, run.seed, run.stage);
    session.#load(run);
    return session;
  }

  /** 別に残しておいた続きへ切り替える。防衛中は受け付けない。切り替えたかを返す。 */
  switchTo(run: Run): boolean {
    if (!this.#canLeave) return false;
    this.#load(run);
    this.#resetTool();
    this.#enter({ type: 'scene', change: 'resume' }, this.#progress, this.#state, this.#battle);
    return true;
  }

  #load({ stage, seed, progress, state, firstSortie, won }: Run): void {
    this.#stage = stage;
    this.#seed = seed;
    this.#progress = progress;
    this.#state = state;
    this.#firstSortie = firstSortie;
    this.#battle = null;
    this.#cast = false;
    if (!won) return;
    const { cast = true, ...result } = won;
    this.#battle = { ...this.#createBattle(), ...result, outcome: 'victory' };
    this.#cast = cast;
  }

  /** 端末に残す、途中の状態。続きのない決着後は null。防衛中は、出撃する前の状態になる。 */
  get savedRun(): SavedRun | null {
    if (this.phase === 'result') return null;
    let won: Run['won'] = null;
    if (this.#battle && this.phase === 'reward') {
      const { castleHp, mana, kills, leaks, bounty } = this.#battle;
      won = { castleHp, mana, kills, leaks, bounty, cast: this.#cast };
    }
    return saveRun({
      stage: this.#stage, seed: this.#seed, progress: this.#progress, state: this.#state, firstSortie: this.#firstSortie, won,
    });
  }

  get state(): GameState {
    return this.#state;
  }

  get stage(): Stage {
    return this.#stage;
  }

  /** 今のステージの全Waveを守り切ったか。 */
  get cleared(): boolean {
    return this.phase === 'result' && this.#battle?.outcome === 'victory';
  }

  /** 別のステージに替えると失われるものがあるか。決着した後と、まだ何も置いていない最初のWaveにはない。 */
  get inProgress(): boolean {
    return this.phase !== 'result' && (this.waveNumber > 1 || this.#battle !== null || this.#state.facilities.size > 0);
  }

  /** 長く続けるモードか。 */
  get isLong(): boolean {
    return this.#stage === LONG_STAGE;
  }

  /** 次に進むステージ。最後のステージと、長く続けるモードでは null。 */
  get nextStage(): Stage | null {
    return this.isLong ? null : STAGES[STAGES.indexOf(this.#stage) + 1] ?? null;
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

  /** 今の挑戦での戦い方。戦闘中と決着後は、今のWaveの分も含む。 */
  get deeds(): Deeds {
    const { waveIndex, deeds = waveIndex === 0 ? NEW_DEEDS : UNKNOWN_DEEDS } = this.#progress;
    if (!this.#battle) return deeds;
    return {
      cast: deeds.cast || this.#cast,
      upgraded: deeds.upgraded || this.#state.levels.size > 0,
      leaked: deeds.leaked || this.#battle.leaks > 0,
    };
  }

  /** 報酬の候補。報酬選びの間だけ中身がある。 */
  get offers(): readonly RewardId[] {
    if (this.phase !== 'reward') return [];
    const { facilities, stock, field: { perk } } = this.#state;
    return rewardOffers(this.#seed, this.#progress.waveIndex, { facilities, stock, stats: this.stats, castleHp: this.castleHp, perk });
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

  /** ボスが潜っているか。 */
  get burrowed(): boolean {
    const battle = this.#battle;
    return battle !== null && battle.enemies.some((enemy) => isBurrowed(battle, enemy));
  }

  /** ボスが子を呼んだばかりか。 */
  get calling(): boolean {
    const battle = this.#battle;
    return battle !== null && battle.enemies.some((enemy) => isCalling(battle, enemy));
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

  /** 防衛中に範囲を見ている施設のマス。次に押すまで残す。見ていなければ null。 */
  get inspected(): Cell | null {
    return this.#inspected;
  }

  /** 防衛中に様子を見ている敵の、今の状態。倒れるか温室に着くとなくなる。見ていなければ null。 */
  get watched(): Enemy | null {
    return this.#battle?.enemies.find(({ id }) => id === this.#watched) ?? null;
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

  /** 盤面のタップ。魔法の目標を選んでいるときは、そこへ使う。防衛中のほかのときは、施設の範囲を見る。敵を押したときは tapEnemy を使う。 */
  tapCell(cell: Cell): void {
    if (this.#aiming) this.#castAt(this.#aiming, cell);
    else if (this.#inspect(cell)) this.#emit({ type: 'inspect' });
    else this.dispatch(this.#cellsAction([cell]));
  }

  /** 防衛中に敵を押したとき。同じ敵ならやめる。押してから離すまでにいなくなった敵なら、何も変えない。 */
  tapEnemy(id: number): void {
    if (this.phase !== 'battle' || this.#aiming || !this.#battle?.enemies.some((enemy) => enemy.id === id)) return;
    this.#watched = this.#watched === id ? null : id;
    this.#inspected = null;
    this.#emit({ type: 'inspect' });
  }

  /** そのマスに、範囲を見られる施設があるか。 */
  hasRange(cell: Cell): boolean {
    // 盤外の座標は、別のマスと同じ番号になることがある。
    const kind = isInside(this.#state.field, cell) ? this.#state.facilities.get(cellIndex(cell)) : undefined;
    return kind !== undefined && effectRange(kind, this.stats) !== null;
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
    this.#cast = false;
    this.#enter({ type: 'scene', change: 'start' }, this.#progress, this.#state, this.#createBattle());
  }

  #createBattle(): BattleState {
    const { castleHp, mana, stats } = this.#progress;
    const { field, facilities, levels, path } = this.#state;
    return createBattle(facilities, path, { field, stats, wave: this.wave, castleHp, mana }, levels);
  }

  /**
   * 報酬を1つ受け取り、資金と一緒に次のWaveの建設へ進む。HP（回復を選べば増える）とMPは持ち越す。
   * 候補にないものは受け取れず、受け取ると場面が変わるので、1回のWaveで1つだけになる。
   */
  chooseReward(id: RewardId): void {
    const battle = this.#battle;
    if (!battle || !this.offers.includes(id)) return;
    const reward = REWARDS[id];
    const { mana } = battle;
    let { castleHp } = battle;
    const gold = this.#state.gold + this.earnedGold;
    let { stock } = this.#state;
    let { stats } = this.#progress;
    if (reward.type === 'supply') stock = addCount(stock, reward.facility, reward.amount);
    else if (reward.type === 'repair') castleHp = repairedHp(castleHp, reward.amount);
    else stats = { ...stats, [reward.stat]: stats[reward.stat] + reward.amount };

    // 置き切った特殊壁を選んだままにせず、もらった方をすぐ置けるようにする。
    if (isSpecialWall(id) && isSpecialWall(this.#tool)) this.#tool = id;
    const progress = { waveIndex: this.#progress.waveIndex + 1, castleHp, mana, stats, deeds: this.deeds };
    this.#enter({ type: 'scene', change: 'next', reward: id }, progress, startBuilding({ ...this.#state, gold, stock }), null);
  }

  /** Wave 1に戻る。出撃したときの配置と履歴だけを残し、戦闘の状態と報酬は引き継がない。 */
  retry(): void {
    const first = this.#firstSortie;
    if (!first) return;
    // 誤って進行を失わないように、戦闘中は停止してからだけ受け付ける。
    if (this.phase === 'battle' && !this.#paused) return;
    // 次に出撃するまでは戻る先がない。続けて呼ばれても、番号と建て直した配置を変えない。
    this.#firstSortie = null;
    this.#seed = nextSeed(this.#seed);
    // 特殊壁は報酬の手持ちだけなので、最初のWaveでは選べない。
    if (isSpecialWall(this.#tool)) this.#tool = 'wall';
    this.#enter({ type: 'scene', change: 'retry' }, newRun(first), first, null);
  }

  /** 選んだステージを最初から始める。途中の状態は消え、配置、資金、報酬は持ち越さない。防衛中は受け付けない。 */
  selectStage(stage: Stage): void {
    if (!this.#canLeave) return;
    this.#stage = stage;
    this.#seed = nextSeed(this.#seed);
    this.#firstSortie = null;
    this.#resetTool();
    const state = createGame(stage.gold, stage.field);
    this.#enter({ type: 'scene', change: 'select' }, newRun(state), state, null);
  }

  /** 報酬選びの途中から再開したときは、マップで別の庭を選べる。 */
  get #canLeave(): boolean {
    return this.phase !== 'battle';
  }

  /** 特殊壁と強化は、替えた先の盤面で使えるとは限らないので、選んだままにしない。 */
  #resetTool(): void {
    if (isSpecialWall(this.#tool) || this.#tool === 'upgrade') this.#tool = 'wall';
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
    // 魔法の範囲や案内と紛れないように、見ていた施設と敵の表示は消す。
    this.#stopInspecting();
    this.#emit({ type: 'control' });
  }

  canCast(kind: SpellKind): boolean {
    return this.#battle !== null && this.#battle.mana >= spellManaOf(kind, this.#state.field);
  }

  /** 経過時間を固定刻みに直して戦闘を進め、その間の塔の攻撃と魔法を返す。停止中は進まない。 */
  advance(elapsedMs: number): BattleUpdate {
    const shots: Shot[] = [];
    const blasts: Cast[] = [];
    const fallen: Defeat[] = [];
    const heals: Heal[] = [];
    // 停止中も先に確かめる。後回しにすると、手動で再開した後の時間を捨ててしまう。
    const skipped = this.#clock.takeSkip();
    if (skipped || this.#paused || this.suspended) return { shots, blasts, fallen, heals, elapsedMs: 0 };

    const scaled = elapsedMs * this.#speed;
    if (this.phase === 'battle') {
      for (let ticks = this.#clock.advance(scaled); ticks > 0; ticks--) {
        this.tickBattle();
        shots.push(...this.#battle!.shots);
        blasts.push(...this.#battle!.blasts);
        fallen.push(...this.#battle!.fallen);
        heals.push(...this.#battle!.heals);
        if (this.phase !== 'battle') break;
      }
    }
    return { shots, blasts, fallen, heals, elapsedMs: scaled };
  }

  /** 戦闘を1刻み進める。 */
  tickBattle(): void {
    const before = this.#battle;
    const { charging, burrowed, calling, watched } = this;
    if (!before || before.outcome !== 'fighting' || this.#paused || this.suspended) return;
    const after = stepBattle(before);
    this.#battle = after;
    if (after.outcome !== 'fighting') {
      this.#aiming = null;
      this.#stopInspecting();
    }
    const now = this.watched;
    // 倒れるか温室に着いた敵は、もう見ない。
    if (!now) this.#watched = null;
    if (after.kills !== before.kills || after.leaks !== before.leaks || after.outcome !== before.outcome
      || charging !== this.charging || burrowed !== this.burrowed || calling !== this.calling) {
      this.#emit({ type: 'battle' });
      return;
    }
    if (Math.floor(after.mana / MANA_UNITS) !== Math.floor(before.mana / MANA_UNITS)) this.#emit({ type: 'mana' });
    if (watched && now && (watched.hp !== now.hp || enemyStatuses(before, watched).join() !== enemyStatuses(after, now).join())) {
      this.#emit({ type: 'watch' });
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
    this.#stopInspecting();
    this.#clock.reset();
    this.#emit(event);
  }

  #castAt(kind: SpellKind, cell: Cell): void {
    if (!this.#battle) return;
    const result = castSpell(this.#battle, kind, cell);
    if (result.ok) {
      this.#battle = result.state;
      this.#cast = true;
      this.#aiming = null;
    }
    this.#emit({ type: 'cast', kind, cell, result });
  }

  #stopInspecting(): void {
    this.#inspected = null;
    this.#watched = null;
  }

  /** 範囲を見る施設を選び直す。同じ施設か、範囲のない所ならやめる。敵を見ていたら、それもやめる。見るものもやめるものもなければ false。 */
  #inspect(cell: Cell): boolean {
    if (this.phase !== 'battle') return false;
    const before = this.#inspected;
    const watching = this.#watched !== null;
    this.#stopInspecting();
    if (this.hasRange(cell) && !(before && sameCell(before, cell))) this.#inspected = cell;
    return watching || before !== null || this.#inspected !== null;
  }

  /** 戦闘中は配置を固定する。 */
  #evaluate(action: Action): ActionResult {
    return this.#battle ? { ok: false, reason: 'in-battle' } : applyAction(this.#state, action);
  }

  #cellsAction(cells: readonly Cell[]): Action {
    const tool = this.#tool;
    const [cell] = cells;
    const single = cells.length === 1 ? cell : undefined;
    if (tool === 'remove') return single ? { type: 'remove', cell: single } : { type: 'remove-line', cells };
    if (tool === 'upgrade') return single ? { type: 'upgrade', cell: single } : { type: 'upgrade-line', cells };
    return single ? { type: 'build', facility: tool, cell: single } : { type: 'build-line', facility: tool, cells };
  }

  #emit(event: SessionEvent): void {
    for (const listener of this.#listeners) listener(event);
  }
}
