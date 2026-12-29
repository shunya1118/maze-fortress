import type { SoundLevel, SoundSetting } from '../ui/soundSetting';
import { renderEffect, type EffectName } from './effects';
import { renderTrack, type TrackName } from './music';
import { SoundGate } from './soundGate';
import { SAMPLE_RATE } from './synth';

export const LEVEL_GAIN: Readonly<Record<SoundLevel, number>> = { off: 0, low: 0.3, mid: 0.6, high: 1 };
/** 曲を切り替えるときに、前の曲を消す時間。単位は秒。 */
const FADE = 0.4;
/** 音の再開を頼んでから、始まるのを待つ時間。過ぎたら、たまった音が一度に鳴らないように捨てる。 */
const RESUME_WAIT_MS = 500;

const renderSound = (name: EffectName | TrackName) => (
  name === 'garden' || name === 'battle' ? renderTrack(name) : renderEffect(name));

/** 音の出口。最初の操作まで何も作らず、画面が隠れている間は止める。音を使えない端末では何もしない。 */
export class SoundPlayer {
  readonly #setting: SoundSetting;
  readonly #create: () => AudioContext;
  readonly #samples = new Map<EffectName | TrackName, Float32Array<ArrayBuffer>>();
  readonly #buffers = new Map<EffectName | TrackName, AudioBuffer>();
  readonly #gate = new SoundGate();
  #output: { readonly context: AudioContext; readonly effects: GainNode; readonly music: GainNode } | null = null;
  #failed = false;
  #hidden = false;
  #track: TrackName | null = null;
  #playing: { readonly name: TrackName; readonly source: AudioBufferSourceNode; readonly gain: GainNode } | null = null;
  #resumedAt = -Infinity;

  constructor(setting: SoundSetting, create: () => AudioContext = () => new AudioContext({ latencyHint: 'interactive' })) {
    this.#setting = setting;
    this.#create = create;
    setting.onChange(() => this.#apply());
  }

  /** 音の元を先に計算しておく。最初の操作が重くならないように、手の空いたときに1つずつ呼ぶ。 */
  prepare(name: EffectName | TrackName): void {
    if (!this.#buffers.has(name) && !this.#samples.has(name)) this.#samples.set(name, renderSound(name));
  }

  /** 画面を操作したときに呼ぶ。iPhoneは、操作の処理の中でしか音を始められない。電話などで止まった後も、ここで戻す。 */
  unlock(): void {
    if (this.#failed || this.#hidden || !this.#audible) return;
    if (!this.#output) this.#open();
    else if (this.#output.context.state !== 'running') this.#resume();
  }

  /** delay は鳴らすまでの秒数。 */
  play(name: EffectName, delay = 0): void {
    if (!this.#output || this.#hidden || this.#setting.level('effects') === 'off') return;
    const { context, effects } = this.#output;
    if (context.state !== 'running' && performance.now() - this.#resumedAt > RESUME_WAIT_MS) return;
    const buffer = this.#buffer(name, context);
    if (!this.#gate.accepts(name, context.currentTime, buffer.duration)) return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(effects);
    source.start(context.currentTime + delay);
  }

  /** 流す曲を替える。同じ曲なら続ける。null なら止める。 */
  setTrack(track: TrackName | null): void {
    this.#track = track;
    this.#syncTrack();
  }

  setHidden(hidden: boolean): void {
    this.#hidden = hidden;
    if (!this.#output) return;
    // 前の切り替えが終わる前に逆へ変わることもあるので、今の状態を見ずに頼む。
    if (hidden) this.#output.context.suspend().catch(() => {});
    else if (this.#audible) this.#resume();
  }

  get #audible(): boolean {
    return this.#setting.level('effects') !== 'off' || this.#setting.level('music') !== 'off';
  }

  #open(): void {
    try {
      // 消音スイッチに従い、ほかのアプリの音楽を止めない。対応していない端末では何も起きない。
      const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
      if (session) session.type = 'ambient';
      const context = this.#create();
      // 音が重なって大きくなりすぎたところだけを抑える。
      const limiter = context.createDynamicsCompressor();
      limiter.threshold.value = -9;
      limiter.knee.value = 6;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.001;
      limiter.release.value = 0.15;
      limiter.connect(context.destination);
      const [effects, music] = [context.createGain(), context.createGain()];
      effects.connect(limiter);
      music.connect(limiter);
      this.#output = { context, effects, music };
    } catch {
      this.#failed = true;
      return;
    }
    this.#resume();
    this.#apply();
  }

  #resume(): void {
    this.#resumedAt = performance.now();
    // 操作なしでは再開できない端末もある。そのときは、次の操作で再開する。
    this.#output?.context.resume().catch(() => {});
  }

  /** 音量を反映する。どちらも切なら、電池を使わないように音の処理ごと止める。 */
  #apply(): void {
    if (!this.#output) return;
    const { context, effects, music } = this.#output;
    effects.gain.value = LEVEL_GAIN[this.#setting.level('effects')];
    music.gain.value = LEVEL_GAIN[this.#setting.level('music')];
    this.#syncTrack();
    if (!this.#audible) context.suspend().catch(() => {});
    else if (!this.#hidden) this.#resume();
  }

  #syncTrack(): void {
    if (!this.#output) return;
    const { context, music } = this.#output;
    const wanted = this.#setting.level('music') === 'off' ? null : this.#track;
    if (this.#playing?.name === wanted || (!this.#playing && !wanted)) return;
    const now = context.currentTime;
    if (this.#playing) {
      const { source, gain } = this.#playing;
      gain.gain.setTargetAtTime(0, now, FADE / 4);
      source.stop(now + FADE);
      this.#playing = null;
    }
    if (!wanted) return;
    const [source, gain] = [context.createBufferSource(), context.createGain()];
    source.buffer = this.#buffer(wanted, context);
    source.loop = true;
    source.connect(gain);
    gain.connect(music);
    source.start(now);
    this.#playing = { name: wanted, source, gain };
  }

  #buffer(name: EffectName | TrackName, context: AudioContext): AudioBuffer {
    let buffer = this.#buffers.get(name);
    if (!buffer) {
      const samples = this.#samples.get(name) ?? renderSound(name);
      buffer = context.createBuffer(1, samples.length, SAMPLE_RATE);
      buffer.copyToChannel(samples, 0);
      this.#buffers.set(name, buffer);
      // 写した元は、もう使わない。
      this.#samples.delete(name);
    }
    return buffer;
  }
}
