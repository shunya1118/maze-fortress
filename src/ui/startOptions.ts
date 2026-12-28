import { SEED_LIMIT } from '../core/random';
import { STAGES, type Stage } from '../core/stages';

export interface StartOptions {
  /** ?seed=番号。同じ並びの報酬で始める。 */
  readonly seed: number | null;
  /** ?stage=名前。そのステージから始める。 */
  readonly stage: Stage | null;
  /** 進んだステージと、庭ごとの記録を残すか。?stage は確認用なので残さない。 */
  readonly keepsProgress: boolean;
  /** 途中の状態を読み書きするか。番号かステージの指定があれば、値が正しくなくても使わない。 */
  readonly keepsRun: boolean;
}

export function readStartOptions(search: string): StartOptions {
  const query = new URLSearchParams(search);
  const digits = query.get('seed') ?? '';
  const seed = /^\d{1,6}$/.test(digits) && Number(digits) < SEED_LIMIT ? Number(digits) : null;
  return {
    seed,
    stage: STAGES.find(({ id }) => id === query.get('stage')) ?? null,
    keepsProgress: !query.has('stage'),
    keepsRun: !query.has('seed') && !query.has('stage'),
  };
}
