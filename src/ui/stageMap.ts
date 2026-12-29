import { CASTLE_MAX_HP } from '../core/battle';
import type { GameSession } from '../core/session';
import type { Stage } from '../core/stages';
import { starsOf } from '../core/stars';
import { TUTORIAL_STAGE } from '../core/tutorial';
import type { BoardCover } from './boardCover';
import { stageIcon } from './icons';
import { STAR_RULE, stageNumber, starMarks } from './messages';
import { PhaseGuard } from './phaseGuard';
import { mountSheet, node } from './sheet';
import type { StageProgress } from './stageProgress';

export interface StageMap {
  open(): void;
  /** 起動して、続きがないときに開く。note は伝えること。 */
  openAtStart(note?: string): void;
  /** 遊び方の案内を始める。途中の状態が消えるときは確かめる。 */
  startGuide(): void;
}

const NOTE = `クリアしたときの最高を出します\n${STAR_RULE}`;

/** 途中の状態を捨てる前に確かめる文。 */
export function leaveMessage(session: GameSession, next: Stage, guided = false): string {
  return `「${session.stage.name}」の途中の状態（Wave ${session.waveNumber}）は消えます。${guided ? '遊び方の案内' : `「${next.name}」`}を始めますか？`;
}

/**
 * 庭を選んだときの動き。stay：今の庭の続きに戻る、ask：途中の状態が消えることを確かめる、start：すぐに始める。
 * starting は、起動して自動で開いたマップか。そこで今の庭を選んだときも、始まりを端末に残すために始め直す。
 */
export function choiceOf(session: GameSession, stage: Stage, starting: boolean): 'stay' | 'ask' | 'start' {
  if (stage === session.stage && session.phase === 'build' && !starting) return 'stay';
  return session.inProgress ? 'ask' : 'start';
}

/** カードの2行目。 */
export function progressLabel({ open, cleared, best }: StageProgress): string {
  if (!open) return '前の庭をクリア';
  if (best !== null) return `HP ${best}/${CASTLE_MAX_HP}`;
  return cleared ? 'クリア済み' : 'まだクリアなし';
}

/** 庭を道でつないだ曲線。横は0〜100、縦は1つの庭につき10。 */
export function mapPath(count: number): string {
  const point = (i: number) => [i % 2 ? 68 : 32, i * 10 + 5] as const;
  return Array.from({ length: count }, (_, i) => {
    const [x, y] = point(i);
    return i === 0 ? `M${x} ${y}` : `C${point(i - 1)[0]} ${y - 4} ${x} ${y - 6} ${x} ${y}`;
  }).join('');
}

/** 画面全体に開く、庭のマップ。建設中と決着後だけ開ける。 */
export function mountStageMap(
  session: GameSession,
  progress: () => readonly StageProgress[],
  { opener, map, close, guide, list, body, confirm, onClose, onStay, onGuide }: {
    readonly opener: HTMLButtonElement;
    readonly map: HTMLElement;
    readonly close: HTMLElement;
    /** 遊び方の案内を始めるボタン。 */
    readonly guide: HTMLElement;
    readonly list: HTMLElement;
    /** 庭が並ぶ、スクロールする部分。 */
    readonly body: HTMLElement;
    readonly confirm: HTMLElement;
    readonly onClose: () => void;
    /** 今の庭をそのまま始めるとき。 */
    readonly onStay: () => void;
    /** 案内で遊ぶ庭を始めた後。 */
    readonly onGuide: () => void;
  },
  cover: BoardCover,
): StageMap {
  const note = map.querySelector<HTMLElement>('.sheet-note')!;
  const [question, stay, leave] = [confirm.querySelector('p')!, ...confirm.querySelectorAll('button')] as const;
  const behind = [...map.parentElement!.children].filter((other) => other !== map);
  const front = [...map.children].filter((other) => other !== confirm);
  // 開いた直後や確認を出した直後の連打が、別の庭や「始める」に当たるのを防ぐ。
  const guard = new PhaseGuard();
  /** 確かめている途中の選択。guided は、遊び方の案内を始めるか。 */
  let chosen: { readonly stage: Stage; readonly guided: boolean } | null = null;
  let starting = false;

  const begin = ({ stage, guided }: NonNullable<typeof chosen>) => {
    session.selectStage(stage);
    if (guided) onGuide();
  };

  const ask = (next: typeof chosen) => {
    const asked = chosen !== null;
    chosen = next;
    confirm.hidden = next === null;
    for (const part of front) part.toggleAttribute('inert', next !== null);
    guard.phaseChanged(performance.now());
    if (!next) {
      if (asked) close.focus({ preventScroll: true });
      return;
    }
    question.textContent = leaveMessage(session, next.stage, next.guided);
    stay!.focus({ preventScroll: true });
  };

  const choose = (stage: Stage) => {
    // 開いている間に決着や別のタブで変わることがあるので、押したときにもう一度確かめる。
    if (!progress().some((row) => row.stage === stage && row.open)) return;
    switch (choiceOf(session, stage, starting)) {
      case 'stay':
        self.setOpen(false);
        onStay();
        return;
      case 'ask':
        ask({ stage, guided: false });
        return;
      case 'start':
        begin({ stage, guided: false });
    }
  };

  const render = () => {
    const rows = progress();
    const next = rows.find(({ open, cleared }) => open && !cleared);
    const last = rows.filter(({ open }) => open).length;
    const height = rows.length * 10;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', `0 0 100 ${height}`);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    for (const [className, count] of [['map-road', rows.length], ['map-road opened', last]] as const) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('class', className);
      path.setAttribute('d', mapPath(count));
      svg.append(path);
    }
    body.querySelector('svg')?.remove();
    body.prepend(svg);
    list.replaceChildren(...rows.map((row, i) => {
      const { stage, open, best } = row;
      const stars = open && best !== null ? starsOf(best) : null;
      const here = stage === session.stage && open;
      const badge = here && session.inProgress ? `Wave ${session.waveNumber}の途中` : here ? '今の庭' : row === next ? '次の庭' : '';
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `map-card${row === next ? ' next' : ''}`;
      card.disabled = !open;
      card.setAttribute('aria-label',
        `ステージ${i + 1} ${stage.name}。${stars ? `星${stars}、` : ''}${open ? progressLabel(row) : '前の庭をクリアすると選べます'}${badge ? `。${badge}` : ''}`);
      card.append(stageIcon(stage, open), node('span', 'map-text',
        node('b', '', `${i + 1} ${stage.name}`),
        node('small', 'map-record', ...(stars ? [node('span', 'stars', starMarks(stars))] : []), progressLabel(row)),
        ...(badge ? [node('small', 'map-badge', badge)] : [])));
      card.addEventListener('click', () => choose(stage));
      return node('li', '', card);
    }));
  };

  const self = mountSheet({ opener, sheet: map, list: body, close }, cover, (open) => {
    for (const part of behind) part.toggleAttribute('inert', open);
    if (!open) {
      chosen = null;
      starting = false;
      onClose();
      return;
    }
    note.textContent = NOTE;
    note.classList.remove('rejected');
    render();
    ask(null);
  });

  map.addEventListener('click', (event) => {
    if (!guard.accepts(performance.now())) event.stopPropagation();
  }, { capture: true });
  close.addEventListener('click', () => self.setOpen(false));
  stay!.addEventListener('click', () => ask(null));
  leave!.addEventListener('click', () => { if (chosen) begin(chosen); });
  const startGuide = () => {
    const choice = { stage: TUTORIAL_STAGE, guided: true };
    if (session.inProgress) ask(choice);
    else begin(choice);
  };
  guide.addEventListener('click', startGuide);
  confirm.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    ask(null);
  });

  // 防衛中に開くと盤面が見えなくなり、報酬選びでは閉じた直後の連打が報酬に当たるので、開けるのは建設中と決着後だけ。
  const update = () => {
    opener.disabled = session.phase === 'battle' || session.phase === 'reward';
    opener.setAttribute('aria-label',
      `ステージ${stageNumber(session)}、Wave ${session.waveNumber}/${session.stage.waves.length}。庭のマップを見る`);
  };
  session.subscribe(() => {
    self.setOpen(false);
    update();
  });
  update();

  return {
    open: () => self.setOpen(true),
    openAtStart: (message) => {
      self.setOpen(true);
      starting = true;
      // 起動してすぐに開いたとき、「閉じる」が選ばれているように見せない。
      map.focus({ preventScroll: true });
      if (!message) return;
      note.textContent = message;
      note.classList.add('rejected');
    },
    startGuide,
  };
}
