import type { Achievements, Title } from '../core/titles';
import { PhaseGuard } from './phaseGuard';
import type { SavedTitles, TitleBook } from './savedTitles';
import { node } from './sheet';

const number = (value: number) => value.toLocaleString('ja-JP');

/** マップの帯に出す、もらった数と名前。名前は、倒した敵の称号のいちばん上を優先する。 */
export function titleSummary({ groups, earned }: TitleBook): { readonly count: string; readonly name: string } {
  const titles = groups.flatMap((group) => group.titles);
  const mine = titles.filter(({ id }) => earned.has(id));
  const top = mine.filter(({ goal }) => goal?.of === 'kills').at(-1) ?? mine.at(-1);
  return { count: `${mine.length}/${titles.length}`, name: top?.name ?? 'まだありません' };
}

/** まだもらっていない、数を重ねる称号の進み具合。 */
export function titleProgress({ goal }: Title, achievements: Achievements): string {
  return goal ? `${number(Math.min(achievements[goal.of], goal.count))}/${number(goal.count)}${goal.unit}` : '';
}

/** 決着の画面に出す、もらった称号。 */
export const titleNews = (titles: readonly Title[]): string =>
  (titles.length ? `称号${titles.map(({ name }) => `「${name}」`).join('')}を獲得！` : '');

/** 庭のマップの上に重ねる、称号の一覧。返す関数は、マップの帯を今の数に合わせる。 */
export function mountTitles(titles: SavedTitles): () => void {
  const find = (id: string) => document.getElementById(id)!;
  const [map, sheet, opener, close, list] = [find('map'), find('titles'), find('map-titles'), find('titles-close'), find('titles-list')];
  const behind = [...map.children].filter((other) => other !== sheet);
  // 開閉の直後の連打が、同じ場所に現れた別のボタンに当たるのを防ぐ。
  const guard = new PhaseGuard();

  const renderSummary = () => {
    const book = titles.book();
    const { count, name } = titleSummary(book);
    opener.replaceChildren(
      node('span', '', `称号 ${count}`), node('b', '', name), ...(book.fresh.size ? [node('small', 'map-badge', '新しい称号')] : []));
  };

  const row = (title: Title, { achievements, earned, fresh }: TitleBook) => {
    const mine = earned.has(title.id);
    const progress = mine ? '' : titleProgress(title, achievements);
    return node('li', mine ? 'earned' : '',
      node('span', 'medal', mine ? '★' : '☆'),
      node('div', '',
        node('b', '', title.name), ...(fresh.has(title.id) ? [node('small', 'map-badge', '新')] : []),
        node('small', 'visually-hidden', mine ? '獲得済み' : 'まだ'), node('p', '', title.condition)),
      node('span', 'title-count', progress));
  };

  const setOpen = (open: boolean) => {
    sheet.hidden = !open;
    for (const part of behind) part.toggleAttribute('inert', open);
    opener.setAttribute('aria-expanded', String(open));
    guard.phaseChanged(performance.now());
    if (!open) {
      renderSummary();
      opener.focus({ preventScroll: true });
      return;
    }
    const book = titles.book();
    list.replaceChildren(
      node('p', 'title-total', `倒した敵 ${number(book.achievements.kills)}体　ボス ${number(book.achievements.bosses)}体`),
      ...book.groups.map((group) => node('section', 'setting', node('h3', '', group.name),
        node('ul', '', ...group.titles.map((title) => row(title, book))))));
    list.scrollTop = 0;
    titles.markSeen();
    close.focus({ preventScroll: true });
  };

  map.addEventListener('click', (event) => {
    if (!guard.accepts(performance.now())) event.stopPropagation();
  }, { capture: true });
  opener.addEventListener('click', () => setOpen(true));
  close.addEventListener('click', () => setOpen(false));
  // 一覧だけを閉じ、マップは開いたままにする。
  map.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || sheet.hidden) return;
    event.stopImmediatePropagation();
    setOpen(false);
  }, { capture: true });
  return renderSummary;
}
