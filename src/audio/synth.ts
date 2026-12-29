import { seededRandom } from '../core/random';

/** 1秒あたりの標本の数。小さな部品の音なので、低めにして計算とメモリを抑える。 */
export const SAMPLE_RATE = 22050;
/** 出だしの「プツッ」という音を防ぐ、立ち上がりの時間。 */
const ATTACK = 0.004;
const RELEASE = 0.02;

interface Layer {
  /** 鳴り始め。単位は秒。 */
  readonly at?: number;
  readonly seconds: number;
  readonly gain: number;
  /** 大きさが約1/3になるまでの時間。 */
  readonly decay: number;
  readonly attack?: number;
}

/** 高さが from から to へ変わる音。overtone は、2倍と3倍の高さを混ぜる割合。 */
export interface Tone extends Layer {
  readonly from: number;
  readonly to?: number;
  readonly overtone?: number;
}

/** 風や衝撃の音。cutoff より高い成分を弱める。 */
export interface Noise extends Layer {
  readonly cutoff: readonly [from: number, to: number];
}

function envelope(t: number, { seconds, gain, decay, attack = ATTACK }: Layer): number {
  return gain * Math.min(1, t / attack, (seconds - t) / RELEASE) * Math.exp(-t / decay);
}

/** 層を重ねて1つの音にし、いちばん大きいところを peak にそろえる。 */
export function render(layers: readonly (Tone | Noise)[], peak: number): Float32Array<ArrayBuffer> {
  const seconds = Math.max(...layers.map(({ at = 0, seconds: length }) => at + length));
  const samples = new Float32Array(Math.ceil(seconds * SAMPLE_RATE));
  for (const layer of layers) {
    const start = Math.round((layer.at ?? 0) * SAMPLE_RATE);
    const length = Math.min(Math.floor(layer.seconds * SAMPLE_RATE), samples.length - start);
    const wave = 'cutoff' in layer ? noiseWave(layer) : toneWave(layer);
    for (let i = 0; i < length; i++) samples[start + i]! += wave(i / length) * envelope(i / SAMPLE_RATE, layer);
  }
  const loudest = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
  return samples.map((value) => (value / loudest) * peak);
}

function toneWave({ from, to = from, overtone = 0 }: Tone): (ratio: number) => number {
  let phase = 0;
  return (ratio) => {
    phase += (2 * Math.PI * from * (to / from) ** ratio) / SAMPLE_RATE;
    return Math.sin(phase) + overtone * (Math.sin(phase * 2) + 0.5 * Math.sin(phase * 3));
  };
}

function noiseWave({ cutoff: [from, to] }: Noise): (ratio: number) => number {
  const random = seededRandom(1);
  let value = 0;
  return (ratio) => {
    const cutoff = from * (to / from) ** ratio;
    value += (random() * 2 - 1 - value) * (1 - Math.exp((-2 * Math.PI * cutoff) / SAMPLE_RATE));
    return value;
  };
}

/** 半音の番号（69が440Hz）を周波数に直す。 */
export const pitch = (note: number): number => 440 * 2 ** ((note - 69) / 12);
