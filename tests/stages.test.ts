import { describe, expect, it } from 'vitest';
import { ENEMIES } from '../src/core/battle';
import type { FacilityKind } from '../src/core/facility';
import { applyAction, createGame, startBuilding, type Action, type GameState } from '../src/core/game';
import { MAX_COLS, MAX_ROWS, OPEN_FIELD, cellAt, cellIndex, isInside, lineCells, type Cell, type Field } from '../src/core/grid';
import { NO_FACILITIES } from '../src/core/facility';
import { findPath, stepCount } from '../src/core/path';
import { nextSeed } from '../src/core/random';
import { rewardOffers } from '../src/core/rewards';
import { GameSession } from '../src/core/session';
import { STAGES, parseField, type Stage, type StageId } from '../src/core/stages';
import { WAVES } from '../src/core/waves';
import { cellCenter, computeBoardLayout, pointToCell } from '../src/game/boardLayout';
import { previewMarks } from '../src/game/previewMarks';
import { TapGesture, type PointerInput } from '../src/game/tapGesture';
import { previewReason, rejectMessage } from '../src/ui/messages';
import { at, mustApply, row, seededRandom } from './helpers';

const stageOf = (id: StageId): Stage => STAGES.find((stage) => stage.id === id)!;
const start = ({ field, gold }: Stage, seed = 0) => new GameSession(createGame(gold, field), seed, STAGES.find((s) => s.field === field)!);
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
      inView: true, tracing: true, time: 0,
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

/** 図のとおりに建て直す。# は石壁、A は弓塔。 */
function rebuild(session: GameSession, map: readonly (readonly [number, string])[]): void {
  const { state } = session;
  for (const index of state.facilities.keys()) session.dispatch({ type: 'remove', cell: cellAt(index) });
  for (const [y, line] of map) {
    [...line].forEach((mark, x) => {
      if (mark === '.') return;
      const facility = mark === '#' ? 'wall' : 'archer';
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

/** 弓塔の強化を優先し、なければ最初の候補を受け取る。 */
function reward(session: GameSession): void {
  const { offers } = session;
  session.chooseReward(offers.find((id) => id === 'archer-damage') ?? offers.find((id) => id === 'archer-range') ?? offers[0]!);
}

const WINNING: Readonly<Record<'small' | 'rocks' | 'beds', readonly (readonly (readonly [number, string])[])[]>> = {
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
    [[10, '####AAAA#.'], [12, '.#AAAAAAA#'], [14, '######AA#.']],
    [[9, '...A......'], [10, '##AAAAAAA.'], [12, '.AAAAAAAAA'], [14, '####AAAAA.']],
    [[5, '.AAA######'], [9, 'AAAAAAAAA.'], [11, '.AAAAAAAAA'], [13, '##AAAAAAA.'], [14, '......AA..']],
  ],
};

describe('難しさ', () => {
  it.each(['small', 'rocks', 'beds'] as const)('%s：魔法を使わずに守り切れる配置がある', (id) => {
    const session = start(stageOf(id));
    WINNING[id].forEach((map, wave) => {
      rebuild(session, map);
      fight(session);
      if (wave < 4) reward(session);
    });
    expect([session.phase, session.battle?.outcome]).toEqual(['result', 'victory']);
    expect(session.recordOf(id)).toBe(session.castleHp);
  });

  it.each(STAGES)('$name：何も建てなければ負ける', (stage) => {
    const session = start(stage);
    while (session.phase !== 'result') {
      fight(session);
      if (session.phase === 'reward') reward(session);
    }
    expect([session.battle?.outcome, session.recordOf(stage.id)]).toEqual(['defeat', undefined]);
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

/** 入口の右隣の列に弓塔を並べ、Wave 1を守って報酬選びまで進める。 */
function defend(session: GameSession): void {
  const x = session.state.field.entrance.x + 1;
  for (let y = 2; y <= 7; y++) session.dispatch({ type: 'build', facility: 'archer', cell: at(x, y) });
  fight(session);
  // 負けると候補が空になり、比べても違いが分からない。
  expect(session.phase).toBe('reward');
  expect(session.offers).toHaveLength(3);
}

describe('ステージの切り替え', () => {
  it.each(STAGES)('P2-3: 出撃前に$nameを選んでも、URLで直接開いても、同じ番号なら同じ報酬が出る', (stage) => {
    const offersOf = (session: GameSession) => {
      defend(session);
      return [session.seed, session.offers];
    };
    const direct = new GameSession(createGame(stage.gold, stage.field), 84, stage);
    const listed = start(STAGES[0]!, 84);
    // 別の庭を経由しても、試しに建てても、出撃するまでは番号を使っていない。
    listed.enterStage(stageOf('beds'));
    listed.tapCell(at(0, 1));
    listed.enterStage(stage);
    expect(offersOf(listed)).toEqual(offersOf(direct));
    expect(direct.seed).toBe(84);
  });

  it('番号は、出撃して使ったときだけ1つ進む。やり直しを挟んでも、直接移っても同じ', () => {
    const played = (leave: (session: GameSession) => void) => {
      const session = start(stageOf('open'), 84);
      session.startBattle();
      leave(session);
      session.enterStage(stageOf('beds'));
      session.enterStage(stageOf('small'));
      const { seed } = session;
      defend(session);
      return [seed, session.offers];
    };
    const lose = (session: GameSession) => {
      while (session.phase === 'battle') session.tickBattle();
      expect(session.battle?.outcome).toBe('defeat');
    };
    const next = nextSeed(84);
    const expected = [next, rewardOffers(next, 0)];
    expect(played(lose)).toEqual(expected);
    expect(played((session) => { lose(session); session.retry(); })).toEqual(expected);
    expect(played((session) => { session.togglePause(); session.retry(); })).toEqual(expected);
    // やり直した後にもう一度出撃すれば、その番号も使ったことになる。
    const twice = played((session) => { lose(session); session.retry(); session.startBattle(); lose(session); });
    expect(twice).toEqual([nextSeed(next), rewardOffers(nextSeed(next), 0)]);
  });

  it('配置、資金、報酬、HP、MPを持ち越さず、選んだ庭のWave 1から始まる', () => {
    const session = start(stageOf('small'));
    rebuild(session, WINNING.small[0]!);
    fight(session);
    reward(session);
    expect(session.inProgress).toBe(true);
    const { seed } = session;
    const changes: string[] = [];
    session.subscribe((event) => event.type === 'scene' && changes.push(event.change));
    session.enterStage(stageOf('rocks'));
    const { field, gold } = stageOf('rocks');
    expect(session.state).toEqual(createGame(gold, field));
    expect([session.stage.id, session.waveNumber, session.castleHp, session.mana, session.phase, session.inProgress])
      .toEqual(['rocks', 1, 20, 50, 'build', false]);
    expect(session.stats).toEqual(start(stageOf('rocks')).stats);
    expect(session.seed).not.toBe(seed);
    expect(changes).toEqual(['stage']);
    // 前の庭の出撃時の配置へは戻れない。
    session.retry();
    expect(session.state.field).toBe(field);
  });

  it('戦闘中と報酬選びの間は切り替わらない', () => {
    const session = start(stageOf('small'));
    rebuild(session, WINNING.small[0]!);
    session.startBattle();
    session.enterStage(stageOf('beds'));
    expect([session.stage.id, session.phase]).toEqual(['small', 'battle']);
    while (session.phase === 'battle') session.tickBattle();
    session.enterStage(stageOf('beds'));
    expect([session.stage.id, session.phase]).toEqual(['small', 'reward']);
  });

  it('何もしていなければ確認は要らず、1つでも建てると要る。負けた後は要らない', () => {
    const session = start(stageOf('small'));
    expect(session.inProgress).toBe(false);
    session.tapCell(at(0, 0));
    expect(session.inProgress).toBe(true);
    session.dispatch({ type: 'undo' });
    expect(session.inProgress).toBe(false);
    while (session.phase !== 'result') {
      fight(session);
      if (session.phase === 'reward') reward(session);
    }
    expect(session.inProgress).toBe(false);
  });

  it('特殊壁を選んだまま移ると石壁に戻り、ほかの選択は保つ', () => {
    for (const [tool, expected] of [['thorn', 'wall'], ['cannon', 'cannon'], ['remove', 'remove']] as const) {
      const session = start(stageOf('open'));
      session.setTool(tool);
      session.enterStage(stageOf('beds'));
      expect(session.tool).toBe(expected);
    }
  });
});
