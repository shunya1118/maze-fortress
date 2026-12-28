import type { GameSession } from '../core/session';
import { STAGES, type Stage, type StageId } from '../core/stages';
import type { Position } from './savedStage';

/** マップに出す、1つの庭の様子。 */
export interface StageProgress {
  readonly stage: Stage;
  readonly cleared: boolean;
  /** 選べるか。クリアした庭と、その次の庭だけが開く。 */
  readonly open: boolean;
  /** クリアしたときの、温室の残りHPの最高。 */
  readonly best: number | null;
}

/**
 * 進んだところと庭ごとの記録から、選べる庭を決める。どちらか片方の保存に失敗していても、進んでいる方に合わせる。
 * 今遊んでいる庭は、URLで指定したときも含めて開いておく。
 */
export function stageProgress(reached: Position, best: (id: StageId) => number | null, session: GameSession): readonly StageProgress[] {
  const next = STAGES.indexOf(reached.stage);
  const current = STAGES.indexOf(session.stage);
  const rows = STAGES.map((stage, i) => {
    const hp = best(stage.id);
    return { stage, best: hp, cleared: reached.lap > 1 || i < next || hp !== null || (i === current && session.cleared) };
  });
  const last = Math.max(rows.map(({ cleared }) => cleared).lastIndexOf(true) + 1, current);
  return rows.map((row, i) => ({ ...row, open: i <= last }));
}
