import { describe, expect, it } from 'vitest';
import { applyAction, canAfford, createGame, startBuilding, type Action, type GameState } from '../src/core/game';
import { NO_FACILITIES, type FacilityKind } from '../src/core/facility';
import { cellIndex, lineCells, type Cell } from '../src/core/grid';
import { stepCount } from '../src/core/path';
import { at, buildAll, expectValidPath, mustApply, row, seededRandom } from './helpers';

const steps = (state: GameState) => stepCount(state.path);
const spent = (state: GameState) =>
  [...state.facilities.values()].reduce((sum, kind) => sum + (kind === 'wall' ? 5 : 30), 0);

describe('M1の受け入れ条件（docs/milestones.md）', () => {
  it('初期盤面は15歩、経路16点、200G', () => {
    const state = createGame();
    expect(steps(state)).toBe(15);
    expect(state.path).toHaveLength(16);
    expect(state.gold).toBe(200);
    expectValidPath(state.path, state.facilities);
  });

  it('(4,7)に壁を置くと17歩、差分+2、195Gで右側を通る', () => {
    const state = buildAll(createGame(), [at(4, 7)]);
    expect(steps(state)).toBe(17);
    expect(state.stepDelta).toBe(2);
    expect(state.gold).toBe(195);
    expect(state.path).toContainEqual(at(5, 7));
    expectValidPath(state.path, state.facilities);
  });

  it('撤去直後は15歩・200G、戻すと17歩・195G', () => {
    const built = buildAll(createGame(), [at(4, 7)]);
    const removed = mustApply(built, { type: 'remove', cell: at(4, 7) });
    expect([steps(removed), removed.gold, removed.stepDelta]).toEqual([15, 200, -2]);

    const undone = mustApply(removed, { type: 'undo' });
    expect([steps(undone), undone.gold, undone.stepDelta]).toEqual([17, 195, 2]);
    expect(undone.facilities).toEqual(built.facilities);
    expect(undone.path).toEqual(built.path);
  });

  it('y=7をx=0から8まで塞ぐとx=9だけが開き、25歩・155G', () => {
    const state = buildAll(createGame(), row(7, 0, 8));
    expect(steps(state)).toBe(25);
    expect(state.gold).toBe(155);
    expect(state.path.filter((cell) => cell.y === 7)).toEqual([at(9, 7)]);
    expectValidPath(state.path, state.facilities);
  });

  it('最後の隙間は塞げず、その後戻すとx=8の壁が消えて160G', () => {
    const state = buildAll(createGame(), row(7, 0, 8));
    const before = structuredClone(state);
    expect(applyAction(state, { type: 'build', facility: 'wall', cell: at(9, 7) })).toEqual({ ok: false, reason: 'blocked' });
    expect(state).toEqual(before);

    const undone = mustApply(state, { type: 'undo' });
    expect(undone.gold).toBe(160);
    expect(undone.facilities).toEqual(new Map(row(7, 0, 7).map((cell) => [cellIndex(cell), 'wall'])));
  });

  it.each([
    ['入口', at(4, 0), 'entrance'],
    ['城', at(4, 15), 'castle'],
    ['盤外（左）', at(-1, 5), 'outside'],
    ['盤外（右）', at(10, 5), 'outside'],
    ['盤外（上）', at(4, -1), 'outside'],
    ['盤外（下）', at(4, 16), 'outside'],
    ['整数でない座標', at(1.5, 2), 'outside'],
  ])('%sには建設も撤去もできず、履歴は空のまま', (_, cell, reason) => {
    const state = createGame();
    expect(applyAction(state, { type: 'build', facility: 'wall', cell })).toEqual({ ok: false, reason });
    expect(applyAction(state, { type: 'remove', cell })).toEqual({ ok: false, reason });
    expect(state).toEqual(createGame());
  });

  it('同じマスへの連続建設は、課金も履歴追加も1回だけ', () => {
    const state = buildAll(createGame(), [at(2, 3)]);
    expect(applyAction(state, { type: 'build', facility: 'wall', cell: at(2, 3) })).toEqual({ ok: false, reason: 'occupied' });
    expect(state.gold).toBe(195);
    expect(state.history).toHaveLength(1);
  });

  it('残高4Gでは建設できず、残高を保つ', () => {
    const state = createGame(4);
    expect(applyAction(state, { type: 'build', facility: 'wall', cell: at(1, 1) })).toEqual({
      ok: false,
      reason: 'insufficient-gold',
    });
    expect(state).toEqual(createGame(4));
  });

  it('建設後にリセットして戻しても初期状態のまま', () => {
    const state = mustApply(buildAll(createGame(), [at(4, 7), at(5, 7)]), { type: 'reset' });
    expect(state).toEqual(createGame());
    expect(applyAction(state, { type: 'undo' })).toEqual({ ok: false, reason: 'no-history' });
  });
});

describe('資金と履歴', () => {
  it('残高ちょうど5Gなら建設でき、0Gになる', () => {
    expect(buildAll(createGame(5), [at(1, 1)]).gold).toBe(0);
  });

  it('空き地の撤去は拒否し、返金しない', () => {
    const state = createGame();
    expect(applyAction(state, { type: 'remove', cell: at(1, 1) })).toEqual({ ok: false, reason: 'empty' });
    expect(state.gold).toBe(200);
  });

  it('経路に影響しない壁の差分は0', () => {
    expect(buildAll(createGame(), [at(0, 0)]).stepDelta).toBe(0);
  });

  it('ランダムな操作列でも不変条件を保ち、すべて戻すと初期状態になる', () => {
    const random = seededRandom(7);
    const pick = (n: number) => Math.floor(random() * n);
    let state = createGame();
    let rejected = 0;
    for (let n = 0; n < 2000; n++) {
      const cell = at(pick(12) - 1, pick(18) - 1);
      const roll = random();
      const action: Action =
        roll < 0.7 ? { type: 'build', facility: random() < 0.8 ? 'wall' : 'archer', cell } : roll < 0.95 ? { type: 'remove', cell } : { type: 'undo' };
      // 履歴の中身まで毎回複製すると遅いので、履歴は件数と末尾で確かめる。
      const visible = () => ({ ...state, history: [state.history.length, state.history.at(-1)] });
      const before = structuredClone(visible());
      const result = applyAction(state, action);
      expect(visible()).toEqual(before);
      if (result.ok) state = result.state;
      else rejected++;

      expect(state.gold + spent(state)).toBe(200);
      expect(state.gold).toBeGreaterThanOrEqual(0);
      expectValidPath(state.path, state.facilities);
    }
    expect(rejected).toBeGreaterThan(0);
    expect(state.history.length).toBeGreaterThan(0);

    while (state.history.length > 0) state = mustApply(state, { type: 'undo' });
    expect([state.facilities.size, state.gold, steps(state)]).toEqual([0, 200, 15]);
  });
});

describe('弓塔の建設（M2）', () => {
  const archer = (x: number, y: number): Action => ({ type: 'build', facility: 'archer', cell: at(x, y) });

  it('30Gかかり、壁と同じように経路をふさぐ', () => {
    const state = mustApply(createGame(), archer(4, 7));
    expect([state.gold, steps(state), state.stepDelta]).toEqual([170, 17, 2]);
    expectValidPath(state.path, state.facilities);
  });

  it('最後の隙間には弓塔も置けず、状態を保つ', () => {
    const state = buildAll(createGame(), row(7, 0, 8));
    const before = structuredClone(state);
    expect(applyAction(state, archer(9, 7))).toEqual({ ok: false, reason: 'blocked' });
    expect(state).toEqual(before);
  });

  it('弓塔も混ざった列で、最後の隙間を壁でふさげない', () => {
    const state = mustApply(buildAll(createGame(), row(7, 0, 7)), archer(8, 7));
    expect(steps(state)).toBe(25);
    expect(applyAction(state, { type: 'build', facility: 'wall', cell: at(9, 7) })).toEqual({
      ok: false,
      reason: 'blocked',
    });
  });

  it('29Gでは置けず、30Gちょうどなら置ける', () => {
    expect(applyAction(createGame(29), archer(1, 1))).toEqual({ ok: false, reason: 'insufficient-gold' });
    expect(mustApply(createGame(30), archer(1, 1)).gold).toBe(0);
  });

  it('撤去は種類に応じて全額返金し、戻すと種類も復元する', () => {
    const wall = buildAll(createGame(), [at(1, 1)]);

    const built = mustApply(wall, archer(2, 2));
    const removed = mustApply(built, { type: 'remove', cell: at(2, 2) });
    expect([built.gold, removed.gold]).toEqual([165, 195]);
    expect(mustApply(removed, { type: 'undo' }).facilities.get(cellIndex(at(2, 2)))).toBe('archer');
  });
});

describe('報酬の手持ち（M4）', () => {
  const build = (facility: 'wall' | 'thorn', x: number, y = 1) => ({ type: 'build', facility, cell: at(x, y) }) as const;
  const supplied = (state: GameState, stock: Partial<GameState['stock']>) =>
    startBuilding({ ...state, stock: { ...state.stock, ...stock } });

  it('手持ちを先に使い、なくなると資金で買う', () => {
    let state = supplied(createGame(), { wall: 1 });
    state = mustApply(state, build('wall', 0));
    expect([state.gold, state.stock.wall]).toEqual([200, 0]);
    state = mustApply(state, build('wall', 1));
    expect([state.gold, state.bought.wall]).toEqual([195, 1]);
  });

  it('資金が足りなくても、手持ちがあれば置ける', () => {
    expect(mustApply(supplied(createGame(0), { wall: 1 }), build('wall', 0)).gold).toBe(0);
  });

  it('もらった石壁を撤去しても、買った数を超えて資金は増えない', () => {
    // 資金で2個買った後に3個もらい、すべて置いて、すべて撤去する。
    let state = supplied(buildAll(createGame(), row(1, 0, 1)), { wall: 3 });
    state = buildAll(state, row(1, 2, 3).concat(at(0, 2)));
    expect([state.gold, state.stock.wall]).toEqual([190, 0]);
    for (const cell of [...row(1, 0, 3), at(0, 2)]) state = mustApply(state, { type: 'remove', cell });
    expect([state.gold, state.stock.wall, state.bought.wall]).toEqual([200, 3, 0]);
  });

  it('棘の壁は手持ちだけで置き、経路をふさぐ。撤去と「戻す」で手持ちに返る', () => {
    expect(applyAction(createGame(), build('thorn', 4))).toEqual({ ok: false, reason: 'no-stock' });
    const start = supplied(createGame(), { thorn: 1 });
    const placed = mustApply(start, build('thorn', 4, 7));
    expect([placed.gold, placed.stock.thorn, stepCount(placed.path)]).toEqual([200, 0, 17]);
    expect(mustApply(placed, { type: 'remove', cell: at(4, 7) })).toMatchObject({ gold: 200, stock: start.stock });
    expect(mustApply(placed, { type: 'undo' })).toEqual({ ...start, stepDelta: -2 });
    expect(mustApply(placed, { type: 'reset' })).toEqual(start);
  });

  it.each(['ice', 'magic'] as const)('%s も手持ちだけで置き、経路をふさぎ、撤去で手持ちに返る', (facility) => {
    const cell = at(4, 7);
    const action = { type: 'build', facility, cell } as const;
    expect(applyAction(createGame(), action)).toEqual({ ok: false, reason: 'no-stock' });
    const start = supplied(createGame(), { [facility]: 1 });
    const placed = mustApply(start, action);
    expect([placed.gold, placed.stock[facility], stepCount(placed.path)]).toEqual([200, 0, 17]);
    expect(mustApply(placed, { type: 'remove', cell })).toMatchObject({ gold: 200, stock: start.stock });
    const almostSealed = supplied(buildAll(createGame(), row(7, 0, 8)), { [facility]: 1 });
    expect(applyAction(almostSealed, { ...action, cell: at(9, 7) })).toEqual({ ok: false, reason: 'blocked' });
  });

  it.each([['cannon', 60], ['frost', 50]] as const)('%sは%dGで置き、経路をふさぎ、撤去で全額戻る', (facility, cost) => {
    const action = { type: 'build', facility, cell: at(4, 7) } as const;
    expect(applyAction(createGame(cost - 1), action)).toEqual({ ok: false, reason: 'insufficient-gold' });
    const placed = mustApply(createGame(cost), action);
    expect([placed.gold, stepCount(placed.path)]).toEqual([0, 17]);
    expect(mustApply(placed, { type: 'remove', cell: at(4, 7) }).gold).toBe(cost);
  });

  it('ランダムに建て替えても、資金と施設の価値の合計は変わらない', () => {
    const random = seededRandom(9);
    let state = supplied(createGame(), { wall: 6, thorn: 3 });
    for (let n = 0; n < 1500; n++) {
      const cell = at(Math.floor(random() * 10), Math.floor(random() * 16));
      const facility = (['wall', 'archer', 'thorn'] as const)[Math.floor(random() * 3)]!;
      const roll = random();
      const action: Action = roll < 0.55 ? { type: 'build', facility, cell }
        : roll < 0.95 ? { type: 'remove', cell } : { type: 'undo' };
      const result = applyAction(state, action);
      if (result.ok) state = result.state;
      const placed = [...state.facilities.values()];
      const count = (kind: string) => placed.filter((k) => k === kind).length;
      expect(state.gold + state.bought.wall * 5 + state.bought.archer * 30).toBe(200);
      expect(count('wall') - state.bought.wall + state.stock.wall).toBe(6);
      expect(count('thorn') + state.stock.thorn).toBe(3);
      expect(count('archer')).toBe(state.bought.archer);
    }
  });
});

describe('壁からの建て替え（M4）', () => {
  const build = (facility: FacilityKind, cell: Cell) => ({ type: 'build', facility, cell }) as const;
  const wall = () => buildAll(createGame(), [at(4, 7)]);

  it('石壁の分を返してから塔を買い、道は変えない。撤去してから建てたのと同じ盤面になる', () => {
    const state = wall();
    const rebuilt = mustApply(state, build('archer', at(4, 7)));
    const { facilities, gold, stock, bought, path } = mustApply(mustApply(state, { type: 'remove', cell: at(4, 7) }), build('archer', at(4, 7)));
    expect(rebuilt).toMatchObject({ facilities, gold, stock, bought, path, stepDelta: 0 });
    expect(rebuilt.gold).toBe(170);
    expect(rebuilt.history).toHaveLength(2);
    expect(mustApply(rebuilt, { type: 'undo' })).toEqual({ ...state, stepDelta: 0 });
  });

  it('石壁の返金を足して足りるなら建て替えられ、1G足りなければ何も変えない', () => {
    const built = (gold: number) => buildAll(createGame(gold), [at(4, 7)]);
    expect(mustApply(built(30), build('archer', at(4, 7))).gold).toBe(0);
    expect(applyAction(built(29), build('archer', at(4, 7)))).toEqual({ ok: false, reason: 'insufficient-gold' });
  });

  it('もらった石壁は手持ちに返る。特殊壁にも建て替えられるが、手持ちがなければ拒否する', () => {
    const start = startBuilding({ ...createGame(), stock: { ...NO_FACILITIES, wall: 1, ice: 1 } });
    const state = buildAll(start, [at(4, 7)]);
    const rebuilt = mustApply(state, build('ice', at(4, 7)));
    expect([rebuilt.gold, rebuilt.stock.wall, rebuilt.stock.ice]).toEqual([200, 1, 0]);
    expect(applyAction(state, build('thorn', at(4, 7)))).toEqual({ ok: false, reason: 'no-stock' });
  });

  it('石壁以外は上書きせず、石壁も石壁には建て替えない', () => {
    for (const placed of ['archer', 'cannon'] as const) {
      const state = mustApply(createGame(), build(placed, at(4, 7)));
      for (const facility of ['wall', 'archer', 'cannon', 'frost', 'ice'] as const) {
        expect(applyAction(state, build(facility, at(4, 7)))).toEqual({ ok: false, reason: 'occupied' });
      }
    }
    expect(applyAction(wall(), build('wall', at(4, 7)))).toEqual({ ok: false, reason: 'occupied' });
  });
});

describe('まとめて建設（M4）', () => {
  const line = (facility: FacilityKind, cells: readonly Cell[]) => ({ type: 'build-line', facility, cells }) as const;
  const apply = (state: GameState, action: Action) => {
    const result = applyAction(state, action);
    if (!result.ok) throw new Error(result.reason);
    return result;
  };

  it('横一列を1回の操作で置き、戻す1回で全部戻る', () => {
    const start = createGame();
    const { state, skipped } = apply(start, line('wall', row(7, 0, 8)));
    expect(skipped).toEqual([]);
    expect([state.facilities.size, state.gold, steps(state), state.stepDelta, state.history.length]).toEqual([9, 155, 25, 10, 1]);
    expect(mustApply(state, { type: 'undo' })).toEqual({ ...start, stepDelta: -10 });
  });

  it('端から端までなぞると、最後の1マスを道として残す', () => {
    const result = apply(createGame(), line('wall', row(7, 0, 9)));
    expect(result.skipped).toEqual([{ cell: at(9, 7), reason: 'blocked' }]);
    expect(result.state.facilities.size).toBe(9);
    expectValidPath(result.state.path, result.state.facilities);
  });

  it('資金が尽きたら、なぞった順に置けた分だけを残す', () => {
    const result = apply(createGame(95), line('archer', row(3, 5, 9)));
    expect([result.state.gold, [...result.state.facilities.keys()]]).toEqual([5, row(3, 5, 7).map(cellIndex)]);
    expect(result.skipped).toEqual(row(3, 8, 9).map((cell) => ({ cell, reason: 'insufficient-gold' })));
  });

  it('石壁は建て替え、塔と城は飛ばす', () => {
    const start = mustApply(buildAll(createGame(), row(15, 0, 2)), { type: 'build', facility: 'cannon', cell: at(3, 15) });
    const result = apply(start, line('archer', row(15, 1, 5)));
    expect(row(15, 0, 5).map((cell) => result.state.facilities.get(cellIndex(cell))))
      .toEqual(['wall', 'archer', 'archer', 'cannon', undefined, 'archer']);
    expect(result.skipped).toEqual([{ cell: at(3, 15), reason: 'occupied' }, { cell: at(4, 15), reason: 'castle' }]);
    expect(result.state.gold).toBe(start.gold - 25 * 2 - 30);
  });

  it('まとめて撤去し、空き地は飛ばす', () => {
    const start = buildAll(createGame(), row(7, 2, 5));
    const result = apply(start, { type: 'remove-line', cells: row(7, 0, 9) });
    expect([result.state.facilities.size, result.state.gold, result.state.history.length]).toEqual([0, 200, 5]);
    expect(result.skipped).toHaveLength(6);
    expect(mustApply(result.state, { type: 'undo' }).facilities).toEqual(start.facilities);
  });

  it('1マスも操作できなければ拒否し、直せる理由を優先して返す', () => {
    const sealed = buildAll(createGame(), row(7, 0, 8));
    expect(applyAction(sealed, line('wall', row(7, 7, 9)))).toEqual({ ok: false, reason: 'blocked' });
    expect(applyAction(sealed, line('wall', row(7, 0, 5)))).toEqual({ ok: false, reason: 'occupied' });
    expect(applyAction(createGame(0), line('wall', row(0, 3, 5)))).toEqual({ ok: false, reason: 'insufficient-gold' });
    expect(applyAction(createGame(), line('ice', row(7, 0, 5)))).toEqual({ ok: false, reason: 'no-stock' });
    expect(applyAction(createGame(), { type: 'remove-line', cells: row(7, 0, 5) })).toEqual({ ok: false, reason: 'empty' });
  });

  it('ランダムになぞっても、1マスずつ操作した盤面と一致し、戻す1回で元に戻る', () => {
    const random = seededRandom(11);
    const pick = (n: number) => Math.floor(random() * n);
    let state = startBuilding({ ...createGame(400), stock: { ...NO_FACILITIES, wall: 8, thorn: 3 } });
    let accepted = 0;
    for (let n = 0; n < 600; n++) {
      const cells = lineCells(at(pick(10), pick(16)), at(pick(10), pick(16)));
      const facility = (['wall', 'wall', 'archer', 'thorn'] as const)[pick(4)]!;
      const removing = random() < 0.4;
      const result = applyAction(state, removing ? { type: 'remove-line', cells } : line(facility, cells));
      let single = state;
      for (const cell of cells) {
        const next = applyAction(single, removing ? { type: 'remove', cell } : { type: 'build', facility, cell });
        if (next.ok) single = next.state;
      }
      expect(result.ok).toBe(single !== state);
      if (!result.ok) continue;
      accepted++;
      const { facilities, gold, stock, bought, path } = single;
      expect(result.state).toMatchObject({ facilities, gold, stock, bought, path });
      expect(result.state.history).toHaveLength(state.history.length + 1);
      const undone = mustApply(result.state, { type: 'undo' });
      expect([undone.facilities, undone.gold, undone.stock, undone.bought, undone.path])
        .toEqual([state.facilities, state.gold, state.stock, state.bought, state.path]);
      expectValidPath(result.state.path, result.state.facilities);
      state = result.state;
    }
    expect(accepted).toBeGreaterThan(200);
  });
});

describe('買えるかどうかの表示（canAfford）', () => {
  const KINDS = ['wall', 'archer', 'cannon', 'frost', 'thorn', 'ice', 'magic'] as const;

  it('買った石壁があれば、建て替えで返る分も数える。もらった石壁は数えない', () => {
    const bought = mustApply(createGame(60), { type: 'build', facility: 'wall', cell: at(0, 0) });
    expect([bought.gold, canAfford(bought, 'cannon')]).toEqual([55, true]);
    const given = mustApply(
      startBuilding({ ...createGame(55), stock: { ...NO_FACILITIES, wall: 1 } }),
      { type: 'build', facility: 'wall', cell: at(0, 0) },
    );
    expect([given.gold, canAfford(given, 'cannon')]).toEqual([55, false]);
  });

  it('実際に置けるマスがあるかと、いつも一致する', () => {
    const random = seededRandom(7);
    const pick = (limit: number) => Math.floor(random() * limit);
    const seen = new Set<string>();
    for (let n = 0; n < 60; n++) {
      let state = startBuilding({
        ...createGame(pick(90)), stock: { ...NO_FACILITIES, wall: pick(3), thorn: pick(2), cannon: pick(2) },
      });
      for (let i = 0; i < 6; i++) {
        const result = applyAction(state, { type: 'build', facility: KINDS[pick(3)]!, cell: at(pick(3), pick(3)) });
        if (result.ok) state = result.state;
      }
      for (const facility of KINDS) {
        // 端の4×4には空きマスも置いた石壁もすべて入り、1個足しても道はふさがらない。
        const possible = Array.from({ length: 16 }, (_, i) => at(i % 4, i >> 2))
          .some((cell) => applyAction(state, { type: 'build', facility, cell }).ok);
        expect(canAfford(state, facility)).toBe(possible);
        seen.add(`${facility} ${possible}`);
      }
    }
    expect(seen.size).toBeGreaterThanOrEqual(10);
  });
});
