import { describe, expect, it } from 'vitest';
import { FROST, createBattle, stepBattle, towerPower, type BattleState } from '../src/core/battle';
import { FACILITY_COST, TOWERS, UPGRADE_COST, type FacilityKind, type Levels, type TowerLevel } from '../src/core/facility';
import { applyAction, cheapestUpgrade, createGame, type Action, type GameState } from '../src/core/game';
import { OPEN_FIELD, cellIndex, type Cell } from '../src/core/grid';
import { BASE_STATS, REWARDS, upgradeLimit } from '../src/core/rewards';
import { restoreRun } from '../src/core/savedRun';
import { GameSession } from '../src/core/session';
import { STAGES } from '../src/core/stages';
import { WAVES } from '../src/core/waves';
import { previewMarks } from '../src/game/previewMarks';
import { TapGesture, upgradedCells, type PointerInput } from '../src/game/tapGesture';
import { describeEvent, toolMessage, upgradeLabel } from '../src/ui/messages';
import { at, buildAll, mustApply, row, seededRandom } from './helpers';

const CELL = at(2, 5);
const up = (cell: Cell): Action => ({ type: 'upgrade', cell });
const put = (state: GameState, facility: FacilityKind, cell = CELL) => mustApply(state, { type: 'build', facility, cell });
const levelOf = (state: GameState, cell = CELL) => state.levels.get(cellIndex(cell)) ?? 1;

describe('塔の強化の資金', () => {
  it.each(TOWERS)('%s：1段階ずつ3段階まで上がり、撤去すると使った分だけが戻る', (kind) => {
    const start = createGame(1000);
    const [second, third] = UPGRADE_COST[kind];
    const built = put(start, kind);
    const two = mustApply(built, up(CELL));
    const three = mustApply(two, up(CELL));
    expect([built, two, three].map((state) => levelOf(state))).toEqual([1, 2, 3]);
    expect([built.gold - two.gold, two.gold - three.gold]).toEqual([second, third]);
    expect(applyAction(three, up(CELL))).toEqual({ ok: false, reason: 'max-level' });
    const removed = mustApply(three, { type: 'remove', cell: CELL });
    expect([removed.gold, removed.levels.size, removed.facilities.size]).toEqual([1000, 0, 0]);
    // 建て直した塔は、段階1から始まる。
    expect(levelOf(put(removed, kind))).toBe(1);
  });

  it('塔のないマス、資金不足、盤外、入口、温室は拒否し、状態を変えない', () => {
    const state = put(put(createGame(94), 'archer'), 'wall', at(3, 5));
    expect(state.gold).toBe(59);
    for (const [cell, reason] of [
      [CELL, 'insufficient-gold'], [at(3, 5), 'not-tower'], [at(7, 7), 'not-tower'], [at(-1, 0), 'outside'],
      [OPEN_FIELD.entrance, 'entrance'], [OPEN_FIELD.castle, 'castle'],
    ] as const) expect(applyAction(state, up(cell)), reason).toEqual({ ok: false, reason });
    expect([state.gold, state.levels.size]).toEqual([59, 0]);
  });

  it('「戻す」は1段階ずつ、「リセット」はWaveの始まりの段階へ戻る', () => {
    const start = createGame(1000);
    const built = put(start, 'cannon');
    const two = mustApply(built, up(CELL));
    const three = mustApply(two, up(CELL));
    const undone = mustApply(three, { type: 'undo' });
    expect([levelOf(undone), undone.gold]).toEqual([2, two.gold]);
    expect(levelOf(mustApply(undone, { type: 'undo' }))).toBe(1);
    const removed = mustApply(three, { type: 'remove', cell: CELL });
    expect(levelOf(mustApply(removed, { type: 'undo' }))).toBe(3);
    expect(mustApply(three, { type: 'reset' })).toEqual(start);
  });

  it('なぞると塔だけを1段階ずつ強化し、1回の「戻す」で戻る。資金が尽きた先は飛ばす', () => {
    let state = createGame(260);
    for (const x of [1, 2, 4]) state = put(state, 'archer', at(x, 5));
    state = put(state, 'wall', at(3, 5));
    expect(state.gold).toBe(165);
    const cells = row(5, 0, 4);
    const result = applyAction(state, { type: 'upgrade-line', cells });
    if (!result.ok) throw new Error(result.reason);
    expect([result.state.gold, [...result.state.levels]]).toEqual([45, [[cellIndex(at(1, 5)), 2], [cellIndex(at(2, 5)), 2]]]);
    expect(result.skipped?.map(({ reason }) => reason)).toEqual(['not-tower', 'not-tower', 'insufficient-gold']);
    expect(previewMarks(cells, result).map(({ mark }) => mark)).toEqual(['cross', 'ok', 'ok', 'cross', 'cross']);
    const undone = mustApply(result.state, { type: 'undo' });
    expect([undone.gold, undone.levels.size, undone.facilities]).toEqual([165, 0, state.facilities]);
    // まとめて撤去しても、使った分だけが戻る。
    expect(mustApply(result.state, { type: 'remove-line', cells }).gold).toBe(260);
  });

  it('でたらめな操作を続けても、資金と使った額の合計は変わらない', () => {
    const random = seededRandom(9);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
    let state = createGame(1500);
    let upgrades = 0;
    for (let n = 0; n < 3000; n++) {
      const cell = at(Math.floor(random() * 4), 4 + Math.floor(random() * 3));
      const cells = row(cell.y, 0, 3);
      const action = pick<Action>([
        { type: 'build', facility: pick(['wall', ...TOWERS]), cell }, { type: 'build-line', facility: pick(TOWERS), cells },
        up(cell), up(cell), { type: 'upgrade-line', cells }, { type: 'remove', cell }, { type: 'remove-line', cells }, { type: 'undo' },
      ]);
      const result = applyAction(state, action);
      if (!result.ok) continue;
      if (action.type.startsWith('upgrade')) upgrades++;
      state = result.state;
      expect(state.gold).toBeGreaterThanOrEqual(0);
      for (const index of state.levels.keys()) expect(TOWERS).toContain(state.facilities.get(index));
      const cleared = [4, 5, 6].reduce((current, y) => {
        const next = applyAction(current, { type: 'remove-line', cells: row(y, 0, 3) });
        return next.ok ? next.state : current;
      }, state);
      expect([cleared.gold, cleared.facilities.size, cleared.levels.size]).toEqual([1500, 0, 0]);
    }
    expect(upgrades).toBeGreaterThan(100);
  });

  it('ボタンには、強化できる塔のうち最も安い価格を出す', () => {
    const empty = createGame(1000);
    expect([cheapestUpgrade(empty), upgradeLabel(empty), toolMessage(empty, 'upgrade')]).toEqual([null, '−', '強化：塔を建てると使えます']);
    const both = put(put(empty, 'cannon'), 'archer', at(5, 5));
    expect(upgradeLabel(both)).toBe('60G〜');
    const raised = mustApply(both, up(at(5, 5)));
    expect(upgradeLabel(raised)).toBe('90G〜');
    const top = mustApply(mustApply(put(empty, 'frost'), up(CELL)), up(CELL));
    expect([upgradeLabel(top), toolMessage(top, 'upgrade')]).toEqual(['−', '強化：どの塔も最大です']);
    expect(toolMessage(put(createGame(80), 'archer'), 'upgrade')).toBe('強化（60G〜・資金不足）：塔をタップかなぞる');
  });
});

describe('強化した塔の強さ', () => {
  const battleOf = (state: GameState, wave = 2, levels: Levels = state.levels): BattleState => createBattle(
    state.facilities, state.path, { field: OPEN_FIELD, stats: BASE_STATS, wave: WAVES[wave]!, castleHp: 20, mana: 0 }, levels);
  /** 温室のHPに関わらず最後まで戦い、着いた敵の数を返す。 */
  const leaksOf = (state: GameState, wave: number): number => {
    let battle = battleOf(state, wave);
    for (let n = 0; battle.outcome === 'fighting'; n++) {
      if (n > 20_000) throw new Error('戦闘が終わらない');
      battle = stepBattle({ ...battle, castleHp: 20 });
    }
    return battle.leaks;
  };

  it('段階ごとの1発の強さ。報酬の強化に足す', () => {
    const power = (kind: (typeof TOWERS)[number], stats = BASE_STATS) => ([1, 2, 3] as const).map((level) => {
      const { damage, duration } = towerPower(kind, level, stats);
      return [damage, duration];
    });
    expect(power('pea')).toEqual([[3, 0], [10, 0], [24, 0]]);
    // どんぐり小屋の報酬は、豆の垣には効かない。
    expect(power('pea', { ...BASE_STATS, archerDamage: 19 })).toEqual(power('pea'));
    expect(power('archer')).toEqual([[10, 0], [18, 0], [32, 0]]);
    expect(power('cannon')).toEqual([[18, 0], [32, 0], [58, 0]]);
    expect(power('frost')).toEqual([[3, 120], [6, 150], [11, 180]]);
    expect(power('archer', { ...BASE_STATS, archerDamage: 19 })).toEqual([[19, 0], [27, 0], [41, 0]]);
    expect(power('frost', { ...BASE_STATS, frostDuration: 240 })).toEqual([[3, 240], [6, 270], [11, 300]]);
  });

  it.each(TOWERS)('%s：戦闘で、その段階の分だけ敵が傷つく', (kind) => {
    const state = put(createGame(1000), kind, at(5, 3));
    for (const level of [1, 2, 3] as const) {
      let battle = battleOf(state, 2, new Map([[cellIndex(at(5, 3)), level]]));
      while (battle.shots.length === 0) battle = stepBattle(battle);
      const { damage, duration } = towerPower(kind, level, BASE_STATS);
      const [first] = battle.enemies;
      expect(battle.wave.spawns[0]!.hp - first!.hp).toBe(damage);
      // 撃った刻みの次から数える。
      if (kind === 'frost') expect(first!.chilledUntil! - battle.tick).toBe(duration);
      else expect(first!.chilledUntil).toBeUndefined();
    }
  });

  it('同じ資金なら、どの塔も、どの報酬の後でも、強化より新しく建てる方が1Gあたりの攻撃力が高い', () => {
    const max = (id: 'archer-damage' | 'cannon-damage') => {
      const reward = REWARDS[id];
      return reward.type === 'upgrade' ? upgradeLimit(reward) : 0;
    };
    for (const stats of [BASE_STATS, { ...BASE_STATS, archerDamage: max('archer-damage'), cannonDamage: max('cannon-damage') }]) {
      for (const kind of TOWERS) {
        const damage = (level: TowerLevel) => towerPower(kind, level, stats).damage;
        // 豆の垣は生け垣の代わりに置くので、生け垣との差額で比べる。
        const fresh = damage(1) / (FACILITY_COST[kind]! - (kind === 'pea' ? FACILITY_COST.wall! : 0));
        const [second, third] = UPGRADE_COST[kind];
        expect(fresh, kind).toBeGreaterThan((damage(2) - damage(1)) / second);
        expect(fresh, kind).toBeGreaterThan((damage(3) - damage(2)) / third);
      }
    }
    expect(FROST.damage).toBe(3);
  });

  it('空きがあるうちは建てる方が、埋まった後は強化する方が、突破される数が減る', () => {
    // 2列の間を通る道に、両側から届く場所を8つ使う。
    const spots = [...row(4, 3, 6), ...row(6, 3, 6)];
    const maze = buildAll(createGame(10_000), [...row(4, 0, 2), ...row(4, 7, 8), ...row(6, 1, 2), ...row(6, 7, 9)]);
    const archers = (count: number) => spots.slice(0, count).reduce((state, cell) => put(state, 'archer', cell), maze);
    const raise = (state: GameState, count: number) => spots.slice(0, count).reduce((now, cell) => mustApply(now, up(cell)), state);
    const base = archers(4);
    // 同じ120G。塔4基を増やすか、2基を強化するか。
    const wider = archers(8);
    const higher = raise(base, 2);
    expect(base.gold - wider.gold).toBe(120);
    expect(base.gold - higher.gold).toBe(120);
    const [none, wide, high] = [base, wider, higher].map((state) => leaksOf(state, 1)) as [number, number, number];
    expect(wide).toBeLessThan(high);
    expect(high).toBeLessThan(none);
    // 8つとも埋まった後は、強化でさらに減る。
    const full = leaksOf(wider, 2);
    const raised = leaksOf(raise(wider, 8), 2);
    const top = leaksOf(raise(raise(wider, 8), 8), 2);
    expect(raised).toBeLessThan(full);
    expect(top).toBeLessThan(raised);
  });
});

describe('強化の操作', () => {
  const input = (cell: Cell, time: number): PointerInput => ({
    field: OPEN_FIELD, id: 1, button: 0, wasTouch: true, wasCanceled: false, cell, position: { x: cell.x + 0.5, y: cell.y + 0.5 },
    inView: true, frame: '0,0', tracing: true, time,
  });
  /** 盤面と同じ順に、押す、離す、操作、強化の通知をつなぐ。 */
  const board = (gold = 1000) => {
    const session = new GameSession(createGame(gold));
    const gesture = new TapGesture();
    let now = 0;
    session.subscribe((event) => {
      if (event.type === 'tool') gesture.upgraded([], 0);
      if (event.type !== 'action' || !event.result.ok) return;
      gesture.upgraded(upgradedCells(event.action, event.result), now);
    });
    const tap = (cell: Cell, time: number, to = cell) => {
      gesture.down(input(cell, time));
      now = time + 50;
      const cells = gesture.up(input(to, now));
      if (cells?.length === 1) session.tapCell(cells[0]!);
      else if (cells) session.traceCells(cells);
    };
    return { session, tap };
  };

  it('塔を選んで連打しても、建つだけで強化されない', () => {
    const { session, tap } = board();
    session.setTool('archer');
    for (let n = 0; n < 10; n++) tap(CELL, n * 700);
    expect([session.state.gold, levelOf(session.state)]).toEqual([970, 1]);
  });

  it('強化を選んで連打しても1段階だけ上がる。間を空けて押すと次へ進む', () => {
    const { session, tap } = board();
    session.setTool('archer');
    tap(CELL, 0);
    session.setTool('upgrade');
    for (let n = 0; n < 12; n++) tap(CELL, 1000 + n * 200);
    expect(levelOf(session.state)).toBe(2);
    tap(CELL, 1000 + 11 * 200 + 600);
    expect(levelOf(session.state)).toBe(3);
  });

  it('なぞって強化した塔も、続けて押した分は受け付けない。別の塔はすぐに強化できる', () => {
    const { session, tap } = board();
    session.setTool('archer');
    tap(at(1, 5), 0, at(3, 5));
    tap(at(1, 8), 1000);
    session.setTool('upgrade');
    tap(at(1, 5), 2000, at(3, 5));
    tap(at(2, 5), 2200);
    tap(at(1, 8), 2300);
    expect([1, 2, 3].map((x) => levelOf(session.state, at(x, 5)))).toEqual([2, 2, 2]);
    expect(levelOf(session.state, at(1, 8))).toBe(2);
  });

  it('結果と拒否の理由を、段階と価格で伝える', () => {
    const { session } = board(120);
    const texts: string[] = [];
    session.subscribe((event) => texts.push(describeEvent(session, event).text));
    session.setTool('archer');
    session.tapCell(CELL);
    session.setTool('upgrade');
    session.tapCell(CELL);
    session.tapCell(CELL);
    session.tapCell(at(8, 8));
    session.traceCells(row(5, 1, 3));
    session.dispatch({ type: 'undo' });
    session.traceCells(row(5, 1, 3));
    expect(texts.filter((_, i) => i !== 0 && i !== 1)).toEqual([
      '強化（60G〜）：塔をタップかなぞる', 'どんぐり小屋をLv2に強化：攻撃力18', '資金が足りません（Lv3への強化は120G）',
      '強化できるのは塔と豆の垣だけです', '資金が足りません', '1つ戻しました：15歩のまま（±0）', '1基を強化（−60G）',
    ]);
  });

  it('防衛中は強化できない。次のWaveと「最初から」では、段階が残る', () => {
    const { session } = board();
    session.setTool('archer');
    session.traceCells(row(3, 1, 8));
    session.setTool('upgrade');
    session.tapCell(at(4, 3));
    session.tapCell(at(4, 3));
    session.startBattle();
    expect(session.battle!.towers.map(({ level }) => level)).toEqual([1, 1, 1, 3, 1, 1, 1, 1]);
    expect(session.dispatch(up(at(5, 3)))).toEqual({ ok: false, reason: 'in-battle' });
    while (session.phase === 'battle') {
      Object.assign(session.battle!, { castleHp: 20 });
      session.tickBattle();
    }
    session.chooseReward(session.offers[0]!);
    expect([session.waveNumber, levelOf(session.state, at(4, 3))]).toEqual([2, 3]);
    session.tapCell(at(5, 3));
    session.dispatch({ type: 'reset' });
    expect([4, 5].map((x) => levelOf(session.state, at(x, 3)))).toEqual([3, 1]);
    session.startBattle();
    session.togglePause();
    session.retry();
    expect([session.waveNumber, levelOf(session.state, at(4, 3)), session.tool]).toEqual([1, 3, 'upgrade']);
    // 別の庭は、塔のない盤面から始まる。
    session.selectStage(STAGES[0]!);
    expect([session.state.levels.size, session.tool]).toEqual([0, 'wall']);
  });
});

describe('強化と途中保存', () => {
  const raised = () => {
    const session = new GameSession(createGame(500), 84);
    session.setTool('archer');
    session.traceCells(row(3, 1, 3));
    session.setTool('upgrade');
    session.tapCell(at(1, 3));
    session.tapCell(at(1, 3));
    session.tapCell(at(2, 3));
    return session;
  };
  const reopen = (session: GameSession) => GameSession.resume(restoreRun(structuredClone(session.savedRun))!);

  it('建設中と報酬選びから、段階も戻る。撤去で戻る資金も同じ', () => {
    const session = raised();
    const building = reopen(session);
    expect([building.state.levels, building.state.gold]).toEqual([session.state.levels, 170]);
    session.startBattle();
    while (session.phase === 'battle') {
      Object.assign(session.battle!, { castleHp: 14 });
      session.tickBattle();
    }
    const choosing = reopen(session);
    expect(choosing.state.levels).toEqual(session.state.levels);
    choosing.chooseReward(choosing.offers[0]!);
    const next = reopen(choosing);
    const before = next.state.gold;
    next.dispatch({ type: 'remove', cell: at(1, 3) });
    expect(next.state.gold - before).toBe(210);
    expect(reopen(next).state.levels).toEqual(new Map([[cellIndex(at(2, 3)), 2]]));
    next.startBattle();
    next.togglePause();
    next.retry();
    expect(next.state.levels).toEqual(session.state.levels);
  });

  it('段階の欄がないv0.9.0の記録は、どの塔も段階1として続ける', () => {
    const session = new GameSession(createGame(), 84);
    session.setTool('archer');
    session.tapCell(CELL);
    session.startBattle();
    while (session.phase === 'battle') {
      Object.assign(session.battle!, { castleHp: 14 });
      session.tickBattle();
    }
    session.chooseReward(session.offers[0]!);
    const saved = structuredClone(session.savedRun!);
    const strip = <T extends object>(board: T) => { const { levels, ...rest } = board as T & { levels?: unknown }; return rest; };
    const run = restoreRun({
      ...saved, board: strip(saved.board), start: strip(saved.start), first: { board: strip(saved.first!.board), start: strip(saved.first!.start) },
    })!;
    expect([run.state.levels.size, run.state.gold, run.progress.waveIndex]).toEqual([0, session.state.gold, 1]);
    expect(applyAction(run.state, up(CELL)).ok).toBe(true);
  });

  it('段階の値が壊れているか、資金と合わない記録は使わない', () => {
    const saved = structuredClone(raised().savedRun!);
    const [a, b, c] = [1, 2, 3].map((x) => cellIndex(at(x, 3))) as [number, number, number];
    const restore = (levels: unknown) => restoreRun({ ...saved, board: { ...saved.board, levels } });
    expect(restore([[a, 3], [b, 2]])).not.toBeNull();
    for (const levels of [
      null, 'x', [], [[a, 3]], [[a, 3], [b, 3]], [[a, 3], [b, 2], [c, 1]], [[a, 4], [b, 2]], [[a, 2.5], [b, 2]], [[a, '3'], [b, 2]],
      [[a, 3], [b, 2], [b, 2]], [[a, 3], [99, 2]], [[a, 3], [b, 2], [99, 2]],
    ]) expect(restore(levels), JSON.stringify(levels)).toBeNull();
  });
});

describe('issue #9 レビューの指摘', () => {
  const input = (cell: Cell, time: number): PointerInput => ({
    field: OPEN_FIELD, id: 1, button: 0, wasTouch: true, wasCanceled: false, cell, position: { x: cell.x + 0.5, y: cell.y + 0.5 },
    inView: true, frame: '0,0', tracing: true, time,
  });
  const [A, B] = [at(3, 1), at(5, 1)];
  const play = () => {
    const session = new GameSession(createGame(300));
    session.setTool('archer');
    session.tapCell(A);
    session.tapCell(B);
    session.setTool('upgrade');
    const gesture = new TapGesture();
    let now = 0;
    session.subscribe((event) => {
      if (event.type === 'action' && event.result.ok) gesture.upgraded(upgradedCells(event.action, event.result), now);
    });
    /** 押して50ms後に離す。離す直前の予告の資金を返す。 */
    const press = (from: Cell, time: number, to = from): number | null => {
      gesture.down(input(from, time));
      now = time + 50;
      gesture.move(input(to, now));
      const shown = gesture.previewCells;
      const preview = shown && session.preview(...shown);
      const cells = gesture.up(input(to, now));
      expect(cells).toEqual(shown);
      if (cells?.length === 1) session.tapCell(cells[0]!);
      else if (cells) session.traceCells(cells);
      return preview?.ok ? preview.state.gold : null;
    };
    const look = () => [levelOf(session.state, A), levelOf(session.state, B), session.state.gold, session.state.history.length];
    return { press, look };
  };

  it('P2-1: 別の塔を挟んで押しても、0.5秒以内は同じ塔を再び強化しない', () => {
    const { press, look } = play();
    expect([press(A, 0), press(B, 200), press(A, 400)]).toEqual([180, 120, null]);
    expect(look()).toEqual([2, 2, 120, 4]);
    // 拒否した押下（400ms）から数え直す。
    expect(press(A, 899)).toBeNull();
    expect(look()).toEqual([2, 2, 120, 4]);
    expect(press(A, 899 + 500)).toBe(0);
    expect(look()).toEqual([3, 2, 0, 5]);
  });

  it('P2-1: 別の塔からなぞっても、強化したばかりの塔は予告でも確定でも外す', () => {
    const { press, look } = play();
    expect([press(A, 0), press(B, 200, A)]).toEqual([180, 120]);
    expect(look()).toEqual([2, 2, 120, 4]);
  });

  it('P2-2: 段階の違う霧吹きの塔が同時に当たっても、左右によらず長い方の減速が残る', () => {
    const state = put(put(createGame(1000), 'frost', A), 'frost', B);
    for (const strong of [A, B]) {
      let battle = createBattle(state.facilities, state.path, {
        field: OPEN_FIELD, stats: BASE_STATS, wave: WAVES[0]!, castleHp: 20, mana: 0,
      }, new Map([[cellIndex(strong), 3]]));
      while (battle.shots.length === 0) battle = stepBattle(battle);
      expect(battle.shots).toHaveLength(2);
      expect([battle.enemies[0]!.hp, battle.enemies[0]!.chilledUntil! - battle.tick]).toEqual([36, 180]);
    }
  });

  it('P2-2: 後から弱い塔が当たると、残りが長ければ保ち、短ければ2秒に戻す', () => {
    const state = put(createGame(1000), 'frost', A);
    for (const [left, expected] of [[170, 170], [30, 120]] as const) {
      let battle = createBattle(state.facilities, state.path, {
        field: OPEN_FIELD, stats: BASE_STATS, wave: WAVES[0]!, castleHp: 20, mana: 0,
      });
      while (battle.enemies.length === 0) battle = stepBattle(battle);
      battle = {
        ...battle, towers: battle.towers.map((tower) => ({ ...tower, cooldown: 0 })),
        enemies: [{ ...battle.enemies[0]!, hp: 50, progress: 1200, chilledUntil: battle.tick + 1 + left }],
      };
      battle = stepBattle(battle);
      expect(battle.shots).toHaveLength(1);
      expect(battle.enemies[0]!.chilledUntil! - battle.tick).toBe(expected);
    }
  });
});
