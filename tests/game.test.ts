import { describe, expect, it } from 'vitest';
import { applyAction, createGame, startBuilding, type Action, type GameState } from '../src/core/game';
import { cellIndex } from '../src/core/grid';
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

  it('壁の上には置けず、撤去は種類に応じて全額返金し、戻すと種類も復元する', () => {
    const wall = buildAll(createGame(), [at(1, 1)]);
    expect(applyAction(wall, archer(1, 1))).toEqual({ ok: false, reason: 'occupied' });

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
