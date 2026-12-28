import { CASTLE_MAX_HP } from '../core/battle';
import type { GameSession } from '../core/session';
import { STAGES } from '../core/stages';
import type { BoardCover } from './boardCover';
import type { SavedRecords } from './savedRecords';
import { mountSheet, node } from './sheet';

/** 上部のステージの表示を押すと、庭ごとの記録を盤面の上に開く。 */
export function mountRecordSheet(
  session: GameSession,
  records: SavedRecords,
  { opener, sheet, list, close }: Readonly<Record<'sheet' | 'list' | 'close', HTMLElement>> & { readonly opener: HTMLButtonElement },
  cover: BoardCover,
): void {
  // 別のタブで伸びた記録も出るように、開く前に作り直す。
  opener.addEventListener('click', () => {
    list.replaceChildren(...STAGES.map((stage, i) => {
      const best = records.best(stage.id);
      return node('li', 'record-row',
        node('span', 'record-name', `${i + 1} ${stage.name}`, ...(stage === session.stage ? [node('small', '', '今の庭')] : [])),
        best === null ? node('span', 'record-none', 'まだ記録なし') : node('b', '', `HP ${best}`, node('small', '', `/${CASTLE_MAX_HP}`)));
    }));
  });
  const self = mountSheet({ opener, sheet, list, close }, cover);

  // 防衛中に開くと盤面が見えなくなり、報酬選びでは閉じた直後の連打が報酬に当たるので、開けるのは建設中と決着後だけ。
  const update = () => {
    opener.disabled = session.phase === 'battle' || session.phase === 'reward';
  };
  sheet.addEventListener('click', () => self.setOpen(false));
  session.subscribe(() => {
    self.setOpen(false);
    update();
  });
  update();
}
