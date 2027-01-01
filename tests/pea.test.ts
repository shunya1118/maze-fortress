import { describe, expect, it } from 'vitest';
import { PEA, createBattle, stepBattle, towerPower, type BattleState, type EnemyKind } from '../src/core/battle';
import { FACILITY_COST, UPGRADE_COST, upgradeSpent, type FacilityKind } from '../src/core/facility';
import { applyAction, canAfford, createGame, type GameState } from '../src/core/game';
import { OPEN_FIELD, cellIndex } from '../src/core/grid';
import { BASE_STATS } from '../src/core/rewards';
import { restoreRun, saveRun, type SavedRun } from '../src/core/savedRun';
import { GameSession } from '../src/core/session';
import { STAGES } from '../src/core/stages';
import { describeEvent, toolMessage } from '../src/ui/messages';
import { at, mustApply } from './helpers';

const CELL = at(2, 5);
const put = (state: GameState, facility: FacilityKind, cell = CELL) => mustApply(state, { type: 'build', facility, cell });
const raise = (state: GameState) => mustApply(state, { type: 'upgrade', cell: CELL });

describe('豆の垣の建設', () => {
  it('10Gで置け、道をふさぐ。生け垣から直接建て替えると5Gだけ減る', () => {
    const built = put(createGame(100), 'pea');
    expect([built.gold, built.path.some(({ x, y }) => x === CELL.x && y === CELL.y)]).toEqual([90, false]);
    expect(put(put(createGame(100), 'wall'), 'pea').gold).toBe(90);
  });

  it('塔や特殊な垣へ直接建て替えると、強化の分も含めて全額が戻り、段階は1に戻る。「戻す」で元に戻る', () => {
    const grown = raise(raise(put(createGame(200), 'pea')));
    expect([grown.gold, grown.levels.get(cellIndex(CELL))]).toEqual([145, 3]);
    for (const kind of ['archer', 'cannon', 'frost'] as const) {
      const rebuilt = put(grown, kind);
      expect([rebuilt.gold, rebuilt.levels.size, rebuilt.bought.pea]).toEqual([200 - FACILITY_COST[kind]!, 0, 0]);
      expect(mustApply(rebuilt, { type: 'undo' })).toMatchObject({ gold: 145, facilities: grown.facilities, levels: grown.levels });
    }
    const stocked = { ...grown, stock: { ...grown.stock, thorn: 1 } };
    expect(put(stocked, 'thorn')).toMatchObject({ gold: 200, stock: { thorn: 0 } });
  });

  it('生け垣と豆の垣では上書きできず、塔から豆の垣へも直接は替えられない', () => {
    const occupied = { ok: false, reason: 'occupied' };
    const pea = put(createGame(200), 'pea');
    for (const facility of ['wall', 'pea'] as const) expect(applyAction(pea, { type: 'build', facility, cell: CELL })).toEqual(occupied);
    expect(applyAction(put(createGame(200), 'archer'), { type: 'build', facility: 'pea', cell: CELL })).toEqual(occupied);
  });

  it('買えるかの判定は、建て替えで返る額を、強化の分も含めて数える', () => {
    // 段階3の豆の垣は55Gなので、残り5Gでもかぼちゃ砲（60G）に替えられる。
    const grown = raise(raise(put(createGame(60), 'pea')));
    expect([grown.gold, canAfford(grown, 'cannon'), canAfford(grown, 'pea')]).toEqual([5, true, false]);
    expect(put(grown, 'cannon').gold).toBe(0);
    const poor = { ...grown, gold: 4 };
    expect([canAfford(poor, 'cannon'), applyAction(poor, { type: 'build', facility: 'cannon', cell: CELL })]).toEqual([false, { ok: false, reason: 'insufficient-gold' }]);
  });

  it('なぞって置くと、生け垣は替え、塔は残す', () => {
    const before = put(put(createGame(200), 'wall', at(2, 5)), 'archer', at(3, 5));
    const after = mustApply(before, { type: 'build-line', facility: 'pea', cells: [at(2, 5), at(3, 5), at(4, 5)] });
    expect([2, 3, 4].map((x) => after.facilities.get(cellIndex(at(x, 5))))).toEqual(['pea', 'archer', 'pea']);
    expect(after.gold).toBe(before.gold - 15);
  });
});

describe('豆の垣の攻撃', () => {
  const battleAt = (y: number, kind: EnemyKind = 'goblin', count = 2): BattleState => {
    const state = put(createGame(200), 'pea', at(4, y));
    return createBattle(state.facilities, Array.from({ length: 10 }, (_, x) => at(x, 5)), {
      stats: BASE_STATS, field: OPEN_FIELD, castleHp: 20, mana: 0, wave: { spawns: Array.from({ length: count }, (_, n) => ({ kind, hp: 1000, tick: n })) },
    });
  };
  const shotsOf = (battle: BattleState) => {
    const ticks: number[] = [];
    let state = battle;
    for (let n = 0; n < 900; n++) {
      state = stepBattle(state);
      if (state.shots.length) ticks.push(state.tick);
    }
    return { state, ticks };
  };

  it('1.5マス以内の先頭の1体だけを、0.8秒ごとに3ずつ傷つける。2マス離れると届かない', () => {
    const { ticks } = shotsOf(battleAt(4));
    expect(ticks.slice(1).every((tick, i) => tick - ticks[i]! === PEA.interval)).toBe(true);
    let state = battleAt(4);
    while (state.shots.length === 0) state = stepBattle(state);
    expect(state.enemies.map(({ hp }) => hp)).toEqual([997, 1000]);
    expect(shotsOf(battleAt(3)).ticks).toEqual([]);
  });

  it('カタツムリには、どんな敵にも当たる最低の1しか効かない', () => {
    let state = battleAt(4, 'snail', 1);
    while (state.shots.length === 0) state = stepBattle(state);
    expect(state.enemies[0]!.hp).toBe(999);
  });

  it('1Gあたりの攻撃力は、垣から替えるなら強化より高く、どんぐり小屋より射程が短い', () => {
    const power = (level: 1 | 2 | 3) => towerPower('pea', level, BASE_STATS).damage;
    const [second, third] = UPGRADE_COST.pea;
    const rebuild = power(1) / (FACILITY_COST.pea! - FACILITY_COST.wall!);
    expect((power(2) - power(1)) / second).toBeLessThan(rebuild);
    expect((power(3) - power(2)) / third).toBeLessThanOrEqual((power(2) - power(1)) / second);
    expect(PEA.range).toBeLessThan(BASE_STATS.archerRange);
    expect(upgradeSpent('pea', 3)).toBe(45);
  });
});

describe('豆の垣の記録と案内', () => {
  const run = (state: GameState) => {
    const stage = STAGES[1]!;
    return saveRun({ stage, seed: 0, progress: { waveIndex: 0, castleHp: 20, mana: 50, stats: BASE_STATS }, state, firstSortie: null, won: null });
  };

  it('段階も含めて保存し、元に戻せる', () => {
    const state = raise(put(createGame(STAGES[1]!.gold, STAGES[1]!.field), 'pea'));
    expect(restoreRun(JSON.parse(JSON.stringify(run(state))))!.state).toMatchObject({ gold: state.gold, facilities: state.facilities, levels: state.levels, bought: { pea: 1 } });
  });

  it('豆の垣の数がない、前の版の記録も続けられる。正しくない数は使わない', () => {
    const saved = JSON.parse(JSON.stringify(run(put(createGame(STAGES[1]!.gold, STAGES[1]!.field), 'archer')))) as SavedRun;
    const without = JSON.parse(JSON.stringify(saved, (key, value: unknown) => (key === 'pea' ? undefined : value)));
    expect(JSON.stringify(without)).not.toContain('pea');
    expect(restoreRun(without)!.state).toMatchObject({ stock: { pea: 0 }, bought: { pea: 0, archer: 1 } });
    // 壊れた記録は、0で補わずに拒否する。
    const { wall: _, ...lacking } = saved.board.stock;
    for (const stock of [{}, '', 'x', null, lacking, { ...saved.board.stock, pea: null }]) {
      expect(restoreRun({ ...saved, board: { ...saved.board, stock } }), JSON.stringify(stock)).toBeNull();
    }
    for (const pea of [-1, 1, 'x', null]) expect(restoreRun({ ...saved, board: { ...saved.board, bought: { ...saved.board.bought, pea } } })).toBeNull();
  });

  it('案内には、価格と特徴、建て替えの元の名前を出す', () => {
    const session = new GameSession(createGame(200));
    const messages: string[] = [];
    session.subscribe((event) => messages.push(describeEvent(session, event).text));
    expect(toolMessage(session.state, 'pea')).toBe('豆の垣（10G）：近くの1体を弱く攻撃');
    session.setTool('pea');
    session.tapCell(CELL);
    session.setTool('archer');
    session.tapCell(CELL);
    expect(messages.filter((text) => text.includes('建'))).toEqual([
      '豆の垣を建設：15歩のまま（±0）', '豆の垣をどんぐり小屋に建て替え：15歩のまま（±0）',
    ]);
  });
});
