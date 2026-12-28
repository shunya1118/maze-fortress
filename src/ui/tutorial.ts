import type { Cell } from '../core/grid';
import type { GameSession } from '../core/session';
import { canGuide, nextGuide, type Guide, type GuideButton } from '../core/tutorial';
import type { BoardCover } from './boardCover';
import type { SavedTutorial, TutorialRecord } from './savedTutorial';

/** 盤面に示すマス。trace なら、並んだ順になぞる。 */
export interface BoardGuide {
  readonly cells: readonly Cell[];
  readonly trace: boolean;
}

const NO_MARK: BoardGuide = { cells: [], trace: false };

/** 起動したときに案内を始めるか。played は、これまでに遊んだ跡があるか。記録を読めない端末では、開くたびに始めないように出さない。 */
export function startsTutorial(record: TutorialRecord, played: boolean, session: GameSession): boolean {
  return canGuide(session) && (record === 'active' || (record === 'new' && !played));
}

/** 遊び方の案内。操作は制限せず、次にすることを示すだけにする。 */
export class Tutorial {
  readonly #session: GameSession;
  readonly #saved: Pick<SavedTutorial, 'save'> | null;
  readonly #listeners = new Set<() => void>();
  /** end：案内を終えて、最後の一言を出している。 */
  #state: 'off' | 'on' | 'end' = 'off';
  #guide: Guide | null = null;

  /** saved が null なら、終えたことを端末に残さない。 */
  constructor(session: GameSession, saved: Pick<SavedTutorial, 'save'> | null) {
    this.#session = session;
    this.#saved = saved;
    session.subscribe((event) => {
      if (this.#state === 'off') return;
      const scene = event.type === 'scene' ? event.change : null;
      if (this.#state === 'end') {
        if (scene) this.close();
      } else if (scene === 'next') {
        this.#saved?.save('done');
        this.#enter('end');
      } else if (scene === 'select' || scene === 'stage' || !canGuide(session)) {
        this.close();
      } else {
        this.#enter('on');
      }
    });
  }

  /** 今の案内。始めていないときと、最後の一言の間は null。 */
  get guide(): Guide | null {
    return this.#guide;
  }

  get state(): 'off' | 'on' | 'end' {
    return this.#state;
  }

  /** 盤面に示すマス。敵は動くので、魔法を狙う間は呼ぶたびに求める。 */
  get mark(): BoardGuide {
    if (!this.#guide) return NO_MARK;
    const { step, cells } = this.#guide.step === 'aim' ? nextGuide(this.#session) : this.#guide;
    return { cells, trace: step === 'line' || step === 'back' };
  }

  start(): void {
    if (!canGuide(this.#session)) return;
    this.#saved?.save('active');
    this.#enter('on');
  }

  /** 途中で飛ばすときも、最後まで終えたときも、次に開いたときは出さない。 */
  close(): void {
    if (this.#state === 'off') return;
    this.#saved?.save('done');
    this.#enter('off');
  }

  onChange(listener: () => void): void {
    this.#listeners.add(listener);
  }

  #enter(state: 'off' | 'on' | 'end'): void {
    this.#state = state;
    this.#guide = state === 'on' ? nextGuide(this.#session) : null;
    for (const listener of this.#listeners) listener();
  }
}

/** 320pxの幅でも2行に収まる長さにする。 */
export function guideMessage({ step, button, cells }: Guide): string {
  switch (step) {
    case 'wall':
      return button ? '「生け垣」を選ぼう' : '敵は矢印の道で温室へ来ます。光るマスをタップして生け垣を置こう';
    case 'line':
      return button ? '「生け垣」を選ぼう' : '道が延びた！ 光る列を左から右へなぞると、もっと遠回りになります';
    case 'back':
      return button ? '「生け垣」を選ぼう' : 'もう1列、今度は右から左へなぞって、道を折り返させよう';
    case 'tower':
      if (button) return '次は敵を倒す塔。「どんぐり」を選ぼう';
      return cells.length ? '光るマスに塔を置こう。前を何度も通る道ほど、たくさん攻撃できます' : '道のそばの空いたマスに、塔を置こう';
    case 'start':
      return '準備完了！「出撃」を押すと敵が来ます。防衛中は配置を変えられません';
    case 'spell':
      return '塔は自動で攻撃します。魔法で援護しよう。「スイカ落とし」を押そう';
    case 'aim':
      return cells.length ? '光るマスをタップ。周りの敵にも当たります' : '敵のいるマスをタップしよう';
    case 'watch':
      return 'あとは見守ろう。倒した敵の分だけ、次に使える資金が増えます';
    case 'paused':
      return '停止中です。「再開」を押すと進みます';
    case 'reward':
      return 'Wave 1を守り切りました！ 報酬を1つ選ぼう。候補は毎回変わります';
  }
}

export const GUIDE_END = '案内はここまで。塔の前を何度も歩かせる迷路で、温室を守ろう！';
export const GUIDE_SKIPPED = '遊び方は、庭のマップからもう一度見られます';

const BUTTON_ID: Readonly<Record<GuideButton, string>> = {
  wall: 'tool-wall', archer: 'tool-archer', start: 'start', meteor: 'spell-meteor', pause: 'pause',
};

/** 案内文を上部の表示と盤面の間に出し、押すボタンを目立たせる。盤面には重ねず、出している間は盤面を縮める。 */
export function mountTutorial(tutorial: Tutorial, cover: BoardCover, onSkip: () => void): void {
  const bar = document.getElementById('guide')!;
  const text = bar.querySelector('p')!;
  const close = bar.querySelector('button')!;
  let target: HTMLElement | null = null;

  const render = () => {
    const { guide, state } = tutorial;
    const hidden = state === 'off';
    // 盤面の位置が動くので、続けて押した指を別のマスに当てない。
    if (bar.hidden !== hidden) cover.uncover();
    bar.hidden = hidden;
    const content = guide ? guideMessage(guide) : GUIDE_END;
    // 同じ文を読み上げ直さない。
    if (text.textContent !== content) text.textContent = content;
    close.textContent = state === 'end' ? '閉じる' : '飛ばす';
    const next = guide?.button ? document.getElementById(BUTTON_ID[guide.button]) : null;
    if (next === target) return;
    target?.classList.remove('guide-target');
    next?.classList.add('guide-target');
    target = next;
  };
  close.addEventListener('click', () => {
    const skipped = tutorial.state === 'on';
    tutorial.close();
    if (skipped) onSkip();
  });
  tutorial.onChange(render);
  render();
}
