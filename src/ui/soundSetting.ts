export const SOUND_KEY = 'maze-fortress.sound.';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** effects：効果音、music：BGM。 */
export type SoundChannel = 'effects' | 'music';
export type SoundLevel = 'off' | 'low' | 'mid' | 'high';

const CHANNELS: readonly SoundChannel[] = ['effects', 'music'];
const LEVELS: readonly SoundLevel[] = ['off', 'low', 'mid', 'high'];
const DEFAULT_LEVEL: SoundLevel = 'mid';

/** 効果音とBGMの音量。 */
export class SoundSetting {
  readonly #store: () => Store;
  readonly #levels: Record<SoundChannel, SoundLevel> = { effects: DEFAULT_LEVEL, music: DEFAULT_LEVEL };
  readonly #listeners: (() => void)[] = [];

  /** store は、使えない端末では呼ぶだけで例外になる。 */
  constructor(store: () => Store) {
    this.#store = store;
    try {
      for (const channel of CHANNELS) {
        const saved = store().getItem(SOUND_KEY + channel);
        this.#levels[channel] = LEVELS.find((level) => level === saved) ?? DEFAULT_LEVEL;
      }
    } catch {
      // 読めないときは、最初の音量にする。
    }
  }

  level(channel: SoundChannel): SoundLevel {
    return this.#levels[channel];
  }

  onChange(listener: () => void): void {
    this.#listeners.push(listener);
  }

  /** すぐに効かせ、端末に残せたかを返す。残せなくても、開いている間は効く。 */
  choose(channel: SoundChannel, level: SoundLevel): boolean {
    this.#levels[channel] = level;
    for (const listener of this.#listeners) listener();
    try {
      this.#store().setItem(SOUND_KEY + channel, level);
      return true;
    } catch {
      return false;
    }
  }
}
