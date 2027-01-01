import type { Wave } from './battle';
import { INITIAL_GOLD } from './game';
import { MAX_COLS, MAX_ROWS, OPEN_FIELD, cellIndex, type Cell, type Field } from './grid';
import { LONG_WAVES } from './longWaves';
import type { Perk } from './perk';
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
export function parseField(rows: readonly string[], perk?: Perk): Field {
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
    ...(perk && { perk }),
  };
}

/**
 * 3つ目からの庭の、Wave 1〜3の敵。庭の考えどころに合う敵を、初めから出す。数値は仮の値。
 * 数は広い庭と同じ12、18、32体（カエルを加えるWave 3は34体）にして、得られる資金を変えない。強さの決め方は docs/game.md にある。
 */
const OPENINGS = {
  // 安く延ばせる道を、小さな群れが埋める。
  rocks: [
    [['slime', 12, 60]],
    [['orc', 2, 600], ['slime', 10, 60], ['weasel', 6, 85]],
    [['orc', 3, 625], ['slime', 20, 60], ['weasel', 9, 140]],
  ],
  // 2つの隊に分かれて、花壇の前の塔を休ませない。
  beds: [
    [['goblin', 5, 65], ['goblin', 1, 65, 150], ['goblin', 6, 65]],
    [['goblin', 8, 95], ['shaman', 1, 50], ['goblin', 8, 95], ['shaman', 1, 50]],
    [['goblin', 10, 165], ['shaman', 1, 85], ['goblin', 10, 165], ['shaman', 1, 85], ['slime', 12, 55]],
  ],
  // 速いので、行きと帰りの両方で撃ちたい。
  uturn: [
    [['wolf', 12, 55]],
    [['snail', 3, 280], ['goblin', 6, 140], ['wolf', 9, 110]],
    [['snail', 4, 480], ['goblin', 6, 155], ['shaman', 1, 80], ['goblin', 6, 155], ['shaman', 1, 80], ['wolf', 16, 125]],
  ],
  // 短い道を、硬い敵がそのまま歩く。
  center: [
    [['orc', 2, 165], ['goblin', 10, 50]],
    [['orc', 3, 350], ['wolf', 15, 85]],
    [['orc', 5, 360], ['goblin', 9, 105], ['shaman', 1, 55], ['goblin', 9, 105], ['shaman', 1, 55], ['wolf', 9, 85]],
  ],
  // 細い道に、ハリネズミが詰まって続く。
  lane: [
    [['penguin', 6, 70], ['slime', 6, 40]],
    [['slime', 12, 90], ['penguin', 6, 130]],
    [['slime', 12, 90], ['shaman', 1, 135], ['slime', 12, 90], ['shaman', 1, 135], ['penguin', 8, 190]],
  ],
  // 資金が少ない初めは、間を空けて1体ずつ来る。
  sprout: [
    [['goblin', 12, 55, 50]],
    [['goblin', 5, 95], ['shaman', 1, 45], ['goblin', 5, 95], ['shaman', 1, 45], ['wolf', 6, 75]],
    [['goblin', 7, 155], ['shaman', 1, 80], ['goblin', 7, 155], ['shaman', 1, 80], ['slime', 6, 50], ['wolf', 12, 125]],
  ],
  // 池の庭なので、初めからカモが来る。
  pond: [
    [['duck', 4, 35], ['goblin', 8, 60]],
    [['duck', 6, 70], ['wolf', 12, 95]],
    [['goblin', 8, 155], ['duck', 8, 95], ['wolf', 16, 125]],
  ],
  // 花畑に入る前に止めにくい、追い抜く敵と硬い敵。
  meadow: [
    [['slime', 6, 25], ['bee', 6, 50]],
    [['orc', 4, 380], ['duck', 6, 70], ['bee', 8, 55]],
    [['orc', 4, 600], ['slime', 14, 60], ['duck', 6, 110], ['bee', 8, 145]],
  ],
} as const satisfies Partial<Record<StageId, Opening>>;

/** 3つ目からの庭の特徴。地形の考えどころと合わせて、ほかの庭と違う建て方を選ぶ理由にする。数値はすべて仮。 */
const PERKS = {
  rocks: { label: 'かぼちゃ砲が45G', costs: { cannon: 45 } },
  beds: { label: '霧吹きが35G', costs: { frost: 35 } },
  uturn: { label: 'どんぐりの射程+0.5', archerRange: 0.5 },
  center: { label: 'MPの回復が2倍', manaRegen: 2 },
  lane: { label: 'バラの垣を3つ持つ', stock: { thorn: 3 } },
  sprout: { label: 'どんぐりが20G', costs: { archer: 20 } },
  pond: { label: 'つむじ風が20MP', spellMana: { tornado: 20 } },
  meadow: { label: '塔の強化が約1/3の価格', upgradePercent: 33 },
} as const satisfies Partial<Record<StageId, Perk>>;

/** この順に進む。新しい地形は1つずつ加える。数値はすべて仮。 */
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
    ], PERKS.rocks),
    waves: strongerWaves(OPENINGS.rocks, 125, { kind: 'boar', hp: 6000 }, null, [
      { wolf: { kind: 'weasel', percent: 90 } }, { goblin: { kind: 'weasel', percent: 80 } }]),
  },
  {
    id: 'beds', name: '花壇の庭', hint: '中央の花壇には何も置けない', gold: INITIAL_GOLD,
    field: parseField([
      '....E.....',
      ...Array<string>(5).fill('..........'),
      ...Array<string>(3).fill('**********'),
      ...Array<string>(6).fill('..........'),
      '....C.....',
    ], PERKS.beds),
    waves: strongerWaves(OPENINGS.beds, 115, { kind: 'boar', hp: 6000 }, 'shaman'),
  },
  {
    id: 'uturn', name: '折り返しの庭', hint: '行きも帰りも撃てる場所を探す', gold: INITIAL_GOLD,
    field: parseField([
      '.E..#...C.',
      ...Array<string>(11).fill('....#.....'),
      ...Array<string>(4).fill('..........'),
    ], PERKS.uturn),
    waves: strongerWaves(OPENINGS.uturn, 150, { kind: 'boar', hp: 9000 }, 'shaman', [
      { orc: { kind: 'snail', percent: 95 } }, {}]),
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
    ], PERKS.center),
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
    ], PERKS.lane),
    waves: strongerWaves(OPENINGS.lane, 110, { kind: 'boar', hp: 8000 }, 'shaman', [
      { wolf: { kind: 'penguin', percent: 90 } }, { goblin: { kind: 'penguin', percent: 90 } }]),
  },
  {
    id: 'sprout', name: '芽吹きの庭', hint: '少ない資金で、最初の守りを決める', gold: 120,
    field: parseField([
      '.E........',
      ...Array<string>(14).fill('..........'),
      '........C.',
    ], PERKS.sprout),
    // 資金の差は最後まで残るので、初めは弱くし、増えた資金に合わせて強くする。
    waves: strongerWaves(OPENINGS.sprout, [130, 125], { kind: 'mole', hp: 7000 }, 'shaman'),
  },
  {
    id: 'pond', name: '水鳥の池', hint: '池の左右、どちらを通らせるか選ぶ', gold: INITIAL_GOLD,
    field: parseField([
      '....E.....',
      ...Array<string>(2).fill('..........'),
      ...Array<string>(9).fill('..~~~~~...'),
      ...Array<string>(3).fill('..........'),
      '....C.....',
    ], PERKS.pond),
    waves: strongerWaves(OPENINGS.pond, [115, 110], { kind: 'swan', hp: 8500 }, 'duck'),
  },
  {
    id: 'meadow', name: 'お花畑', hint: '花畑に入る前に、敵を止める', gold: INITIAL_GOLD,
    field: parseField([
      '.E........',
      ...Array<string>(9).fill('..........'),
      ...Array<string>(5).fill('**********'),
      // 温室の隣も花壇にする。塔を置けると、花畑の手前で止める庭にならない。
      '********C*',
    ], PERKS.meadow),
    waves: strongerWaves(OPENINGS.meadow, 125, { kind: 'mole', hp: 7500 }, 'duck', [
      { wolf: { kind: 'bee', percent: 90 } }, { goblin: { kind: 'bee', percent: 65 } }]),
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
