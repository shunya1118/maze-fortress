import type { Run, SavedRun } from '../core/savedRun';
import type { GameSession } from '../core/session';
import { LONG_STAGE, findStage, type Stage } from '../core/stages';
import type { LoadedRun, SavedRuns } from './savedRuns';

/** 途中の状態を分けて残す枠。garden：順に進む庭、long：長く続けるモード。 */
export type SlotId = 'garden' | 'long';

export const slotOf = (stage: Pick<Stage, 'id'>): SlotId => (stage.id === LONG_STAGE.id ? 'long' : 'garden');

/** 今遊んでいない方の枠に残っている続き。 */
export interface KeptRun {
  readonly stage: Stage;
  readonly waveNumber: number;
  /** 消すと失われるものがあるか。 */
  readonly inProgress: boolean;
}

export type OpenedRuns =
  /** closed は、最後に遊んだ枠が決着していて、続きがないか。もう片方の続きがあれば saved に入る。 */
  | { readonly ok: true; readonly saved: { readonly run: Run; readonly lap: number } | null; readonly closed: boolean }
  | { readonly ok: false };

export function describeKept(saved: SavedRun | null): KeptRun | null {
  const stage = findStage(saved?.stage);
  if (!saved || !stage) return null;
  const { progress: { waveIndex }, won, board } = saved;
  return { stage, waveNumber: waveIndex + 1, inProgress: waveIndex > 0 || won !== null || board.facilities.length > 0 };
}

/** 2つの枠の途中の状態を、まとめて扱う。 */
export class RunSlots {
  readonly #slots: Readonly<Record<SlotId, SavedRuns>>;
  readonly #last: () => Promise<unknown>;

  /** last は、最後に残した枠を読む。 */
  constructor(slots: Readonly<Record<SlotId, SavedRuns>>, last: () => Promise<unknown>) {
    this.#slots = slots;
    this.#last = last;
  }

  /** 読み取ったときに、どちらかの記録が残っていたか。 */
  get found(): boolean {
    return this.#slots.garden.found || this.#slots.long.found;
  }

  /** 最後に遊んだ枠の続きを読む。決着していれば、もう片方の続きを、消さずに済むように開いておく。 */
  async open(): Promise<OpenedRuns> {
    try {
      const [garden, long, last] = await Promise.all([this.#slots.garden.load(), this.#slots.long.load(), this.#last()]);
      if (!garden.ok || !long.ok) return { ok: false };
      // 枠を分ける前の版の記録には、最後に遊んだ枠がない。
      const [first, second] = last === 'long' ? [long, garden] : [garden, long];
      return { ok: true, saved: first.saved ?? second.saved, closed: first.saved === null };
    } catch {
      return { ok: false };
    }
  }

  follow(session: GameSession, lap: () => number, onFailure: () => void): void {
    for (const id of ['garden', 'long'] as const) {
      this.#slots[id].follow(session, lap, onFailure, () => slotOf(session.stage) === id);
    }
  }

  /** 今遊んでいない方の枠の続き。なければ null。 */
  kept(session: GameSession): KeptRun | null {
    return describeKept(this.#slots[slotOf(session.stage) === 'long' ? 'garden' : 'long'].kept);
  }

  /** 残しておいた続きを読む。ほかのタブで進んだ分も使えるように、読み直す。act は SavedRuns.reload と同じ。 */
  read(id: SlotId, act?: (loaded: LoadedRun) => void): Promise<LoadedRun> {
    return this.#slots[id].reload(act);
  }

  /** 今遊んでいない方の枠の続きの、中身を見分ける文字列。 */
  version(session: GameSession): string {
    return JSON.stringify(this.#slots[slotOf(session.stage) === 'long' ? 'garden' : 'long'].kept);
  }

  /** 両方を消す。片方に失敗しても、もう片方は消す。 */
  async clear(): Promise<void> {
    const results = await Promise.allSettled([this.#slots.garden.clear(), this.#slots.long.clear()]);
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
  }
}
