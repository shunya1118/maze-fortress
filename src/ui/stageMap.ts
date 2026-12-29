import { CASTLE_MAX_HP } from '../core/battle';
import type { GameSession } from '../core/session';
import { LONG_STAGE, type Stage } from '../core/stages';
import { starsOf } from '../core/stars';
import { TUTORIAL_STAGE } from '../core/tutorial';
import type { BoardCover } from './boardCover';
import { stageIcon } from './icons';
import { RUN_UNREADABLE_NOW, STAR_RULE, stageLabel, starMarks } from './messages';
import { PhaseGuard } from './phaseGuard';
import { slotOf, type KeptRun } from './runSlots';
import { mountSheet, node } from './sheet';
import type { StageProgress } from './stageProgress';

export interface StageMap {
  open(): void;
  /** 起動して、続きがないときに開く。note は伝えること。 */
  openAtStart(note?: string): void;
  /** 遊び方の案内を始める。途中の状態が消えるときは確かめる。 */
  startGuide(): void;
}

/** マップから、長く続けるモードと、別に残した続きを選ぶために使うもの。 */
export interface LongMode {
  /** 守り切ったWaveの数の最高。 */
  readonly best: () => number | null;
  /** 今遊んでいない方に残っている続き。 */
  readonly kept: () => KeptRun | null;
  /** 残しておいた続きへ切り替える。wanted は、読み終えたときにまだ切り替えてよいかを返す。 */
  readonly resume: (stage: Stage, wanted: () => boolean) => Promise<ResumeResult>;
}

/** done：切り替えたか、もう求められていない。gone：続きがなくなっていた。failed：読めない。 */
export type ResumeResult = 'done' | 'gone' | 'failed';

/** 長く続けるモードを選べるようになる庭。同じ広さで、迷路の作り方を覚えてから挑めるようにする。 */
const LONG_AFTER = 'open';
const RUN_GONE = '残っていた続きは、別の画面で終わったか、置き換えられました';

const NOTE = `クリアしたときの最高を出します\n${STAR_RULE}`;

/** 途中の状態を捨てる前に確かめる文。 */
export function leaveMessage(leaving: Pick<GameSession, 'stage' | 'waveNumber'>, next: Stage, guided = false): string {
  return `「${leaving.stage.name}」の途中の状態（Wave ${leaving.waveNumber}）は消えます。${guided ? '遊び方の案内' : `「${next.name}」`}を始めますか？`;
}

/** stage を最初から始めると消える、途中の状態。順に進む庭と、長く続けるモードは、互いに消さない。 */
export function losing(session: GameSession, stage: Stage, kept: KeptRun | null): Pick<GameSession, 'stage' | 'waveNumber'> | null {
  if (slotOf(stage) === slotOf(session.stage)) return session.inProgress ? session : null;
  return kept?.inProgress ? kept : null;
}

/**
 * 庭を選んだときの動き。stay：今の庭の続きに戻る、resume：別に残した続きに切り替える、ask：途中の状態が消えることを確かめる、start：すぐに始める。
 * starting は、起動して自動で開いたマップか。そこで何もしていない今の庭を選んだときも、始まりを端末に残すために始め直す。
 */
export function choiceOf(session: GameSession, stage: Stage, starting: boolean, kept: KeptRun | null = null): 'stay' | 'resume' | 'ask' | 'start' {
  if (stage === session.stage) {
    if (session.phase === 'build' && !(starting && !session.inProgress)) return 'stay';
  } else if (kept?.stage === stage) return 'resume';
  return losing(session, stage, kept) ? 'ask' : 'start';
}

/** 長く続けるモードのカードの2行目。 */
export function longLabel(open: boolean, best: number | null): string {
  if (!open) return '「広い庭」をクリアすると選べます';
  return best === null ? 'まだ記録なし' : best >= LONG_STAGE.waves.length ? `全${best}Waveを防衛` : `最高 Wave ${best}まで防衛`;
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
  long: LongMode,
  { opener, map, close, guide, list, body, longBox, confirm, onClose, onStay, onGuide }: {
    readonly opener: HTMLButtonElement;
    readonly map: HTMLElement;
    readonly close: HTMLElement;
    /** 遊び方の案内を始めるボタン。 */
    readonly guide: HTMLElement;
    readonly list: HTMLElement;
    /** 庭が並ぶ、スクロールする部分。 */
    readonly body: HTMLElement;
    /** 長く続けるモードのカードを置く所。 */
    readonly longBox: HTMLElement;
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
  /** 残しておいた続きを読んでいる間は、次の選択を受け付けない。閉じるか、開き直すと変わる。 */
  let reading: object | null = null;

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
    question.textContent = leaveMessage(losing(session, next.stage, long.kept()) ?? session, next.stage, next.guided);
    stay!.focus({ preventScroll: true });
  };

  const choose = (stage: Stage) => {
    // 開いている間に決着や別のタブで変わることがあるので、押したときにもう一度確かめる。
    if (reading || !(stage === LONG_STAGE ? longOpen() : progress().some((row) => row.stage === stage && row.open))) return;
    switch (choiceOf(session, stage, starting, long.kept())) {
      case 'resume':
        void resume(stage);
        return;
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

  const say = (text: string, rejected: boolean) => {
    note.textContent = text;
    note.classList.toggle('rejected', rejected);
  };

  const resume = async (stage: Stage) => {
    const mine = {};
    reading = mine;
    const result = await long.resume(stage, () => reading === mine);
    if (reading !== mine) return;
    reading = null;
    // 切り替えたときは、場面が変わってマップも閉じている。
    if (result === 'done') return;
    say(result === 'gone' ? RUN_GONE : RUN_UNREADABLE_NOW, true);
    render();
  };

  const longOpen = () => (
    session.isLong || long.best() !== null || long.kept()?.stage === LONG_STAGE
    || progress().some(({ stage, cleared }) => stage.id === LONG_AFTER && cleared));

  /** 今の庭か、別に残した続きのある庭に付ける印。 */
  const markOf = (stage: Stage): string => {
    if (stage === session.stage) return session.inProgress ? `Wave ${session.waveNumber}の途中` : '今の庭';
    const kept = long.kept();
    return kept?.stage === stage && kept.inProgress ? `Wave ${kept.waveNumber}の途中` : '';
  };

  const renderLong = () => {
    const open = longOpen();
    const label = longLabel(open, long.best());
    const badge = open ? markOf(LONG_STAGE) : '';
    const name = `${LONG_STAGE.name}（全${LONG_STAGE.waves.length}Wave）`;
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'map-card';
    card.disabled = !open;
    card.setAttribute('aria-label', `${name}。${label}${badge ? `。${badge}` : ''}`);
    card.append(stageIcon(LONG_STAGE, open), node('span', 'map-text',
      node('b', '', name), node('small', '', label), ...(badge ? [node('small', 'map-badge', badge)] : [])));
    card.addEventListener('click', () => choose(LONG_STAGE));
    longBox.replaceChildren(card);
  };

  const render = () => {
    renderLong();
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
      const badge = (open ? markOf(stage) : '') || (row === next ? '次の庭' : '');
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
    reading = null;
    if (!open) {
      chosen = null;
      starting = false;
      onClose();
      return;
    }
    say(NOTE, false);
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
    if (reading) return;
    if (losing(session, TUTORIAL_STAGE, long.kept())) ask(choice);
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
      `${stageLabel(session)}、Wave ${session.waveNumber}/${session.stage.waves.length}。庭のマップを見る`);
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
      say(message, true);
    },
    startGuide,
  };
}
