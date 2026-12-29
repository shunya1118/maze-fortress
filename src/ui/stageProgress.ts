import type { GameSession } from '../core/session';
import { STAGES, type Stage, type StageId } from '../core/stages';
import type { Position } from './savedStage';

/**
 * 庭を加える前（v0.7.0まで）の数。その頃に2周目へ入った人は、ここまでしかクリアしていない。
 * 保存した周からは、いくつの庭で1周したかが分からないので、これより後の庭は記録と進んだところで決める。
 */
const FIRST_STAGES = 6;

/** マップに出す、1つの庭の様子。 */
export interface StageProgress {
  readonly stage: Stage;
  readonly cleared: boolean;
  /** 選べるか。クリアした庭と、その次の庭だけが開く。 */
  readonly open: boolean;
  /** クリアしたときの、温室の残りHPの最高。 */
  readonly best: number | null;
}

/** 次に遊ぶ庭。クリアした直後は、その次の庭。すでにクリアしていれば、まだクリアしていない最初の庭。すべてクリアしていれば undefined。 */
export function nextToPlay(rows: readonly StageProgress[], session: GameSession): StageProgress | undefined {
  const fresh = rows.filter(({ open, cleared }) => open && !cleared);
  return (session.cleared ? fresh.find(({ stage }) => stage === session.nextStage) : undefined) ?? fresh[0];
}

/**
 * 進んだところと庭ごとの記録から、クリアした庭と選べる庭を決める。どちらか片方の保存に失敗していても、進んでいる方に合わせる。
 * 今遊んでいる庭と、別の枠に続きが残っている庭（kept）は、URLで指定したときも含めて開いておく。開くだけで、それより前の庭をクリア済みにはしない。
 */
export function stageProgress(reached: Position, best: (id: StageId) => number | null, session: GameSession, kept?: Stage): readonly StageProgress[] {
  const records = STAGES.map(({ id }) => best(id));
  // 庭は順に開くので、後の庭に記録があれば、それより前もクリアしている。
  const passed = Math.max(
    reached.lap > 1 ? FIRST_STAGES : 0, STAGES.indexOf(reached.stage), records.map((hp) => hp !== null).lastIndexOf(true) + 1,
  );
  const current = STAGES.indexOf(session.stage);
  const last = Math.max(passed, session.cleared ? current + 1 : current, kept ? STAGES.indexOf(kept) : -1);
  return STAGES.map((stage, i) => ({
    stage, best: records[i]!, cleared: i < passed || (i === current && session.cleared), open: i <= last,
  }));
}
