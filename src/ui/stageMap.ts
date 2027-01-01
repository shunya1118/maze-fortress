import { CASTLE_MAX_HP } from '../core/battle';
import type { GameSession } from '../core/session';
import { LONG_STAGE, type Stage } from '../core/stages';
import { starsOf } from '../core/stars';
import { TUTORIAL_STAGE } from '../core/tutorial';
import { MAP_REACH, MAP_STEP, MAP_TOP, drawMap, hillClip, mapHeight, type MapView } from '../game/mapArt';
import type { BoardCover } from './boardCover';
import { RUN_UNREADABLE_NOW, STAR_RULE, stageLabel, starMarks, resumeLabel } from './messages';
import { PhaseGuard } from './phaseGuard';
import { StageChooser, losing, type Chosen, type OtherRun } from './stageChooser';
import { mountSheet, node } from './sheet';
import { nextToPlay, type StageProgress } from './stageProgress';

export interface StageMap {
  open(): void;
  /** 起動したときに開く。resumed は、残っていた続きを開いているか。note は伝えること。 */
  openAtStart(resumed: boolean, note?: string): void;
  /** 遊び方の案内を始める。途中の状態が消えるときは確かめる。 */
  startGuide(): void;
}

/** マップから、長く続けるモードと、別に残した続きを選ぶために使うもの。 */
export interface LongMode extends OtherRun {
  /** 守り切ったWaveの数の最高。 */
  readonly best: () => number | null;
  /** 最後に読み直した続きへ切り替える。 */
  readonly resume: () => void;
}

/** 長く続けるモードを選べるようになる庭。同じ広さで、迷路の作り方を覚えてから挑めるようにする。 */
const LONG_AFTER = 'open';
/** 絵の細かさの上限。縦に長いので、画素を抑える。 */
const MAX_RATIO = 2;
const RUN_GONE = '残っていた続きは、別の画面で終わったか、置き換えられました';

/** クリアした後に開いたときに伝えること。next は次に遊ぶ庭。 */
export function clearedNote(next: Stage | undefined): string {
  return `${next ? `次は「${next.name}」。押すと始まります` : 'すべての庭をクリアしました！'}\n${STAR_RULE}`;
}

/** 途中の状態を捨てる前に確かめる文。 */
export function leaveMessage(leaving: Pick<GameSession, 'stage' | 'waveNumber'>, next: Stage, guided = false): string {
  return `「${leaving.stage.name}」の途中の状態（Wave ${leaving.waveNumber}）は消えます。${guided ? '遊び方の案内' : `「${next.name}」`}を始めますか？`;
}

/** 長く続けるモードの札の2行目。 */
export function longLabel(open: boolean, best: number | null): string {
  if (!open) return '「広い庭」をクリアすると選べます';
  return best === null ? 'まだ記録なし' : best >= LONG_STAGE.waves.length ? `全${best}Waveを防衛` : `最高 Wave ${best}まで防衛`;
}

/** 札の2行目。 */
export function progressLabel({ open, cleared, best }: StageProgress): string {
  if (!open) return '前の庭をクリア';
  if (best !== null) return `HP ${best}/${CASTLE_MAX_HP}`;
  return cleared ? 'クリア済み' : 'まだクリアなし';
}

/** 画面全体に開く、庭のマップ。建設中と決着後だけ開ける。 */
export function mountStageMap(
  session: GameSession,
  progress: () => readonly StageProgress[],
  long: LongMode,
  { opener, map, close, guide, resume, list, body, longBox, confirm, onOpen, onClose, onStay, onGuide }: {
    readonly opener: HTMLButtonElement;
    readonly map: HTMLElement;
    readonly close: HTMLElement;
    /** 遊び方の案内を始めるボタン。 */
    readonly guide: HTMLElement;
    /** 起動したときだけ出す、途中の状態に戻るボタン。 */
    readonly resume: HTMLElement;
    readonly list: HTMLElement;
    /** 庭が並ぶ、スクロールする部分。 */
    readonly body: HTMLElement;
    /** 長く続けるモードの札を置く所。 */
    readonly longBox: HTMLElement;
    readonly confirm: HTMLElement;
    /** 開いて、中身を作るとき。 */
    readonly onOpen: () => void;
    /** launched は、起動したときに開いたマップか。 */
    readonly onClose: (launched: boolean) => void;
    /** 今の庭をそのまま始めるとき。 */
    readonly onStay: () => void;
    /** 案内で遊ぶ庭を始めた後。 */
    readonly onGuide: () => void;
  },
  cover: BoardCover,
): StageMap {
  const note = map.querySelector<HTMLElement>('.sheet-note')!;
  const land = list.parentElement!;
  const picture = land.querySelector('canvas')!;
  land.style.setProperty('--map-top', `${MAP_TOP}px`);
  land.style.setProperty('--map-step', `${MAP_STEP}px`);
  land.style.setProperty('--map-reach', `${MAP_REACH}px`);
  const [question, stay, leave] = [confirm.querySelector('p')!, ...confirm.querySelectorAll('button')] as const;
  const behind = [...map.parentElement!.children].filter((other) => other !== map);
  const front = [...map.children].filter((other) => other !== confirm);
  // 開いた直後や確認を出した直後の連打が、別の庭や「始める」に当たるのを防ぐ。
  const guard = new PhaseGuard();
  /** 確かめている途中の選択。guided は、遊び方の案内を始めるか。 */
  let chosen: { readonly stage: Stage; readonly guided: boolean } | null = null;
  /** 起動したときに開いたマップか。 */
  let launched = false;
  /** そのうち、続きがなかったか。 */
  let starting = false;
  /** 画面に出している、別に残した続きの庭。 */
  let shown: Stage | null = null;
  const chooser = new StageChooser(session, long);

  const begin = ({ stage, guided }: NonNullable<typeof chosen>) => {
    session.selectStage(stage);
    if (guided) onGuide();
  };

  const ask = (next: typeof chosen) => {
    const asked = chosen !== null;
    if (!next) chooser.cancel();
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

  const say = (text: string, rejected: boolean) => {
    note.textContent = text;
    note.classList.toggle('rejected', rejected);
  };

  const choose = (stage: Stage, guided = false, confirmed = false) => {
    // 開いている間に決着や別のタブで変わることがあるので、始めるときにもう一度確かめる。
    const open = () => (stage === LONG_STAGE ? longOpen() : progress().some((row) => row.stage === stage && row.open));
    return chooser.choose(stage, { starting, guided, shown, confirmed, open }, (choice) => act(choice, stage, guided));
  };

  const act = (choice: Chosen, stage: Stage, guided: boolean) => {
    switch (choice) {
      case 'cancelled':
        return;
      case 'resume':
        long.resume();
        return;
      case 'stay':
        self.setOpen(false);
        onStay();
        return;
      case 'ask':
        render();
        ask({ stage, guided });
        return;
      case 'start':
        begin({ stage, guided });
        return;
      case 'gone':
      case 'failed':
        ask(null);
        say(choice === 'gone' ? RUN_GONE : RUN_UNREADABLE_NOW, true);
        render();
    }
  };

  /** 札を作ったときの庭の開き方。大きさが変わって描き直すときも、札と食い違わせない。 */
  let shownLand: Pick<MapView, 'hills' | 'longOpen'> | null = null;
  let drawn = '';
  /** 絵は大きいので、大きさか、庭の開き方が変わったときだけ描き直す。 */
  const paint = () => {
    const { clientWidth: width, clientHeight: height } = land;
    if (width === 0 || !shownLand) return;
    const view = { width, height, ratio: Math.min(window.devicePixelRatio || 1, MAX_RATIO), ...shownLand };
    const key = JSON.stringify(view);
    if (key === drawn) return;
    drawn = key;
    drawMap(picture, view);
  };
  new ResizeObserver(paint).observe(land);

  /** 1つの庭。丘のどこを押しても選べる。 */
  const spot = (label: string, open: boolean, stage: Stage, next: boolean, clip: string, ...text: Node[]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `map-spot${next ? ' next' : ''}`;
    button.disabled = !open;
    button.style.clipPath = clip;
    button.setAttribute('aria-label', label);
    button.append(node('span', 'map-tag', ...text));
    button.addEventListener('click', () => void choose(stage));
    return button;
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
    longBox.replaceChildren(spot(`${name}。${label}${badge ? `。${badge}` : ''}`, open, LONG_STAGE, false, hillClip(-1, 1),
      node('b', '', name), node('small', '', label), ...(badge ? [node('small', 'map-badge', badge)] : [])));
  };

  const render = () => {
    shown = long.kept()?.stage ?? null;
    renderLong();
    const rows = progress();
    const next = nextToPlay(rows, session);
    shownLand = { hills: rows.map((row) => ({ id: row.stage.id, open: row.open, next: row === next })), longOpen: longOpen() };
    land.style.minHeight = `max(100%, ${mapHeight(rows.length)}px)`;
    paint();
    list.replaceChildren(...rows.map((row, i) => {
      const { stage, open, best } = row;
      const stars = open && best !== null ? starsOf(best) : null;
      const badge = (open ? markOf(stage) : '') || (row === next ? '次の庭' : '');
      const label = `ステージ${i + 1} ${stage.name}。${stars ? `星${stars}、` : ''}${open ? progressLabel(row) : '前の庭をクリアすると選べます'}${stage.field.perk ? `。特徴：${stage.field.perk.label}` : ''}${badge ? `。${badge}` : ''}`;
      return node('li', '', spot(label, open, stage, row === next, hillClip(i, rows.length),
        node('b', '', `${i + 1} ${stage.name}`),
        node('small', 'map-record', ...(stars ? [node('span', 'stars', starMarks(stars))] : []), progressLabel(row)),
        ...(stage.field.perk ? [node('small', 'map-perk', stage.field.perk.label)] : []),
        ...(badge ? [node('small', 'map-badge', badge)] : [])));
    }));
  };

  /** 次の庭が真ん中に来るまでスクロールする。長く続けるモードの途中なら、いちばん上のまま。 */
  const showNext = () => {
    const row = list.querySelector('.next');
    if (!row || (session.isLong && session.phase !== 'result')) return;
    const [area, target] = [body.getBoundingClientRect(), row.getBoundingClientRect()];
    body.scrollTop += target.top - area.top - (area.height - target.height) / 2;
  };

  const self = mountSheet({ opener, sheet: map, list: body, close }, cover, (open) => {
    for (const part of behind) part.toggleAttribute('inert', open);
    chooser.cancel();
    if (!open) {
      const atStart = launched;
      chosen = null;
      launched = starting = false;
      resume.hidden = true;
      onClose(atStart);
      return;
    }
    say(session.cleared && !session.isLong ? clearedNote(nextToPlay(progress(), session)?.stage) : '', false);
    render();
    onOpen();
    showNext();
    ask(null);
  });

  map.addEventListener('click', (event) => {
    const now = performance.now();
    // 決着の画面から続く連打は、止まるまで受け付けない。設定の中は、音量などを続けて選べるようにする。
    const strict = session.phase === 'result' && !(event.target as Element).closest('#settings');
    if (!(strict ? guard.acceptsAfterPause(now) : guard.accepts(now))) event.stopPropagation();
    // 続きを読んでいる間に設定を開くなど、ほかの操作をしたら、後から勝手に切り替えない。
    else if ((event.target as Element).closest('button')) chooser.cancel();
  }, { capture: true });
  for (const back of [close, resume]) back.addEventListener('click', () => self.setOpen(false));
  stay!.addEventListener('click', () => ask(null));
  leave!.addEventListener('click', () => { if (chosen) void choose(chosen.stage, chosen.guided, true); });
  const startGuide = () => void choose(TUTORIAL_STAGE, true);
  guide.addEventListener('click', startGuide);
  confirm.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    ask(null);
  });

  // 防衛中に開くと盤面が見えなくなり、報酬選びでは閉じた直後の連打が報酬に当たるので、ボタンで開けるのは建設中と決着後だけ。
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
    openAtStart: (resumed, message) => {
      // 何も置いていなくても、残した始まりがあれば続きとして出す。
      resume.hidden = !resumed;
      resume.querySelector('small')!.textContent = resumeLabel(session);
      self.setOpen(true);
      launched = true;
      starting = !resumed;
      // 起動してすぐに開いたとき、「閉じる」が選ばれているように見せない。
      map.focus({ preventScroll: true });
      if (!message) return;
      say(message, true);
    },
    startGuide,
  };
}
