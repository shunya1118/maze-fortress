import type { GameSession } from '../core/session';
import type { Stage } from '../core/stages';
import { slotOf, type KeptRun } from './runSlots';

/** 今遊んでいない方の枠を、選ぶときに確かめるためのもの。 */
export interface OtherRun {
  /** 最後に読んだ、残っている続き。 */
  readonly kept: () => KeptRun | null;
  /** 端末から読み直して kept を最新にする。読めなければ false。 */
  readonly refresh: (stage: Stage) => Promise<boolean>;
}

/** stay：今の庭の続きに戻る、resume：別に残した続きに切り替える、ask：途中の状態が消えることを確かめる、start：すぐに始める。 */
export type Choice = 'stay' | 'resume' | 'ask' | 'start';

/** stage を最初から始めると消える、途中の状態。順に進む庭と、長く続けるモードは、互いに消さない。 */
export function losing(session: GameSession, stage: Stage, kept: KeptRun | null): Pick<GameSession, 'stage' | 'waveNumber'> | null {
  if (slotOf(stage) === slotOf(session.stage)) return session.inProgress ? session : null;
  return kept?.inProgress ? kept : null;
}

/**
 * 庭を選んだときの動き。
 * starting は、起動して自動で開いたマップか。そこで何もしていない今の庭を選んだときも、始まりを端末に残すために始め直す。
 */
export function choiceOf(session: GameSession, stage: Stage, starting: boolean, kept: KeptRun | null = null): Choice {
  if (stage === session.stage) {
    if (session.phase === 'build' && !(starting && !session.inProgress)) return 'stay';
  } else if (kept?.stage === stage) return 'resume';
  return losing(session, stage, kept) ? 'ask' : 'start';
}

/** 庭を選んだときの動きを、別の枠なら端末から読み直した上で決める。 */
export class StageChooser {
  readonly #session: GameSession;
  readonly #other: OtherRun;
  /** 待っている選択。後から選ぶか、やめると変わり、遅れて届いた結果を使わない。 */
  #waiting: object | null = null;

  constructor(session: GameSession, other: OtherRun) {
    this.#session = session;
    this.#other = other;
  }

  cancel(): void {
    this.#waiting = null;
  }

  /**
   * 続きがないと覚えているときも、ほかのタブで残した続きを消さないように必ず読み直す。
   * gone：続きがあるはずだったのに、なくなっていた。failed：読めないので始めない。cancelled：待つ間に、ほかの操作をした。
   * guided は遊び方の案内で、続きがあっても最初から始める。
   */
  async choose(stage: Stage, { starting = false, guided = false } = {}): Promise<Choice | 'gone' | 'failed' | 'cancelled'> {
    const mine = {};
    this.#waiting = mine;
    const session = this.#session;
    if (slotOf(stage) !== slotOf(session.stage)) {
      const expected = this.#other.kept()?.stage === stage;
      const ok = await this.#other.refresh(stage);
      if (this.#waiting !== mine) return 'cancelled';
      this.#waiting = null;
      if (!ok) return 'failed';
      if (!guided && expected && this.#other.kept()?.stage !== stage) return 'gone';
    }
    this.#waiting = null;
    const kept = this.#other.kept();
    if (guided) return losing(session, stage, kept) ? 'ask' : 'start';
    return choiceOf(session, stage, starting, kept);
  }
}
