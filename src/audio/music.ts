import { SAMPLE_RATE, pitch, render } from './synth';

/** garden：建設中と報酬選びの間、battle：防衛中。 */
export type TrackName = 'garden' | 'battle';
export const TRACK_NAMES: readonly TrackName[] = ['garden', 'battle'];

interface Track {
  /** 1つの区切りの長さ。単位は秒。 */
  readonly step: number;
  /** 1小節の区切りの数。 */
  readonly steps: number;
  /** 小節ごとの旋律。音の番号を区切りの順に並べ、0は休み。 */
  readonly melody: readonly (readonly number[])[];
  /** 小節ごとの和音。最初が低音。 */
  readonly chords: readonly (readonly [number, number, number])[];
  /** 伴奏。区切りごとに、和音の何番目を鳴らすか。-1は休み。 */
  readonly pattern: readonly (readonly number[])[];
}

const [C, G, Am, F, Dm, Em, E] = [
  [48, 64, 67], [43, 62, 67], [45, 60, 64], [41, 60, 65], [50, 62, 65], [40, 59, 67], [40, 59, 68],
] as const;

/** このゲームのために書いた曲。外の素材は使っていない。 */
const TRACKS: Readonly<Record<TrackName, Track>> = {
  // のんびりした三拍子。
  garden: {
    step: 0.3, steps: 6,
    chords: [C, Am, F, G, C, Am, Dm, G, F, G, Em, Am, F, G, C, C],
    pattern: [[0], [], [1, 2], [], [1, 2], []],
    melody: [
      [76, 0, 79, 0, 76, 0], [72, 0, 0, 74, 76, 0], [77, 0, 76, 0, 74, 72], [74, 0, 0, 0, 0, 0],
      [76, 0, 79, 0, 84, 0], [81, 0, 0, 79, 76, 0], [77, 0, 74, 0, 77, 0], [79, 0, 0, 0, 0, 0],
      [81, 0, 77, 0, 81, 0], [79, 0, 74, 0, 79, 0], [76, 0, 79, 0, 83, 0], [84, 0, 0, 0, 81, 0],
      [77, 0, 81, 0, 79, 77], [74, 0, 77, 0, 71, 0], [72, 0, 0, 0, 0, 0], [0, 0, 67, 0, 72, 0],
    ],
  },
  // 刻む低音で急かす四拍子。
  battle: {
    step: 0.22, steps: 8,
    chords: [Am, Am, F, G, Am, Am, Dm, E, F, G, Am, Am, Dm, F, E, E],
    pattern: [[0], [1], [0], [2], [0], [1], [0], [1, 2]],
    melody: [
      [69, 0, 72, 0, 76, 0, 74, 72], [74, 0, 72, 0, 69, 0, 0, 0], [69, 0, 72, 0, 77, 0, 76, 74], [74, 0, 71, 0, 67, 0, 0, 0],
      [69, 0, 72, 0, 76, 0, 77, 76], [81, 0, 76, 0, 72, 0, 0, 0], [74, 0, 77, 0, 81, 0, 77, 74], [76, 0, 0, 0, 71, 0, 68, 0],
      [77, 0, 77, 76, 72, 0, 69, 0], [79, 0, 79, 77, 74, 0, 71, 0], [76, 0, 72, 0, 69, 0, 72, 0], [76, 0, 0, 0, 0, 0, 0, 0],
      [74, 0, 77, 0, 74, 0, 69, 0], [77, 0, 76, 0, 74, 0, 72, 0], [71, 0, 76, 0, 80, 0, 76, 0], [71, 0, 0, 0, 68, 0, 71, 0],
    ],
  },
};

/** 混ぜた後の、いちばん大きいところ。効果音より控えめにする。 */
const PEAK = 0.4;

/** つなぎ目なく繰り返せる1周分を作る。最後の音の余韻は、先頭に重ねる。 */
export function renderTrack(name: TrackName): Float32Array<ArrayBuffer> {
  const { step, steps, melody, chords, pattern } = TRACKS[name];
  const samples = new Float32Array(Math.round(step * steps * chords.length * SAMPLE_RATE));
  const notes = new Map<string, Float32Array>();
  const add = (index: number, note: number, seconds: number, gain: number) => {
    const key = `${note}:${seconds}`;
    let sound = notes.get(key);
    if (!sound) {
      sound = render([{ seconds, gain: 1, decay: seconds / 3.5, attack: 0.008, from: pitch(note), overtone: 0.18 }], 1);
      notes.set(key, sound);
    }
    const start = Math.round(index * step * SAMPLE_RATE);
    for (let i = 0; i < sound.length; i++) samples[(start + i) % samples.length]! += sound[i]! * gain;
  };
  chords.forEach((chord, bar) => {
    for (let n = 0; n < steps; n++) {
      const note = melody[bar]![n]!;
      if (note) add(bar * steps + n, note, 1.1, 1);
      for (const part of pattern[n]!) add(bar * steps + n, chord[part]!, part ? 0.5 : 0.8, part ? 0.3 : 0.7);
    }
  });
  const loudest = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
  return samples.map((value) => (value / loudest) * PEAK);
}
