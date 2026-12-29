import type { BattleUpdate, GameSession, SessionEvent } from '../core/session';
import { fallMs } from '../game/spellEffect';
import type { SoundSetting } from '../ui/soundSetting';
import { EFFECT_NAMES, type EffectName } from './effects';
import { TRACK_NAMES, type TrackName } from './music';
import type { SoundPlayer } from './player';

type Output = Pick<SoundPlayer, 'play' | 'setTrack'>;

/** 今の場面で流す曲。決着の後は、結果の音だけにする。 */
export function trackFor({ phase }: Pick<GameSession, 'phase'>): TrackName | null {
  if (phase === 'battle') return 'battle';
  return phase === 'result' ? null : 'garden';
}

/** ゲームで起きたことを音にする。計算結果を読むだけで、戦闘の状態は変えない。 */
export class GameSounds {
  readonly #session: GameSession;
  readonly #output: Output;
  readonly #motion: { readonly reduced: boolean };
  #leaks = 0;

  constructor(session: GameSession, output: Output, motion: { readonly reduced: boolean }) {
    this.#session = session;
    this.#output = output;
    this.#motion = motion;
    output.setTrack(trackFor(session));
    session.subscribe((event) => this.#onEvent(event));
  }

  /** 塔の攻撃、撃破、魔法。盤面の表示と同じ更新から鳴らす。 */
  update({ shots, blasts, fallen }: BattleUpdate): void {
    // スイカの音と、それで倒した音は、絵が落ちるのに合わせる。
    const landing = fallMs(!this.#motion.reduced) / 1000 / this.#session.speed;
    for (const { kind } of blasts) this.#output.play(kind, kind === 'meteor' ? landing : 0);
    for (const kind of new Set(shots.map((shot) => shot.kind))) this.#output.play(kind);
    if (fallen.length > 0) this.#output.play('kill', fallen.every(({ crushed }) => crushed) ? landing : 0);
  }

  #onEvent(event: SessionEvent): void {
    const play = (name: EffectName) => this.#output.play(name);
    switch (event.type) {
      case 'action': {
        const { action, result, before, after } = event;
        if (!result.ok) play('reject');
        else if (before !== after) {
          play(action.type.startsWith('build') ? 'build' : action.type.startsWith('upgrade') ? 'upgrade' : 'remove');
        }
        return;
      }
      case 'cast':
        // 効果の音は、当たったときに update で鳴らす。
        if (!event.result.ok) play('reject');
        return;
      case 'scene':
        this.#leaks = 0;
        if (event.change === 'start') play('start');
        if (event.change === 'next') play('reward');
        this.#output.setTrack(trackFor(this.#session));
        return;
      case 'battle': {
        const { battle, phase, cleared } = this.#session;
        if (!battle) return;
        if (battle.leaks > this.#leaks && phase !== 'result') play('leak');
        this.#leaks = battle.leaks;
        if (phase === 'battle') return;
        play(phase === 'reward' ? 'waveClear' : cleared ? 'victory' : 'defeat');
        this.#output.setTrack(trackFor(this.#session));
      }
    }
  }
}

/** 最初の操作で音を始め、画面が隠れたら止める。音の元は、起動の後に1つずつ計算する。 */
export function connectPlayer(player: SoundPlayer, setting: SoundSetting): void {
  // 指では、押した時点ではまだ音を始められない。離したときの通知も受け取る。
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) {
    window.addEventListener(type, () => player.unlock(), { capture: true, passive: true });
  }
  const sync = () => player.setHidden(document.hidden);
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('pagehide', () => player.setHidden(true));
  window.addEventListener('pageshow', sync);

  const queue = [
    ...(setting.level('effects') === 'off' ? [] : EFFECT_NAMES), ...(setting.level('music') === 'off' ? [] : TRACK_NAMES),
  ];
  const next = () => {
    const name = queue.shift();
    if (!name) return;
    player.prepare(name);
    window.setTimeout(next, 30);
  };
  window.setTimeout(next, 300);
}
