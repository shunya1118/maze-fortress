import { pitch, render, type Noise, type Tone } from './synth';

const bell = (note: number, at: number, seconds = 0.45, gain = 1): Tone => (
  { at, seconds, gain, decay: seconds / 3, from: pitch(note), overtone: 0.25 });
const melody = (notes: readonly number[], step: number, last: number): readonly Tone[] =>
  notes.map((note, i) => bell(note, i * step, i === notes.length - 1 ? last : 0.4));

/** 効果音の作り方。peak は音ごとの大きさで、何度も鳴る塔の音は小さくする。 */
const EFFECTS = {
  build: { peak: 0.45, layers: [
    { seconds: 0.12, gain: 1, decay: 0.03, from: 420, to: 210 },
    { seconds: 0.08, gain: 1.2, decay: 0.02, cutoff: [3500, 1200] },
  ] },
  remove: { peak: 0.35, layers: [{ seconds: 0.16, gain: 1, decay: 0.08, attack: 0.03, cutoff: [900, 5000] }] },
  upgrade: { peak: 0.4, layers: melody([72, 79], 0.08, 0.4) },
  reject: { peak: 0.3, layers: [
    { seconds: 0.09, gain: 1, decay: 0.06, from: 196, overtone: 0.4 },
    { at: 0.11, seconds: 0.13, gain: 1, decay: 0.07, from: 165, overtone: 0.4 },
  ] },
  start: { peak: 0.5, layers: melody([67, 72, 76, 79], 0.09, 0.6) },
  // 豆が弾ける、高くて短い音。数が多くなるので、どんぐりより小さくする。
  pea: { peak: 0.12, layers: [{ seconds: 0.05, gain: 1, decay: 0.014, from: 1700, to: 1150 }] },
  archer: { peak: 0.16, layers: [
    { seconds: 0.08, gain: 1, decay: 0.025, from: 1100, to: 600 },
    { seconds: 0.03, gain: 0.7, decay: 0.01, cutoff: [5000, 3000] },
  ] },
  cannon: { peak: 0.32, layers: [
    { seconds: 0.24, gain: 1, decay: 0.07, from: 210, to: 70, overtone: 0.3 },
    { seconds: 0.14, gain: 1.3, decay: 0.04, cutoff: [1800, 400] },
  ] },
  frost: { peak: 0.16, layers: [{ seconds: 0.26, gain: 1, decay: 0.09, attack: 0.02, cutoff: [7000, 3500] }] },
  kill: { peak: 0.26, layers: [
    { seconds: 0.11, gain: 1, decay: 0.05, from: 520, to: 1250 },
    { at: 0.05, seconds: 0.08, gain: 0.4, decay: 0.03, cutoff: [6000, 2500] },
  ] },
  leak: { peak: 0.6, layers: [
    { seconds: 0.6, gain: 1, decay: 0.18, from: 196, to: 185, overtone: 0.4 },
    { seconds: 0.5, gain: 0.6, decay: 0.15, from: 277, to: 262, overtone: 0.3 },
    { seconds: 0.12, gain: 1.2, decay: 0.04, cutoff: [1500, 300] },
  ] },
  meteor: { peak: 0.7, layers: [
    { seconds: 0.5, gain: 1.2, decay: 0.14, from: 170, to: 45, overtone: 0.3 },
    { seconds: 0.45, gain: 2, decay: 0.12, cutoff: [5000, 500] },
  ] },
  blizzard: { peak: 0.45, layers: [
    ...[96, 100, 103, 107, 103].map((note, i) => bell(note, i * 0.07, 0.5, 0.6)),
    { seconds: 0.7, gain: 0.8, decay: 0.3, attack: 0.1, cutoff: [6000, 3000] },
  ] },
  tornado: { peak: 0.5, layers: [
    { seconds: 0.5, gain: 1, decay: 1, attack: 0.3, cutoff: [300, 2600] },
    { at: 0.4, seconds: 0.5, gain: 1, decay: 0.25, attack: 0.1, cutoff: [2600, 400] },
  ] },
  reward: { peak: 0.45, layers: melody([79, 84, 88], 0.07, 0.6) },
  waveClear: { peak: 0.5, layers: melody([72, 76, 79, 84], 0.12, 0.8) },
  victory: { peak: 0.55, layers: [
    ...melody([67, 72, 76, 79, 76, 79, 84], 0.14, 1.4),
    ...[60, 64, 67].map((note) => bell(note, 0.84, 1.4, 0.5)),
  ] },
  defeat: { peak: 0.5, layers: [...melody([67, 63, 60, 55], 0.26, 1.2), bell(43, 0.78, 1.2, 0.7)] },
} as const satisfies Record<string, { readonly peak: number; readonly layers: readonly (Tone | Noise)[] }>;

export type EffectName = keyof typeof EFFECTS;
export const EFFECT_NAMES = Object.keys(EFFECTS) as EffectName[];

export function renderEffect(name: EffectName): Float32Array<ArrayBuffer> {
  const { layers, peak } = EFFECTS[name];
  return render(layers, peak);
}
