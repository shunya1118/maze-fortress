import { WALL_COST, type RejectReason } from '../core/game';
import { stepCount } from '../core/path';
import type { SessionEvent } from '../core/session';

const REJECT_MESSAGES: Record<RejectReason, string> = {
  outside: '盤面の外は選べません',
  entrance: '入口は変更できません',
  castle: '城は変更できません',
  occupied: 'ここにはもう石壁があります',
  empty: 'ここには撤去する石壁がありません',
  'insufficient-gold': `資金が足りません（石壁は${WALL_COST}G）`,
  blocked: '城への道が完全にふさがるため置けません',
  'no-history': '取り消せる操作がありません',
};

export function rejectMessage(reason: RejectReason): string {
  return REJECT_MESSAGES[reason];
}

/** 符号を必ず付け、色が見分けられなくても増減が分かるようにする。 */
export function formatDelta(delta: number): string {
  if (delta > 0) return `+${delta}`;
  if (delta < 0) return `−${-delta}`;
  return '±0';
}

export function modeMessage(mode: SessionEvent['mode']): string {
  return mode === 'build'
    ? `マスをタップして石壁を建設（${WALL_COST}G）`
    : `石壁をタップして撤去（${WALL_COST}G返金）`;
}

export function describeEvent({ before, after, mode, outcome }: SessionEvent): string {
  if (!outcome) return modeMessage(mode);
  const { action, result } = outcome;
  if (!result.ok) return rejectMessage(result.reason);
  if (action.type === 'reset') return '最初の状態に戻しました';

  const label = { build: '石壁を建設', remove: '石壁を撤去', undo: '1つ戻しました' }[action.type];
  const from = stepCount(before.path);
  const to = stepCount(after.path);
  return from === to
    ? `${label}：${to}歩のまま（±0）`
    : `${label}：${from}歩 → ${to}歩（${formatDelta(to - from)}）`;
}
