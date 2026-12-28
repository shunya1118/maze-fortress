import { cellAt } from '../core/grid';
import type { GameSession } from '../core/session';
import { STAGES, type Stage } from '../core/stages';
import type { BoardCover } from './boardCover';
import { ConfirmPress } from './confirmPress';
import { icon } from './icons';
import { mountSheet, node, type Sheet } from './sheet';

/** 1マスの大きさ。広さの違いが分かるように、どのステージも同じ縮尺で描く。 */
const MAP_CELL = 5;

/** 岩と花壇、入口と城の位置だけを描いた小さな地図。 */
function stageMap({ field }: Stage): HTMLCanvasElement {
  const { cols, rows, entrance, castle, rocks, beds } = field;
  return icon(cols * MAP_CELL, (ctx, pixels) => {
    const s = pixels / cols;
    const fill = (cell: { x: number; y: number }, color: string) => {
      ctx.fillStyle = color;
      ctx.fillRect(cell.x * s, cell.y * s, s, s);
    };
    ctx.fillStyle = '#b9d67f';
    ctx.fillRect(0, 0, cols * s, rows * s);
    for (const index of beds) fill(cellAt(index), '#e79bb0');
    for (const index of rocks) fill(cellAt(index), '#77756b');
    fill(entrance, '#2f2620');
    fill(castle, '#c4503a');
  }, rows * MAP_CELL);
}

/** ステージの一覧。進行中に別のステージを選ぶときは、2回押して確かめる。 */
export function mountStageSheet(
  session: GameSession,
  elements: Readonly<Record<'opener' | 'sheet' | 'list' | 'close', HTMLElement>>,
  cover: BoardCover,
): Sheet {
  const self = mountSheet(elements, cover);
  const confirm = new ConfirmPress<Stage>();

  const cards = STAGES.map((stage) => {
    const { cols, rows } = stage.field;
    const status = node('small', '');
    const hint = node('span', 'stage-hint');
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'stage-card';
    card.id = `stage-${stage.id}`;
    card.append(stageMap(stage), node('span', 'stage-text', node('b', '', stage.name, node('small', '', `${cols}×${rows}マス`)), hint, status));
    card.addEventListener('click', () => {
      if (stage === session.stage && session.phase === 'build') return self.setOpen(false);
      if (confirm.press(stage, session.inProgress, performance.now())) session.enterStage(stage);
      else render();
    });
    return { stage, card, status, hint };
  });
  elements.list.append(...cards.map(({ card }) => card));

  const render = () => {
    for (const { stage, card, status, hint } of cards) {
      const record = session.recordOf(stage.id);
      const playing = stage === session.stage && session.phase === 'build';
      card.classList.toggle('asking', confirm.asking === stage);
      hint.textContent = confirm.asking === stage ? 'もう一度押すと、今の挑戦を終えて始めます' : stage.hint;
      status.textContent = [
        playing ? '✓ 選択中' : '', record === undefined ? '' : `★ クリア（城のHP ${record}）`,
      ].filter(Boolean).join('　');
    }
  };

  // 開くたびに、記録と選択中の印を今の状態に合わせる。
  elements.opener.addEventListener('click', () => {
    confirm.cancel();
    render();
  });
  session.subscribe((event) => {
    if (event.type === 'mana') return;
    confirm.cancel();
    self.setOpen(false);
  });
  elements.close.addEventListener('click', () => self.setOpen(false));
  render();
  return self;
}
