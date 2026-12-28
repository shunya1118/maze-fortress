import type { GameSession } from '../core/session';
import { describeEnemies, describePace, type EnemyInfo } from './enemyGuide';
import { enemyIcon } from './icons';
import { PHASE_GUARD_MS } from './phaseGuard';

function node(tag: string, className: string, ...children: (Node | string)[]): HTMLElement {
  const made = document.createElement(tag);
  made.className = className;
  made.append(...children);
  return made;
}

function card(info: EnemyInfo): HTMLElement {
  const fact = (label: string, value: string) => node('span', 'fact', node('small', '', label), value);
  return node('li', 'enemy-card',
    enemyIcon(info.kind, 48),
    node('div', 'enemy-text',
      node('h3', '', `${info.boss ? 'ボス ' : ''}${info.name}`, node('small', '', `${info.count}体`)),
      node('p', 'facts', fact('HP', String(info.hp)), fact('城へのダメージ', String(info.damage))),
      node('p', 'facts', fact('速さ', describePace(info))),
      node('p', '', info.feature),
      node('p', 'tip', node('small', '', '対策'), info.tip)));
}

/** 建設中に、次の敵の種類と数をボタンに出し、押すと特徴を盤面の上に開く。 */
export function mountEnemySheet(
  session: GameSession,
  { opener, sheet, list, close, title, board }: Readonly<Record<'opener' | 'sheet' | 'list' | 'close' | 'title' | 'board', HTMLElement>>,
): void {
  let guard = 0;
  const setOpen = (open: boolean) => {
    if (sheet.hidden === !open) return;
    sheet.hidden = !open;
    opener.setAttribute('aria-expanded', String(open));
    window.clearTimeout(guard);
    board.classList.remove('guarded');
    if (open) {
      sheet.scrollTop = 0;
      close.focus({ preventScroll: true });
      return;
    }
    if (sheet.contains(document.activeElement) || document.activeElement === document.body) opener.focus({ preventScroll: true });
    // 閉じるための連打の2回目が、下にある盤面への建設にならないようにする。
    board.classList.add('guarded');
    guard = window.setTimeout(() => board.classList.remove('guarded'), PHASE_GUARD_MS);
  };

  const render = () => {
    const enemies = describeEnemies(session.wave);
    title.textContent = `Wave ${session.waveNumber}の敵`;
    opener.setAttribute('aria-label',
      `次の敵：${enemies.map(({ name, count }) => `${name}${count}体`).join('、')}。特徴を見る`);
    opener.querySelector('span')!.replaceChildren(
      ...enemies.map(({ kind, count }) => node('span', 'enemy-count', enemyIcon(kind, 16), String(count))));
    list.replaceChildren(...enemies.map(card));
  };

  opener.addEventListener('click', () => setOpen(sheet.hidden !== false));
  // 敵の説明以外に操作はないので、どこを押しても閉じる。
  sheet.addEventListener('click', () => setOpen(false));
  sheet.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setOpen(false);
  });
  session.subscribe((event) => {
    // 建設の操作や出撃をしたら、盤面の変化が見えるように閉じる。
    setOpen(false);
    if (event.type === 'scene') render();
  });
  render();
}
