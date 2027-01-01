import type { GameSession } from '../core/session';
import type { BoardCover } from './boardCover';
import { describeEnemies, describePace, type EnemyInfo } from './enemyGuide';
import { enemyIcon } from './icons';
import { mountSheet, node } from './sheet';

/** 分かれる子と呼ばれる子は、親のすぐ下に、1体から出る数を添えて並べる。 */
const cards = (info: EnemyInfo): readonly HTMLElement[] =>
  [card(info, `${info.count}体`), ...(info.brood ? [card(info.brood, `${info.name}1体から${info.brood.count}体`)] : [])];

function card(info: EnemyInfo, count: string): HTMLElement {
  const fact = (label: string, value: string) => node('span', 'fact', node('small', '', label), value);
  return node('li', info.boss ? 'enemy-card boss' : 'enemy-card',
    node('span', 'photo', enemyIcon(info.kind, info.boss ? 84 : 72)),
    node('div', 'enemy-text',
      node('h3', '', ...(info.boss ? [node('b', '', 'ボス'), ' '] : []), info.name, node('small', '', count)),
      node('p', 'facts', fact('HP', String(info.hp)), fact('温室へのダメージ', String(info.damage))),
      node('p', 'facts', fact('速さ', describePace(info))),
      node('p', '', info.feature),
      node('p', 'tip', node('small', '', '対策'), info.tip)));
}

/** 建設中に、次の敵の種類と数をボタンに出し、押すと特徴を盤面の上に開く。 */
export function mountEnemySheet(
  session: GameSession,
  { opener, sheet, list, close, title }: Readonly<Record<'opener' | 'sheet' | 'list' | 'close' | 'title', HTMLElement>>,
  cover: BoardCover,
): void {
  const self = mountSheet({ opener, sheet, list, close }, cover);

  const render = () => {
    const enemies = describeEnemies(session.wave);
    title.textContent = `Wave ${session.waveNumber}の敵`;
    opener.setAttribute('aria-label',
      `次の敵：${enemies.map(({ name, count }) => `${name}${count}体`).join('、')}。特徴を見る`);
    opener.querySelector('span')!.replaceChildren(
      ...enemies.map(({ kind, count }) => node('span', 'enemy-count', enemyIcon(kind, 16), String(count))));
    list.replaceChildren(...enemies.flatMap(cards));
  };

  // 敵の説明以外に操作はないので、どこを押しても閉じる。
  sheet.addEventListener('click', () => self.setOpen(false));
  session.subscribe((event) => {
    // 建設の操作や出撃をしたら、盤面の変化が見えるように閉じる。
    self.setOpen(false);
    if (event.type === 'scene') render();
  });
  render();
}
