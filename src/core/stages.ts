import type { Wave } from './battle';
import { INITIAL_GOLD } from './game';
import { MAX_COLS, MAX_ROWS, OPEN_FIELD, cellIndex, type Cell, type Field } from './grid';
import { LONG_WAVES } from './longWaves';
import { WAVES, createWave, strongerWaves, type Opening } from './waves';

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

/**
 * 3つ目からの庭の、Wave 1〜3の敵。庭の考えどころに合う敵を、初めから出す。数値は仮の値。
 * 数は広い庭と同じ12、18、32体（カエルを加えるWave 3は34体）にして、得られる資金を変えない。強さの決め方は docs/game.md にある。
 */
const OPENINGS = {
  // 安く延ばせる道を、小さな群れが埋める。
  rocks: [
    [['slime', 12, 55]],
    [['orc', 2, 550], ['slime', 16, 55]],
    [['orc', 3, 550], ['slime', 20, 55], ['goblin', 9, 150]],
  ],
  // 2つの隊に分かれて、花壇の前の塔を休ませない。
  beds: [
    [['goblin', 5, 65], ['goblin', 1, 65, 150], ['goblin', 6, 65]],
    [['goblin', 8, 95], ['shaman', 1, 50], ['goblin', 8, 95], ['shaman', 1, 50]],
    [['goblin', 10, 165], ['shaman', 1, 85], ['goblin', 10, 165], ['shaman', 1, 85], ['slime', 12, 55]],
  ],
  // 速いので、行きと帰りの両方で撃ちたい。
  uturn: [
    [['wolf', 12, 50]],
    [['goblin', 9, 120], ['wolf', 9, 95]],
    [['goblin', 8, 130], ['shaman', 1, 65], ['goblin', 8, 130], ['shaman', 1, 65], ['wolf', 16, 105]],
  ],
  // 短い道を、硬い敵がそのまま歩く。
  center: [
    [['orc', 2, 165], ['goblin', 10, 50]],
    [['orc', 3, 350], ['wolf', 15, 85]],
    [['orc', 5, 360], ['goblin', 9, 105], ['shaman', 1, 55], ['goblin', 9, 105], ['shaman', 1, 55], ['wolf', 9, 85]],
  ],
  // 細い道に、ハリネズミが詰まって続く。
  lane: [
    [['goblin', 6, 70], ['slime', 6, 40]],
    [['slime', 18, 90]],
    [['slime', 12, 90], ['shaman', 1, 135], ['slime', 12, 90], ['shaman', 1, 135], ['goblin', 8, 265]],
  ],
  // 資金が少ない初めは、間を空けて1体ずつ来る。
  sprout: [
    [['goblin', 12, 45, 50]],
    [['goblin', 5, 70], ['shaman', 1, 35], ['goblin', 5, 70], ['shaman', 1, 35], ['wolf', 6, 55]],
    [['goblin', 7, 120], ['shaman', 1, 60], ['goblin', 7, 120], ['shaman', 1, 60], ['slime', 6, 40], ['wolf', 12, 95]],
  ],
  // 池の庭なので、初めからカモが来る。
  pond: [
    [['duck', 4, 35], ['goblin', 8, 60]],
    [['duck', 6, 70], ['wolf', 12, 95]],
    [['goblin', 8, 155], ['duck', 8, 95], ['wolf', 16, 125]],
  ],
  // 花畑に入る前に止めにくい、追い抜く敵と硬い敵。
  meadow: [
    [['slime', 6, 25], ['wolf', 6, 50]],
    [['orc', 4, 380], ['duck', 6, 70], ['slime', 8, 40]],
    [['orc', 4, 600], ['slime', 14, 60], ['duck', 6, 110], ['wolf', 8, 145]],
  ],
} as const satisfies Partial<Record<StageId, Opening>>;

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
    waves: strongerWaves(OPENINGS.rocks, 110, { kind: 'boar', hp: 6000 }),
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
    waves: strongerWaves(OPENINGS.beds, 115, { kind: 'boar', hp: 6000 }, 'shaman'),
  },
  {
    id: 'uturn', name: '折り返しの庭', hint: '行きも帰りも撃てる場所を探す', gold: INITIAL_GOLD,
    field: parseField([
      '.E..#...C.',
      ...Array<string>(11).fill('....#.....'),
      ...Array<string>(4).fill('..........'),
    ]),
    waves: strongerWaves(OPENINGS.uturn, 125, { kind: 'boar', hp: 8000 }, 'shaman'),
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
    waves: strongerWaves(OPENINGS.center, 110, { kind: 'mole', hp: 5000 }, 'shaman'),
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
    waves: strongerWaves(OPENINGS.lane, 110, { kind: 'boar', hp: 8000 }, 'shaman'),
  },
  {
    id: 'sprout', name: '芽吹きの庭', hint: '少ない資金で、最初の守りを決める', gold: 120,
    field: parseField([
      '.E........',
      ...Array<string>(14).fill('..........'),
      '........C.',
    ]),
    // 資金の差は最後まで残るので、初めは弱くし、増えた資金に合わせて強くする。
    waves: strongerWaves(OPENINGS.sprout, [100, 110], { kind: 'mole', hp: 6000 }, 'shaman'),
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
    waves: strongerWaves(OPENINGS.pond, [115, 110], { kind: 'boar', hp: 7500 }, 'duck'),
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
    waves: strongerWaves(OPENINGS.meadow, 125, { kind: 'mole', hp: 7500 }, 'duck'),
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
