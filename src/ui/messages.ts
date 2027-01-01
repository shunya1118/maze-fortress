import { ICE, MANA_UNITS, THORN, TICKS_PER_SECOND, effectRange, meteorPercent, spellManaOf, towerPower, type BattleStats, type EnemyKind, type SpellKind, type Wave } from '../core/battle';
import {
  MAX_LEVEL, facilityCost, isSpecialWall, isTower, nextUpgradeCost, type FacilityKind, type TowerKind, type TowerLevel,
} from '../core/facility';
import { canAfford, cheapestUpgrade, type Action, type GameState, type RejectReason } from '../core/game';
import { cellIndex, type Cell, type Field } from '../core/grid';
import { stepCount } from '../core/path';
import { REWARDS, repairedHp, upgradeLimit, type RewardId } from '../core/rewards';
import { STAGES } from '../core/stages';
import { STAR_HP, type Stars } from '../core/stars';
import type { GameSession, SessionEvent, Tool } from '../core/session';
import type { ClearRecord } from './savedRecords';
import type { WavesRecord } from './savedWaves';
import { ENEMY_NAME, ENEMY_ORDER, describeEnemies, describeWatched } from './enemyGuide';

export interface Message {
  readonly text: string;
  readonly rejected: boolean;
}

export const FACILITY_NAME: Readonly<Record<FacilityKind, string>> = {
  wall: '生け垣', pea: '豆の垣', archer: 'どんぐり小屋', cannon: 'かぼちゃ砲', frost: '霧吹きの塔', thorn: 'バラの垣', ice: 'ミントの垣', magic: '月見草の垣',
};

/** 盤面の上や、案内の続きに短く出す理由。載っていないものは、下部の文だけで伝える。 */
export const SHORT_REASON: Partial<Record<RejectReason, string>> = {
  blocked: '封鎖になる',
  'insufficient-gold': '資金不足',
  'no-stock': '手持ちなし',
  'max-level': '最大まで強化済み',
};

/** 盤面の予告に出す理由。なぞった結果の案内には、直せない岩、池、花壇は書かない。 */
export function previewReason(reason: RejectReason, removing = false): string | undefined {
  if (reason === 'rock') return '岩は動かせない';
  if (reason === 'pond') return removing ? '池は動かせない' : '池には置けない';
  if (reason === 'bed') return removing ? '花壇は撤去できない' : '花壇には置けない';
  return SHORT_REASON[reason];
}

/** state は、強化の価格を伝えるための、操作する前の盤面。 */
export function rejectMessage(reason: RejectReason, action?: Action, state?: GameState): string {
  switch (reason) {
    case 'outside':
      return '盤面の外は選べません';
    case 'entrance':
      return '入口は変更できません';
    case 'castle':
      return '温室は変更できません';
    case 'rock':
      return '岩は動かせません';
    case 'pond':
      return action?.type.startsWith('remove') ? '池は動かせません' : '池には何も置けません';
    case 'bed':
      return action?.type.startsWith('remove') ? '花壇は撤去できません' : '花壇には何も置けません';
    case 'occupied':
      return 'ここにはもう施設があります';
    case 'empty':
      return 'ここには撤去する施設がありません';
    case 'not-tower':
      return '強化できるのは塔と豆の垣だけです';
    case 'max-level':
      return `この塔は最大のLv${MAX_LEVEL}です`;
    case 'insufficient-gold':
      if (action?.type === 'upgrade' && state) {
        const next = nextUpgrade(state, action.cell);
        return next ? `資金が足りません（Lv${next.level}への強化は${next.cost}G）` : '資金が足りません';
      }
      return action?.type === 'build' || action?.type === 'build-line'
        ? `資金が足りません（${FACILITY_NAME[action.facility]}は${facilityCost(action.facility, state?.field.perk)}G）`
        : '資金が足りません';
    case 'no-stock':
      return '手持ちがありません（報酬でもらえます）';
    case 'blocked':
      return '温室への道が完全にふさがるため置けません';
    case 'no-history':
      return '取り消せる操作がありません';
    case 'in-battle':
      return '防衛中は配置を変えられません';
  }
}

/** そのマスの塔の、次の段階と価格。塔がないか、最大なら null。 */
export function nextUpgrade({ facilities, levels, field }: GameState, cell: Cell): { level: number; cost: number } | null {
  const kind = facilities.get(cellIndex(cell));
  const level = levels.get(cellIndex(cell)) ?? 1;
  const cost = kind && isTower(kind) ? nextUpgradeCost(kind, level, field.perk) : null;
  return cost === null ? null : { level: level + 1, cost };
}

/** 強化のボタンに出す、最も安い強化の価格。 */
export function upgradeLabel(state: GameState): string {
  const cost = cheapestUpgrade(state);
  return cost === null ? '−' : `${cost}G〜`;
}

/** 符号を必ず付け、色が見分けられなくても増減が分かるようにする。 */
export function formatDelta(delta: number): string {
  if (delta > 0) return `+${delta}`;
  if (delta < 0) return `−${-delta}`;
  return '±0';
}

/** 次の1つに使うもの。手持ちがあれば残りの数、なければ価格。 */
export function priceLabel(state: GameState, facility: FacilityKind): string {
  const cost = facilityCost(facility, state.field.perk);
  return state.stock[facility] > 0 || cost === null ? `残${state.stock[facility]}` : `${cost}G`;
}

/** 選んだ施設の特徴。1行に収まる長さにする。 */
const TOOL_NOTE: Readonly<Record<FacilityKind, string>> = {
  wall: 'タップかなぞって置く',
  pea: '近くの1体を弱く攻撃',
  archer: '1体を素早く攻撃',
  cannon: '周りも攻撃、間隔は長い',
  frost: '周りの敵を遅くする',
  thorn: '隣の道の敵を傷つける',
  ice: '隣の道の敵を遅くする',
  magic: 'MPの回復が速くなる',
};

export function toolMessage(state: GameState, tool: Tool): string {
  if (tool === 'remove') return 'タップかなぞって撤去（資金か手持ちに戻る）';
  if (tool === 'upgrade') {
    const cost = cheapestUpgrade(state);
    if (cost !== null) return `強化（${cost}G〜${state.gold < cost ? '・資金不足' : ''}）：塔をタップかなぞる`;
    return [...state.facilities.values()].some(isTower) ? '強化：どの塔も最大です' : '強化：塔を建てると使えます';
  }
  const short = canAfford(state, tool) ? '' : isSpecialWall(tool) ? '・手持ちなし' : '・資金不足';
  return `${FACILITY_NAME[tool]}（${priceLabel(state, tool)}${short}）：${TOOL_NOTE[tool]}`;
}

const STAT_NAME: Readonly<Record<keyof BattleStats, string>> = {
  archerDamage: 'どんぐり小屋の攻撃力',
  archerRange: 'どんぐり小屋の射程',
  cannonDamage: 'かぼちゃ砲の攻撃力',
  frostDuration: '霧吹きの効果時間',
  meteorDamage: 'スイカの威力',
};

const SUPPLY_EFFECT: Readonly<Record<FacilityKind, string>> = {
  wall: '資金を使わずに置ける',
  pea: '資金を使わずに置ける',
  archer: '資金を使わずに置ける',
  cannon: '資金を使わずに置ける',
  frost: '資金を使わずに置ける',
  thorn: '隣の道を通る敵を傷つける',
  ice: '隣の道を通る敵を遅くする',
  magic: '1つ置くごとにMPの回復が毎秒+1',
};

/** 次の敵と並べて1行に収める、短い名前。 */
const STAT_SHORT: Readonly<Record<keyof BattleStats, string>> = {
  archerDamage: 'どんぐり攻撃↑', archerRange: 'どんぐり射程↑', cannonDamage: 'かぼちゃ攻撃↑', frostDuration: '霧吹き時間↑', meteorDamage: 'スイカ威力↑',
};

function rewardLabel(id: RewardId): string {
  const reward = REWARDS[id];
  if (reward.type === 'repair') return '温室を修理';
  return reward.type === 'upgrade' ? STAT_SHORT[reward.stat] : `${FACILITY_NAME[reward.facility]}×${reward.amount}`;
}

/** 報酬の説明に使う、今の状態。 */
export type RewardView = Pick<GameSession, 'stats' | 'castleHp' | 'state'>;

/** 報酬の名前と、受け取ると何が変わるか。 */
export function describeReward(
  id: RewardId, { stats, castleHp, state }: RewardView,
): { name: string; effect: string } {
  const reward = REWARDS[id];
  if (reward.type === 'upgrade') {
    const now = stats[reward.stat];
    const show = (value: number) => {
      if (reward.stat === 'frostDuration') return `${value / TICKS_PER_SECOND}秒`;
      return reward.stat === 'meteorDamage' ? `${value}と最大HPの${meteorPercent(value)}%、ボスは${meteorPercent(value, true)}%` : String(value);
    };
    return {
      name: `${STAT_NAME[reward.stat]}アップ`,
      effect: `${show(now)} → ${show(now + reward.amount)}（最大${show(upgradeLimit(reward, state.field.perk))}）`,
    };
  }
  if (reward.type === 'repair') {
    return { name: '温室の修理', effect: `HP ${castleHp} → ${repairedHp(castleHp, reward.amount)}` };
  }
  return {
    name: `${FACILITY_NAME[reward.facility]} ×${reward.amount}`,
    effect: SUPPLY_EFFECT[reward.facility],
  };
}

/** 値札に出す、報酬の名前と数値。内容は describeReward と同じ。 */
export function rewardTag(
  id: RewardId, session: RewardView,
): { readonly name: string; readonly value: string; readonly note: string } {
  const reward = REWARDS[id];
  const { effect } = describeReward(id, session);
  if (reward.type === 'supply') return { name: FACILITY_NAME[reward.facility], value: `×${reward.amount}`, note: effect };
  if (reward.type === 'repair') return { name: '温室の修理', value: effect.replace('HP ', ''), note: '温室のHP' };
  if (reward.stat === 'meteorDamage') {
    // 割合まで並べると値札からはみ出すので、下の小さい字に分ける。
    const now = session.stats.meteorDamage;
    const next = now + reward.amount;
    return { name: STAT_NAME[reward.stat], value: `${now} → ${next}`, note: `最大${upgradeLimit(reward)}。HPの${meteorPercent(now)}→${meteorPercent(next)}%も（ボス${meteorPercent(now, true)}→${meteorPercent(next, true)}%）` };
  }
  const [value, limit] = effect.split('（');
  return { name: STAT_NAME[reward.stat], value: value!, note: limit!.replace('）', '') };
}

export const SPELL_NAME: Readonly<Record<SpellKind, string>> = { meteor: 'スイカ落とし', blizzard: '霜おろし', tornado: 'つむじ風' };

/** その庭で、魔法に使うMP。 */
export const spellCost = (kind: SpellKind, field: Field): number => spellManaOf(kind, field) / MANA_UNITS;

const AIM_MESSAGE: Readonly<Record<SpellKind, string>> = {
  meteor: 'スイカを落とすマスをタップ（ボタンでやめる）',
  blizzard: '霜おろしで止めるマスをタップ（ボタンでやめる）',
  tornado: 'つむじ風で押し戻すマスをタップ（ボタンでやめる）',
};

const CAST_MESSAGE: Readonly<Record<SpellKind, string>> = {
  meteor: 'スイカを落としました',
  blizzard: '霜おろしを使いました',
  tornado: 'つむじ風を使いました',
};

/** 戦闘中と決着後の、今の状況を伝える文。 */
function battleMessage(session: GameSession): string {
  const { battle, waveNumber } = session;
  if (battle?.outcome === 'defeat') return `敗北：Wave ${waveNumber}で温室のHPが0になりました`;
  if (battle?.outcome === 'victory') {
    const summary = `撃破${battle.kills}体、突破${battle.leaks}体`;
    return session.isLastWave
      ? `全Waveを防衛：${summary}、温室のHP ${battle.castleHp}`
      : `Wave ${waveNumber}を防衛：${summary}、+${session.earnedGold}G`;
  }
  if (session.inspected) return describeFacility(session, session.inspected);
  const watched = watchedMessage(session);
  if (watched) return watched;
  const boss = bossMessage(session);
  if (session.aiming && boss) return `${boss} ${SPELL_NAME[session.aiming]}のマスをタップ`;
  if (session.aiming) return AIM_MESSAGE[session.aiming];
  if (session.paused) return '停止中（配置は変えられません）';
  if (session.burrowed) return `${boss} 攻撃は当たりません`;
  return boss ?? '防衛中';
}

/** 防衛中に選んだ敵の、今の状態と特徴。名前と数値は上部に出す。見ていなければ null。 */
export function watchedMessage({ battle, watched }: GameSession): string | null {
  if (!battle || !watched) return null;
  const { statuses, feature } = describeWatched(battle, watched);
  return `${statuses.length ? `【${statuses.join('・')}】` : ''}${feature}`;
}

function castRejection(kind: SpellKind, reason: 'outside' | 'insufficient-mana' | 'not-fighting', field: Field): string {
  switch (reason) {
    case 'outside':
      return '盤面の外には使えません';
    case 'insufficient-mana':
      return `MPが足りません（${SPELL_NAME[kind]}は${spellCost(kind, field)}MP）`;
    case 'not-fighting':
      return '戦闘中だけ使えます';
  }
}

/** ボスの様子が変わっている間だけの文。 */
function bossMessage(session: GameSession): string | null {
  if (session.charging) return `${ENEMY_NAME.boar}が突進中！`;
  if (session.calling) return `${ENEMY_NAME.swan}が${ENEMY_NAME.cygnet}を呼びました！`;
  return session.burrowed ? `${ENEMY_NAME.mole}が潜行中！` : null;
}

/** 種類ごとの数。1行に収まるように、種類が limit より多いときは名前だけにする。数は次の敵のボタンと説明で分かる。 */
function describeWave(wave: Wave, limit: number, kinds: readonly EnemyKind[] = ENEMY_ORDER): string {
  const enemies = describeEnemies(wave).filter(({ kind }) => kinds.includes(kind));
  return enemies
    .map(({ name, boss, count }) => (boss ? `ボス ${name}` : enemies.length > limit ? name : `${name}${count}`))
    .join('・');
}

/** 次のWaveの敵の数。報酬の名前と並べても1行に収まるように、種類は初めて出るものだけを書く。 */
function nextWave({ stage: { waves }, waveNumber }: GameSession): string {
  const wave = waves[waveNumber - 1]!;
  const seen = new Set(waves.slice(0, waveNumber - 1).flatMap(({ spawns }) => spawns.map(({ kind }) => kind)));
  const fresh = describeWave(wave, 2, ENEMY_ORDER.filter((kind) => !seen.has(kind)));
  return `${wave.spawns.length}体${fresh ? `（${fresh}）` : ''}`;
}

const UNRECORDED = '確認用なので記録しません';
const UNSAVED_RECORD = '記録を保存できませんでした';

/** 決着の画面に出す、残りHPと記録。record は、記録しない確認用のときは null。 */
export function recordMessage(hp: number, record: ClearRecord | null): string {
  if (!record) return UNRECORDED;
  if (!record.saved) return UNSAVED_RECORD;
  if (record.previous === null) return '初めての記録';
  return hp > record.previous ? `記録更新！（前は${record.previous}）` : `最高は${record.previous}`;
}

/** 庭で負けたときに、紙に出す文。負けた理由は、下の案内に出る。 */
export function defeatMessage(wave: number, best: number | null): string {
  return `Wave ${wave}を守り切れませんでした${best === null ? '' : `（最高記録はHP ${best}）`}`;
}

/** 塗った星と、輪郭だけの星。色が見分けられなくても数が分かるようにする。 */
export function starMarks(stars: Stars): string {
  return '★'.repeat(stars) + '☆'.repeat(3 - stars);
}

/** 星の条件。決着の画面とマップで同じ文を使う。 */
export const STAR_RULE = `温室の残りHPが${STAR_HP[2]}以上で${starMarks(2)}、${STAR_HP[3]}以上で${starMarks(3)}`;

/** 庭の番号。順に進む庭ではない、長く続けるモードでは名前。 */
export function stageLabel({ stage, isLong }: Pick<GameSession, 'stage' | 'isLong'>): string {
  return isLong ? stage.name : `ステージ${STAGES.indexOf(stage) + 1}`;
}

/** 決着の画面に出す、長く続けるモードの結果。record は、記録しない確認用のときは null。 */
export function wavesMessage(waves: number, record: WavesRecord | null): string {
  const result = waves > 0 ? `Wave ${waves}まで防衛` : 'Wave 1を守り切れませんでした';
  if (!record) return `${result}（${UNRECORDED}）`;
  if (!record.saved) return `${result}（${UNSAVED_RECORD}）`;
  if (waves === 0) return record.best > 0 ? `${result}（最高はWave ${record.best}）` : result;
  return waves >= record.best ? `${result}（これまでの最高）` : `${result}（最高はWave ${record.best}）`;
}

/** 始まるときの案内。特徴のある庭では、2行目に特徴を書く。 */
export function stageMessage(session: GameSession): string {
  const { name, hint, field: { perk } } = session.stage;
  return `${session.isLong ? '' : `${stageLabel(session)} `}${name}：${hint}${perk ? `\n庭の特徴：${perk.label}` : ''}`;
}

/** 途中から続けたときの、開いた直後の案内。まだ何もしていなければ、ステージの説明を出す。 */
export function resumeMessage(session: GameSession): string {
  const { phase, waveNumber } = session;
  if (!session.inProgress) return stageMessage(session);
  return `${stageLabel(session)} Wave ${waveNumber}の${phase === 'reward' ? '報酬選び' : '準備'}から再開しました`;
}

/** 起動したときのマップで、途中の状態に戻るボタンの2行目。 */
export function resumeLabel(session: Pick<GameSession, 'stage' | 'isLong' | 'waveNumber'>): string {
  return `${session.isLong ? '' : `${stageLabel(session)} `}${session.stage.name} Wave ${session.waveNumber}`;
}

export const RUN_UNREADABLE = '途中の記録を読めません。今回は途中保存しません';
export const RUN_UNREADABLE_NOW = '続きを読めませんでした。もう一度押してください';
export const RUN_UNSAVED = '途中の状態を保存できませんでした';

function sceneMessage(session: GameSession, event: Extract<SessionEvent, { type: 'scene' }>): string {
  const { waveNumber, wave } = session;
  switch (event.change) {
    case 'start':
      return `Wave ${waveNumber}：${describeWave(wave, 4)}`;
    case 'next':
      return `${rewardLabel(event.reward)}！ 次は${nextWave(session)}`;
    case 'select':
      return stageMessage(session);
    case 'resume':
      return resumeMessage(session);
    case 'retry':
      return 'Wave 1に戻りました。配置は残っています';
  }
}

export function describeEvent(session: GameSession, event: SessionEvent): Message {
  if (event.type === 'action' && !event.result.ok) {
    return { text: rejectMessage(event.result.reason, event.action, event.before), rejected: true };
  }
  if (event.type === 'cast' && !event.result.ok) {
    return { text: castRejection(event.kind, event.result.reason, session.state.field), rejected: true };
  }
  return { text: describeSuccess(session, event), rejected: false };
}

/** 直前の操作によらない、今の状況を伝える文。 */
export function currentMessage(session: GameSession): string {
  return session.battle ? battleMessage(session) : toolMessage(session.state, session.tool);
}

/** 防衛中の魔法の結果と拒否の理由か。少したったら、今の状況を伝える文に戻す。 */
export function isPassing(session: GameSession, event: SessionEvent): boolean {
  if (session.phase !== 'battle' || session.paused) return false;
  return event.type === 'cast' || (event.type === 'action' && !event.result.ok);
}

function describeSuccess(session: GameSession, event: SessionEvent): string {
  if (event.type === 'tool') return toolMessage(session.state, session.tool);
  if (event.type === 'scene') return sceneMessage(session, event);
  if (event.type === 'cast') {
    if (session.paused) return `再開すると${SPELL_NAME[event.kind]}の効果が出ます`;
    const boss = bossMessage(session);
    return boss ? `${CAST_MESSAGE[event.kind]}。${boss}` : CAST_MESSAGE[event.kind];
  }
  if (event.type !== 'action') return currentMessage(session);

  const { action, before, after } = event;
  if (action.type === 'reset') return session.waveNumber === 1 ? '最初の状態に戻しました' : 'このWaveの建設を始めた状態に戻しました';
  const from = stepCount(before.path);
  const to = stepCount(after.path);
  const change = from === to ? `${to}歩のまま（±0）` : `${from}歩 → ${to}歩（${formatDelta(to - from)}）`;
  if (action.type === 'undo') return `1つ戻しました：${change}`;
  if ('cells' in action) return describeLine(event);
  if (action.type === 'upgrade') return describeUpgrade(session, action.cell);
  if (action.type === 'build') {
    const name = FACILITY_NAME[action.facility];
    const current = before.facilities.get(cellIndex(action.cell));
    return current ? `${FACILITY_NAME[current]}を${name}に建て替え：${change}` : `${name}を建設：${change}`;
  }
  const removed = before.facilities.get(cellIndex(action.cell));
  return `${removed ? FACILITY_NAME[removed] : '施設'}を撤去：${change}`;
}

/** 1発の強さ。遅くする塔は、その時間も書く。 */
function describePower(kind: TowerKind, level: TowerLevel, stats: BattleStats): string {
  const { damage, duration } = towerPower(kind, level, stats);
  return `攻撃力${damage}${duration ? `・効果${duration / TICKS_PER_SECOND}秒` : ''}`;
}

/** 防衛中に選んだ施設の、今の強さと届く範囲。320pxの幅でも1行に収まる長さにする。 */
function describeFacility({ state: { facilities, levels }, stats }: GameSession, cell: Cell): string {
  const kind = facilities.get(cellIndex(cell));
  if (!kind) return '';
  const name = FACILITY_NAME[kind];
  const range = effectRange(kind, stats);
  if (isTower(kind)) {
    const level = levels.get(cellIndex(cell)) ?? 1;
    return `${name} Lv${level}：${describePower(kind, level, stats)}・射程${range}`;
  }
  if (kind === 'thorn') return `${name}：${THORN.interval / TICKS_PER_SECOND}秒ごとに${THORN.damage}ダメージ・範囲${range}`;
  if (kind === 'ice') return `${name}：敵の速さを1/${ICE.slowdown}にする・範囲${range}`;
  return name;
}

/** 強化した塔の段階と、1発の強さ。 */
function describeUpgrade({ state: { facilities, levels }, stats }: GameSession, cell: Cell): string {
  const kind = facilities.get(cellIndex(cell));
  if (!kind || !isTower(kind)) return '';
  const level = levels.get(cellIndex(cell)) ?? 1;
  return `${FACILITY_NAME[kind]}をLv${level}に強化：${describePower(kind, level, stats)}`;
}

/** なぞった操作の結果。飛ばしたマスは、最初に見つかった直せる理由だけを添える。 */
function describeLine({ action, before, after, result }: Extract<SessionEvent, { type: 'action' }>): string {
  if (!result.ok || !('cells' in action)) return '';
  const skipped = result.skipped ?? [];
  const count = action.cells.length - skipped.length;
  const reasons = skipped.flatMap(({ reason }) => SHORT_REASON[reason] ?? []);
  const rest = reasons[0] ? `。${reasons.filter((r) => r === reasons[0]).length}マスは${reasons[0]}` : '';
  if (action.type === 'upgrade-line') return `${count}基を強化（${formatDelta(after.gold - before.gold)}G）${rest}`;
  const what = action.type === 'build-line'
    ? `${FACILITY_NAME[action.facility]}を${count}${isTower(action.facility) && action.facility !== 'pea' ? '基' : '個'}建設` : `${count}マスを撤去`;
  return `${what}（${formatDelta(after.stepDelta ?? 0)}歩）${rest}`;
}
