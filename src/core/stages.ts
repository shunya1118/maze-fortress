import type { Wave } from './battle';
import { INITIAL_GOLD } from './game';
import { MAX_COLS, MAX_ROWS, OPEN_FIELD, cellIndex, type Cell, type Field } from './grid';
import { LONG_WAVES } from './longWaves';
import { WAVES, createWave, strongerWaves } from './waves';

export type StageId = 'small' | 'rocks' | 'beds' | 'open' | 'uturn' | 'center' | 'lane' | 'sprout' | 'pond' | 'meadow' | 'long';

export interface Stage {
  readonly id: StageId;
  readonly name: string;
  /** 始まるときに出す、1行の説明。 */
  readonly hint: string;
  readonly field: Field;
  readonly gold: number;
  /** 最後のWaveにボスが出る。 */
  readonly waves: readonly Wave[];
}

/** 図から地形を作る。E：入口、C：城、#：岩、~：池、*：花壇、.：何もないマス。 */
export function parseField(rows: readonly string[]): Field {
  const cols = rows[0]?.length ?? 0;
  if (cols > MAX_COLS || rows.length > MAX_ROWS || rows.some((row) => row.length !== cols)) {
    throw new Error('盤面の広さが正しくありません');
  }
  const cells = rows.flatMap((row, y) => [...row].map((mark, x) => ({ mark, cell: { x, y } })));
  const find = (target: string): readonly Cell[] => cells.filter(({ mark }) => mark === target).map(({ cell }) => cell);
  const [entrance, castle] = [find('E'), find('C')];
  if (entrance.length !== 1 || castle.length !== 1) throw new Error('入口と城は1つずつ必要です');
  return {
    cols, rows: rows.length, entrance: entrance[0]!, castle: castle[0]!,
    rocks: new Set([...find('#'), ...find('~')].map(cellIndex)), ponds: new Set(find('~').map(cellIndex)), beds: new Set(find('*').map(cellIndex)),
  };
}

/** この順に進む。新しい地形は1つずつ加える。数値は仮の値。 */
export const STAGES: readonly Stage[] = [
  {
    id: 'small', name: '小さな庭', hint: '狭い庭で、道の延ばし方を試す', gold: INITIAL_GOLD,
    field: parseField([
      '...E....',
      ...Array<string>(10).fill('........'),
      '...C....',
    ]),
    waves: [
      createWave({ kind: 'goblin', count: 8, hp: 40, interval: 30 }),
      createWave({ kind: 'goblin', count: 10, hp: 70, interval: 24 }, { kind: 'wolf', count: 3, hp: 50, interval: 24 }),
      createWave({ kind: 'goblin', count: 10, hp: 100, interval: 22 }, { kind: 'slime', count: 10, hp: 40, interval: 14 }),
      createWave(
        { kind: 'orc', count: 1, hp: 450, interval: 30 },
        { kind: 'goblin', count: 10, hp: 130, interval: 20 },
        { kind: 'wolf', count: 6, hp: 90, interval: 20 },
      ),
      createWave({ kind: 'boar', count: 1, hp: 2500, interval: 120 }, { kind: 'goblin', count: 8, hp: 150, interval: 20 }),
    ],
  },
  { id: 'open', name: '広い庭', hint: '何もない広い庭で、自由に迷路を作る', gold: INITIAL_GOLD, field: OPEN_FIELD, waves: WAVES },
  {
    id: 'rocks', name: '岩の庭', hint: '動かせない岩を、生け垣の代わりに使う', gold: INITIAL_GOLD,
    field: parseField([
      '.E........',
      '..........',
      '..........',
      '..........',
      '..#####...',
      '..........',
      '..........',
      '...#####..',
      '..........',
      '..........',
      '..#####...',
      '..........',
      '..........',
      '..........',
      '..........',
      '........C.',
    ]),
    waves: strongerWaves(110, { kind: 'boar', hp: 6000 }),
  },
  {
    id: 'beds', name: '花壇の庭', hint: '中央の花壇には何も置けない', gold: INITIAL_GOLD,
    field: parseField([
      '....E.....',
      ...Array<string>(5).fill('..........'),
      ...Array<string>(3).fill('**********'),
      ...Array<string>(6).fill('..........'),
      '....C.....',
    ]),
    waves: strongerWaves(115, { kind: 'boar', hp: 6000 }, 'shaman'),
  },
  {
    id: 'uturn', name: '折り返しの庭', hint: '行きも帰りも撃てる場所を探す', gold: INITIAL_GOLD,
    field: parseField([
      '.E..#...C.',
      ...Array<string>(11).fill('....#.....'),
      ...Array<string>(4).fill('..........'),
    ]),
    waves: strongerWaves(125, { kind: 'boar', hp: 8000 }, 'shaman'),
  },
  {
    id: 'center', name: '真ん中の温室', hint: '短い道を回り込ませる', gold: INITIAL_GOLD,
    field: parseField([
      '....E.....',
      ...Array<string>(6).fill('..........'),
      '...***....',
      '...*C*....',
      '...***....',
      ...Array<string>(6).fill('..........'),
    ]),
    // 道が短いので、HPの上げ幅は前の庭より小さくする。
    waves: strongerWaves(110, { kind: 'mole', hp: 5000 }, 'shaman'),
  },
  {
    id: 'lane', name: '細道の庭', hint: '2マス幅の道の、片側だけに置ける', gold: INITIAL_GOLD,
    field: parseField([
      '.E########',
      '..########',
      '..........',
      '..........',
      '########..',
      '..........',
      '..........',
      '..########',
      '..........',
      '..........',
      '########..',
      '..........',
      '..........',
      '..########',
      '..........',
      '........C.',
    ]),
    waves: strongerWaves(110, { kind: 'boar', hp: 8000 }, 'shaman'),
  },
  {
    id: 'sprout', name: '芽吹きの庭', hint: '少ない資金で、最初の守りを決める', gold: 120,
    field: parseField([
      '.E........',
      ...Array<string>(14).fill('..........'),
      '........C.',
    ]),
    // 資金の差は最後まで残るので、初めは弱くし、増えた資金に合わせて強くする。
    waves: strongerWaves([80, 85, 90, 100, 110], { kind: 'mole', hp: 6000 }, 'shaman'),
  },
  {
    id: 'pond', name: '水鳥の池', hint: '池の左右、どちらを通らせるか選ぶ', gold: INITIAL_GOLD,
    field: parseField([
      '....E.....',
      ...Array<string>(2).fill('..........'),
      ...Array<string>(9).fill('..~~~~~...'),
      ...Array<string>(3).fill('..........'),
      '....C.....',
    ]),
    waves: strongerWaves([130, 130, 120, 115, 110], { kind: 'boar', hp: 7500 }, 'duck'),
  },
  {
    id: 'meadow', name: 'お花畑', hint: '花畑に入る前に、敵を止める', gold: INITIAL_GOLD,
    field: parseField([
      '.E........',
      ...Array<string>(9).fill('..........'),
      ...Array<string>(5).fill('**********'),
      // 温室の隣も花壇にする。塔を置けると、花畑の手前で止める庭にならない。
      '********C*',
    ]),
    waves: strongerWaves([110, 120, 125, 125, 125], { kind: 'mole', hp: 7500 }, 'duck'),
  },
];

/** 長く続けるモード。順に進む庭とは別に選び、途中の状態も別に残す。 */
export const LONG_STAGE: Stage = {
  id: 'long', name: '長い守り', hint: `広い庭で、全${LONG_WAVES.length}Waveを守り切る`, gold: INITIAL_GOLD, field: OPEN_FIELD, waves: LONG_WAVES,
};

/** 名前から庭を探す。順に進む庭と、長く続けるモードのどちらも含む。 */
export function findStage(id: unknown): Stage | null {
  return [...STAGES, LONG_STAGE].find((stage) => stage.id === id) ?? null;
}

export const DEFAULT_STAGE = STAGES.find(({ id }) => id === 'open')!;
