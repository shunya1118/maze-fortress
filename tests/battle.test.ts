import { describe, expect, it } from 'vitest';
import {
  ARCHER, BLIZZARD, CANNON, CASTLE_MAX_HP, ENEMIES, FROST, ICE, THORN, TORNADO, INITIAL_MANA, MANA_UNITS, MAX_MANA, METEOR, TICKS_PER_SECOND, UNITS_PER_CELL,
  castSpell, createBattle, enemySpeed, enemyStatuses, isBurrowed, isCharging, isChilled, positionOnPath, remainingEnemies, spawnOf, stepBattle, isWithin, ticksToBurrow, type BattleState, type Cast, type Enemy, type EnemyKind, type SpellKind, type Wave,
} from '../src/core/battle';
import { FixedStepClock } from '../src/core/clock';
import { createGame, type GameState } from '../src/core/game';
import type { Facilities } from '../src/core/facility';
import { OPEN_FIELD, cellIndex, type Cell } from '../src/core/grid';
import { BASE_STATS } from '../src/core/rewards';
import { WAVES, createWave } from '../src/core/waves';
import { at, buildAll, mustApply, row, seededRandom } from './helpers';

const WAVE = WAVES[0]!;
const COUNT = WAVE.spawns.length;
const HP = WAVE.spawns[0]!.hp;
const GOBLIN = ENEMIES.goblin;

const withArchers = (state: GameState, cells: readonly Cell[]) =>
  cells.reduce((current, cell) => mustApply(current, { type: 'build', facility: 'archer', cell }), state);
const battleOf = (state: GameState, castleHp = CASTLE_MAX_HP) =>
  createBattle(state.facilities, state.path, { stats: BASE_STATS, field: OPEN_FIELD, wave: WAVE, castleHp, mana: INITIAL_MANA });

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
      if (tick === 1 || tick === 1 + WAVE.spawns[1]!.tick) {
        expect(state.enemies.at(-1)?.progress).toBe(GOBLIN.speed);
      }
      expect(state.leaks).toBe(tick < arrival ? 0 : 1);
    }
    expect(state.castleHp).toBe(20 - GOBLIN.damage);
  });

  it('十分な火力なら全員を撃破し、城は無傷で勝利する', () => {
    const end = run(battleOf(maze()));
    expect(end).toMatchObject({ outcome: 'victory', kills: COUNT, leaks: 0, castleHp: 20, enemies: [] });
  });

  it('塔が少なければ、撃破と到達が混ざる', () => {
    const end = run(battleOf(withArchers(createGame(), [at(3, 6), at(5, 7), at(3, 8)])));
    expect(end.kills).toBeGreaterThan(0);
    expect(end.leaks).toBeGreaterThan(0);
  });

  it('最後の敵の到達と同時に城のHPが0になれば、敗北を優先する', () => {
    const end = run(battleOf(createGame(), COUNT * GOBLIN.damage));
    expect(end).toMatchObject({ outcome: 'defeat', leaks: COUNT, enemies: [] });
    expect(run(battleOf(createGame(), COUNT * GOBLIN.damage + 1)).outcome).toBe('victory');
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
        expect(current.enemies.every(({ hp }) => hp > 0 && hp <= HP)).toBe(true);
        previous = current;
      });
    }
  });
});

describe('弓塔の攻撃', () => {
  const lineUp = (enemies: BattleState['enemies'], towers: readonly Cell[]): BattleState => ({
    ...battleOf(withArchers(createGame(), towers)),
    // 出現を止め、置いた敵だけで確かめる。
    spawned: COUNT,
    enemies,
  });
  const enemy = (id: number, cells: number, hp: number = HP) => ({ id, hp, progress: cells * UNITS_PER_CELL });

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
    expect(next.enemies).toMatchObject([{ id: 0, hp: HP - ARCHER.damage }]);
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

/** 強化していないメテオが、最初のHPが HP の敵に与えるダメージ。30と、HPの15%。 */
const CRUSH = METEOR.damage + Math.round(HP * 0.15);

describe('メテオ', () => {
  const enemy = (id: number, cells: number, hp: number = HP) => ({ id, hp, progress: cells * UNITS_PER_CELL });
  const ready = (enemies: BattleState['enemies'], mana: number = METEOR.cost): BattleState => ({
    ...battleOf(createGame()), spawned: COUNT, enemies, mana,
  });
  const cast = (state: BattleState, cell: Cell): BattleState => {
    const result = castSpell(state, 'meteor', cell);
    if (!result.ok) throw new Error(result.reason);
    return result.state;
  };

  it('MPはすぐに減り、効果は次の刻みで1回だけ出る', () => {
    const casted = cast(ready([enemy(0, 5)]), at(4, 5));
    expect([casted.mana, casted.enemies[0]?.hp]).toEqual([0, HP]);
    const hit = stepBattle(casted);
    expect(hit.enemies[0]?.hp).toBe(HP - CRUSH);
    expect(hit.blasts).toEqual([{ kind: 'meteor', cell: at(4, 5) }]);
    const after = stepBattle(hit);
    expect(after.enemies[0]?.hp).toBe(HP - CRUSH);
    expect(after.blasts).toEqual([]);
  });

  it('範囲内の敵すべてに当たり、境界の1.5マスを含み、外には当たらない', () => {
    // 次の刻みで1.5マス手前、中心、1.5マスより先に来る3体。
    const step = GOBLIN.speed / UNITS_PER_CELL;
    const state = cast(ready([enemy(0, 6.6), enemy(1, 5), enemy(2, 3.5 - step)]), at(4, 5));
    expect(stepBattle(state).enemies.map(({ hp }) => hp)).toEqual([HP, HP - CRUSH, HP - CRUSH]);
  });

  it('最大HPの割合を足すので、硬い敵ほど多く減る。ボスの割合は小さく、強化すると増える。減った後のHPでは変わらない', () => {
    const wave = createWave({ kind: 'orc', count: 2, hp: 1000, interval: 30 }, { kind: 'boar', count: 1, hp: 10_000, interval: 120 });
    const lost = (meteorDamage: number) => {
      const battle = createBattle(new Map(), createGame().path, {
        stats: { ...BASE_STATS, meteorDamage }, field: OPEN_FIELD, wave, castleHp: CASTLE_MAX_HP, mana: METEOR.cost,
      });
      const before = [enemy(0, 5, 1000), enemy(1, 5, 600), enemy(2, 5, 10_000)];
      return stepBattle(cast({ ...battle, spawned: 3, tick: 500, enemies: before }, at(4, 5))).enemies.map(({ hp }, n) => before[n]!.hp - hp);
    };
    expect(lost(30)).toEqual([180, 180, 330]);
    expect(lost(60)).toEqual([260, 260, 460]);
    expect(lost(90)).toEqual([340, 340, 590]);
    // 上限がなかった版の記録でも、割合は2回分まで。
    expect(lost(150)).toEqual([400, 400, 650]);
  });

  it('倒した敵は撃破に1回だけ数え、塔の標的にはならない', () => {
    const base = { ...battleOf(withArchers(createGame(), [at(5, 5)])), spawned: COUNT, mana: METEOR.cost };
    const next = stepBattle(cast({ ...base, enemies: [enemy(0, 5, METEOR.damage)] }, at(4, 5)));
    expect(next).toMatchObject({ kills: 1, leaks: 0, shots: [], outcome: 'victory' });
  });

  it('城に着いた敵は、同じ刻みのメテオでも撃破に数えない', () => {
    const arriving = { id: 0, hp: 1, progress: 15 * UNITS_PER_CELL - GOBLIN.speed };
    expect(stepBattle(cast(ready([arriving]), at(4, 15)))).toMatchObject({ kills: 0, leaks: 1 });
  });

  it('MP不足、盤外、決着後は拒否する', () => {
    expect(castSpell(ready([], METEOR.cost - 1), 'meteor', at(4, 5))).toEqual({ ok: false, reason: 'insufficient-mana' });
    expect(castSpell(ready([]), 'meteor', at(10, 5))).toEqual({ ok: false, reason: 'outside' });
    expect(castSpell({ ...ready([]), outcome: 'victory' }, 'meteor', at(4, 5))).toEqual({ ok: false, reason: 'not-fighting' });
  });

  it('MPは毎秒2ずつ回復し、100を超えない', () => {
    let state = { ...battleOf(createGame()), mana: 0 };
    for (let n = 0; n < TICKS_PER_SECOND; n++) state = stepBattle(state);
    expect(state.mana).toBe(2 * MANA_UNITS);
    expect(stepBattle({ ...state, mana: MAX_MANA }).mana).toBe(MAX_MANA);
  });
});

describe('倒した敵の記録（魔法の演出 P2-4、P2-5）', () => {
  const setup = (enemies: readonly Enemy[], casts: readonly Cast[], towers: Facilities = new Map()) => {
    const { path } = createGame();
    const wave = createWave({ kind: 'goblin', count: 4, hp: 50, interval: 24 });
    const start = createBattle(towers, path, { stats: BASE_STATS, field: OPEN_FIELD, wave, castleHp: CASTLE_MAX_HP, mana: 0 });
    return stepBattle({ ...start, tick: 1, spawned: 4, enemies, pendingSpells: casts });
  };
  const units = (cells: number) => cells * UNITS_PER_CELL;
  const tornado: Cast = { kind: 'tornado', cell: at(4, 6) };
  const meteor: Cast = { kind: 'meteor', cell: at(4, 1) };

  it('押し戻した後にメテオで倒した敵は、戻った先の位置で記録する。順番が逆なら倒さない', () => {
    const enemy = { id: 0, hp: 20, progress: units(6) };
    const [fallen, ...rest] = setup([enemy], [tornado, meteor]).fallen;
    expect(rest).toEqual([]);
    expect(fallen).toMatchObject({ id: 0, crushed: true });
    expect(fallen!.progress / UNITS_PER_CELL).toBeCloseTo(1, 1);
    expect(setup([enemy], [meteor, tornado]).fallen).toEqual([]);
  });

  it('同じ刻みに着いた敵は含めず、温室の直前で倒した敵は含める。次の刻みには残さない', () => {
    const goal = createGame().path.length - 1;
    const next = setup(
      [{ id: 0, hp: 20, progress: units(goal) - 1 }, { id: 1, hp: 20, progress: units(goal - 0.25) }],
      [{ kind: 'meteor', cell: at(4, 15) }],
    );
    expect(next).toMatchObject({ kills: 1, leaks: 1 });
    expect(next.fallen.map(({ id }) => id)).toEqual([1]);
    expect(stepBattle({ ...next, outcome: 'fighting' }).fallen).toEqual([]);
  });

  it('塔で倒した敵は、メテオで倒したことにしない', () => {
    const next = setup([{ id: 0, hp: 1, progress: units(6) }], [meteor], new Map([[cellIndex(at(5, 6)), 'archer']]));
    expect(next.fallen).toMatchObject([{ id: 0, crushed: false }]);
  });
});

describe('ブリザード', () => {
  const enemy = (id: number, cells: number, hp: number = HP) => ({ id, hp, progress: cells * UNITS_PER_CELL });
  const ready = (enemies: BattleState['enemies'], start = createGame()): BattleState => ({
    ...battleOf(start), spawned: COUNT, enemies, mana: MAX_MANA,
  });
  const cast = (state: BattleState, cell: Cell, kind: 'meteor' | 'blizzard' = 'blizzard'): BattleState => {
    const result = castSpell(state, kind, cell);
    if (!result.ok) throw new Error(result.reason);
    return result.state;
  };
  /** 敵0が1刻みごとに進んだ距離。 */
  const moves = (state: BattleState, count: number): number[] =>
    Array.from({ length: count }, () => {
      const before = state.enemies[0]!.progress;
      state = stepBattle(state);
      return state.enemies[0]!.progress - before;
    });

  it('30MPを使い、範囲内の敵だけを傷つけずに止める。境界の1.5マスを含む', () => {
    const step = GOBLIN.speed / UNITS_PER_CELL;
    const casted = cast(ready([enemy(0, 6.6), enemy(1, 6.5 - step), enemy(2, 3.5 - step)]), at(4, 5));
    expect(casted.mana).toBe(MAX_MANA - 30 * MANA_UNITS);
    const hit = stepBattle(casted);
    expect(hit.enemies.map(({ hp }) => hp)).toEqual([HP, HP, HP]);
    expect(stepBattle(hit).enemies.map(({ progress }, i) => progress - hit.enemies[i]!.progress)).toEqual([GOBLIN.speed, 0, 0]);
  });

  it('効果が出た次の刻みからちょうど3秒止まり、元の速さに戻る', () => {
    const state = stepBattle(cast(ready([enemy(0, 5)]), at(4, 5)));
    expect(BLIZZARD.duration).toBe(3 * TICKS_PER_SECOND);
    expect(moves(state, 182)).toEqual([...Array<number>(180).fill(0), 20, 20]);
  });

  it('重ねて唱えると残りが3秒に戻り、足し合わせない', () => {
    let state = stepBattle(cast(ready([enemy(0, 5)]), at(4, 5)));
    for (let n = 0; n < 100; n++) state = stepBattle(state);
    state = stepBattle(cast(state, at(4, 5)));
    expect(moves(state, 181)).toEqual([...Array<number>(180).fill(0), 20]);
  });

  it('氷の壁の中でも完全に止まり、解けた後は半分の速さになる', () => {
    const state = stepBattle(cast({ ...ready([enemy(0, 5)]), ices: [at(3, 5)] }, at(4, 5)));
    expect(moves(state, 181)).toEqual([...Array<number>(180).fill(0), 10]);
  });

  it('止まっている間も塔とメテオで傷つき、同じ刻みのメテオとの順番で結果が変わらない', () => {
    const state = ready([enemy(0, 5), enemy(1, 4.8, 30)], withArchers(createGame(), [at(5, 5)]));
    const a = stepBattle(cast(cast(state, at(4, 5)), at(4, 5), 'meteor'));
    const b = stepBattle(cast(cast(state, at(4, 5), 'meteor'), at(4, 5)));
    expect(a.enemies).toEqual(b.enemies);
    expect(a).toMatchObject({ kills: 1, enemies: [{ id: 0, hp: HP - CRUSH - ARCHER.damage, frozenUntil: 181 }] });
  });

  it('MP不足、盤外、決着後は拒否する', () => {
    const state = ready([]);
    expect(castSpell({ ...state, mana: BLIZZARD.cost - 1 }, 'blizzard', at(4, 5))).toEqual({ ok: false, reason: 'insufficient-mana' });
    expect(castSpell({ ...state, mana: BLIZZARD.cost }, 'blizzard', at(4, 5)).ok).toBe(true);
    expect(castSpell(state, 'blizzard', at(-1, 5))).toEqual({ ok: false, reason: 'outside' });
    expect(castSpell({ ...state, outcome: 'defeat' }, 'blizzard', at(4, 5))).toEqual({ ok: false, reason: 'not-fighting' });
  });
});

describe('トルネード', () => {
  const enemy = (id: number, cells: number, hp: number = HP) => ({ id, hp, progress: cells * UNITS_PER_CELL });
  const ready = (enemies: BattleState['enemies'], start = createGame()): BattleState => ({
    ...battleOf(start), spawned: COUNT, enemies, mana: MAX_MANA,
  });
  const cast = (state: BattleState, cell: Cell, kind: SpellKind = 'tornado'): BattleState => {
    const result = castSpell(state, kind, cell);
    if (!result.ok) throw new Error(result.reason);
    return result.state;
  };
  const cells = ({ enemies }: BattleState) => enemies.map(({ progress }) => progress / UNITS_PER_CELL);
  const step = GOBLIN.speed / UNITS_PER_CELL;

  it('40MPを使い、範囲内の敵だけを傷つけずに5マス戻す。境界の1.5マスを含む', () => {
    const casted = cast(ready([enemy(0, 11.6), enemy(1, 11.5 - step), enemy(2, 8.5 - step), enemy(3, 8.4 - step)]), at(4, 10));
    expect(casted.mana).toBe(MAX_MANA - 40 * MANA_UNITS);
    const hit = stepBattle(casted);
    [11.6 + step, 6.5, 3.5, 8.4].forEach((cell, i) => expect(cells(hit)[i]).toBeCloseTo(cell));
    expect(hit.enemies.map(({ hp }) => hp)).toEqual([HP, HP, HP, HP]);
    expect(hit).toMatchObject({ kills: 0, leaks: 0, pendingSpells: [], blasts: [{ kind: 'tornado', cell: at(4, 10) }] });
  });

  it('入口より手前へは戻さず、次の刻みからまた進む', () => {
    let state = stepBattle(cast(ready([enemy(0, 3), enemy(1, 4)]), at(4, 3)));
    expect(cells(state)).toEqual([0, 0]);
    state = stepBattle(state);
    expect(state.enemies.map(({ progress }) => progress)).toEqual([GOBLIN.speed, GOBLIN.speed]);
  });

  it('曲がり角では、直線距離ではなく道に沿って戻す', () => {
    const start = maze();
    const from = 14;
    const state = stepBattle(cast(ready([enemy(0, from)], start), start.path[from]!));
    expect(positionOnPath(state.path, state.enemies[0]!.progress - GOBLIN.speed)).toEqual(start.path[from - TORNADO.steps[0]]);
  });

  it('到達した敵は戻せず、着く1刻み前の敵は戻せる', () => {
    const goal = 15 * UNITS_PER_CELL;
    const state = stepBattle(cast(ready([
      { id: 0, hp: HP, progress: goal - GOBLIN.speed }, { id: 1, hp: HP, progress: goal - GOBLIN.speed - 1 },
    ]), at(4, 15)));
    expect(state).toMatchObject({ leaks: 1, castleHp: CASTLE_MAX_HP - 2, enemies: [{ id: 1, progress: 10 * UNITS_PER_CELL - 1 }] });
  });

  it('凍結と減速の残りは変わらず、戻った先でも止まり続ける', () => {
    let state = stepBattle(cast(ready([{ ...enemy(0, 10), chilledUntil: 500 }]), at(4, 10), 'blizzard'));
    state = stepBattle(cast(state, at(4, 10)));
    expect(state.enemies[0]).toMatchObject({ frozenUntil: 181, chilledUntil: 500 });
    const { progress } = state.enemies[0]!;
    while (state.tick < 181) state = stepBattle(state);
    expect(state.enemies[0]!.progress).toBe(progress);
    expect(stepBattle(state).enemies[0]!.progress).toBe(progress + GOBLIN.speed / 2);
  });

  it('同じ刻みの魔法は唱えた順に働く', () => {
    const state = ready([enemy(0, 10)]);
    const hpAfter = (first: SpellKind, second: SpellKind) =>
      stepBattle(cast(cast(state, at(4, 10), first), at(4, 10), second)).enemies[0]!.hp;
    expect(hpAfter('meteor', 'tornado')).toBe(HP - CRUSH);
    // 先に押し戻すと、メテオの範囲から外れる。
    expect(hpAfter('tornado', 'meteor')).toBe(HP);
  });

  it('塔は、押し戻された後の位置で狙う', () => {
    const start = withArchers(createGame(), [at(5, 10)]);
    expect(stepBattle(cast(ready([enemy(0, 10)], start), at(4, 10))).shots).toEqual([]);
    expect(stepBattle(ready([enemy(0, 10)], start)).shots).toHaveLength(1);
  });

  it('MP不足と盤外は拒否する', () => {
    const state = ready([]);
    expect(castSpell({ ...state, mana: TORNADO.cost - 1 }, 'tornado', at(4, 5))).toEqual({ ok: false, reason: 'insufficient-mana' });
    expect(castSpell({ ...state, mana: TORNADO.cost }, 'tornado', at(4, 5)).ok).toBe(true);
    expect(castSpell(state, 'tornado', at(4, 16))).toEqual({ ok: false, reason: 'outside' });
  });
});

describe('ボス（鎧イノシシ）', () => {
  const BOSS_HP = 1000;
  const wave = createWave(
    { kind: 'boar', count: 1, hp: BOSS_HP, interval: 30 }, { kind: 'goblin', count: 1, hp: HP, interval: 30 },
  );
  const boss = (cells: number, hp = BOSS_HP) => ({ id: 0, hp, progress: cells * UNITS_PER_CELL });
  const goblin = (cells: number) => ({ id: 1, hp: HP, progress: cells * UNITS_PER_CELL });
  const ready = (enemies: BattleState['enemies'], start = createGame()): BattleState => ({
    ...createBattle(start.facilities, start.path, { stats: BASE_STATS, field: OPEN_FIELD, wave, castleHp: CASTLE_MAX_HP, mana: MAX_MANA }),
    spawned: 2, enemies,
  });
  const cast = (state: BattleState, kind: SpellKind, cell: Cell): BattleState => {
    const result = castSpell({ ...state, mana: MAX_MANA }, kind, cell);
    if (!result.ok) throw new Error(result.reason);
    return result.state;
  };
  const moved = (state: BattleState) => stepBattle(state).enemies[0]!.progress - state.enemies[0]!.progress;

  it('毎秒0.5マスで歩き、HPがちょうど半分になると毎秒1マスで突進する。氷ではどちらも半分になる', () => {
    expect([501, 500, 1].map((hp) => moved(ready([boss(5, hp)])) * TICKS_PER_SECOND / UNITS_PER_CELL)).toEqual([0.5, 1, 1]);
    const icy = (hp: number) => moved({ ...ready([boss(5, hp)]), ices: [at(3, 5)] });
    expect([icy(501), icy(500)]).toEqual([5, 10]);
  });

  it('ボス以外は、HPが減っても速さが変わらない', () => {
    expect(moved(ready([{ ...goblin(5), hp: 1 }]))).toBe(GOBLIN.speed);
  });

  it('城に着くと10ダメージ。倒すと50G、ほかの敵は5G', () => {
    const near = 15 - 1 / UNITS_PER_CELL;
    expect(stepBattle(ready([boss(near)]))).toMatchObject({ leaks: 1, castleHp: 10, bounty: 0 });
    const hit = stepBattle(cast(ready([boss(5, 30), { ...goblin(5), hp: 30 }]), 'meteor', at(4, 5)));
    expect(hit).toMatchObject({ kills: 2, bounty: 55, outcome: 'victory' });
  });

  it('ブリザードは1.5秒だけ止まる。一緒に受けたほかの敵は3秒のまま', () => {
    const state = stepBattle(cast(ready([boss(5), goblin(5)]), 'blizzard', at(4, 5)));
    expect(state.enemies.map(({ frozenUntil }) => frozenUntil)).toEqual([1 + 90, 1 + 180]);
  });

  it('トルネードは2歩、1歩と弱まり、3回目は効かない。ほかの敵は5歩、3歩、1歩で、4回目は効かない', () => {
    const pushes = (make: (cells: number) => BattleState['enemies'][number], count: number) => {
      let state = ready([make(12)]);
      return Array.from({ length: count }, () => {
        const before = state.enemies[0]!.progress;
        const cell = state.path[Math.round(before / UNITS_PER_CELL)]!;
        state = stepBattle(cast(state, 'tornado', cell));
        // 効かないときも1刻み進むので、−0にならないように足す。
        return Math.round((before - state.enemies[0]!.progress) / UNITS_PER_CELL) + 0;
      });
    };
    expect(pushes(boss, 4)).toEqual([2, 1, 0, 0]);
    expect(pushes(goblin, 5)).toEqual([5, 3, 1, 0, 0]);
  });
});

describe('庭だけの敵の能力', () => {
  const PATH = row(0, 0, 9);
  /** 道の上に敵を並べた戦闘。最初の敵の番号は0。 */
  const scene = (kinds: readonly EnemyKind[], progress: number, facilities: Facilities = new Map(), path: readonly Cell[] = PATH, field = OPEN_FIELD): BattleState => ({
    ...createBattle(facilities, path, {
      stats: BASE_STATS, field, castleHp: 20, mana: MAX_MANA, wave: { spawns: kinds.map((kind, n) => ({ kind, hp: 1000, tick: n })) },
    }),
    tick: THORN.interval + 1, spawned: kinds.length,
    enemies: kinds.map((_, id) => ({ id, hp: 1000, progress: progress * UNITS_PER_CELL })),
  });
  const near = (kind: 'archer' | 'cannon' | 'frost' | 'thorn') => new Map([[cellIndex(at(4, 1)), kind]]);

  it('カタツムリ：1発ごとに6減る。弱い攻撃でも1は受け、HPは増えない', () => {
    const lost = (facility: 'archer' | 'cannon' | 'frost') => [...stepBattle(scene(['goblin'], 4, near(facility))).enemies, ...stepBattle(scene(['snail'], 4, near(facility))).enemies].map(({ hp }) => 1000 - hp);
    expect([lost('archer'), lost('cannon'), lost('frost')]).toEqual([[10, 4], [18, 12], [3, 1]]);
    const pricked = stepBattle({ ...scene(['snail'], 4, near('thorn')), tick: THORN.interval });
    expect(pricked.enemies[0]!.hp).toBe(999);
    const cast = castSpell(scene(['snail'], 4), 'meteor', at(4, 0));
    expect(cast.ok && stepBattle(cast.state).enemies[0]!.hp).toBe(1000 - (30 + 150 - 6));
  });

  it('ペンギン：曲がってから3マス歩くと滑り、次に曲がると戻る。つむじ風で戻ると決め直す', () => {
    const path = [...row(0, 0, 5), ...Array.from({ length: 5 }, (_, n) => at(5, n + 1))];
    const { speed, slide } = ENEMIES.penguin;
    const speedAt = (progress: number) => {
      const state = scene(['penguin'], progress, new Map(), path);
      return enemySpeed(state, state.enemies[0]!);
    };
    expect([0, 2.99, 3, 4.99, 5, 7.99, 8, 9.9].map(speedAt)).toEqual([speed, speed, slide!.speed, slide!.speed, speed, speed, slide!.speed, slide!.speed]);
    const sliding = scene(['penguin'], 4, new Map(), path);
    expect(enemyStatuses(sliding, sliding.enemies[0]!)).toEqual(['sliding']);
    const cast = castSpell(sliding, 'tornado', at(4, 0));
    const back = cast.ok ? stepBattle(cast.state) : sliding;
    expect([back.enemies[0]!.progress, enemySpeed(back, back.enemies[0]!)]).toEqual([0, speed]);
    // 滑っていても、遅くする効果は半分になる。
    expect(enemySpeed({ ...sliding, ices: [at(4, 1)] }, sliding.enemies[0]!)).toBe(slide!.speed / ICE.slowdown);
  });

  it('ミツバチ：花壇のマスの上だけ2倍の速さになり、出ると戻る。ほかの敵は変わらない', () => {
    const field = { ...OPEN_FIELD, beds: new Set([at(3, 0), at(4, 0)].map(cellIndex)) };
    const speedAt = (kind: EnemyKind, progress: number) => {
      const state = scene([kind], progress, new Map(), PATH, field);
      return enemySpeed(state, state.enemies[0]!);
    };
    expect([2, 2.5, 4, 4.49, 4.5].map((progress) => speedAt('bee', progress))).toEqual([24, 48, 48, 48, 24]);
    expect(speedAt('goblin', 3)).toBe(ENEMIES.goblin.speed);
  });

  it.each(['archer', 'cannon', 'frost', 'thorn'] as const)('イタチ：%s の最初の1発だけをかわし、次からは当たる', (kind) => {
    const before = { ...scene(['weasel'], 4, near(kind)), tick: THORN.interval };
    expect(enemyStatuses(before, before.enemies[0]!)).toEqual(['alert']);
    const first = stepBattle(before);
    const [enemy] = first.enemies;
    expect([enemy!.hp, enemy!.dodged, enemy!.chilledUntil]).toEqual([1000, true, undefined]);
    expect(enemyStatuses(first, enemy!)).toEqual([]);
    const again = stepBattle({ ...first, tick: THORN.interval * 2, towers: first.towers.map((tower) => ({ ...tower, cooldown: 0 })) });
    expect(again.enemies[0]!.hp).toBeLessThan(1000);
    expect(again.enemies[0]!.chilledUntil !== undefined).toBe(kind === 'frost');
  });

  it('イタチ：スイカ落としもかわす。傷つけない魔法は当たり、かわす構えは残る。巻き込まれたほかの敵は傷つく', () => {
    const cast = (kind: SpellKind) => {
      const result = castSpell(scene(['weasel', 'goblin'], 4), kind, at(4, 0));
      return result.ok ? stepBattle(result.state).enemies : [];
    };
    const [weasel, rabbit] = cast('meteor');
    expect([weasel!.hp, weasel!.dodged, rabbit!.hp]).toEqual([1000, true, 1000 - 180]);
    expect([cast('blizzard')[0]!.frozenUntil !== undefined, cast('blizzard')[0]!.dodged]).toEqual([true, undefined]);
    expect([cast('tornado')[0]!.pushes, cast('tornado')[0]!.dodged]).toEqual([1, undefined]);
  });

  it('カタツムリには、同じ資金のかぼちゃ砲が、どんぐり小屋の1.5倍以上のダメージを与える', () => {
    const dealt = (kind: EnemyKind, facility: 'archer' | 'cannon', count: number) => {
      const facilities: Facilities = new Map(Array.from({ length: count }, (_, n) => [cellIndex(at(1 + n, 1)), facility] as const));
      const state = scene(Array<EnemyKind>(4).fill(kind), 0, facilities);
      let lost = 0;
      run(state, ({ enemies }) => { lost = Math.max(lost, enemies.reduce((sum, { hp }) => sum + 1000 - hp, 0)); });
      return lost;
    };
    const ratio = (kind: EnemyKind) => dealt(kind, 'cannon', 3) / dealt(kind, 'archer', 6);
    expect(ratio('snail') / ratio('orc')).toBeGreaterThan(1.5);
  });
});

describe('ボス（ハクチョウ）', () => {
  const PATH = row(0, 0, 9);
  const { call } = ENEMIES.swan.boss!;
  const scene = (hp: number, enemy: Partial<Enemy> = {}): BattleState => ({
    ...createBattle(new Map(), PATH, {
      stats: BASE_STATS, field: OPEN_FIELD, castleHp: 20, mana: MAX_MANA, wave: { spawns: [{ kind: 'goblin', hp: 50, tick: 0 }, { kind: 'swan', hp: 1000, tick: 1 }] },
    }),
    tick: 100, spawned: 2, enemies: [{ id: 1, hp, progress: 5 * UNITS_PER_CELL, ...enemy }],
  });

  it('HPが3/4、半分、1/4以下になるたびに、後ろに子を3羽ずつ呼ぶ。同じ割合では1回だけ', () => {
    expect(stepBattle(scene(751)).enemies).toHaveLength(1);
    let state = scene(750);
    const counts: number[] = [];
    for (const hp of [750, 749, 501, 500, 251, 250, 1]) {
      state = stepBattle({ ...state, enemies: state.enemies.map((enemy) => (enemy.id === 1 ? { ...enemy, hp } : enemy)) });
      counts.push(state.enemies.length - 1);
    }
    expect(counts).toEqual([3, 3, 3, 6, 6, 9, 9]);
    const young = state.enemies.filter(({ id }) => id !== 1);
    // ほかの敵の番号と重ならず、番号から種類とHPが分かる。
    expect(new Set(young.map(({ id }) => id)).size).toBe(9);
    for (const { id } of young) expect(spawnOf(state.wave, id)).toEqual({ kind: 'cygnet', hp: 30 });
  });

  it('一度に2つの割合を下回ると2回分が出る。子はハクチョウの位置から後ろへ並び、次の刻みから進む', () => {
    const state = stepBattle(scene(400));
    const [swan, ...young] = state.enemies;
    expect([swan!.calls, young.length]).toEqual([2, 6]);
    expect(young.map(({ progress }) => swan!.progress - progress)).toEqual([0, 1, 2, 3, 4, 5].map((n) => n * call!.gap));
    expect(stepBattle(state).enemies[1]!.progress - young[0]!.progress).toBe(ENEMIES.cygnet.speed);
  });

  it('入口のすぐ近くでは、子が重ならないように前へずらす', () => {
    const [, ...young] = stepBattle(scene(700, { progress: 0 })).enemies;
    expect(young.map(({ progress }) => progress)).toEqual([2, 1, 0].map((n) => n * call!.gap));
  });

  it('凍結、減速、押し戻しは子に引き継がない。倒れたときは呼ばない', () => {
    const [, first] = stepBattle(scene(700, { frozenUntil: 500, chilledUntil: 500, pushes: 2 })).enemies;
    expect(Object.keys(first!).sort()).toEqual(['hp', 'id', 'progress']);
    const cast = castSpell(scene(40), 'meteor', at(5, 0));
    expect(cast.ok && stepBattle(cast.state)).toMatchObject({ enemies: [], outcome: 'victory', kills: 1, bounty: ENEMIES.swan.gold });
  });

  it('子が残っている間は勝ちにならず、残りの敵に数える', () => {
    const state = stepBattle(scene(700));
    expect([state.outcome, remainingEnemies(state)]).toEqual(['fighting', 4]);
    expect(stepBattle({ ...state, enemies: state.enemies.slice(1) }).outcome).toBe('fighting');
  });
});

describe('ボス（モグラ）', () => {
  const { walk, dig } = ENEMIES.mole.boss!.burrow!;
  const SPAWN = 40;
  const wave = { spawns: [{ kind: 'mole', hp: 1000, tick: SPAWN }, { kind: 'goblin', hp: HP, tick: SPAWN + 1 }] } as const;
  const mole = (cells: number, more: Partial<BattleState['enemies'][number]> = {}) => ({ id: 0, hp: 1000, progress: cells * UNITS_PER_CELL, ...more });
  const goblin = (cells: number) => ({ id: 1, hp: HP, progress: cells * UNITS_PER_CELL });
  const ready = (enemies: BattleState['enemies'], age: number, facilities: Facilities = new Map()): BattleState => ({
    ...createBattle(facilities, createGame().path, { stats: BASE_STATS, field: OPEN_FIELD, wave, castleHp: CASTLE_MAX_HP, mana: MAX_MANA }),
    spawned: 2, enemies, tick: SPAWN + age,
  });
  const cast = (state: BattleState, kind: SpellKind, cell: Cell): BattleState => {
    const result = castSpell(state, kind, cell);
    if (!result.ok) throw new Error(result.reason);
    return stepBattle(result.state);
  };
  const under = (age: number, more = {}) => isBurrowed(ready([], age), mole(5, more));

  it('出てきてから3秒歩き、2秒潜るのを繰り返す。境目もずれない', () => {
    expect([walk, dig]).toEqual([3 * TICKS_PER_SECOND, 2 * TICKS_PER_SECOND]);
    expect([0, walk - 1, walk, walk + dig - 1, walk + dig, 2 * walk + dig - 1, 2 * walk + dig].map((age) => under(age)))
      .toEqual([false, false, true, true, false, false, true]);
    expect([0, walk - 30, walk, walk + dig].map((age) => ticksToBurrow(ready([], age), mole(5)))).toEqual([walk, 30, 0, walk]);
    expect(isBurrowed(ready([], walk), goblin(5))).toBe(false);
    expect(ticksToBurrow(ready([], walk), goblin(5))).toBeNull();
  });

  it('潜っていても、同じ速さで進む。HPが減っても突進しない', () => {
    for (const age of [0, walk]) {
      for (const hp of [1000, 1]) {
        const { enemies } = stepBattle(ready([mole(5, { hp })], age));
        expect(((enemies[0]!.progress - 5 * UNITS_PER_CELL) * TICKS_PER_SECOND) / UNITS_PER_CELL).toBeCloseTo(0.6);
      }
    }
    expect(isCharging(wave, mole(5, { hp: 1 }))).toBe(false);
  });

  it.each(['archer', 'cannon', 'frost'] as const)('潜っている間は %s に狙われず、出てくると狙われる', (kind) => {
    const facilities: Facilities = new Map([[cellIndex(at(3, 5)), kind]]);
    const shots = (age: number) => stepBattle(ready([mole(5)], age, facilities));
    expect(shots(walk)).toMatchObject({ shots: [], enemies: [{ hp: 1000 }] });
    expect(shots(walk + dig).shots).toHaveLength(1);
    // 射程内にほかの敵がいれば、先頭のモグラを飛ばして狙う。巻き込みも当たらない。
    const mixed = stepBattle(ready([mole(5.5), goblin(5)], walk, facilities));
    expect(mixed.shots).toHaveLength(1);
    expect(mixed.enemies[0]).toEqual(mole(5.51));
    expect(mixed.enemies[1]!.hp).toBeLessThan(HP);
  });

  it('潜っている間は、棘もどの魔法も当たらない。同じ場所のほかの敵には当たる', () => {
    const tick = SPAWN + walk + 20;
    expect(tick % THORN.interval).toBe(0);
    const thorny = stepBattle({ ...ready([mole(5), goblin(5)], walk + 20), thorns: [at(3, 5)] });
    expect(thorny.enemies.map(({ hp }) => hp)).toEqual([1000, HP - THORN.damage]);
    for (const kind of ['meteor', 'blizzard', 'tornado'] as const) {
      const { enemies } = cast(ready([mole(5), goblin(5)], walk + 1), kind, at(4, 5));
      expect(enemies[0], kind).toEqual(mole(5.01));
      expect(enemies[1], kind).not.toEqual({ ...goblin(5), progress: 5 * UNITS_PER_CELL + GOBLIN.speed });
    }
  });

  it('凍っている間は潜れず、攻撃が当たる。溶けたときに潜る時間なら、残りだけ潜る', () => {
    let state = cast(ready([mole(5)], walk - 1), 'blizzard', at(4, 5));
    const ages: number[] = [];
    for (; state.tick < SPAWN + walk + dig + 1; state = stepBattle(state)) {
      if (isBurrowed(state, state.enemies[0]!)) ages.push(state.tick - SPAWN);
    }
    expect([ages[0], ages.at(-1)]).toEqual([walk + 90, walk + dig - 1]);
    const frozen = mole(5, { frozenUntil: SPAWN + walk + 50 });
    expect(cast(ready([frozen], walk), 'meteor', at(4, 5)).enemies[0]!.hp).toBe(940);
  });

  it('潜るまでの残りは、凍結が解けるのを待つ時間も含む。解けたときに歩く時間なら、次に潜るまでを数える（P2-1）', () => {
    const left = (age: number, frozenFor: number) =>
      ticksToBurrow(ready([], age), mole(5, { frozenUntil: SPAWN + age + frozenFor }));
    expect(left(walk - 60, 90)).toBe(90);
    expect(left(walk - 60, 30)).toBe(60);
    expect(left(walk + dig - 1, 90)).toBe(1 + walk);
    expect(left(walk + dig - 90, 90)).toBe(90 + walk);
    // どの時刻に凍らせても、残りの刻み数だけ進めた時に初めて潜る。
    for (let age = 0; age < walk + dig; age += 7) {
      let state = cast(ready([mole(1)], age), 'blizzard', at(4, 1));
      const expected = state.tick + ticksToBurrow(state, state.enemies[0]!)!;
      while (!isBurrowed(state, state.enemies[0]!)) state = stepBattle(state);
      expect(state.tick, `${age}`).toBe(expected);
    }
  });

  it('ミントの垣（氷）では、潜っていても遅くなる', () => {
    const moved = (state: BattleState) => stepBattle(state).enemies[0]!.progress - state.enemies[0]!.progress;
    expect([0, walk].map((age) => moved({ ...ready([mole(5)], age), ices: [at(3, 5)] }))).toEqual([6, 6]);
  });

  it('潜ったまま城に着いても、10ダメージを与えて到達に数える', () => {
    expect(stepBattle(ready([mole(15 - 1 / UNITS_PER_CELL)], walk))).toMatchObject({ leaks: 1, castleHp: 10, kills: 0 });
  });
});

describe('足止めの上限', () => {
  it('魔力の壁は4個まで効く', () => {
    const regen = (count: number) => createBattle(
      new Map(row(0, 0, count - 1).map((cell) => [cellIndex(cell), 'magic' as const])), createGame().path,
      { stats: BASE_STATS, field: OPEN_FIELD, wave: WAVE, castleHp: CASTLE_MAX_HP, mana: 0 },
    ).manaRegen;
    expect([0, 1, 4, 5, 8].map(regen)).toEqual([2, 3, 6, 6, 6]);
  });

  it.each(['orc', 'boar', 'mole'] as const)('魔力の壁4個で魔法を使い続けても、%s は城に着く', (kind) => {
    const start = createGame();
    const wave = createWave({ kind, count: 1, hp: 5000, interval: 30 });
    const facilities = new Map(row(0, 0, 3).map((cell) => [cellIndex(cell), 'magic' as const]));
    let state = createBattle(facilities, start.path, { stats: BASE_STATS, field: OPEN_FIELD, wave, castleHp: CASTLE_MAX_HP, mana: MAX_MANA });
    // トルネードが効くうちは優先し、その後は、止まっていないときにブリザードを使う。
    while (state.outcome === 'fighting' && state.tick < 10_000) {
      const enemy = state.enemies[0];
      if (enemy) {
        const cell = state.path[Math.round(enemy.progress / UNITS_PER_CELL)]!;
        const pushable = (enemy.pushes ?? 0) < (kind === 'orc' ? 3 : 2);
        const spell = pushable && enemy.progress > 6 * UNITS_PER_CELL ? 'tornado' : 'blizzard';
        const result = state.tick >= (enemy.frozenUntil ?? 0) ? castSpell(state, spell, cell) : null;
        if (result?.ok) state = result.state;
      }
      state = stepBattle(state);
    }
    expect(state).toMatchObject({ outcome: 'victory', leaks: 1 });
  });
});

describe('回復する敵（カエル）', () => {
  const { radius, amount, interval } = ENEMIES.shaman.heal!;
  const SPAWN = 40;
  const wave = { spawns: [
    { kind: 'goblin', hp: 100, tick: 0 }, { kind: 'shaman', hp: 100, tick: SPAWN }, { kind: 'boar', hp: 100, tick: SPAWN + 1 },
    { kind: 'shaman', hp: 100, tick: SPAWN + 2 },
  ] } as const satisfies Wave;
  const enemy = (id: number, cells: number, hp: number, more: Partial<Enemy> = {}): Enemy => ({ id, hp, progress: cells * UNITS_PER_CELL, ...more });
  /** 2体目のカエルは回復の刻みが違うので、同時には働かない。 */
  const ready = (enemies: readonly Enemy[], age: number, facilities: Facilities = new Map()): BattleState => ({
    ...createBattle(facilities, createGame().path, { stats: BASE_STATS, field: OPEN_FIELD, wave, castleHp: CASTLE_MAX_HP, mana: MAX_MANA }),
    spawned: wave.spawns.length, enemies, tick: SPAWN + age,
  });
  const hps = ({ enemies }: BattleState) => enemies.map(({ hp }) => hp);

  it('出てきてから3秒ごとの刻みだけ、傷ついた敵を回復する', () => {
    expect(interval).toBe(3 * TICKS_PER_SECOND);
    const healed = [0, 1, interval - 1, interval, interval + 1, 2 * interval]
      .map((age) => hps(stepBattle(ready([enemy(0, 5, 50), enemy(1, 5, 50)], age)))[0]);
    expect(healed).toEqual([50, 50, 50, 50 + amount, 50, 50 + amount]);
  });

  it('範囲の境目までの敵を、最初のHPまで回復する。離れた敵には届かない', () => {
    // ウサギとカエルは同じ速さなので、間隔は変わらない。
    const after = (cells: number, hp: number) => stepBattle(ready([enemy(0, cells, hp), enemy(1, 5, 100)], interval));
    expect([5 + radius, 5 - radius, 5 + radius + 0.01].map((cells) => hps(after(cells, 50))[0])).toEqual([50 + amount, 50 + amount, 50]);
    expect([100 - amount + 1, 100].map((hp) => hps(after(5, hp))[0])).toEqual([100, 100]);
  });

  it('自分、ほかのカエル、ボスは回復しない', () => {
    expect(hps(stepBattle(ready([enemy(1, 5, 50), enemy(2, 5, 50), enemy(3, 5, 50)], interval)))).toEqual([50, 50, 50]);
  });

  it('霜おろしで止まっている間は回復せず、溶けた後も同じ時刻に回復する', () => {
    const frozen = (frozenUntil: number) => hps(stepBattle(ready([enemy(0, 5, 50), enemy(1, 5, 50, { frozenUntil })], interval)))[0];
    expect([frozen(SPAWN + interval + 1), frozen(SPAWN + interval)]).toEqual([50, 50 + amount]);
    // 同じ刻みに唱えた霜おろしでも止められる。
    const cast = castSpell(ready([enemy(0, 5, 50), enemy(1, 5, 50)], interval), 'blizzard', at(4, 5));
    if (!cast.ok) throw new Error(cast.reason);
    expect(hps(stepBattle(cast.state))).toEqual([50, 50]);
  });

  it('塔の攻撃の後に回復する。その刻みに倒れた敵は生き返らず、倒れたカエルは回復しない', () => {
    const facilities: Facilities = new Map([[cellIndex(at(3, 5)), 'archer']]);
    const dead = stepBattle(ready([enemy(0, 5, 1), enemy(1, 4.5, 50)], interval, facilities));
    expect([dead.kills, dead.enemies.map(({ id }) => id), dead.heals]).toEqual([1, [1], []]);
    const silenced = stepBattle(ready([enemy(0, 4.5, 50), enemy(1, 5, 1)], interval, facilities));
    expect([silenced.kills, hps(silenced)]).toEqual([1, [50]]);
  });

  it('回復した敵がいるときだけ、カエルと回復した敵の位置を表示へ渡す', () => {
    const heals = (hp: number) => stepBattle(ready([enemy(0, 6, hp), enemy(1, 5, 50)], interval)).heals;
    const moved = ENEMIES.shaman.speed / UNITS_PER_CELL;
    expect(heals(50)).toEqual([{ from: { x: 4, y: expect.closeTo(5 + moved) }, radius, to: [{ x: 4, y: expect.closeTo(6 + moved) }] }]);
    expect(heals(100)).toEqual([]);
  });

  it.each([['archer', 8, 70], ['cannon', 4, 130]] as const)('説明のとおり、%sを1か所に集めると、散らしたときに通す群れを、回復されても守り切れる', (kind, count, hp) => {
    const { spawns } = createWave({ kind: 'goblin', count: 6, hp, interval: 18 }, { kind: 'shaman', count: 2, hp, interval: 18 });
    // 直線の道の両側に、240Gずつ並べる。
    const leaks = (rows: readonly number[]) => {
      const cells = rows.flatMap((y) => [at(3, y), at(5, y)]);
      expect(cells).toHaveLength(count);
      return run(createBattle(new Map(cells.map((cell) => [cellIndex(cell), kind])), createGame().path, {
        stats: BASE_STATS, field: OPEN_FIELD, wave: { spawns }, castleHp: CASTLE_MAX_HP, mana: 0,
      })).leaks;
    };
    const [together, apart] = kind === 'archer' ? [[6, 7, 8, 9], [1, 5, 9, 13]] : [[7, 8], [3, 11]];
    expect(leaks(together)).toBe(0);
    expect(leaks(apart)).toBeGreaterThan(0);
  });
});

describe('倒すと分かれる敵（カモの親子）', () => {
  const { count, gap } = ENEMIES.duck.brood!;
  const wave = createWave({ kind: 'duck', count: 2, hp: 200, interval: 30 });
  const enemy = (id: number, cells: number, hp: number, more: Partial<Enemy> = {}): Enemy => ({ id, hp, progress: cells * UNITS_PER_CELL, ...more });
  const ready = (enemies: readonly Enemy[], facilities: Facilities = new Map(), tick = 100): BattleState => ({
    ...createBattle(facilities, createGame().path, { stats: BASE_STATS, field: OPEN_FIELD, wave, castleHp: CASTLE_MAX_HP, mana: MAX_MANA }),
    spawned: 2, enemies, tick,
  });
  const tower: Facilities = new Map([[cellIndex(at(3, 5)), 'archer']]);

  it('倒れた場所から後ろへ並んで3羽出る。番号は重ならず、HPは親の4分の1', () => {
    const state = stepBattle(ready([enemy(0, 5, 1), enemy(1, 1, 200)], tower));
    const spot = 5 * UNITS_PER_CELL + ENEMIES.duck.speed;
    const young = state.enemies.slice(1);
    expect(young.map(({ progress }) => progress)).toEqual([spot, spot - gap, spot - 2 * gap]);
    expect(young.map(({ hp }) => hp)).toEqual([50, 50, 50]);
    expect(young.map(({ id }) => spawnOf(wave, id))).toEqual(Array(count).fill({ kind: 'duckling', hp: 50 }));
    expect(state).toMatchObject({ kills: 1, bounty: 2, outcome: 'fighting', fallen: [{ id: 0 }] });
    expect(remainingEnemies(state)).toBe(4);
    // 2羽とも倒しても、番号は重ならない。
    const both = stepBattle(ready([enemy(0, 5, 1), enemy(1, 5, 1)], new Map([[cellIndex(at(3, 5)), 'cannon']])));
    expect(new Set(both.enemies.map(({ id }) => id)).size).toBe(2 * count);
  });

  it('入口の近くで倒しても、子ガモは重ならない', () => {
    const { enemies } = stepBattle(ready([enemy(0, 0, 1)], new Map([[cellIndex(at(3, 0)), 'archer']])));
    expect(enemies.map(({ progress }) => progress)).toEqual([2 * gap, gap, 0]);
  });

  it('分かれた刻みの攻撃は子ガモに当たらず、次の刻みから進んで攻撃を受ける', () => {
    const thorns: Facilities = new Map([[cellIndex(at(3, 5)), 'thorn'], [cellIndex(at(5, 5)), 'thorn']]);
    const born = stepBattle(ready([enemy(0, 5, 1)], thorns, THORN.interval * 4));
    expect(born.enemies.map(({ hp }) => hp)).toEqual([50, 50, 50]);
    const next = stepBattle(born);
    expect(next.enemies.map(({ progress }, n) => progress - born.enemies[n]!.progress)).toEqual(Array(count).fill(ENEMIES.duckling.speed));
    const cast = castSpell(ready([enemy(0, 5, 1)]), 'meteor', at(4, 5));
    if (!cast.ok) throw new Error(cast.reason);
    expect(stepBattle(cast.state).enemies.map(({ hp }) => hp)).toEqual([50, 50, 50]);
  });

  it('凍結、減速、押し戻された回数を引き継ぐので、分けても魔法は長く効かない', () => {
    const marks = { frozenUntil: 180, chilledUntil: 200, pushes: 3 };
    const born = stepBattle(ready([enemy(0, 5, 1, marks)], tower));
    for (const young of born.enemies) expect(young).toMatchObject(marks);
    expect(stepBattle(born).enemies.map(({ progress }) => progress)).toEqual(born.enemies.map(({ progress }) => progress));
    const cast = castSpell(born, 'tornado', at(4, 5));
    if (!cast.ok) throw new Error(cast.reason);
    expect(stepBattle(cast.state).enemies.map(({ progress }) => progress)).toEqual(born.enemies.map(({ progress }) => progress));
  });

  it('レビューP2: 倒れる刻みに先に受けた霧吹きの減速も、子ガモが引き継ぐ', () => {
    // 塔はマスの順に撃つ。
    const born = (first: 'frost' | 'archer', second: 'frost' | 'archer', hp: number) => stepBattle(ready(
      [enemy(0, 5, hp)], new Map([[cellIndex(at(3, 5)), first], [cellIndex(at(5, 5)), second]])));
    const slowed = born('frost', 'archer', 4);
    expect(slowed.enemies.map(({ chilledUntil }) => chilledUntil)).toEqual(Array(count).fill(101 + FROST.duration));
    expect(stepBattle(slowed).enemies[0]!.progress - slowed.enemies[0]!.progress).toBe(ENEMIES.duckling.speed / 2);
    expect(born('archer', 'frost', 4).enemies.map(({ chilledUntil }) => chilledUntil)).toEqual(Array(count).fill(undefined));
  });

  it('温室に着いたカモは分かれず、ダメージは3。子ガモは1ずつ', () => {
    const goal = 15 * UNITS_PER_CELL;
    const arrived = stepBattle(ready([{ id: 0, hp: 1, progress: goal - 1 }], new Map([[cellIndex(at(3, 15)), 'archer']])));
    expect(arrived).toMatchObject({ kills: 0, leaks: 1, castleHp: CASTLE_MAX_HP - 3, enemies: [], outcome: 'victory' });
    const young = [0, 1, 2].map((n) => ({ id: wave.spawns.length + n, hp: 50, progress: goal - 1 }));
    expect(stepBattle(ready(young))).toMatchObject({ leaks: 3, castleHp: CASTLE_MAX_HP - 3, outcome: 'victory' });
  });

  it('子ガモを含めて全部倒すと勝ち、1組の資金はほかの敵1体と同じ。残りの敵は0になる', () => {
    const sides = [3, 4, 5, 6, 7, 8, 9, 10].flatMap((y) => [at(3, y), at(5, y)]);
    const last = run(createBattle(new Map(sides.map((cell) => [cellIndex(cell), 'archer'])), createGame().path, {
      stats: BASE_STATS, field: OPEN_FIELD, wave, castleHp: CASTLE_MAX_HP, mana: 0,
    }));
    expect(last).toMatchObject({ outcome: 'victory', kills: 2 * (1 + count), leaks: 0, bounty: 2 * GOBLIN.gold });
    expect(remainingEnemies(last)).toBe(0);
  });

  it('カエルは子ガモも、子ガモの最初のHPまで回復する', () => {
    const mixed = createWave({ kind: 'shaman', count: 1, hp: 100, interval: 1 }, { kind: 'duck', count: 1, hp: 200, interval: 1 });
    const young = mixed.spawns.length + 10;
    const state = { ...ready([enemy(0, 5, 100), enemy(young, 5, 45)], new Map(), ENEMIES.shaman.heal!.interval), wave: mixed };
    expect(stepBattle(state).enemies.map(({ hp }) => hp)).toEqual([100, 50]);
  });
});

describe('棘の壁', () => {
  const enemy = (id: number, cells: number, hp: number = HP) => ({ id, hp, progress: cells * UNITS_PER_CELL });
  /** 直線の道の左隣 (3,6) と右隣 (5,6) に棘を置く。 */
  const beside = (cells: readonly Cell[], enemies: BattleState['enemies'], tick = 0): BattleState => ({
    ...battleOf(createGame()), thorns: cells, spawned: COUNT, enemies, tick,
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
    expect(stepBattle(beside(both, [enemy(0, 6)])).enemies[0]?.hp).toBe(HP - THORN.damage * 2);
    expect(stepBattle(beside(both, [enemy(0, 6, 1)]))).toMatchObject({ kills: 1, enemies: [], outcome: 'victory' });
  });

  it('城に着いた敵は、同じ刻みの棘でも撃破に数えない', () => {
    const arriving = { id: 0, hp: 1, progress: 15 * UNITS_PER_CELL - GOBLIN.speed };
    expect(stepBattle(beside([at(3, 15)], [arriving]))).toMatchObject({ kills: 0, leaks: 1 });
  });
});

describe('氷の壁', () => {
  const chilled = (ices: readonly Cell[], progress: number, extra: Partial<BattleState> = {}): BattleState => ({
    ...battleOf(createGame()), ices, spawned: COUNT, enemies: [{ id: 0, hp: 50, progress }], ...extra,
  });
  const step = (state: BattleState) => stepBattle(state).enemies[0]!.progress - state.enemies[0]!.progress;

  it('範囲内の敵だけを半分の速さにし、境界を含み、いくつ重ねても同じ', () => {
    const near = 6 * UNITS_PER_CELL;
    expect(step(chilled([], near))).toBe(GOBLIN.speed);
    expect(step(chilled([at(3, 6)], near))).toBe((GOBLIN.speed / ICE.slowdown));
    expect(step(chilled([at(3, 6), at(5, 6), at(3, 7)], near))).toBe((GOBLIN.speed / ICE.slowdown));
    // 横に1マスなので、縦に0.75マス離れると、中心からちょうど1.25マス。
    const edge = 5.25 * UNITS_PER_CELL;
    expect(step(chilled([at(3, 6)], edge))).toBe((GOBLIN.speed / ICE.slowdown));
    expect(step(chilled([at(3, 6)], edge - 1))).toBe(GOBLIN.speed);
    expect(step(chilled([at(3, 6)], 9 * UNITS_PER_CELL))).toBe(GOBLIN.speed);
  });

  it('入口のそばでは、出現した刻みから遅くなる', () => {
    const state = { ...battleOf(createGame()), ices: [at(3, 0)] };
    expect(stepBattle(state).enemies[0]?.progress).toBe((GOBLIN.speed / ICE.slowdown));
  });

  it('範囲を抜けると元の速さに戻り、通り抜ける1.5マス分だけ到着が遅れる', () => {
    const ticks = (ices: readonly Cell[]) => {
      let state = chilled(ices, 0);
      for (; state.outcome === 'fighting'; ) state = stepBattle(state);
      return [state.tick, state.leaks];
    };
    expect(ticks([])).toEqual([900, 1]);
    expect(ticks([at(3, 6)])).toEqual([900 + (1.5 * UNITS_PER_CELL) / (GOBLIN.speed / ICE.slowdown) / 2 + 1, 1]);
  });

  it('遅い敵と速い敵が並んでも、到達と撃破を二重に数えない', () => {
    const { facilities, path } = mustApply(maze(), { type: 'remove', cell: at(8, 9) });
    const state = createBattle(new Map(facilities).set(cellIndex(at(8, 9)), 'ice'), path, {
      stats: BASE_STATS, field: OPEN_FIELD, wave: { ...WAVE, spawns: WAVE.spawns.map((spawn) => ({ ...spawn, hp: 120 })) }, castleHp: CASTLE_MAX_HP, mana: 0,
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
    let state = createBattle(placed, path, { stats: BASE_STATS, field: OPEN_FIELD, wave: WAVE, castleHp: CASTLE_MAX_HP, mana });
    for (let n = 0; n < seconds * TICKS_PER_SECOND; n++) state = stepBattle(state);
    return state.mana / MANA_UNITS;
  };

  it('1つごとに回復が毎秒1MP増え、上限は変わらない', () => {
    expect([0, 1, 2, 4].map((count) => manaAfter(count, 0, 5))).toEqual([10, 15, 20, 30]);
    expect(manaAfter(4, MAX_MANA - 1, 1)).toBe(100);
  });
});

describe('ウルフ', () => {
  const PACK: Wave = { spawns: [{ kind: 'goblin', hp: 50, tick: 0 }, { kind: 'wolf', hp: 30, tick: 60 }] };
  const wolfBattle = (ices: readonly Cell[] = []): BattleState => ({
    ...createBattle(createGame().facilities, createGame().path, {
      stats: BASE_STATS, field: OPEN_FIELD, wave: PACK, castleHp: CASTLE_MAX_HP, mana: 0,
    }), ices,
  });

  it('Waveの並びどおりの種類とHPで出て、ゴブリンより速く進んで追い抜く', () => {
    const arrivals: number[] = [];
    let state = wolfBattle();
    while (state.outcome === 'fighting') {
      const before = state.enemies;
      state = stepBattle(state);
      if (state.tick === 61) expect(state.enemies.map(({ hp, progress }) => [hp, progress])).toEqual([[50, 1220], [30, 32]]);
      arrivals.push(...before.filter(({ id }) => !state.enemies.some((e) => e.id === id)).map(({ id }) => id));
    }
    expect(arrivals).toEqual([1, 0]);
    // 15マスを32ずつ進むので563刻み。60刻み遅れて出ても先に着く。
    expect(state).toMatchObject({ tick: 900, leaks: 2, castleHp: 20 - ENEMIES.goblin.damage - ENEMIES.wolf.damage });
  });

  it('塔は、追い抜いたウルフを先に狙う', () => {
    const { facilities, path } = withArchers(createGame(), [at(5, 6)]);
    const battle = createBattle(facilities, path, { stats: BASE_STATS, field: OPEN_FIELD, wave: PACK, castleHp: 20, mana: 0 });
    const enemies = [{ id: 0, hp: 50, progress: 6 * UNITS_PER_CELL }, { id: 1, hp: 30, progress: 6.5 * UNITS_PER_CELL }];
    expect(stepBattle({ ...battle, spawned: 2, enemies }).enemies.map(({ hp }) => hp)).toEqual([50, 20]);
  });

  it('氷の壁では、それぞれの速さの半分になる', () => {
    const progress = 6 * UNITS_PER_CELL;
    const state = { ...wolfBattle([at(3, 6)]), spawned: 2, enemies: [{ id: 0, hp: 50, progress }, { id: 1, hp: 30, progress }] };
    expect(stepBattle(state).enemies.map((enemy) => enemy.progress - progress)).toEqual([10, 16]);
    for (const { speed } of Object.values(ENEMIES)) expect(Number.isInteger(speed / ICE.slowdown)).toBe(true);
  });
});

describe('砲塔', () => {
  const enemy = (id: number, cells: number, hp: number = HP) => ({ id, hp, progress: cells * UNITS_PER_CELL });
  const cannons = (cells: readonly Cell[], enemies: BattleState['enemies'], archers: readonly Cell[] = []): BattleState => {
    const start = withArchers(createGame(500), archers);
    const { facilities, path } = cells.reduce(
      (state, cell) => mustApply(state, { type: 'build', facility: 'cannon', cell }), start,
    );
    const battle = createBattle(facilities, path, { stats: BASE_STATS, field: OPEN_FIELD, wave: WAVE, castleHp: CASTLE_MAX_HP, mana: 0 });
    return { ...battle, spawned: COUNT, enemies };
  };

  it('先頭を狙い、周り1マス以内の敵すべてを傷つける。境界を含む', () => {
    const next = stepBattle(cannons([at(5, 6)], [enemy(0, 7), enemy(1, 6), enemy(2, 5.99), enemy(3, 6.5)]));
    expect(next.enemies.map(({ hp }) => HP - hp)).toEqual([CANNON.damage, CANNON.damage, 0, CANNON.damage]);
    expect(next.shots).toMatchObject([{ kind: 'cannon', from: at(5, 6) }]);
  });

  it('同じ資金なら、群れにはかぼちゃ砲、硬い1体とボスにはどんぐり小屋が、はっきり強い', () => {
    /** 240Gずつ道の両側に並べて、1体も通さない最大のHP。 */
    const limit = (kind: 'archer' | 'cannon', enemy: EnemyKind, count: number, interval: number) => {
      const cells = [6, 7, 8, 9].flatMap((y) => [at(3, y), at(5, y)]).slice(0, kind === 'archer' ? 8 : 4);
      const holds = (hp: number) => run(createBattle(new Map(cells.map((cell) => [cellIndex(cell), kind])), createGame().path, {
        stats: BASE_STATS, field: OPEN_FIELD, wave: createWave({ kind: enemy, count, hp, interval }), castleHp: CASTLE_MAX_HP, mana: 0,
      })).leaks === 0;
      let [low, high] = [1, 4000];
      while (high - low > 1) { const hp = Math.floor((low + high) / 2); if (holds(hp)) low = hp; else high = hp; }
      return low;
    };
    const ratio = (...enemy: [EnemyKind, number, number]) => limit('cannon', ...enemy) / limit('archer', ...enemy);
    expect(ratio('slime', 24, 14)).toBeGreaterThan(1.2);
    expect(ratio('goblin', 12, 18)).toBeGreaterThan(1.2);
    expect(ratio('orc', 1, 30)).toBeLessThan(0.7);
    expect(ratio('boar', 1, 120)).toBeLessThan(0.7);
  });

  it('P1: 直線の道で、ちょうど1マス後ろの敵を必ず巻き込む', () => {
    const { facilities, path } = mustApply(createGame(), { type: 'build', facility: 'cannon', cell: at(3, 0) });
    let state = createBattle(facilities, path, { stats: BASE_STATS, field: OPEN_FIELD, wave: WAVES[1]!, castleHp: CASTLE_MAX_HP, mana: 0 });
    for (let n = 0; n < 193; n++) state = stepBattle(state);
    expect(state.shots).toHaveLength(1);
    const hit = state.enemies.filter(({ id }) => id === 3 || id === 6);
    // ID 3は、2発目（97刻み目、標的は1940）でもちょうど1マス後ろの740にいて、2回目の被弾になる。
    expect(hit).toEqual([{ id: 3, hp: 64, progress: 2660 }, { id: 6, hp: 82, progress: 1460 }]);
  });

  it.each([[719, true], [720, true], [721, false]])('P1: 角の%d単位手前にいる敵を、角の先への砲撃が巻き込む：%s', (before, included) => {
    // 右へ進み、(9,6) で下へ曲がる道。720と960の直角なので、720でちょうど1マスになる。
    const maze = buildAll(createGame(), row(7, 0, 7));
    const { facilities, path } = mustApply(maze, { type: 'build', facility: 'cannon', cell: at(8, 7) });
    const corner = 11 * UNITS_PER_CELL;
    expect(positionOnPath(path, corner)).toEqual(at(9, 6));
    const battle = createBattle(facilities, path, { stats: BASE_STATS, field: OPEN_FIELD, wave: WAVE, castleHp: CASTLE_MAX_HP, mana: 0 });
    const enemies = [corner + 960, corner - before].map((p, id) => ({ id, hp: HP, progress: p - GOBLIN.speed }));
    const next = stepBattle({ ...battle, spawned: COUNT, enemies });
    expect(next.enemies.map(({ hp }) => hp < HP)).toEqual([true, included]);
  });

  it('P1: どの範囲も、道のりの全位置で整数の計算と一致する', () => {
    // 射程、棘と氷、メテオ、砲撃の半径。縦の直線の隣の列から測る。
    const { path } = createGame();
    const wrong: unknown[] = [];
    for (const [radius, dx] of [[2.5, 1.5], [1.25, 1], [1.5, 0.9], [1, 0], [1, 0.6], [2.5, 2]] as const) {
      for (let progress = 0; progress <= 15 * UNITS_PER_CELL; progress++) {
        for (const y of [5, 6]) {
          const exact = (dx * UNITS_PER_CELL) ** 2 + (progress - y * UNITS_PER_CELL) ** 2 <= (radius * UNITS_PER_CELL) ** 2;
          if (isWithin(positionOnPath(path, progress), { x: 4 + dx, y }, radius) !== exact) wrong.push([radius, dx, y, progress]);
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it('巻き込む敵は、射程の外にいても傷つく', () => {
    // 先頭は (4,6)、後ろは (4,5.05)。塔 (6,7) からの距離は約2.24と約2.79マス。
    const next = stepBattle(cannons([at(6, 7)], [enemy(0, 6), enemy(1, 5.05)]));
    expect(next.enemies.map(({ hp }) => HP - hp)).toEqual([CANNON.damage, CANNON.damage]);
    expect(stepBattle(cannons([at(6, 7)], [enemy(1, 5.05)])).shots).toHaveLength(0);
  });

  it('決まった間隔で撃つ', () => {
    let state = cannons([at(5, 6)], [enemy(0, 5, 1000)]);
    const ticks: number[] = [];
    for (let n = 0; n <= CANNON.interval; n++) {
      state = stepBattle(state);
      if (state.shots.length > 0) ticks.push(n);
    }
    expect(ticks).toEqual([0, CANNON.interval]);
  });

  it('1発でまとめて倒しても1体ずつ数え、倒した敵は次の塔の標的にならない', () => {
    const next = stepBattle(cannons([at(3, 6)], [enemy(0, 6, 1), enemy(1, 5.8, 1), enemy(2, 5.6, HP)], [at(5, 6)]));
    expect(next).toMatchObject({ kills: 2, enemies: [{ id: 2, hp: HP - CANNON.damage - ARCHER.damage }] });
  });

  it('弓塔の強化は砲塔には効かない', () => {
    const battle = cannons([at(5, 6)], [enemy(0, 3.3)]);
    const stats = { ...BASE_STATS, archerRange: 9, archerDamage: 99 };
    expect(stepBattle({ ...battle, stats }).shots).toHaveLength(0);
  });
});

describe('氷結塔', () => {
  const enemy = (id: number, cells: number, hp: number = HP) => ({ id, hp, progress: cells * UNITS_PER_CELL });
  const place = (facility: 'archer' | 'frost' | 'ice', cells: readonly Cell[], start = createGame()): GameState =>
    cells.reduce((state, cell) => mustApply(state, { type: 'build', facility, cell }), start);
  const frosts = (cells: readonly Cell[], enemies: BattleState['enemies']): BattleState =>
    ({ ...battleOf(place('frost', cells)), spawned: COUNT, enemies });
  const steps = (state: BattleState, count: number): BattleState =>
    Array.from({ length: count }).reduce<BattleState>((current) => stepBattle(current), state);

  it('先頭を狙い、周り1マス以内の敵すべてを傷つけて遅くする。境界を含む', () => {
    const battle = frosts([at(5, 6)], [enemy(0, 7), enemy(1, 6), enemy(2, 5.99)]);
    const hit = stepBattle(battle);
    expect(hit.shots).toMatchObject([{ kind: 'frost', from: at(5, 6) }]);
    expect(hit.enemies.map(({ hp }) => hp)).toEqual([HP - FROST.damage, HP - FROST.damage, HP]);
    const after = stepBattle(hit);
    expect(after.enemies.map(({ progress }, i) => progress - hit.enemies[i]!.progress))
      .toEqual([GOBLIN.speed / 2, GOBLIN.speed / 2, GOBLIN.speed]);
  });

  it('ちょうど2秒だけ遅くなり、元の速さに戻る', () => {
    // 1発だけ撃たせて、進んだ距離を1刻みずつ調べる。
    let state: BattleState = { ...stepBattle(frosts([at(5, 6)], [enemy(0, 5)])), towers: [] };
    const moves: number[] = [];
    for (let n = 0; n < FROST.duration + 2; n++) {
      const before = state.enemies[0]!.progress;
      state = stepBattle(state);
      moves.push(state.enemies[0]!.progress - before);
    }
    expect(moves).toEqual([...Array<number>(FROST.duration).fill(10), 20, 20]);
  });

  it('撃ち直すと効果の残りは2秒に戻り、足し合わせない', () => {
    const first = stepBattle(frosts([at(5, 6)], [enemy(0, 5)]));
    expect(first.enemies[0]!.chilledUntil).toBe(1 + FROST.duration);
    const second = steps(first, FROST.interval);
    expect(second.shots).toHaveLength(1);
    expect(second.enemies[0]!.chilledUntil).toBe(FROST.interval + 1 + FROST.duration);
  });

  it('氷の壁や2基目と重なっても、速さは半分まで', () => {
    const { facilities, path } = place('frost', [at(5, 6), at(5, 5)]);
    const battle = createBattle(facilities, path, { stats: BASE_STATS, field: OPEN_FIELD, wave: WAVE, castleHp: CASTLE_MAX_HP, mana: 0 });
    const hit = stepBattle({ ...battle, ices: [at(3, 5), at(3, 6)], spawned: COUNT, enemies: [enemy(0, 5)] });
    expect(hit.shots).toHaveLength(2);
    expect(stepBattle(hit).enemies[0]!.progress - hit.enemies[0]!.progress).toBe(GOBLIN.speed / 2);
  });

  it('倒した敵は1回だけ数え、次の塔の標的にならない', () => {
    const { facilities, path } = place('archer', [at(5, 6)], place('frost', [at(3, 6)]));
    const battle = createBattle(facilities, path, { stats: BASE_STATS, field: OPEN_FIELD, wave: WAVE, castleHp: CASTLE_MAX_HP, mana: 0 });
    const next = stepBattle({ ...battle, spawned: COUNT, enemies: [enemy(0, 6, FROST.damage), enemy(1, 5.8, HP)] });
    expect(next).toMatchObject({ kills: 1, shots: [{ kind: 'frost' }, { kind: 'archer' }] });
    expect(next.enemies).toMatchObject([{ id: 1, hp: HP - FROST.damage - ARCHER.damage }]);
  });

  it('弓塔の強化は効かない', () => {
    const battle = frosts([at(5, 6)], [enemy(0, 5), enemy(1, 3.3)]);
    const stats = { ...BASE_STATS, archerDamage: 99, archerRange: 9 };
    expect(stepBattle({ ...battle, stats })).toEqual({ ...stepBattle(battle), stats });
    // 射程の外の敵だけなら、弓塔の射程が伸びても撃たない。
    expect(stepBattle({ ...frosts([at(5, 6)], [enemy(1, 3.3)]), stats }).shots).toEqual([]);
  });
});

describe('スライム', () => {
  const swarm = createWave(
    { kind: 'goblin', count: 2, hp: 50, interval: 24 },
    { kind: 'slime', count: 3, hp: 20, interval: 8 },
    { kind: 'wolf', count: 1, hp: 30, interval: 18 },
  );

  it('前の群れの間隔に続けて、短い間隔でまとまって出る', () => {
    expect(swarm.spawns.map(({ kind, tick }) => [kind, tick])).toEqual([
      ['goblin', 0], ['goblin', 24], ['slime', 48], ['slime', 56], ['slime', 64], ['wolf', 72],
    ]);
  });

  it('決めた刻みに出て、ゴブリンより遅く進み、城に1ダメージを与える', () => {
    const born = new Map<number, number>();
    const { facilities, path } = createGame();
    const end = run(createBattle(facilities, path, { stats: BASE_STATS, field: OPEN_FIELD, wave: swarm, castleHp: CASTLE_MAX_HP, mana: 0 }),
      ({ tick, enemies }) => enemies.forEach(({ id }) => born.has(id) || born.set(id, tick - 1)));
    expect([...born.values()]).toEqual(swarm.spawns.map(({ tick }) => tick));
    // 最後のスライムが15マスを毎秒0.8マスで進み終えた刻みに決着する。
    expect(end).toMatchObject({ outcome: 'victory', leaks: 6, castleHp: 20 - 3 * 2 - 3 * 1, tick: 64 + (15 * UNITS_PER_CELL) / 16 });
  });

  it('オークはゴブリンに追い抜かれ、城に4ダメージを与える', () => {
    const wave = createWave({ kind: 'orc', count: 1, hp: 500, interval: 30 }, { kind: 'goblin', count: 1, hp: 50, interval: 18 });
    const { facilities, path } = createGame();
    const hp: number[] = [];
    const end = run(createBattle(facilities, path, { stats: BASE_STATS, field: OPEN_FIELD, wave, castleHp: CASTLE_MAX_HP, mana: 0 }),
      ({ castleHp }) => hp.at(-1) !== castleHp && hp.push(castleHp));
    expect(hp).toEqual([20, 18, 14]);
    expect(end.tick).toBe(Math.ceil((15 * UNITS_PER_CELL) / ENEMIES.orc.speed));
  });

  it('Wave 3はHP600のオーク2体で始まり、先頭は1秒に0.7マス進む', () => {
    const wave = WAVES[2]!;
    expect(wave.spawns.slice(0, 3)).toEqual([
      { kind: 'orc', hp: 600, tick: 0 }, { kind: 'orc', hp: 600, tick: 30 }, { kind: 'goblin', hp: 180, tick: 60 },
    ]);
    const { facilities, path } = createGame();
    let state = createBattle(facilities, path, { stats: BASE_STATS, field: OPEN_FIELD, wave, castleHp: CASTLE_MAX_HP, mana: 0 });
    while (state.enemies.length === 0) state = stepBattle(state);
    const start = state.enemies[0]!.progress;
    for (let n = 0; n < TICKS_PER_SECOND; n++) state = stepBattle(state);
    expect(state.enemies[0]!.progress - start).toBe(840);
  });

  it('どのWaveの敵も、出てくる刻みが増えていき、氷で半分にした速さが整数になる', () => {
    for (const { spawns } of WAVES) {
      expect(spawns[0]!.tick).toBe(0);
      spawns.slice(1).forEach(({ tick }, i) => expect(tick).toBeGreaterThan(spawns[i]!.tick));
    }
    for (const { speed } of Object.values(ENEMIES)) expect(Number.isInteger(speed / ICE.slowdown)).toBe(true);
  });
});

describe('報酬による強化', () => {
  const upgraded = (stats: Partial<typeof BASE_STATS>, towers: readonly Cell[], cells: number): BattleState => {
    const { facilities, path } = withArchers(createGame(), towers);
    const battle = createBattle(facilities, path, {
      stats: { ...BASE_STATS, ...stats }, field: OPEN_FIELD, wave: WAVE, castleHp: CASTLE_MAX_HP, mana: METEOR.cost,
    });
    return { ...battle, spawned: COUNT, enemies: [{ id: 0, hp: 50, progress: cells * UNITS_PER_CELL }] };
  };

  it('弓塔の攻撃力とメテオの威力がダメージに反映される', () => {
    expect(stepBattle(upgraded({ archerDamage: 13 }, [at(5, 6)], 6)).enemies[0]?.hp).toBe(37);
    const cast = castSpell(upgraded({ meteorDamage: 36 }, [], 6), 'meteor', at(4, 6));
    expect(cast.ok && stepBattle(cast.state).enemies[0]?.hp).toBe(50 - 36 - 8);
  });

  it('砲塔の攻撃力が、巻き込んだ敵へのダメージにも反映される。弓塔には効かない', () => {
    const stats = { ...BASE_STATS, cannonDamage: 13 };
    const { facilities, path } = createGame();
    const hit = (kind: 'archer' | 'cannon') => {
      const battle = createBattle(new Map([...facilities, [cellIndex(at(5, 6)), kind]]), path, {
        stats, field: OPEN_FIELD, wave: WAVE, castleHp: CASTLE_MAX_HP, mana: 0,
      });
      const enemies = [6, 5.5].map((cells, id) => ({ id, hp: 50, progress: cells * UNITS_PER_CELL }));
      return stepBattle({ ...battle, spawned: COUNT, enemies }).enemies.map(({ hp }) => hp);
    };
    expect([hit('cannon'), hit('archer')]).toEqual([[37, 37], [40, 50]]);
  });

  it('氷結塔の効果時間が伸びると、その刻みだけ長く遅くなる', () => {
    const { facilities, path } = createGame();
    const battle = createBattle(new Map([...facilities, [cellIndex(at(5, 6)), 'frost']]), path, {
      stats: { ...BASE_STATS, frostDuration: 180 }, field: OPEN_FIELD, wave: WAVE, castleHp: CASTLE_MAX_HP, mana: 0,
    });
    const next = stepBattle({ ...battle, spawned: COUNT, enemies: [{ id: 0, hp: 50, progress: 6 * UNITS_PER_CELL }] });
    expect(next.enemies[0]?.chilledUntil).toBe(181);
    expect([isChilled({ ...next, tick: 180 }, next.enemies[0]!), isChilled({ ...next, tick: 181 }, next.enemies[0]!)]).toEqual([true, false]);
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
