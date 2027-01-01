import { describe, expect, it } from 'vitest';
import { ENEMIES, createBattle, stepBattle, type EnemyKind } from '../src/core/battle';
import { FACILITY_COST, facilityCost, type FacilityKind, type TowerLevel } from '../src/core/facility';
import { applyAction, canAfford, cheapestUpgrade, createGame, startBuilding, type Action, type GameState } from '../src/core/game';
import { MAX_COLS, MAX_ROWS, OPEN_FIELD, cellAt, cellIndex, isInside, lineCells, type Cell, type Field } from '../src/core/grid';
import { NO_FACILITIES } from '../src/core/facility';
import { findPath, stepCount } from '../src/core/path';
import { nextSeed } from '../src/core/random';
import { GameSession } from '../src/core/session';
import { LONG_STAGE, STAGES, parseField, type Stage, type StageId } from '../src/core/stages';
import { starsOf } from '../src/core/stars';
import { WAVES } from '../src/core/waves';
import { cellCenter, computeBoardLayout, pointToCell } from '../src/game/boardLayout';
import { previewMarks } from '../src/game/previewMarks';
import { TapGesture, type PointerInput } from '../src/game/tapGesture';
import { defeatMessage, describeReward, nextUpgrade, previewReason, priceLabel, recordMessage, rejectMessage, spellCost, stageMessage } from '../src/ui/messages';
import { SavedRecords } from '../src/ui/savedRecords';
import { SavedStage } from '../src/ui/savedStage';
import { BASE_STATS, rewardOffers, type RewardId } from '../src/core/rewards';
import { ARCHER_ONLY, at, goNext, mustApply, row, seededRandom } from './helpers';

const stageOf = (id: StageId): Stage => STAGES.find((stage) => stage.id === id)!;
/** 勝てる配置で受け取る報酬。Wave 1から順に4つ。 */
const WINNING_REWARDS: readonly RewardId[] = ['archer-damage', 'archer-range', 'meteor-damage', 'archer-range'];
/** 温室が傷ついていてもいなくても、上の報酬が順に候補に出る番号。 */
const WINNING_SEED = Array.from({ length: 10_000 }, (_, seed) => seed).find((seed) => WINNING_REWARDS.every((id, wave) => (
  [18, 20].every((castleHp) => rewardOffers(seed, wave, { ...ARCHER_ONLY, castleHp }).includes(id)))))!;
const start = ({ field, gold }: Stage, seed = WINNING_SEED) => new GameSession(createGame(gold, field), seed, STAGES.find((s) => s.field === field)!);
const cellsOf = ({ cols, rows }: Field) => Array.from({ length: cols * rows }, (_, i) => at(i % cols, Math.floor(i / cols)));

describe('ステージの定義', () => {
  it.each(STAGES)('$name：広さは上限以内で、入口から城まで行け、最後のWaveだけにボスが出る', ({ field, waves }) => {
    expect(field.cols).toBeLessThanOrEqual(MAX_COLS);
    expect(field.rows).toBeLessThanOrEqual(MAX_ROWS);
    expect(findPath(field, new Set())).not.toBeNull();
    for (const fixed of [field.entrance, field.castle]) {
      expect(isInside(field, fixed)).toBe(true);
      expect(field.rocks.has(cellIndex(fixed)) || field.beds.has(cellIndex(fixed))).toBe(false);
    }
    expect(waves).toHaveLength(5);
    expect(waves.map(({ spawns }) => spawns.some(({ kind }) => ENEMIES[kind].boss))).toEqual([false, false, false, false, true]);
  });

  it('これまでの盤面は「広い庭」として、同じ広さ、資金、敵で残っている', () => {
    const { field, gold, waves } = stageOf('open');
    expect([field, gold, waves]).toEqual([OPEN_FIELD, 200, WAVES]);
    expect(createGame(gold, field)).toEqual(createGame());
  });

  it('図の形がおかしければ作れない', () => {
    expect(() => parseField(['E..', 'C.'])).toThrow();
    expect(() => parseField(['E..', '...'])).toThrow();
    expect(() => parseField(['E'.padEnd(11, '.'), 'C'.padEnd(11, '.')])).toThrow();
  });
});

describe('岩と花壇', () => {
  const field = parseField([
    'E....',
    '.###.',
    '*****',
    '.....',
    '....C',
  ]);
  const game = (gold = 200): GameState => createGame(gold, field);
  const KINDS: readonly FacilityKind[] = ['wall', 'archer', 'cannon', 'frost', 'thorn', 'ice', 'magic'];

  it('岩にはどの施設も置けず、撤去もできない。盤面も資金も変わらない', () => {
    const state = startBuilding({ ...game(), stock: { ...NO_FACILITIES, thorn: 1, ice: 1, magic: 1 } });
    for (const facility of KINDS) {
      expect(applyAction(state, { type: 'build', facility, cell: at(2, 1) })).toEqual({ ok: false, reason: 'rock' });
      expect(applyAction(state, { type: 'build', facility, cell: at(2, 2) })).toEqual({ ok: false, reason: 'bed' });
    }
    expect(applyAction(state, { type: 'remove', cell: at(2, 1) })).toEqual({ ok: false, reason: 'rock' });
    expect(applyAction(state, { type: 'remove', cell: at(2, 2) })).toEqual({ ok: false, reason: 'bed' });
    expect(applyAction(state, { type: 'remove', cell: at(0, 3) })).toEqual({ ok: false, reason: 'empty' });
    expect(rejectMessage('bed', { type: 'remove', cell: at(2, 2) })).toBe('花壇は撤去できません');
    expect([previewReason('bed'), previewReason('bed', true)]).toEqual(['花壇には置けない', '花壇は撤去できない']);
    expect([rejectMessage('rock'), rejectMessage('bed')]).toEqual(['岩は動かせません', '花壇には何も置けません']);
  });

  it('敵は岩を避け、花壇は通る', () => {
    const { path } = game();
    expect(path.some((cell) => field.rocks.has(cellIndex(cell)))).toBe(false);
    expect(path.some((cell) => field.beds.has(cellIndex(cell)))).toBe(true);
  });

  it('岩と壁を合わせて道がふさがる配置は拒否する', () => {
    const state = mustApply(game(), { type: 'build', facility: 'wall', cell: at(0, 1) });
    expect(applyAction(state, { type: 'build', facility: 'wall', cell: at(4, 1) })).toEqual({ ok: false, reason: 'blocked' });
  });

  it('なぞると岩と花壇だけを飛ばし、予告では飛ばすマスに✕を付ける。「戻す」1回で戻る', () => {
    const state = game();
    const column = lineCells(at(1, 0), at(1, 4));
    const action: Action = { type: 'build-line', facility: 'wall', cells: column };
    const result = applyAction(state, action);
    expect(previewMarks(column, result).map(({ mark }) => mark)).toEqual(['ok', 'cross', 'cross', 'ok', 'ok']);
    const built = mustApply(state, action);
    expect([[...built.facilities.keys()].map(cellAt), built.gold]).toEqual([[at(1, 0), at(1, 3), at(1, 4)], 185]);
    expect(mustApply(built, { type: 'undo' })).toMatchObject({ facilities: state.facilities, gold: 200, path: state.path, field });
    expect(mustApply(built, { type: 'reset' })).toEqual(state);
  });

  it('1マスだけ指しても、岩と花壇には✕を付ける', () => {
    for (const cell of [at(2, 1), at(2, 2)]) {
      expect(previewMarks([cell], applyAction(game(), { type: 'build', facility: 'wall', cell }))).toEqual([{ cell, mark: 'cross' }]);
    }
  });

  it('P2-4: 撤去で1マスだけ指しても、岩と花壇には✕を付ける。空き地は枠だけ、なぞればすべて✕', () => {
    const marks = (cells: readonly Cell[], action: Action) => previewMarks(cells, applyAction(game(), action)).map(({ mark }) => mark);
    const single = (cell: Cell) => marks([cell], { type: 'remove', cell });
    expect([single(at(2, 1)), single(at(2, 2)), single(at(0, 3))]).toEqual([['cross'], ['cross'], ['outline']]);
    const column = lineCells(at(1, 0), at(1, 4));
    const built = mustApply(game(), { type: 'build', facility: 'wall', cell: at(1, 3) });
    const result = applyAction(built, { type: 'remove-line', cells: column });
    expect(previewMarks(column, result).map(({ mark }) => mark)).toEqual(['cross', 'cross', 'cross', 'ok', 'cross']);
  });

  it('岩の配置を変えたランダムな300盤面で、岩を壁とみなした経路と一致する', () => {
    const random = seededRandom(11);
    let blocked = 0;
    for (let n = 0; n < 300; n++) {
      const rocks = new Set<number>();
      const walls = new Set<number>();
      for (let i = 0; i < 160; i++) {
        if (i === cellIndex(OPEN_FIELD.entrance) || i === cellIndex(OPEN_FIELD.castle)) continue;
        const roll = random();
        if (roll < 0.15) rocks.add(i);
        else if (roll < 0.3) walls.add(i);
      }
      const path = findPath({ ...OPEN_FIELD, rocks, beds: walls }, walls);
      expect(path).toEqual(findPath(OPEN_FIELD, new Set([...rocks, ...walls])));
      if (!path) blocked++;
    }
    expect(blocked).toBeGreaterThan(0);
    expect(blocked).toBeLessThan(300);
  });
});

describe('盤面の広さ', () => {
  it.each(STAGES)('$name：4つの画面で全体が収まり、どのマスも押した位置と一致する', ({ field }) => {
    // 390×844、375×667、390×664、320×568 の盤面の領域。
    for (const [width, height] of [[390, 660], [375, 483], [390, 480], [320, 388]] as const) {
      const layout = computeBoardLayout(field, width, height);
      expect(layout.left).toBeGreaterThanOrEqual(0);
      expect(layout.top).toBeGreaterThanOrEqual(0);
      expect(layout.left + layout.cellSize * field.cols).toBeLessThanOrEqual(width);
      expect(layout.top + layout.cellSize * field.rows).toBeLessThanOrEqual(height);
      for (const cell of cellsOf(field)) expect(pointToCell(layout, cellCenter(layout, cell))).toEqual(cell);
    }
  });

  it('狭い庭では、狭い庭の端までを盤内とみなす', () => {
    const { field } = stageOf('small');
    const input = (cell: Cell): PointerInput => ({
      field, id: 1, button: 0, wasTouch: true, wasCanceled: false, cell, position: { x: cell.x + 0.5, y: cell.y + 0.5 },
      inView: true, frame: '0,0', tracing: true, time: 0,
    });
    const drag = (from: Cell, to: Cell) => {
      const gesture = new TapGesture();
      gesture.down(input(from));
      return gesture.up(input(to));
    };
    expect(drag(at(5, 6), at(8, 6))).toEqual(row(6, 5, 7));
    expect(drag(at(5, 6), at(9, 6))).toBeNull();
    expect(applyAction(createGame(200, field), { type: 'build', facility: 'wall', cell: at(8, 6) })).toEqual({ ok: false, reason: 'outside' });
  });

  it('狭い庭の外には魔法を使えない', () => {
    const session = start(stageOf('small'));
    session.startBattle();
    session.toggleAim('meteor');
    session.tapCell(at(8, 5));
    expect([session.aiming, session.mana]).toEqual(['meteor', 50]);
    session.tapCell(at(7, 5));
    expect([session.aiming, session.mana]).toEqual([null, 0]);
  });
});

const MARKS: Readonly<Record<string, FacilityKind>> = { '#': 'wall', A: 'archer', C: 'cannon', F: 'frost' };

/** 図のとおりに建て直す。# は石壁、A は弓塔、C は砲塔、F は氷結塔。 */
function rebuild(session: GameSession, map: readonly (readonly [number, string])[]): void {
  const { state } = session;
  for (const index of state.facilities.keys()) session.dispatch({ type: 'remove', cell: cellAt(index) });
  for (const [y, line] of map) {
    [...line].forEach((mark, x) => {
      if (mark === '.') return;
      const facility = MARKS[mark]!;
      expect(session.dispatch({ type: 'build', facility, cell: at(x, y) })).toMatchObject({ ok: true });
    });
  }
}

function fight(session: GameSession): void {
  session.startBattle();
  for (let n = 0; session.phase === 'battle'; n++) {
    if (n > 20_000) throw new Error('戦闘が終わらない');
    session.tickBattle();
  }
}

/** 決めた報酬があれば選び、なければ最初の候補を受け取る。 */
function reward(session: GameSession): void {
  const { offers, waveNumber } = session;
  session.chooseReward(offers.find((id) => id === WINNING_REWARDS[waveNumber - 1]) ?? offers[0]!);
}

const WINNING: Readonly<Record<Exclude<StageId, 'open' | 'long'>, readonly (readonly (readonly [number, string])[])[]>> = {
  small: [
    [[6, '....A...'], [9, '####AAA.'], [10, '.....AA.']],
    [[8, '.AAAA###'], [10, '##AAAAA.']],
    [[5, '###AAA#.'], [7, '.#AAAAA#'], [9, '####AAA.'], [10, '.....A..']],
    [[2, '####AA#.'], [4, '.#AAAAA#'], [6, '#AAAAA#.'], [8, '.#AAAA##'], [10, '#######.']],
    [[2, '##AAAA#.'], [4, '.#AAAAA#'], [6, '#AAAAAA.'], [8, '.#AAAAA#'], [10, '####AA#.']],
  ],
  rocks: [
    [[2, '##AAAA#A#.'], [4, '.#.....###']],
    [[2, 'AAAAAAAAA.'], [4, '.A.....###']],
    [[12, '#AAAAAAAA.'], [14, '.AAAAAAA##']],
    [[8, '##AAAAAAA.'], [10, '.#.....AA#'], [12, '#AAAAAAAA.'], [14, '.#AAAA####']],
    [[7, '.AA.......'], [8, '#AAAAAAAA.'], [10, '.A.....AAA'], [12, 'AAAAAAAAA.'], [14, '.AAAAAAAA#']],
  ],
  beds: [
    [[11, '.....A....'], [14, '####AAAAA.']],
    [[12, '.AAAAA####'], [14, '#####AAAA.']],
    [[1, '.....#....'], [3, '.........#'], [5, '.....#....'], [9, '..#......#'], [10, '##.####...'], [11, '........A.'], [12, '..#AAAAAAA'], [13, '.#........'], [14, '....AAAAA.'], [15, '...#......']],
    [[0, '.......#..'], [2, '.....#....'], [4, '#.........'], [9, '#A.A......'], [10, '..A.AAA#A.'], [12, '..AAAAAAAA'], [13, '.#........'], [14, '...AAAAAA.'], [15, '...A......']],
    [[5, '.AAA######'], [9, 'AAAAAAAAA.'], [11, '.AAAAAAAAA'], [13, '##AAAAAAA.'], [14, '......AA..']],
  ],
  uturn: [
    [[9, '#A#...#A##'], [11, '.#AA.##A#.']],
    [[9, '#AA...AAA#'], [11, '.#AA.AAA#.']],
    [[4, '..#.......'], [6, '.....#....'], [8, 'AAA...AAA#'], [10, '.A.A.AAAA.'], [11, '..A..A.A..']],
    [[5, '#AA...AAA#'], [7, '.AAA.AAAA.'], [9, '#AA...AAAA'], [11, '.#AA.A#A#.']],
    [[1, '.###..AA##'], [3, '#AA..AAAA.'], [5, '.AAA..AAA#'], [7, '#AA..AAAA.'], [9, '.AAA..AAA#'], [11, '###..AAA#.']],
  ],
  center: [
    [[6, '####AAAAA.'], [8, '.##...####']],
    [[4, '####AAAAA.'], [6, '.AAA######'], [8, '###...###.']],
    [[0, '.#.......#'], [1, '.#...#....'], [2, '..##A.#AA.'], [4, '.##AAAAAAA'], [6, '##.##AAA..'], [7, '..#.....#.'], [13, '.....#....']],
    [[0, '...A......'], [1, '...#......'], [2, '.#..AAAAA.'], [3, '.#A.......'], [4, '...AAAAAAA'], [6, '..AA#AAA#.'], [7, '.A........'], [8, '#.....A.A.'], [14, '........#.'], [15, '.....#....']],
    [[0, '.....AAAA.'], [1, '...A......'], [2, '##AAAAAAA.'], [4, '.AAAAAAAAA'], [6, '###AAAAAA.'], [7, '......AAA.']],
  ],
  lane: [
    [[2, '.....CA...'], [3, 'F.........'], [5, '.C........']],
    [[0, 'A.........'], [5, 'AAAAAAAAA.']],
    [[8, '.AAAAAAAAA'], [11, '###AAAAAA.']],
    [[3, '..#.......'], [5, 'A...#.....'], [6, '........A.'], [9, '.A.AF.CCC.'], [11, '........A.'], [12, '.FCAAAF...'], [15, '...A..A...']],
    [[2, '....A.....'], [3, '......A.A.'], [6, '...AA..A..'], [7, '.A........'], [8, '.AAAAAAAAA'], [10, '........A.'], [11, 'AAAAAAAAA.'], [12, 'A.........'], [14, '....A...A.'], [15, 'A.A...A...']],
  ],
  sprout: [
    [[2, 'AAA.......'], [3, '..A.......']],
    [[9, 'AAAAAAA.A.'], [11, '.AA#######']],
    [[11, 'AAAAAAAAA.'], [13, '.AAAAAAAAA']],
    [[8, '#AAAAAA.##'], [10, '.AAAAAAA##'], [12, 'AAAAAAAAA.'], [14, '.AAAAAAA##']],
    [[6, '.AAAAAAAAA'], [8, 'AAAAAAAAA.'], [10, '.AAAAAAAAA'], [12, 'AAAAAAAAA.']],
  ],
  pond: [
    [[3, '##.....##.'], [5, '.........#'], [6, '.......#..'], [7, '........#.'], [9, '........#.'], [10, '.........#'], [12, '.......A..'], [13, '..#A.#.AA.'], [14, '....#..#..'], [15, '.#...#...#']],
    [[3, '.#........'], [4, '#.........'], [12, '......A...'], [13, '..AA..AA..'], [14, '..AAA..A#.'], [15, '.....#....']],
    [[0, '...A...#..'], [1, '.#..A#.#..'], [2, '..A....#..'], [3, '#.........'], [11, '........#.'], [12, '.AA.....A.'], [13, '.AA....AA.'], [14, '.A..#AA...'], [15, '...A.....#']],
    [[0, '...A.....A'], [1, '.A..#AAA..'], [2, '..A.....A.'], [3, '........A.'], [4, '#.......#.'], [6, '.......#..'], [7, '.#......#A'], [9, '........A.'], [10, '#.......A.'], [11, '........A.'], [12, '...A....A.'], [13, '.A#..AAA..'], [14, '....#A...#'], [15, '...A...#..']],
    [[0, '..#...A...'], [1, '..AA#.A.#.'], [2, '......A.A.'], [3, '........A.'], [4, 'A.......A.'], [5, '........#.'], [6, '........A.'], [7, 'A.......A.'], [8, '........A.'], [9, '........A.'], [10, '.A......A.'], [11, '.A......A.'], [12, '.A....A.A.'], [13, '.#.AA...A.'], [14, '.A.A.AAA..'], [15, '...A......']],
  ],
  meadow: [
    [[0, '..#.......'], [1, '...#......'], [2, '..#....#..'], [3, '..#...A.A.'], [4, '....#A.A..'], [5, '.#.#.....#'], [6, '#.#...###.']],
    [[1, '##ACC.....'], [2, '.....F....'], [3, '..#.......'], [4, '...A.A....'], [5, '.#..#.#...'], [6, '.......#..'], [7, '......#.#.'], [8, '...#.....#']],
    [[0, '#.........'], [1, '.#A.......'], [2, '...AA.....'], [3, '.A...AA...'], [4, '..AA...A..'], [5, '#...AA..#.'], [6, '..#...#...'], [7, '....#..A..'], [8, '.###.A..##'], [9, '......#...']],
    [[0, '...A......'], [1, '......A#..'], [2, '..#AAA....'], [3, 'AA...A.A##'], [4, '...A.A....'], [5, '..AA..AA..'], [6, '.#AAA..A#.'], [7, '.....A..#.'], [8, '.###..#...'], [9, '#...#..###']],
    [[0, '...#......'], [1, '....A.AAA.'], [2, 'AAA...A...'], [3, '...AAAA.A#'], [4, '.A...AA...'], [5, '..AA..AAA.'], [6, '#.AAA..AA.'], [7, '.....A..A.'], [8, '..##.A#...'], [9, '.#.....###']],
  ],
};

/** 広い庭で各Waveに使う行。どの行も1マスだけ空け、下から右端、左端と交互に空ける。 */
const OPEN_ROWS = [[14, 12], [14, 12], [14, 12, 10], [14, 12, 10, 8], [14, 12, 10, 8, 6]] as const;

/** 行を生け垣で埋め、残りの資金で中央に近いマスから弓塔に替えた図。 */
function openMap(gold: number, rows: readonly number[]): (readonly [number, string])[] {
  const cells = rows.flatMap((y, i) => (i % 2 === 0 ? row(y, 0, 8) : row(y, 1, 9)));
  const [wall, archer] = [FACILITY_COST.wall!, FACILITY_COST.archer!];
  const count = Math.floor((gold - cells.length * wall) / (archer - wall));
  const archers = new Set([...cells]
    .sort((a, b) => Math.abs(a.x - 4.5) - Math.abs(b.x - 4.5) || b.y - a.y || a.x - b.x)
    .slice(0, count).map(cellIndex));
  const filled = new Set(cells.map(cellIndex));
  return rows.map((y) => [y, row(y, 0, 9).map((cell) => {
    const index = cellIndex(cell);
    return archers.has(index) ? 'A' : filled.has(index) ? '#' : '.';
  }).join('')]);
}

describe('難しさ', () => {
  it.each(['small', 'rocks', 'beds', 'uturn', 'center', 'lane', 'sprout', 'pond', 'meadow'] as const)('%s：魔法を使わずに守り切れる配置がある', (id) => {
    const session = start(stageOf(id));
    WINNING[id].forEach((map, wave) => {
      rebuild(session, map);
      fight(session);
      if (wave < 4) reward(session);
    });
    expect([session.phase, session.battle?.outcome]).toEqual(['result', 'victory']);
    expect(session.cleared).toBe(true);
    expect(starsOf(session.castleHp)).toBe(3);
  });

  it('open：魔法を使わずに星3で守り切れる配置がある', () => {
    const session = start(stageOf('open'));
    OPEN_ROWS.forEach((rows, wave) => {
      rebuild(session, []);
      rebuild(session, openMap(session.state.gold, rows));
      fight(session);
      if (wave < 4) reward(session);
    });
    expect(session.cleared).toBe(true);
    expect(starsOf(session.castleHp)).toBe(3);
  });

  it.each(STAGES)('$name：何も建てなければ負ける', (stage) => {
    const session = start(stage);
    while (session.phase !== 'result') {
      fight(session);
      if (session.phase === 'reward') reward(session);
    }
    expect([session.battle?.outcome, session.cleared]).toEqual(['defeat', false]);
  });

  it('岩の庭は、岩を使うと同じ道のりを安く作れる', () => {
    const build = (stage: Stage) => {
      let state = createGame(stage.gold, stage.field);
      for (const y of [4, 7, 10]) {
        const cells = y === 7 ? row(y, 1, 9) : row(y, 0, 8);
        const result = applyAction(state, { type: 'build-line', facility: 'wall', cells });
        if (result.ok) state = result.state;
      }
      return state;
    };
    const rocky = build(stageOf('rocks'));
    const plain = build({ ...stageOf('rocks'), field: { ...stageOf('rocks').field, rocks: new Set() } });
    expect(stepCount(rocky.path)).toBe(stepCount(plain.path));
    expect([rocky.gold, plain.gold]).toEqual([140, 65]);
  });
});

/** 弓塔を並べ、魔法なしで全Waveを守り切る。 */
function clear(session: GameSession): void {
  const { id } = session.stage;
  if (id === 'open' || id === 'long') throw new Error('この庭の配置は用意していない');
  WINNING[id].forEach((map, wave) => {
    rebuild(session, map);
    fight(session);
    if (wave < 4) reward(session);
  });
  expect(session.cleared).toBe(true);
}

describe('後のステージの敵', () => {
  /** その庭だけの敵に替える種類と、替える前のHPに対する割合（%）。Wave 4と5の順。 */
  const LOCALS: Partial<Record<StageId, readonly Partial<Record<EnemyKind, readonly [EnemyKind, number]>>[]>> = {
    rocks: [{ wolf: ['weasel', 90] }, { goblin: ['weasel', 80] }],
    uturn: [{ orc: ['snail', 95] }, {}],
    lane: [{ wolf: ['penguin', 90] }, { goblin: ['penguin', 90] }],
    meadow: [{ wolf: ['bee', 90] }, { goblin: ['bee', 65] }],
  };

  const summary = (id: StageId) => stageOf(id).waves.map(({ spawns }) => spawns.map(({ kind, hp, tick }) => ({ kind, hp, tick })));
  const isBoss = ({ kind }: { kind: keyof typeof ENEMIES }) => ENEMIES[kind].boss !== undefined;

  it.each([['rocks', 125, 125, 'boar', 6000, null], ['beds', 115, 115, 'boar', 6000, 'shaman'], ['uturn', 150, 150, 'boar', 9000, 'shaman'],
    ['center', 110, 110, 'mole', 5000, 'shaman'], ['lane', 110, 110, 'boar', 8000, 'shaman'], ['sprout', 130, 125, 'mole', 7000, 'shaman'],
    ['pond', 115, 110, 'swan', 8500, 'duck'], ['meadow', 125, 125, 'mole', 7500, 'duck']] as const)(
    '%s：Wave 4と5は、広い庭の数と順番のまま。HPは約%i%%と%i%%、ボスは %s（HP %i）、加わる敵は %s', (id, fourth, fifth, boss, bossHp, guest) => {
      const waves = summary(id);
      expect([3, 4].map((w) => waves[w]!.filter(({ kind }) => kind === 'shaman').length)).toEqual([guest === 'shaman' ? 2 : 0, 0]);
      expect([3, 4].map((w) => waves[w]!.filter(({ kind }) => kind === 'duck').length)).toEqual(guest === 'duck' ? [4, 4] : [0, 0]);
      for (const [w, rate] of [[3, fourth], [4, fifth]] as const) {
        const base = WAVES[w]!.spawns;
        const wave = waves[w]!.filter(({ kind }) => kind !== 'shaman');
        expect(wave).toHaveLength(base.length);
        wave.forEach((spawn, n) => {
          const original = base[n]!;
          if (isBoss(spawn)) return expect([spawn.kind, spawn.hp]).toEqual([boss, bossHp]);
          const [kind, percent] = spawn.kind === 'duck' ? ['duck', 60] : LOCALS[id]?.[w - 3]![original.kind] ?? [original.kind, 100];
          expect([spawn.kind, spawn.kind === 'duck' ? original.kind : '']).toEqual([kind, kind === 'duck' ? 'goblin' : '']);
          expect(spawn.hp % 5).toBe(0);
          expect(Math.abs(spawn.hp - (original.hp * percent * rate) / 10_000)).toBeLessThanOrEqual(2.5);
        });
        if (guest === 'duck') expect(wave.findIndex(({ kind }) => kind === 'duck')).toBe(wave.map(({ kind }) => kind).lastIndexOf(LOCALS[id]?.[w - 3]!.goblin?.[0] ?? 'goblin') + 1);
        // カモの後だけ45刻み空け、ほかの間隔は広い庭と同じ。
        const gaps = (list: readonly { tick: number }[]) => list.slice(1).map(({ tick }, n) => tick - list[n]!.tick);
        if (guest !== 'shaman') expect(gaps(waves[w]!)).toEqual(gaps(base).map((gap, n) => (waves[w]![n]!.kind === 'duck' ? 45 : gap)));
      }
    });
});

describe('庭だけの敵', () => {
  it('イタチは岩の庭、カタツムリは折り返しの庭、ペンギンは細道の庭、ミツバチはお花畑、ハクチョウは水鳥の池だけに出る', () => {
    const places = (kind: EnemyKind) => [...STAGES, LONG_STAGE].flatMap(({ id, waves }) => (
      waves.some(({ spawns }) => spawns.some((spawn) => spawn.kind === kind)) ? [id] : []));
    expect((['weasel', 'snail', 'penguin', 'bee', 'swan'] as const).map(places)).toEqual([['rocks'], ['uturn'], ['lane'], ['meadow'], ['pond']]);
  });
});

describe('庭ごとの最初の3Wave', () => {
  /** 出てくる順の種類と数。間を空けた所で分ける。 */
  const line = (id: StageId, w: number) => {
    const { spawns } = stageOf(id).waves[w]!;
    return spawns.reduce<[string, number][]>((groups, { kind, tick }, n) => {
      const last = groups.at(-1);
      if (last?.[0] === kind && tick - spawns[n - 1]!.tick < 100) last[1]++;
      else groups.push([kind, 1]);
      return groups;
    }, []);
  };
  const LATER = STAGES.filter(({ id }) => id !== 'small' && id !== 'open');

  it('Wave 1と2は、どの2つの庭を比べても、種類か並びが違う', () => {
    for (const w of [0, 1]) {
      const lines = STAGES.map(({ id, waves }) => JSON.stringify([line(id, w), w === 0 && id === 'sprout' && waves[0]!.spawns[1]!.tick]));
      expect(new Set(lines).size, `Wave ${w + 1}`).toBe(STAGES.length);
    }
  });

  it('隣り合う庭のWave 1と2は、出る敵の種類が違う', () => {
    const kinds = (stage: Stage, w: number) => [...new Set(stage.waves[w]!.spawns.map(({ kind }) => kind))].sort().join();
    STAGES.slice(1).forEach((stage, n) => {
      // 小さな庭と広い庭は、遊び方を覚える庭なので、どちらもウサギから始まる。
      if (stage.id === 'open') return;
      for (const w of [0, 1]) expect(kinds(stage, w), `${stage.id} Wave ${w + 1}`).not.toBe(kinds(STAGES[n]!, w));
    });
  });

  it('倒して得られる資金は、広い庭と同じ。カエルを加えるWave 3だけ、2体分多い', () => {
    const goldOf = ({ spawns }: Stage['waves'][number]) => spawns.reduce((sum, { kind }) => {
      const { gold, brood } = ENEMIES[kind];
      return sum + gold + (brood ? ENEMIES[brood.kind].gold * brood.count : 0);
    }, 0);
    for (const { id, waves } of LATER) {
      const extra = ['rocks', 'pond', 'meadow'].includes(id) ? 0 : 10;
      expect(waves.slice(0, 3).map(goldOf), id).toEqual([60, 90, 160 + extra]);
    }
  });

  it('1Waveの種類は5つまでで、HPは5の倍数。1体のHPは、次のWaveで下がらない', () => {
    for (const { id, waves } of LATER) {
      const hpOf = (w: number) => new Map(waves[w]!.spawns.map(({ kind, hp }) => [kind, hp]));
      waves.forEach(({ spawns }) => {
        expect(new Set(spawns.map(({ kind }) => kind)).size).toBeLessThanOrEqual(5);
        expect(spawns.every(({ hp }) => hp % 5 === 0)).toBe(true);
      });
      for (const w of [1, 2, 3]) for (const [kind, hp] of hpOf(w)) expect(hp, `${id} Wave ${w + 1} ${kind}`).toBeGreaterThanOrEqual(hpOf(w - 1).get(kind) ?? 0);
    }
  });

  it.each(LATER.map(({ id }) => id as keyof typeof WINNING))('%s：最初の資金だけで、Wave 1を1体も通さずに守れる', (id) => {
    const session = start(stageOf(id));
    rebuild(session, WINNING[id][0]!);
    fight(session);
    expect([session.phase, session.castleHp]).toEqual(['reward', 20]);
  });
});

describe('カエルの並び', () => {
  it('Wave 4で、ウサギの列の真ん中と最後に付く。HPは庭の割合に合わせる', () => {
    const wave = (id: StageId) => stageOf(id).waves[3]!.spawns.filter(({ kind }) => kind === 'goblin' || kind === 'shaman');
    expect(wave('beds').map(({ kind }) => (kind === 'shaman' ? 'F' : '-')).join('')).toBe('------F------F');
    const hp = (id: StageId) => wave(id).find(({ kind }) => kind === 'shaman')!.hp;
    expect((['beds', 'uturn', 'center', 'lane', 'sprout'] as const).map(hp)).toEqual([160, 210, 155, 155, 180]);
  });
});

describe('庭の特徴', () => {
  const perkGame = (id: StageId, gold = stageOf(id).gold) => createGame(gold, stageOf(id).field);
  const build = (state: GameState, facility: FacilityKind, cell: Cell) => mustApply(state, { type: 'build', facility, cell });

  it('3つ目からの庭に1つずつ違う特徴があり、小さな庭、広い庭、長い守りにはない', () => {
    const labels = STAGES.map(({ field }) => field.perk?.label);
    expect(labels.slice(0, 2).concat(LONG_STAGE.field.perk?.label)).toEqual([undefined, undefined, undefined]);
    expect(new Set(labels.slice(2)).size).toBe(8);
    // マップの札で1行に収まる長さ。
    for (const label of labels.slice(2)) expect(label!.length).toBeLessThanOrEqual(12);
  });

  it.each([['rocks', 'cannon', 45, 'かぼちゃ砲が45G'], ['beds', 'frost', 35, '霧吹きが35G'], ['sprout', 'archer', 20, 'どんぐりが20G']] as const)(
    '%s：%s を%iGで建て、撤去すると同じ額が返る。価格の表示と説明も同じ値', (id, kind, cost, label) => {
      const game = perkGame(id);
      const built = build(game, kind, at(0, 5));
      expect(game.gold - built.gold).toBe(cost);
      expect(mustApply(built, { type: 'remove', cell: at(0, 5) }).gold).toBe(game.gold);
      expect([priceLabel(game, kind), game.field.perk!.label]).toEqual([`${cost}G`, label]);
      const poor = perkGame(id, cost - 1);
      const action = { type: 'build', facility: kind, cell: at(0, 5) } as const;
      expect([canAfford(poor, kind), canAfford(perkGame(id, cost), kind), applyAction(poor, action)]).toEqual([false, true, { ok: false, reason: 'insufficient-gold' }]);
      expect(rejectMessage('insufficient-gold', action, poor)).toContain(`は${cost}G`);
    });

  it('お花畑：強化が約1/3の価格で、撤去すると使った分だけ返る', () => {
    const game = perkGame('meadow', 1000);
    const costs = (['archer', 'cannon', 'frost'] as const).map((kind) => {
      const one = build(game, kind, at(5, 5));
      const two = mustApply(one, { type: 'upgrade', cell: at(5, 5) });
      const three = mustApply(two, { type: 'upgrade', cell: at(5, 5) });
      expect([cheapestUpgrade(one), nextUpgrade(one, at(5, 5))]).toEqual([one.gold - two.gold, { level: 2, cost: one.gold - two.gold }]);
      expect(mustApply(three, { type: 'remove', cell: at(5, 5) }).gold).toBe(1000);
      return [one.gold - two.gold, two.gold - three.gold];
    });
    expect(costs).toEqual([[20, 40], [30, 60], [25, 45]]);
  });

  it('折り返しの庭：射程が0.5長く始まり、報酬で2回伸ばせる。やり直しても同じ', () => {
    const session = start(stageOf('uturn'));
    expect(session.stats.archerRange).toBe(3);
    expect(describeReward('archer-range', session).effect).toBe('3 → 3.5（最大4）');
    const offered = (archerRange: number) => Array.from({ length: 200 }, (_, seed) => seed).some((seed) => rewardOffers(seed, 0, {
      ...ARCHER_ONLY, castleHp: 20, stats: { ...session.stats, archerRange }, perk: session.state.field.perk,
    }).includes('archer-range'));
    expect([offered(3.5), offered(4)]).toEqual([true, false]);
    while (session.phase !== 'result') { fight(session); if (session.phase === 'reward') session.chooseReward(session.offers[0]!); }
    session.retry();
    expect(session.stats.archerRange).toBe(3);
    session.selectStage(stageOf('open'));
    expect(session.stats.archerRange).toBe(2.5);
  });

  it('真ん中の温室：MPが毎秒4回復する。月見草の垣の分は変わらない', () => {
    const regen = (field: Field, facilities = new Map<number, FacilityKind>()) => createBattle(facilities, findPath(field, facilities)!, {
      field, stats: BASE_STATS, wave: WAVES[0]!, castleHp: 20, mana: 0,
    }).manaRegen;
    const { field } = stageOf('center');
    expect([regen(OPEN_FIELD), regen(field), regen(field, new Map([[0, 'magic']]))]).toEqual([2, 4, 5]);
  });

  it('細道の庭：初めからバラの垣を3つ持ち、Wave 1で置ける。売って資金にはできない', () => {
    const game = perkGame('lane');
    expect(game.stock).toEqual({ ...NO_FACILITIES, thorn: 3 });
    const placed = build(game, 'thorn', at(3, 2));
    expect([placed.gold, placed.stock.thorn]).toEqual([200, 2]);
    expect(mustApply(placed, { type: 'remove', cell: at(3, 2) })).toMatchObject({ gold: 200, stock: { thorn: 3 } });
  });

  it('水鳥の池：つむじ風だけが20MPになる', () => {
    const { field } = stageOf('pond');
    expect((['meteor', 'blizzard', 'tornado'] as const).map((kind) => [spellCost(kind, OPEN_FIELD), spellCost(kind, field)])).toEqual([[50, 50], [30, 30], [40, 20]]);
    const session = start(stageOf('pond'));
    session.startBattle();
    for (const left of [30, 10]) {
      session.toggleAim('tornado');
      session.tapCell(at(0, 0));
      expect(session.mana).toBe(left);
    }
    expect(session.canCast('tornado')).toBe(false);
  });

  it('始まるときの案内の2行目に、特徴を書く。特徴のない庭は1行', () => {
    expect(stageMessage(start(stageOf('rocks')))).toBe('ステージ3 岩の庭：動かせない岩を、生け垣の代わりに使う\n庭の特徴：かぼちゃ砲が45G');
    expect(stageMessage(start(stageOf('open')))).not.toContain('\n');
  });

  /** 同じ道のまま、どんぐり小屋の資金でできる守りを比べる。1体も通さない限界の、HPの割合（%）。 */
  const limit = (id: StageId, w: number, field: Field, facilities: Map<number, FacilityKind>, levels = new Map<number, TowerLevel>()) => {
    const survives = (percent: number) => {
      let battle = createBattle(facilities, findPath(field, facilities)!, {
        field, stats: { ...BASE_STATS, archerDamage: 13, archerRange: 3 }, castleHp: 20, mana: 0,
        wave: { spawns: stageOf(id).waves[w]!.spawns.map((spawn) => ({ ...spawn, hp: Math.round((spawn.hp * percent) / 100) })) },
      }, levels);
      while (battle.outcome === 'fighting' && battle.leaks === 0) battle = stepBattle(battle);
      return battle.leaks === 0;
    };
    let [low, high] = [1, 1000];
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (survives(middle)) low = middle; else high = middle;
    }
    return low;
  };
  const towersOf = (id: keyof typeof WINNING, w: number) => new Map(WINNING[id][w]!.flatMap(([y, line]) => (
    [...line].flatMap((mark, x) => (MARKS[mark] ? [[cellIndex(at(x, y)), MARKS[mark]!] as const] : [])))));

  it('岩の庭：群れのWaveでは、同じ資金のかぼちゃ砲がどんぐり小屋より強い。ボスのWaveでは弱い', () => {
    const { field } = stageOf('rocks');
    const swap = (w: number) => {
      const archers = towersOf('rocks', w);
      const spots = [...archers].filter(([, kind]) => kind === 'archer').map(([cell]) => cell);
      // どんぐり小屋の資金の中で、置けるだけのかぼちゃ砲に替え、残りは生け垣にする。
      const cannons = new Map(archers);
      const count = Math.floor((spots.length * (30 - 5)) / (45 - 5));
      const cost = (all: Map<number, FacilityKind>) => [...all.values()].reduce((sum, kind) => sum + facilityCost(kind, field.perk)!, 0);
      // 偏らないように、等しい間隔で置く。
      spots.forEach((cell, n) => cannons.set(cell, Math.floor(((n + 1) * count) / spots.length) > Math.floor((n * count) / spots.length) ? 'cannon' : 'wall'));
      expect(cost(cannons)).toBeLessThanOrEqual(cost(archers));
      expect(cost(cannons)).toBeGreaterThan(cost(archers) - 40);
      return [limit('rocks', w, field, archers), limit('rocks', w, field, cannons)] as const;
    };
    const [[archer, cannon], [bossArcher, bossCannon]] = [swap(2), swap(4)];
    expect(cannon / archer).toBeGreaterThan(1.2);
    expect(bossCannon / bossArcher).toBeLessThan(0.7);
  });
});

describe('新しい庭の地形', () => {
  it('折り返しの庭：仕切りの横からは越えられず、下まで行って戻る', () => {
    const { field } = stageOf('uturn');
    const path = findPath(field, new Set())!;
    expect([field.entrance.y, field.castle.y]).toEqual([0, 0]);
    expect(Math.max(...path.map(({ y }) => y))).toBe(12);
    expect(path.filter(({ x }) => x === 4).every(({ y }) => y >= 12)).toBe(true);
  });

  it('真ん中の温室：温室のとなりには何も置けず、入口からの道は花壇を通る', () => {
    const stage = stageOf('center');
    const { castle } = stage.field;
    for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1]] as const) {
      const cell = at(castle.x + dx, castle.y + dy);
      expect(applyAction(createGame(stage.gold, stage.field), { type: 'build', facility: 'wall', cell }).ok).toBe(false);
    }
    expect(stepCount(createGame(stage.gold, stage.field).path)).toBe(8);
  });
});

describe('細道の庭と芽吹きの庭', () => {
  it('細道の庭：道の幅は2マスで、片側をふさぐと、向かいには置けない', () => {
    const { field, gold } = stageOf('lane');
    const game = createGame(gold, field);
    expect(stepCount(game.path)).toBe(50);
    for (const y of [2, 5, 8, 11]) {
      for (let x = 2; x < 8; x++) {
        const one = mustApply(game, { type: 'build', facility: 'wall', cell: at(x, y) });
        // 真向かいだけでなく、斜め向かいも道をふさぐ。
        for (const dx of [-1, 0, 1]) {
          expect(applyAction(one, { type: 'build', facility: 'archer', cell: at(x + dx, y + 1) }), `${x + dx},${y + 1}`).toEqual({ ok: false, reason: 'blocked' });
        }
      }
    }
  });

  it('芽吹きの庭：120Gで始まり、ほかの庭は200Gのまま', () => {
    expect(STAGES.map(({ gold }) => gold)).toEqual([200, 200, 200, 200, 200, 200, 200, 120, 200, 200]);
    const session = start(stageOf('sprout'));
    session.dispatch({ type: 'build', facility: 'cannon', cell: at(0, 5) });
    session.dispatch({ type: 'build', facility: 'cannon', cell: at(0, 6) });
    expect(session.dispatch({ type: 'build', facility: 'wall', cell: at(0, 7) })).toEqual({ ok: false, reason: 'insufficient-gold' });
    session.dispatch({ type: 'reset' });
    expect(session.state.gold).toBe(120);
  });

  it.each(['lane', 'sprout', 'pond', 'meadow'] as const)('%s：同じ番号と同じ操作なら、等速でも2倍速でも同じ結果になる', (id) => {
    const play = (fast: boolean) => {
      const session = start(stageOf(id));
      if (fast) session.toggleSpeed();
      return WINNING[id].map((map, wave) => {
        rebuild(session, map);
        session.startBattle();
        while (session.phase === 'battle') session.advance(1000 / 60);
        const { tick, castleHp, kills, leaks, mana } = session.battle!;
        const result = { tick, castleHp, kills, leaks, mana, offers: session.phase === 'reward' ? session.offers : [] };
        if (wave < 4) reward(session);
        return result;
      });
    };
    const first = play(false);
    expect(play(false)).toEqual(first);
    expect(play(true)).toEqual(first);
  });
});

describe('水鳥の池とお花畑', () => {
  it('水鳥の池：左の道をふさぐと右へ回り、両方はふさげない', () => {
    const { field, gold } = stageOf('pond');
    const game = createGame(gold, field);
    expect(stepCount(game.path)).toBe(21);
    const sideOf = (state: typeof game) => (state.path.some(({ x, y }) => y === 6 && x < 2) ? 'left' : 'right');
    const left = [at(0, 6), at(1, 6)].reduce((state, cell) => mustApply(state, { type: 'build', facility: 'wall', cell }), game);
    const right = [at(7, 6), at(8, 6), at(9, 6)].reduce((state, cell) => mustApply(state, { type: 'build', facility: 'wall', cell }), game);
    expect([sideOf(left), sideOf(right)]).toEqual(['right', 'left']);
    const almost = [at(7, 6), at(8, 6)].reduce((state, cell) => mustApply(state, { type: 'build', facility: 'wall', cell }), left);
    expect(applyAction(almost, { type: 'build', facility: 'wall', cell: at(9, 6) })).toEqual({ ok: false, reason: 'blocked' });
  });

  it('池には置けず、撤去も魔法以外の操作もできない。理由は岩と区別する', () => {
    const { field, gold } = stageOf('pond');
    const game = createGame(gold, field);
    expect([field.ponds!.size, field.rocks]).toEqual([45, field.ponds]);
    expect(applyAction(game, { type: 'build', facility: 'archer', cell: at(4, 6) })).toEqual({ ok: false, reason: 'pond' });
    expect(applyAction(game, { type: 'remove', cell: at(4, 6) })).toEqual({ ok: false, reason: 'pond' });
    expect([rejectMessage('pond'), rejectMessage('pond', { type: 'remove', cell: at(4, 6) })]).toEqual(['池には何も置けません', '池は動かせません']);
    expect([previewReason('pond'), previewReason('pond', true)]).toEqual(['池には置けない', '池は動かせない']);
    // なぞったときは、池を飛ばして残りに置く。
    const line = mustApply(game, { type: 'build-line', facility: 'wall', cells: row(6, 0, 8) });
    expect([...line.facilities.keys()]).toEqual([at(0, 6), at(1, 6), at(7, 6), at(8, 6)].map(cellIndex));
  });

  it('お花畑：上の10行より先には何も置けず、敵は通れる', () => {
    const { field, gold } = stageOf('meadow');
    const game = createGame(gold, field);
    expect([stepCount(game.path), field.beds.size]).toEqual([22, 59]);
    for (const cell of cellsOf(field).filter(({ x, y }) => y >= 10 && !(y === 15 && x === 8))) {
      expect(applyAction(game, { type: 'build', facility: 'wall', cell })).toEqual({ ok: false, reason: 'bed' });
    }
  });
});

describe('ステージの進み方', () => {
  it('小さな庭、広い庭、岩の庭、花壇の庭、折り返しの庭、真ん中の温室、細道の庭、芽吹きの庭、水鳥の池、お花畑の順に進む', () => {
    expect(STAGES.map(({ id }) => id)).toEqual(['small', 'open', 'rocks', 'beds', 'uturn', 'center', 'lane', 'sprout', 'pond', 'meadow']);
    expect(STAGES.map((stage) => start(stage).nextStage?.id)).toEqual(['open', 'rocks', 'beds', 'uturn', 'center', 'lane', 'sprout', 'pond', 'meadow', undefined]);
  });

  it('クリアすると、配置、資金、報酬、HP、MPを持ち越さず、次のステージのWave 1から始まる', () => {
    const session = start(stageOf('small'));
    clear(session);
    const { seed } = session;
    const changes: string[] = [];
    session.subscribe((event) => event.type === 'scene' && changes.push(event.change));
    goNext(session);
    const { field, gold } = stageOf('open');
    expect(session.state).toEqual(createGame(gold, field));
    expect([session.stage.id, session.waveNumber, session.castleHp, session.mana, session.phase, session.cleared])
      .toEqual(['open', 1, 20, 50, 'build', false]);
    expect(session.stats).toEqual(start(stageOf('open')).stats);
    expect(session.seed).toBe(nextSeed(seed));
    // 前のステージの配置へは戻れない。
    session.retry();
    expect([session.stage.id, changes]).toEqual(['open', ['select']]);
  });

  it('最後のステージには、次のステージがない', () => {
    const session = start(stageOf('meadow'));
    clear(session);
    expect(session.nextStage).toBeNull();
  });

  it('クリアした後に「もう一度」を選ぶと、同じステージのWave 1に戻る', () => {
    const session = start(stageOf('rocks'));
    clear(session);
    session.retry();
    expect([session.stage.id, session.waveNumber, session.phase]).toEqual(['rocks', 1, 'build']);
  });

  it('P2-2: 続けてやり直しても1回分だけ戻り、番号も、建て直した配置もそのまま残る', () => {
    const session = start(stageOf('open'), 84);
    const lose = () => {
      session.startBattle();
      while (session.phase === 'battle') session.tickBattle();
    };
    lose();
    const changes: string[] = [];
    session.subscribe((event) => event.type === 'scene' && changes.push(event.change));
    session.retry();
    session.dispatch({ type: 'build', facility: 'wall', cell: at(0, 1) });
    const { state } = session;
    session.retry();
    expect([session.seed, changes]).toEqual([nextSeed(84), ['retry']]);
    expect(session.state).toBe(state);
    // 再び出撃した後は、その配置でやり直せる。
    lose();
    session.retry();
    expect([session.seed, session.state]).toEqual([nextSeed(nextSeed(84)), state]);
  });

  it('特殊壁を選んだまま進むと石壁に戻り、ほかの選択は保つ', () => {
    for (const [tool, expected] of [['thorn', 'wall'], ['cannon', 'cannon'], ['remove', 'remove']] as const) {
      const session = start(stageOf('small'));
      clear(session);
      session.setTool(tool);
      goNext(session);
      expect(session.tool).toBe(expected);
    }
  });
});

/** 負けない盤面にして、今のステージを終わりまで進める。hp を渡すと、温室のHPをその値にしておく。 */
function win(session: GameSession, hp?: number): void {
  const { cols, rows } = session.state.field;
  while (session.phase !== 'result') {
    const cells = Array.from({ length: cols * rows }, (_, i) => at(i % cols, Math.floor(i / cols)));
    // 決着までの速さは確かめたいことではないので、資金を足して塔で囲む。
    Object.assign(session.state, { gold: 100_000 });
    // 入口から温室までが近い庭でも守れるように、先に道を折り返す。置けないマスは飛ばされる。
    for (const { x, y } of cells) {
      if (y % 2 === 0 && x !== (y % 4 === 0 ? 0 : cols - 1)) session.dispatch({ type: 'build', facility: 'wall', cell: at(x, y) });
    }
    for (const cell of cells) {
      if (!session.state.path.some((step) => step.x === cell.x && step.y === cell.y)) {
        session.dispatch({ type: 'build', facility: 'archer', cell });
      }
    }
    // 池の横のように、道をあまり延ばせない庭でも守れるように、塔を最大まで強化する。
    for (let level = 1; level < 3; level++) {
      Object.assign(session.state, { gold: 100_000 });
      session.dispatch({ type: 'upgrade-line', cells });
    }
    if (hp === undefined) fight(session);
    else {
      session.startBattle();
      Object.assign(session.battle!, { castleHp: hp });
      while (session.phase === 'battle') session.tickBattle();
    }
    if (session.phase === 'reward') reward(session);
  }
  expect(session.cleared).toBe(true);
}

describe('進んだステージの保存', () => {
  /** 複数のタブが共有する保存先。書き込みの順番も残す。 */
  function memory(initial: string | null = null) {
    let value = initial;
    const writes: string[] = [];
    const store = { getItem: () => value, setItem: (_: string, next: string) => { value = next; writes.push(next); } };
    return { writes, value: () => value, store: () => store };
  }
  /** 保存されたステージから開いた1つのタブ。 */
  function open(shared: { store: () => Pick<Storage, 'getItem' | 'setItem'> }): GameSession {
    const saved = new SavedStage(shared.store);
    const session = start(saved.load());
    saved.follow(session);
    return session;
  }
  const winAndGo = (session: GameSession) => { win(session); goNext(session); };

  it('保存したステージから始まる。記録がないか、知らない名前なら最初から', () => {
    for (const [value, id] of [[null, 'small'], ['1:rocks', 'rocks'], ['12:beds', 'beds'], ['1:center', 'center'], ['1:unknown', 'small'], ['rocks', 'small'], ['', 'small']] as const) {
      expect(new SavedStage(memory(value).store).load().id).toBe(id);
    }
  });

  it('クリアするたびに次のステージを1回だけ保存し、最後の後は最初に戻る', () => {
    const shared = memory();
    const session = open(shared);
    for (const _ of STAGES) winAndGo(session);
    expect(shared.writes).toEqual(['1:open', '1:rocks', '1:beds', '1:uturn', '1:center', '1:lane', '1:sprout', '1:pond', '1:meadow', '2:small']);
    winAndGo(session);
    expect(shared.value()).toBe('2:open');
  });

  it('負けたときは保存せず、クリア後にやり直しても記録は戻らない', () => {
    const shared = memory('1:open');
    const session = open(shared);
    session.startBattle();
    while (session.phase === 'battle') session.tickBattle();
    expect([session.cleared, shared.writes]).toEqual([false, []]);
    session.retry();
    win(session);
    session.retry();
    expect(shared.value()).toBe('1:rocks');
    win(session);
    expect(shared.value()).toBe('1:rocks');
  });

  it('P2-1: 古いタブでクリアしても、別のタブで進めた記録を戻さない', () => {
    const shared = memory();
    const [a, b] = [open(shared), open(shared)];
    winAndGo(a);
    winAndGo(a);
    expect(shared.value()).toBe('1:rocks');
    winAndGo(b);
    expect(shared.value()).toBe('1:rocks');
    // 追い付くまでは待ち、追い越したら、また保存する。
    winAndGo(b);
    winAndGo(b);
    expect(shared.value()).toBe('1:beds');
  });

  it('P2-3: 別のタブに追い付いた後は、次の周も続けて保存する', () => {
    const shared = memory();
    const a = open(shared);
    winAndGo(a);
    winAndGo(a);
    const b = open(shared);
    winAndGo(a);
    const reopened = () => new SavedStage(shared.store).load().id;
    expect(reopened()).toBe('beds');
    winAndGo(b);
    expect(reopened()).toBe('beds');
    for (const id of ['uturn', 'center', 'lane', 'sprout', 'pond', 'meadow', 'small', 'open', 'rocks']) {
      winAndGo(b);
      expect(reopened()).toBe(id);
    }
  });

  it('P2-4: 書き込みが1回失敗しても、次のクリアからまた保存する', () => {
    const shared = memory();
    const session = open(shared);
    winAndGo(session);
    winAndGo(session);
    let broken = true;
    const { setItem } = shared.store();
    shared.store().setItem = (key, value) => {
      if (broken) throw new Error('書き込めない');
      setItem(key, value);
    };
    winAndGo(session);
    broken = false;
    const reopened = () => new SavedStage(shared.store).load().id;
    expect(reopened()).toBe('rocks');
    winAndGo(session);
    expect(reopened()).toBe('uturn');
    winAndGo(session);
    expect(reopened()).toBe('center');
  });

  it('前の周に残ったタブでクリアしても、次の周の記録を戻さない', () => {
    const shared = memory();
    const first = open(shared);
    winAndGo(first);
    winAndGo(first);
    const [a, b] = [open(shared), open(shared)];
    for (let i = 0; i < STAGES.length - 1; i++) winAndGo(b);
    const reopened = () => new SavedStage(shared.store).load().id;
    expect(reopened()).toBe('open');
    winAndGo(a);
    expect(shared.value()).toBe('2:open');
    // マップで次の庭を選んだ後は、記録と同じ周で数えるので、クリアすると記録より先へ進む。
    winAndGo(a);
    expect(shared.value()).toBe('2:uturn');
    // 開き直しても、何周目かを引き継ぐ。
    winAndGo(open(shared));
    expect(shared.value()).toBe('2:center');
  });

  it('P2-5: 保存の前に記録を読めなかったら、その回は書かずに今の記録を残す', () => {
    const shared = memory('1:rocks');
    const [a, b] = [open(shared), open(shared)];
    for (let i = 0; i < STAGES.length - 1; i++) winAndGo(b);
    expect(shared.value()).toBe('2:open');
    const store = shared.store();
    const { getItem, setItem } = store;
    let writes = 0;
    store.setItem = (key, value) => {
      writes++;
      setItem(key, value);
    };
    store.getItem = () => {
      throw new Error('読めない');
    };
    winAndGo(a);
    expect(writes).toBe(0);
    store.getItem = getItem;
    expect(shared.value()).toBe('2:open');
    // 読めるようになった後は、記録を追い越したところからまた保存する。
    winAndGo(a);
    expect(shared.value()).toBe('2:open');
    winAndGo(a);
    expect(shared.value()).toBe('2:center');
  });

  it('P2-7: 0周目の記録は使わず、大きな周でも書いた記録を読み戻せる', () => {
    for (const broken of ['0:rocks', '000:rocks', '01:rocks', '-1:rocks', '1.5:rocks', `${'9'.repeat(400)}:rocks`]) {
      const shared = memory(broken);
      const session = open(shared);
      expect(session.stage.id, broken).toBe('small');
      winAndGo(session);
      expect(shared.value(), broken).toBe('1:open');
    }
    const shared = memory('999999:meadow');
    const session = open(shared);
    winAndGo(session);
    winAndGo(session);
    expect(shared.value()).toBe('1000000:open');
    const reopened = open(shared);
    expect(reopened.stage.id).toBe('open');
    winAndGo(reopened);
    expect(shared.value()).toBe('1000000:rocks');
  });

  it('保存を使えない端末でも、最初のステージから続けて遊べる', () => {
    const session = open({ store: () => { throw new Error('使えない'); } });
    winAndGo(session);
    expect(session.stage.id).toBe('open');
  });
});

describe('庭ごとの記録', () => {
  const key = (id: StageId) => `maze-fortress.best.${id}`;
  /** 複数のタブが共有する保存先。 */
  function memory(initial: Record<string, string> = {}) {
    const values = new Map(Object.entries(initial));
    const store = {
      getItem: (name: string) => values.get(name) ?? null,
      setItem: (name: string, value: string) => { values.set(name, value); },
    };
    return { values, store, open: () => store };
  }
  /** 温室のHPを hp にしてクリアする。 */
  function clearWith(session: GameSession, hp: number): void {
    win(session, hp);
    expect(session.castleHp).toBe(hp);
  }
  function follow(open: () => Pick<Storage, 'getItem' | 'setItem'>, id: StageId = 'small') {
    const records = new SavedRecords(open);
    const session = start(stageOf(id));
    records.follow(session);
    return { records, session };
  }

  it('クリアしたときの残りHPを残し、最高を超えたときだけ更新する', () => {
    const shared = memory();
    const { records, session } = follow(shared.open);
    expect([records.best('small'), records.latest]).toEqual([null, null]);
    const results = [12, 9, 12, 15].map((hp) => {
      clearWith(session, hp);
      const { latest } = records;
      session.retry();
      expect(records.latest).toBeNull();
      return [latest, shared.values.get(key('small'))];
    });
    expect(results).toEqual([
      [{ hp: 12, previous: null, saved: true }, '12'],
      [{ hp: 9, previous: 12, saved: true }, '12'],
      [{ hp: 12, previous: 12, saved: true }, '12'],
      [{ hp: 15, previous: 12, saved: true }, '15'],
    ]);
    expect(new SavedRecords(shared.open).best('small')).toBe(15);
  });

  it('庭ごとに分けて残し、次の庭へ進むと前の結果は消える', () => {
    const shared = memory();
    const { records, session } = follow(shared.open);
    clearWith(session, 12);
    goNext(session);
    expect(records.latest).toBeNull();
    clearWith(session, 7);
    expect(records.latest).toEqual({ hp: 7, previous: null, saved: true });
    expect([...shared.values]).toEqual([[key('small'), '12'], [key('open'), '7']]);
  });

  it('途中のWaveを守っただけのときと、負けたときは残さない', () => {
    const shared = memory();
    const { records, session } = follow(shared.open);
    rebuild(session, WINNING.small[0]!);
    fight(session);
    expect(session.phase).toBe('reward');
    expect(shared.values.size).toBe(0);
    const lost = follow(shared.open);
    while (lost.session.phase !== 'result') {
      fight(lost.session);
      if (lost.session.phase === 'reward') reward(lost.session);
    }
    expect([lost.session.cleared, lost.records.latest, records.latest, shared.values.size]).toEqual([false, null, null, 0]);
  });

  it('決着後にほかの通知が来ても、同じクリアを2回数えない', () => {
    const { records, session } = follow(memory().open);
    clearWith(session, 12);
    session.toggleSpeed();
    expect(records.latest).toEqual({ hp: 12, previous: null, saved: true });
  });

  it('別のタブで伸びた記録を下げず、比べる相手にも使う', () => {
    const shared = memory();
    const [a, b] = [follow(shared.open), follow(shared.open)];
    clearWith(a.session, 16);
    clearWith(b.session, 11);
    expect(b.records.latest).toEqual({ hp: 11, previous: 16, saved: true });
    expect([shared.values.get(key('small')), b.records.best('small')]).toEqual(['16', 16]);
  });

  it('壊れた記録はその庭だけ「なし」とみなし、次のクリアで直す', () => {
    for (const broken of ['', '0', '21', '-3', '1.5', '012', 'abc', '9'.repeat(400)]) {
      const shared = memory({ [key('small')]: broken, [key('open')]: '20' });
      const { records, session } = follow(shared.open);
      expect([records.best('small'), records.best('open')], broken).toEqual([null, 20]);
      clearWith(session, 3);
      expect(shared.values.get(key('small')), broken).toBe('3');
    }
  });

  it('読めないときは今の記録を上書きせず、読めるようになったら比べ直す', () => {
    const shared = memory({ [key('small')]: '18' });
    const { records, session } = follow(shared.open);
    const { getItem } = shared.store;
    shared.store.getItem = () => { throw new Error('読めない'); };
    clearWith(session, 5);
    expect([records.latest?.saved, records.best('small'), shared.values.get(key('small'))]).toEqual([false, 5, '18']);
    shared.store.getItem = getItem;
    expect(records.best('small')).toBe(18);
  });

  it('レビューP2-1: 最初の1回だけ読めなくても、読み直した記録と比べる', () => {
    for (const [hp, message, value] of [[5, '最高は18', '18'], [20, '記録更新！（前は18）', '20']] as const) {
      const shared = memory({ [key('small')]: '18' });
      const { records, session } = follow(shared.open);
      const { getItem, setItem } = shared.store;
      let reads = 0;
      let writes = 0;
      shared.store.getItem = (name) => {
        if (reads++ === 0) throw new Error('1回だけ読めない');
        return getItem(name);
      };
      shared.store.setItem = (name, next) => { writes++; setItem(name, next); };
      clearWith(session, hp);
      expect(recordMessage(hp, records.latest)).toBe(message);
      expect([shared.values.get(key('small')), writes]).toEqual([value, hp > 18 ? 1 : 0]);
    }
  });

  it('書けなかった記録も開いている間は残り、次のクリアで高い方を書く', () => {
    const shared = memory();
    const { records, session } = follow(shared.open);
    const { setItem } = shared.store;
    shared.store.setItem = () => { throw new Error('書けない'); };
    clearWith(session, 17);
    expect([records.latest?.saved, records.best('small'), shared.values.size]).toEqual([false, 17, 0]);
    shared.store.setItem = setItem;
    session.retry();
    clearWith(session, 4);
    expect(shared.values.get(key('small'))).toBe('17');
  });

  it('保存を使えない端末でも遊べる', () => {
    const { records, session } = follow(() => { throw new Error('使えない'); });
    clearWith(session, 10);
    expect([records.best('small'), records.latest?.saved]).toEqual([10, false]);
  });

  it('決着の画面で、初めて、更新、届かない、保存できない、記録しないを区別する', () => {
    expect(recordMessage(12, { hp: 12, previous: null, saved: true })).toBe('初めての記録');
    expect(recordMessage(15, { hp: 15, previous: 12, saved: true })).toBe('記録更新！（前は12）');
    expect(recordMessage(12, { hp: 12, previous: 12, saved: true })).toBe('最高は12');
    expect(recordMessage(9, { hp: 9, previous: 12, saved: true })).toBe('最高は12');
    expect(recordMessage(9, { hp: 9, previous: null, saved: false })).toBe('記録を保存できませんでした');
    expect(recordMessage(9, null)).toBe('確認用なので記録しません');
  });

  it('負けたときは、守り切れなかったWaveと、あればその庭の最高記録を出す', () => {
    expect(defeatMessage(4, null)).toBe('Wave 4を守り切れませんでした');
    expect(defeatMessage(1, 12)).toBe('Wave 1を守り切れませんでした（最高記録はHP 12）');
  });
});
