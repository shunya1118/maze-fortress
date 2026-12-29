import type { GameSession, SessionEvent } from '../core/session';
import { currentMessage, describeEvent, isPassing, type Message } from './messages';

/** 魔法の結果などを出しておく時間。その後は、今の状況を伝える文に戻す。 */
export const PASSING_MS = 2000;

/** 下部の案内に、いつ何を出すかを決める。表示の仕方は draw に任せる。 */
export class MessageLine {
  readonly #session: GameSession;
  readonly #draw: (message: Message) => void;
  /** 時間が来たら今の状況の文に戻す予約。一時的な文を出している間だけある。 */
  #passing: ReturnType<typeof setTimeout> | null = null;

  constructor(session: GameSession, draw: (message: Message) => void) {
    this.#session = session;
    this.#draw = draw;
  }

  /** 次に何か起きるまで出す。 */
  show(message: Message): void {
    if (this.#passing !== null) clearTimeout(this.#passing);
    this.#passing = null;
    this.#draw(message);
  }

  /** 決めた時間だけ出し、今の状況の文に戻す。 */
  showFor(message: Message, ms: number): void {
    this.show(message);
    this.#passing = setTimeout(() => this.#showCurrent(), ms);
  }

  onEvent(event: SessionEvent): void {
    // MPの数値だけの変化では、読んでいる文を消さない。
    if (event.type === 'mana') return;
    // 操作によらない戦闘の変化では、魔法を使えない理由などを、時間が来るまで残す。決着はすぐに伝える。
    if (this.#passing !== null && this.#session.phase === 'battle' && (event.type === 'watch' || event.type === 'battle')) return;
    const message = describeEvent(this.#session, event);
    if (isPassing(this.#session, event)) this.showFor(message, PASSING_MS);
    else this.show(message);
  }

  #showCurrent(): void {
    this.show({ text: currentMessage(this.#session), rejected: false });
  }
}
