import type { EnemyKind } from '../core/battle';
import { drawEnemy } from '../game/enemyArt';
import { STAGE_THEME } from '../game/stageTheme';
import { drawStory } from '../game/storyArt';
import type { BoardCover } from './boardCover';
import { PhaseGuard } from './phaseGuard';
import { node } from './sheet';
import { STORIES, speakerName, storyButton, storyTitle, type StoryId } from './stories';

/** 絵の細かさの上限。画面いっぱいに描くので、画素を抑える。 */
const MAX_RATIO = 2;
/** 1匹の絵の大きさの上限。 */
const CAST_SIZE = 124;

export interface StorySheet {
  /** 場面を出す。done は、最後まで見たか飛ばして、閉じた後に呼ぶ。 */
  play(id: StoryId, done: () => void): void;
}

/** 画面全体に重ねる、お話の場面。どこを押しても次へ進む。onStep は、次のせりふを出したとき。 */
export function mountStory(cover: BoardCover, onStep: () => void): StorySheet {
  const find = (id: string) => document.getElementById(id)!;
  const [sheet, title, skip, next, lines, cast] = ['story', 'story-title', 'story-skip', 'story-next', 'story-lines', 'story-cast'].map(find) as [
    HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement];
  const picture = sheet.querySelector('canvas')!;
  // 庭を選んだ連打で先へ進めず、閉じる連打を下の画面へ通さない。
  const guard = new PhaseGuard();
  let playing: { readonly id: StoryId; readonly done: () => void; readonly focused: Element | null; readonly covered: readonly Element[] } | null = null;
  let step = 0;

  const paint = () => {
    const { clientWidth: width, clientHeight: height } = sheet;
    if (!playing || width === 0) return;
    const ratio = Math.min(window.devicePixelRatio || 1, MAX_RATIO);
    const near = playing.id === 'ending';
    drawStory(picture, { width, height, ratio, near, theme: STAGE_THEME[playing.id === 'ending' ? 'small' : playing.id] });
  };
  new ResizeObserver(paint).observe(sheet);

  const actor = (kind: EnemyKind) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = Math.round(CAST_SIZE * Math.min(window.devicePixelRatio || 1, MAX_RATIO));
    canvas.dataset.who = kind;
    const ctx = canvas.getContext('2d');
    if (ctx) drawEnemy(ctx, canvas.width, kind, 'normal');
    return canvas;
  };

  const showLine = (id: StoryId) => {
    const story = STORIES[id];
    const line = story.lines[step++]!;
    const place = line.who ? story.cast.indexOf(line.who) / Math.max(1, story.cast.length - 1) : 0.5;
    const bubble = node('p', `story-line${line.who ? '' : ' told'}`, ...(line.who ? [node('b', '', speakerName(line))] : []), line.text);
    // 話している動物の側に寄せる。
    bubble.style.alignSelf = !line.who ? 'stretch' : place < 0.34 ? 'flex-start' : place > 0.66 ? 'flex-end' : 'center';
    // 結びは、温室を隠さないように1つずつ出す。
    if (id === 'ending') lines.replaceChildren(bubble);
    else lines.append(bubble);
    for (const canvas of cast.children) canvas.classList.toggle('speaking', (canvas as HTMLElement).dataset.who === line.who);
    next.textContent = storyButton(id, step);
  };

  const close = () => {
    if (!playing) return;
    const { done, focused, covered } = playing;
    playing = null;
    sheet.hidden = true;
    for (const part of covered) part.removeAttribute('inert');
    guard.phaseChanged(performance.now());
    cover.uncover();
    if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
    done();
  };

  const advance = () => {
    if (!playing) return;
    if (step >= STORIES[playing.id].lines.length) {
      close();
      return;
    }
    showLine(playing.id);
    // 背景を押すとフォーカスが外れるので、戻す。
    next.focus({ preventScroll: true });
    onStep();
  };

  window.addEventListener('click', (event) => {
    if (guard.accepts(performance.now())) return;
    event.stopPropagation();
    event.preventDefault();
  }, { capture: true });
  sheet.addEventListener('click', (event) => (event.target === skip ? close() : advance()));
  sheet.addEventListener('keydown', (event) => {
    // 押し続けたキーで、読まないうちに進めない。
    if (event.repeat && event.key !== 'Tab') event.preventDefault();
  });
  // フォーカスがどこにあっても閉じられるようにする。下のマップや設定は、一緒に閉じない。
  // 閉じた後も、押し続けている間は下へ通さない。
  let held = false;
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!event.repeat) held = playing !== null;
    if (!held && !playing) return;
    event.stopPropagation();
    if (!event.repeat) close();
  }, { capture: true });

  return {
    play: (id, done) => {
      if (playing) return;
      const covered = [...sheet.parentElement!.children].filter((other) => other !== sheet && !other.hasAttribute('inert'));
      playing = { id, done, focused: document.activeElement, covered };
      for (const part of covered) part.setAttribute('inert', '');
      step = 0;
      title.textContent = storyTitle(id);
      lines.replaceChildren();
      cast.replaceChildren(...STORIES[id].cast.map(actor));
      // 庭のマップの上に出すときは、マップが下の画面と一緒に止めているので、戻す。
      sheet.removeAttribute('inert');
      sheet.hidden = false;
      cover.cover();
      guard.phaseChanged(performance.now());
      paint();
      showLine(id);
      next.focus({ preventScroll: true });
    },
  };
}
