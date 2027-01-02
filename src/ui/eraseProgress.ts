import { STAGES } from '../core/stages';
import { RECORD_KEY } from './savedRecords';
import { STAGE_KEY } from './savedStage';
import { STORIES_KEY } from './savedStories';
import { TITLES_KEY } from './savedTitles';
import { TUTORIAL_KEY } from './savedTutorial';
import { WAVES_KEY } from './savedWaves';
import { STORY_ORDER } from './stories';

/**
 * 進み具合、途中の状態、庭ごとと長く続けるモードの記録、称号と倒した敵の合計、遊び方の案内とお話を見た印を、端末からすべて消す。設定は残す。
 * 片方の保存先が使えなくても、もう片方は消す。すべて消せたかを返す。
 */
export async function eraseProgress(
  runs: { clear(): Promise<void> }, store: () => Pick<Storage, 'removeItem'>,
): Promise<boolean> {
  let erased = true;
  try {
    await runs.clear();
  } catch {
    erased = false;
  }
  try {
    for (const key of [STAGE_KEY, TUTORIAL_KEY, WAVES_KEY, TITLES_KEY, ...STAGES.map(({ id }) => RECORD_KEY + id), ...STORY_ORDER.map((id) => STORIES_KEY + id)]) store().removeItem(key);
  } catch {
    erased = false;
  }
  return erased;
}
