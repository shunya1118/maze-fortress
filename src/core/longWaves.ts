import type { Wave } from './battle';
import { DUCK_INTERVAL, WAVES, createWave, type Group } from './waves';

/** 割合が100のときの、1体のHP。広い庭のWave 4と同じ強さ。 */
const BASE_HP = { goblin: 240, wolf: 190, slime: 80, orc: 800, shaman: 140, duck: 140 } as const;
type Minion = keyof typeof BASE_HP;
type Boss = 'boar' | 'mole';

const INTERVAL: Readonly<Record<Minion | Boss, number>> = { goblin: 18, wolf: 18, slime: 14, orc: 30, shaman: 18, duck: DUCK_INTERVAL, boar: 120, mole: 120 };

/** 種類と数を、出てくる順に並べる。 */
type Line = readonly (readonly [Minion, number])[];

/** ハリネズミの大群を、2体のカエルが回復する。 */
const SWARM: Line = [['slime', 12], ['shaman', 1], ['slime', 12], ['shaman', 1], ['goblin', 4], ['duck', 4]];
/** 先に出るウサギとカモを、キツネが追い抜く。カモは途中で子ガモに分かれ、キツネと一緒に走る。 */
const RUSH: Line = [['goblin', 6], ['duck', 4], ['wolf', 20]];
/** 硬いクマの後ろに、カエルの付いたウサギが続く。 */
const COLUMN: Line = [['orc', 4], ['goblin', 6], ['shaman', 1], ['orc', 3], ['goblin', 6], ['shaman', 1]];
/** ボスとカモ以外の全種類。カモも加えると6種類になり、「次の敵」のボタンに収まりにくい。 */
const PARADE: Line = [['orc', 4], ['goblin', 7], ['shaman', 1], ['goblin', 7], ['shaman', 1], ['slime', 14], ['wolf', 8]];
/** ボスの後に出る手下。 */
const ESCORT: Line = [['goblin', 8], ['slime', 12], ['wolf', 6]];

/** percent は、BASE_HP に掛けるHPの割合。画面に出す数字なので、5の倍数にそろえる。 */
function wave(line: Line, percent: number, bosses: readonly (readonly [Boss, number])[] = []): Wave {
  return createWave(
    ...bosses.map(([kind, hp]): Group => ({ kind, count: 1, hp, interval: INTERVAL[kind] })),
    ...line.map(([kind, count]): Group => (
      { kind, count, hp: Math.round((BASE_HP[kind] * percent) / 500) * 5, interval: INTERVAL[kind] })),
  );
}

/**
 * 長く続けるモードの全30Wave。最初の5つは広い庭と同じで、その後は目立つ敵を変えた4つとボスを、強くしながらくり返す。
 * 列で出る数は増やさず、HPだけを上げる。戦闘の長さと描画の重さを、終わりのWaveでも変えないため。
 * 割合は仮の値。魔法なしの自動の建設が1体も通さないHPの、約5割から始めて約8割まで上げた。決め方は docs/game.md にある。
 */
export const LONG_WAVES: readonly Wave[] = [
  ...WAVES,
  wave(SWARM, 220), wave(RUSH, 180), wave(COLUMN, 210), wave(PARADE, 260), wave(ESCORT, 200, [['mole', 12_000]]),
  wave(SWARM, 620), wave(RUSH, 400), wave(COLUMN, 400), wave(PARADE, 420), wave(ESCORT, 260, [['boar', 20_000]]),
  wave(SWARM, 850), wave(RUSH, 540), wave(COLUMN, 530), wave(PARADE, 540), wave(ESCORT, 320, [['mole', 20_000]]),
  wave(SWARM, 1100), wave(RUSH, 690), wave(COLUMN, 670), wave(PARADE, 670), wave(ESCORT, 400, [['boar', 30_000]]),
  wave(SWARM, 1350), wave(RUSH, 840), wave(COLUMN, 820), wave(PARADE, 800), wave(ESCORT, 300, [['boar', 24_000], ['mole', 24_000]]),
];
