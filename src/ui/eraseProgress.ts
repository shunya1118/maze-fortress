import { STAGES } from '../core/stages';
import { RECORD_KEY } from './savedRecords';
import type { SavedRuns } from './savedRuns';
import { STAGE_KEY } from './savedStage';
import { TUTORIAL_KEY } from './savedTutorial';

/**
 * 進み具合、途中の状態、庭ごとの記録、遊び方の案内を見た印を、端末からすべて消す。設定は残す。
 * 片方の保存先が使えなくても、もう片方は消す。すべて消せたかを返す。
 */
export async function eraseProgress(
  runs: Pick<SavedRuns, 'clear'>, store: () => Pick<Storage, 'removeItem'>,
): Promise<boolean> {
  let erased = true;
  try {
    await runs.clear();
  } catch {
    erased = false;
  }
  try {
    for (const key of [STAGE_KEY, TUTORIAL_KEY, ...STAGES.map(({ id }) => RECORD_KEY + id)]) store().removeItem(key);
  } catch {
    erased = false;
  }
  return erased;
}
