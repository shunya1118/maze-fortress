import { WAVE, type BattleState } from '../core/battle';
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

export function battleMessage(battle: BattleState): string {
  switch (battle.outcome) {
    case 'victory':
      return `防衛成功：撃破${battle.kills}体、突破${battle.leaks}体、城のHP ${battle.castleHp}`;
    case 'defeat':
      return `敗北：城のHPが0になりました（撃破${battle.kills}体）`;
    case 'fighting':
      return battle.tick === 0 ? `ゴブリン${WAVE.count}体が来ます` : '防衛中';
  }
}

export function describeEvent(session: GameSession, event: SessionEvent): Message {
  if (event.type === 'action' && !event.result.ok) {
    return { text: rejectMessage(event.result.reason, event.action), rejected: true };
  }
  return { text: describeSuccess(session, event), rejected: false };
}

function describeSuccess(session: GameSession, event: SessionEvent): string {
  if (event.type === 'tool') return toolMessage(session.tool);
  if (event.type === 'battle') return session.battle ? battleMessage(session.battle) : '配置を見直して再出撃できます';

  const { action, before, after } = event;
  if (action.type === 'reset') return '最初の状態に戻しました';
  const from = stepCount(before.path);
  const to = stepCount(after.path);
  const change = from === to ? `${to}歩のまま（±0）` : `${from}歩 → ${to}歩（${formatDelta(to - from)}）`;
  if (action.type === 'undo') return `1つ戻しました：${change}`;
  if (action.type === 'build') return `${FACILITY_NAME[action.facility]}を建設：${change}`;
  const removed = before.facilities.get(cellIndex(action.cell));
  return `${removed ? FACILITY_NAME[removed] : '施設'}を撤去：${change}`;
}
