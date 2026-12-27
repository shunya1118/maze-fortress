import { MANA_UNITS, METEOR } from '../core/battle';
import { FACILITY_COST, type FacilityKind } from '../core/facility';
import type { Action, RejectReason } from '../core/game';
import { cellIndex } from '../core/grid';
import { stepCount } from '../core/path';
import type { GameSession, SessionEvent, Tool } from '../core/session';

export interface Message {
  readonly text: string;
  readonly rejected: boolean;
}

export const FACILITY_NAME: Readonly<Record<FacilityKind, string>> = { wall: '石壁', archer: '弓塔' };

export function rejectMessage(reason: RejectReason, action?: Action): string {
  switch (reason) {
    case 'outside':
      return '盤面の外は選べません';
    case 'entrance':
      return '入口は変更できません';
    case 'castle':
      return '城は変更できません';
    case 'occupied':
      return 'ここにはもう施設があります';
    case 'empty':
      return 'ここには撤去する施設がありません';
    case 'insufficient-gold':
      return action?.type === 'build'
        ? `資金が足りません（${FACILITY_NAME[action.facility]}は${FACILITY_COST[action.facility]}G）`
        : '資金が足りません';
    case 'blocked':
      return '城への道が完全にふさがるため置けません';
    case 'no-history':
      return '取り消せる操作がありません';
    case 'in-battle':
      return '防衛中は配置を変えられません';
  }
}

/** 符号を必ず付け、色が見分けられなくても増減が分かるようにする。 */
export function formatDelta(delta: number): string {
  if (delta > 0) return `+${delta}`;
  if (delta < 0) return `−${-delta}`;
  return '±0';
}

export function toolMessage(tool: Tool): string {
  return tool === 'remove'
    ? '施設をタップして撤去（全額返金）'
    : `マスをタップして${FACILITY_NAME[tool]}を建設（${FACILITY_COST[tool]}G）`;
}

const METEOR_COST = METEOR.cost / MANA_UNITS;

/** 戦闘中と決着後の、今の状況を伝える文。 */
function battleMessage(session: GameSession): string {
  const { battle, waveNumber } = session;
  if (battle?.outcome === 'defeat') return `敗北：Wave ${waveNumber}で城のHPが0になりました`;
  if (battle?.outcome === 'victory') {
    const summary = `撃破${battle.kills}体、突破${battle.leaks}体`;
    return session.isLastWave
      ? `全Waveを防衛：${summary}、城のHP ${battle.castleHp}`
      : `Wave ${waveNumber}を防衛：${summary}、+${session.earnedGold}G`;
  }
  if (session.aiming) return 'メテオを落とすマスをタップ（ボタンでやめる）';
  return session.paused ? '停止中（配置は変えられません）' : '防衛中';
}

function castRejection(reason: 'outside' | 'insufficient-mana' | 'not-fighting'): string {
  switch (reason) {
    case 'outside':
      return '盤面の外には落とせません';
    case 'insufficient-mana':
      return `MPが足りません（メテオは${METEOR_COST}MP）`;
    case 'not-fighting':
      return '戦闘中だけ使えます';
  }
}

function sceneMessage(session: GameSession, change: 'start' | 'next' | 'retry'): string {
  const { waveNumber, wave } = session;
  switch (change) {
    case 'start':
      return `Wave ${waveNumber}：ゴブリン${wave.count}体が来ます`;
    case 'next':
      return `次はWave ${waveNumber}：ゴブリン${wave.count}体、HP${wave.hp}`;
    case 'retry':
      return 'Wave 1に戻りました。配置は残っています';
  }
}

export function describeEvent(session: GameSession, event: SessionEvent): Message {
  if (event.type === 'action' && !event.result.ok) {
    return { text: rejectMessage(event.result.reason, event.action), rejected: true };
  }
  if (event.type === 'cast' && !event.result.ok) {
    return { text: castRejection(event.result.reason), rejected: true };
  }
  return { text: describeSuccess(session, event), rejected: false };
}

function describeSuccess(session: GameSession, event: SessionEvent): string {
  if (event.type === 'tool') return toolMessage(session.tool);
  if (event.type === 'scene') return sceneMessage(session, event.change);
  if (event.type === 'cast') return session.paused ? '再開するとメテオが落ちます' : 'メテオを落としました';
  if (event.type !== 'action') return session.battle ? battleMessage(session) : toolMessage(session.tool);

  const { action, before, after } = event;
  if (action.type === 'reset') return session.waveNumber === 1 ? '最初の状態に戻しました' : 'このWaveの建設を始めた状態に戻しました';
  const from = stepCount(before.path);
  const to = stepCount(after.path);
  const change = from === to ? `${to}歩のまま（±0）` : `${from}歩 → ${to}歩（${formatDelta(to - from)}）`;
  if (action.type === 'undo') return `1つ戻しました：${change}`;
  if (action.type === 'build') return `${FACILITY_NAME[action.facility]}を建設：${change}`;
  const removed = before.facilities.get(cellIndex(action.cell));
  return `${removed ? FACILITY_NAME[removed] : '施設'}を撤去：${change}`;
}
