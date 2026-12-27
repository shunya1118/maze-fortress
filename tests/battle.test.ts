import { describe, expect, it } from 'vitest';
import {
  ARCHER, CASTLE_MAX_HP, ICE, THORN, GOBLIN, INITIAL_MANA, MANA_UNITS, MAX_MANA, METEOR, TICKS_PER_SECOND, UNITS_PER_CELL,
  castMeteor, createBattle, positionOnPath, stepBattle, type BattleState,
} from '../src/core/battle';
import { FixedStepClock } from '../src/core/clock';
import { createGame, type GameState } from '../src/core/game';
import { cellIndex, type Cell } from '../src/core/grid';
import { BASE_STATS } from '../src/core/rewards';
import { WAVES } from '../src/core/waves';
import { at, buildAll, mustApply, row, seededRandom } from './helpers';

const WAVE = WAVES[0]!;

const withArchers = (state: GameState, cells: readonly Cell[]) =>
  cells.reduce((current, cell) => mustApply(current, { type: 'build', facility: 'archer', cell }), state);
const battleOf = (state: GameState, castleHp = CASTLE_MAX_HP) =>
  createBattle(state.facilities, state.path, { stats: BASE_STATS, wave: WAVE, castleHp, mana: INITIAL_MANA });

function run(battle: BattleState, onStep?: (state: BattleState) => void): BattleState {
  let state = battle;
  for (let n = 0; state.outcome === 'fighting'; n++) {
    if (n > 20_000) throw new Error('戦闘が終わらない');
    state = stepBattle(state);
    onStep?.(state);
  }
  return state;
}

/** 折り返しの途中に弓塔を4基置いた迷路。190G。 */
const maze = () =>
  buildAll(withArchers(createGame(), [at(3, 7), at(5, 7), at(7, 7), at(5, 9)]), [
    ...row(7, 0, 8).filter(({ x }) => ![3, 5, 7].includes(x)),
    ...row(9, 1, 9).filter(({ x }) => x !== 5),
  ]);

describe('1Waveの戦闘', () => {
  it('弓塔がなければ敵は城まで進み、撃破0のまま敗北する', () => {
    const end = run(battleOf(createGame()));
    expect(end).toMatchObject({ outcome: 'defeat', kills: 0, leaks: 10, castleHp: 0 });
  });

  it('P2-1: 出現した刻みから進み、歩数÷速さちょうどの刻みで城に着く', () => {
    const arrival = (15 * UNITS_PER_CELL) / GOBLIN.speed;
    expect(arrival).toBe(900);
    let state = battleOf(createGame());
    for (let tick = 1; tick <= arrival; tick++) {
      state = stepBattle(state);
      if (tick === 1 || tick === 1 + WAVE.spawnInterval) {
        expect(state.enemies.at(-1)?.progress).toBe(GOBLIN.speed);
      }
      expect(state.leaks).toBe(tick < arrival ? 0 : 1);
    }
    expect(state.castleHp).toBe(20 - GOBLIN.damage);
  });

  it('十分な火力なら全員を撃破し、城は無傷で勝利する', () => {
    const end = run(battleOf(maze()));
    expect(end).toMatchObject({ outcome: 'victory', kills: WAVE.count, leaks: 0, castleHp: 20, enemies: [] });
  });

  it('塔が少なければ、撃破と到達が混ざる', () => {
    const end = run(battleOf(withArchers(createGame(), [at(3, 6), at(5, 7), at(3, 8)])));
    expect(end.kills).toBeGreaterThan(0);
    expect(end.leaks).toBeGreaterThan(0);
  });

  it('最後の敵の到達と同時に城のHPが0になれば、敗北を優先する', () => {
    const end = run(battleOf(createGame(), WAVE.count * GOBLIN.damage));
    expect(end).toMatchObject({ outcome: 'defeat', leaks: WAVE.count, enemies: [] });
    expect(run(battleOf(createGame(), WAVE.count * GOBLIN.damage + 1)).outcome).toBe('victory');
  });

  it('決着後は進めても変化しない', () => {
    const end = run(battleOf(createGame()));
    expect(stepBattle(end)).toBe(end);
  });

  it('ランダムな配置でも、毎刻み「出現＝撃破＋到達＋残り」が成り立ち、同じ敵を二重に数えない', () => {
    const random = seededRandom(42);
    for (let n = 0; n < 40; n++) {
      let state = createGame(300);
      for (let i = 0; i < 25; i++) {
        const cell = at(Math.floor(random() * 10), Math.floor(random() * 16));
        const facility = random() < 0.4 ? 'archer' : 'wall';
        try {
          state = mustApply(state, { type: 'build', facility, cell });
        } catch {
          // 置けない場所は飛ばす。
        }
      }
      let previous = battleOf(state);
      run(previous, (current) => {
        expect(current.spawned).toBe(current.kills + current.leaks + current.enemies.length);
        expect(current.kills).toBeGreaterThanOrEqual(previous.kills);
        expect(current.leaks).toBeGreaterThanOrEqual(previous.leaks);
        expect(current.castleHp).toBe(Math.max(0, 20 - current.leaks * GOBLIN.damage));
        expect(new Set(current.enemies.map(({ id }) => id)).size).toBe(current.enemies.length);
        expect(current.enemies.every(({ hp }) => hp > 0 && hp <= WAVE.hp)).toBe(true);
        previous = current;
      });
    }
  });
});

describe('弓塔の攻撃', () => {
  const lineUp = (enemies: BattleState['enemies'], towers: readonly Cell[]): BattleState => ({
    ...battleOf(withArchers(createGame(), towers)),
    // 出現を止め、置いた敵だけで確かめる。
    spawned: WAVE.count,
    enemies,
  });
  const enemy = (id: number, cells: number, hp: number = WAVE.hp) => ({ id, hp, progress: cells * UNITS_PER_CELL });

  it('射程内で最も城に近い敵を狙う', () => {
    const next = stepBattle(lineUp([enemy(0, 6), enemy(1, 7), enemy(2, 12)], [at(5, 6)]));
    expect(next.enemies.map(({ hp }) => hp)).toEqual([50, 50 - ARCHER.damage, 50]);
    expect(next.shots).toHaveLength(1);
  });

  it('射程の外には撃たず、待っている間に間隔を消費しない', () => {
    const next = stepBattle(lineUp([enemy(0, 1)], [at(5, 6)]));
    expect(next.shots).toEqual([]);
    expect(next.towers[0]?.cooldown).toBe(0);
  });

  it('決まった間隔で撃つ', () => {
    let state = lineUp([enemy(0, 5, 1000)], [at(5, 6)]);
    const shotTicks: number[] = [];
    for (let n = 0; n < 120; n++) {
      state = stepBattle(state);
      if (state.shots.length > 0) shotTicks.push(n);
    }
    expect(shotTicks).toEqual([0, ARCHER.interval, ARCHER.interval * 2]);
  });

  it('同時に狙っても1体の撃破は1回だけ数え、余った塔は次の敵を撃つ', () => {
    const next = stepBattle(lineUp([enemy(0, 6), enemy(1, 7, ARCHER.damage)], [at(3, 6), at(5, 6)]));
    expect(next.kills).toBe(1);
    expect(next.enemies).toMatchObject([{ id: 0, hp: WAVE.hp - ARCHER.damage }]);
  });

  it('城に着いた敵は、同じ刻みに塔の射程内でも撃破に数えない', () => {
    const arriving = { id: 0, hp: 1, progress: 15 * UNITS_PER_CELL - GOBLIN.speed };
    const next = stepBattle(lineUp([arriving], [at(5, 14)]));
    expect(next).toMatchObject({ kills: 0, leaks: 1, enemies: [], shots: [], outcome: 'victory' });
  });

  it('置いた順番が違っても結果は同じ', () => {
    const cells = [at(3, 6), at(5, 7), at(3, 8)];
    const [a, b] = [cells, [...cells].reverse()].map((order) => run(battleOf(withArchers(createGame(), order))));
    expect(a).toEqual(b);
  });
});

describe('メテオ', () => {
  const enemy = (id: number, cells: number, hp: number = WAVE.hp) => ({ id, hp, progress: cells * UNITS_PER_CELL });
  const ready = (enemies: BattleState['enemies'], mana: number = METEOR.cost): BattleState => ({
    ...battleOf(createGame()), spawned: WAVE.count, enemies, mana,
  });
  const cast = (state: BattleState, cell: Cell): BattleState => {
    const result = castMeteor(state, cell);
    if (!result.ok) throw new Error(result.reason);
    return result.state;
  };

  it('MPはすぐに減り、効果は次の刻みで1回だけ出る', () => {
    const casted = cast(ready([enemy(0, 5)]), at(4, 5));
    expect([casted.mana, casted.enemies[0]?.hp]).toEqual([0, WAVE.hp]);
    const hit = stepBattle(casted);
    expect(hit.enemies[0]?.hp).toBe(WAVE.hp - METEOR.damage);
    expect(hit.blasts).toEqual([at(4, 5)]);
    const after = stepBattle(hit);
    expect(after.enemies[0]?.hp).toBe(WAVE.hp - METEOR.damage);
    expect(after.blasts).toEqual([]);
  });

  it('範囲内の敵すべてに当たり、境界の1.5マスを含み、外には当たらない', () => {
    // 次の刻みで1.5マス手前、中心、1.5マスより先に来る3体。
    const step = GOBLIN.speed / UNITS_PER_CELL;
    const state = cast(ready([enemy(0, 6.6), enemy(1, 5), enemy(2, 3.5 - step)]), at(4, 5));
    expect(stepBattle(state).enemies.map(({ hp }) => hp)).toEqual([WAVE.hp, WAVE.hp - 30, WAVE.hp - 30]);
  });

  it('倒した敵は撃破に1回だけ数え、塔の標的にはならない', () => {
    const base = { ...battleOf(withArchers(createGame(), [at(5, 5)])), spawned: WAVE.count, mana: METEOR.cost };
    const next = stepBattle(cast({ ...base, enemies: [enemy(0, 5, METEOR.damage)] }, at(4, 5)));
    expect(next).toMatchObject({ kills: 1, leaks: 0, shots: [], outcome: 'victory' });
  });

  it('城に着いた敵は、同じ刻みのメテオでも撃破に数えない', () => {
    const arriving = { id: 0, hp: 1, progress: 15 * UNITS_PER_CELL - GOBLIN.speed };
    expect(stepBattle(cast(ready([arriving]), at(4, 15)))).toMatchObject({ kills: 0, leaks: 1 });
  });

  it('MP不足、盤外、決着後は拒否する', () => {
    expect(castMeteor(ready([], METEOR.cost - 1), at(4, 5))).toEqual({ ok: false, reason: 'insufficient-mana' });
    expect(castMeteor(ready([]), at(10, 5))).toEqual({ ok: false, reason: 'outside' });
    expect(castMeteor({ ...ready([]), outcome: 'victory' }, at(4, 5))).toEqual({ ok: false, reason: 'not-fighting' });
  });

  it('MPは毎秒2ずつ回復し、100を超えない', () => {
    let state = { ...battleOf(createGame()), mana: 0 };
    for (let n = 0; n < TICKS_PER_SECOND; n++) state = stepBattle(state);
    expect(state.mana).toBe(2 * MANA_UNITS);
    expect(stepBattle({ ...state, mana: MAX_MANA }).mana).toBe(MAX_MANA);
  });
});

describe('棘の壁', () => {
  const enemy = (id: number, cells: number, hp: number = WAVE.hp) => ({ id, hp, progress: cells * UNITS_PER_CELL });
  /** 直線の道の左隣 (3,6) と右隣 (5,6) に棘を置く。 */
  const beside = (cells: readonly Cell[], enemies: BattleState['enemies'], tick = 0): BattleState => ({
    ...battleOf(createGame()), thorns: cells, spawned: WAVE.count, enemies, tick,
  });

  it('範囲内の敵すべてを、0.5秒ごとの刻みだけ傷つける', () => {
    let state = beside([at(3, 6)], [enemy(0, 6), enemy(1, 5.6), enemy(2, 3)]);
    state = stepBattle(state);
    expect(state.enemies.map(({ hp }) => hp)).toEqual([47, 47, 50]);
    for (let n = 1; n < THORN.interval; n++) state = stepBattle(state);
    expect(state.enemies.map(({ hp }) => hp)).toEqual([47, 47, 50]);
    // 30刻みで半マス進み、先頭もまだ範囲内にいる。
    expect(stepBattle(state).enemies.map(({ hp }) => hp)).toEqual([44, 44, 50]);
  });

  it('複数の棘は重なって効き、同じ敵を倒しても撃破は1回だけ数える', () => {
    const both = [at(3, 6), at(5, 6)];
    expect(stepBattle(beside(both, [enemy(0, 6)])).enemies[0]?.hp).toBe(WAVE.hp - THORN.damage * 2);
    expect(stepBattle(beside(both, [enemy(0, 6, 1)]))).toMatchObject({ kills: 1, enemies: [], outcome: 'victory' });
  });

  it('城に着いた敵は、同じ刻みの棘でも撃破に数えない', () => {
    const arriving = { id: 0, hp: 1, progress: 15 * UNITS_PER_CELL - GOBLIN.speed };
    expect(stepBattle(beside([at(3, 15)], [arriving]))).toMatchObject({ kills: 0, leaks: 1 });
  });
});

describe('氷の壁', () => {
  const chilled = (ices: readonly Cell[], progress: number, extra: Partial<BattleState> = {}): BattleState => ({
    ...battleOf(createGame()), ices, spawned: WAVE.count, enemies: [{ id: 0, hp: 50, progress }], ...extra,
  });
  const step = (state: BattleState) => stepBattle(state).enemies[0]!.progress - state.enemies[0]!.progress;

  it('範囲内の敵だけを半分の速さにし、境界を含み、いくつ重ねても同じ', () => {
    const near = 6 * UNITS_PER_CELL;
    expect(step(chilled([], near))).toBe(GOBLIN.speed);
    expect(step(chilled([at(3, 6)], near))).toBe(ICE.speed);
    expect(step(chilled([at(3, 6), at(5, 6), at(3, 7)], near))).toBe(ICE.speed);
    // 横に1マスなので、縦に0.75マス離れると、中心からちょうど1.25マス。
    const edge = 5.25 * UNITS_PER_CELL;
    expect(step(chilled([at(3, 6)], edge))).toBe(ICE.speed);
    expect(step(chilled([at(3, 6)], edge - 1))).toBe(GOBLIN.speed);
    expect(step(chilled([at(3, 6)], 9 * UNITS_PER_CELL))).toBe(GOBLIN.speed);
  });

  it('入口のそばでは、出現した刻みから遅くなる', () => {
    const state = { ...battleOf(createGame()), ices: [at(3, 0)] };
    expect(stepBattle(state).enemies[0]?.progress).toBe(ICE.speed);
  });

  it('範囲を抜けると元の速さに戻り、通り抜ける1.5マス分だけ到着が遅れる', () => {
    const ticks = (ices: readonly Cell[]) => {
      let state = chilled(ices, 0);
      for (; state.outcome === 'fighting'; ) state = stepBattle(state);
      return [state.tick, state.leaks];
    };
    expect(ticks([])).toEqual([900, 1]);
    expect(ticks([at(3, 6)])).toEqual([900 + (1.5 * UNITS_PER_CELL) / ICE.speed / 2 + 1, 1]);
  });

  it('遅い敵と速い敵が並んでも、到達と撃破を二重に数えない', () => {
    const { facilities, path } = mustApply(maze(), { type: 'remove', cell: at(8, 9) });
    const state = createBattle(new Map(facilities).set(cellIndex(at(8, 9)), 'ice'), path, {
      stats: BASE_STATS, wave: { ...WAVE, hp: 120 }, castleHp: CASTLE_MAX_HP, mana: 0,
    });
    const end = run(state, ({ spawned, kills, leaks, enemies }) =>
      expect(spawned).toBe(kills + leaks + enemies.length));
    expect(end.ices).toEqual([at(8, 9)]);
  });
});

describe('魔力の壁', () => {
  const manaAfter = (count: number, mana: number, seconds: number): number => {
    const { facilities, path } = createGame();
    const placed = new Map(facilities);
    for (let x = 0; x < count; x++) placed.set(cellIndex(at(x, 1)), 'magic');
    let state = createBattle(placed, path, { stats: BASE_STATS, wave: WAVE, castleHp: CASTLE_MAX_HP, mana });
    for (let n = 0; n < seconds * TICKS_PER_SECOND; n++) state = stepBattle(state);
    return state.mana / MANA_UNITS;
  };

  it('1つごとに回復が毎秒1MP増え、上限は変わらない', () => {
    expect([0, 1, 2, 4].map((count) => manaAfter(count, 0, 5))).toEqual([10, 15, 20, 30]);
    expect(manaAfter(4, MAX_MANA - 1, 1)).toBe(100);
  });
});

describe('報酬による強化', () => {
  const upgraded = (stats: Partial<typeof BASE_STATS>, towers: readonly Cell[], cells: number): BattleState => {
    const { facilities, path } = withArchers(createGame(), towers);
    const battle = createBattle(facilities, path, {
      stats: { ...BASE_STATS, ...stats }, wave: WAVE, castleHp: CASTLE_MAX_HP, mana: METEOR.cost,
    });
    return { ...battle, spawned: WAVE.count, enemies: [{ id: 0, hp: 50, progress: cells * UNITS_PER_CELL }] };
  };

  it('弓塔の攻撃力とメテオの威力がダメージに反映される', () => {
    expect(stepBattle(upgraded({ archerDamage: 13 }, [at(5, 6)], 6)).enemies[0]?.hp).toBe(37);
    const cast = castMeteor(upgraded({ meteorDamage: 45 }, [], 6), at(4, 6));
    expect(cast.ok && stepBattle(cast.state).enemies[0]?.hp).toBe(5);
  });

  it('射程が伸びると、届かなかった敵に届く', () => {
    // (5,6) から (4,3.3) までは約2.88マス。
    expect(stepBattle(upgraded({}, [at(5, 6)], 3.3)).shots).toHaveLength(0);
    expect(stepBattle(upgraded({ archerRange: 3 }, [at(5, 6)], 3.3)).shots).toHaveLength(1);
  });
});

describe('positionOnPath', () => {
  it('マスの間を補間し、両端を超えない', () => {
    const { path } = createGame();
    expect(positionOnPath(path, UNITS_PER_CELL * 2.5)).toEqual(at(4, 2.5));
    expect(positionOnPath(path, -1)).toEqual(at(4, 0));
    expect(positionOnPath(path, UNITS_PER_CELL * 99)).toEqual(at(4, 15));
  });
});

describe('固定時間刻み', () => {
  /** 指定した描画間隔で最後まで進め、終了状態を返す。 */
  function play(nextFrameMs: () => number): BattleState {
    const clock = new FixedStepClock();
    let state = battleOf(maze());
    while (state.outcome === 'fighting') {
      for (let ticks = clock.advance(nextFrameMs()); ticks > 0; ticks--) state = stepBattle(state);
    }
    return state;
  }

  it('描画が30fps、60fps、120fps、不規則でも結果が同じ', () => {
    const random = seededRandom(3);
    const expected = run(battleOf(maze()));
    for (const frame of [() => 1000 / 30, () => 1000 / 60, () => 1000 / 120, () => random() * 80]) {
      expect(play(frame)).toEqual(expected);
    }
  });

  it.each([10, 20, 25, 40, 50, 1000 / 24, 1000 / 60, 1000 / 144])(
    'P2-2: %fms間隔で1秒進めると、ちょうど60刻みになり、戦闘の状態も一致する',
    (frameMs) => {
      const clock = new FixedStepClock();
      let ticks = 0;
      let state = battleOf(createGame());
      for (let n = 0; n < Math.round(1000 / frameMs); n++) {
        const step = clock.advance(frameMs);
        ticks += step;
        for (let i = 0; i < step; i++) state = stepBattle(state);
      }
      let expected = battleOf(createGame());
      for (let i = 0; i < TICKS_PER_SECOND; i++) expected = stepBattle(expected);
      expect(ticks).toBe(TICKS_PER_SECOND);
      expect(clock.fraction).toBeCloseTo(0, 6);
      expect(state).toEqual(expected);
    },
  );

  it('上限を超えた分は捨てて端数だけを残し、リセットで端数も消す', () => {
    const clock = new FixedStepClock();
    // 1010ms = 60.6刻み。
    expect(clock.advance(1010)).toBe(15);
    expect(clock.fraction).toBeCloseTo(0.6, 6);
    expect(clock.advance(0)).toBe(0);
    clock.reset();
    expect(clock.fraction).toBe(0);
  });

  it('停止中は進まず、再開直後の1回は隠れていた時間を含むので捨てる', () => {
    const clock = new FixedStepClock();
    clock.advance(10);
    clock.suspend();
    expect(clock.advance(1000)).toBe(0);
    clock.resume();
    expect(clock.advance(60_000)).toBe(0);
    expect(clock.fraction).toBeCloseTo(0.6, 6);
    expect(clock.advance(1000 / 60)).toBe(1);
  });

  it('P2-4: 建設中に画面を隠して戻しても、次の出撃は最初の1回から進む', () => {
    const clock = new FixedStepClock();
    clock.suspend();
    clock.resume();
    // 出撃時のリセット。
    clock.reset();
    let state = battleOf(createGame());
    for (let n = 0; n < 750; n++) {
      const ticks = clock.advance(20);
      if (n === 0) expect(ticks).toBe(1);
      for (let i = 0; i < ticks; i++) state = stepBattle(state);
    }
    expect([state.tick, state.leaks]).toEqual([900, 1]);
  });

  it('停止中にリセットしても、停止は続く', () => {
    const clock = new FixedStepClock();
    clock.suspend();
    clock.reset();
    expect(clock.suspended).toBe(true);
    expect(clock.advance(1000)).toBe(0);
  });

  it('長く止まった後は一気に進めず、負の時間では戻らない', () => {
    const clock = new FixedStepClock();
    expect(clock.advance(60_000)).toBeLessThanOrEqual(15);
    expect(clock.advance(-1000)).toBe(0);
    expect(clock.fraction).toBeLessThan(1);
  });
});
