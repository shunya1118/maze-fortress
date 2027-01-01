import { describe, expect, it } from 'vitest';
import { effectRange } from '../src/core/battle';
import type { FacilityKind } from '../src/core/facility';
import { createGame, type GameState } from '../src/core/game';
import { OPEN_FIELD, cellIndex, type Cell } from '../src/core/grid';
import { BASE_STATS } from '../src/core/rewards';
import { GameSession, type SessionEvent } from '../src/core/session';
import { TapGesture, type PointerInput } from '../src/game/tapGesture';
import { currentMessage, describeEvent } from '../src/ui/messages';
import { at, mustApply } from './helpers';

const CELLS: Readonly<Record<FacilityKind, Cell>> = {
  wall: at(0, 5), pea: at(0, 8), archer: at(2, 5), cannon: at(6, 5), frost: at(2, 8), thorn: at(6, 8), ice: at(2, 11), magic: at(6, 11),
};

function allFacilities(): GameState {
  const start = createGame(1000);
  const stocked = { ...start, stock: { ...start.stock, thorn: 1, ice: 1, magic: 1 } };
  return (Object.keys(CELLS) as FacilityKind[]).reduce(
    (state, facility) => mustApply(state, { type: 'build', facility, cell: CELLS[facility] }), stocked,
  );
}

function fighting(state = allFacilities()) {
  const session = new GameSession(state);
  session.startBattle();
  const events: SessionEvent[] = [];
  session.subscribe((event) => events.push(event));
  return { session, events };
}

function run(session: GameSession, ticks: number): void {
  for (let i = 0; i < ticks; i++) session.tickBattle();
}

describe('防衛中に施設の範囲を見る', () => {
  it('届く範囲は、報酬の強化を含めた今の値になる', () => {
    const stats = { ...BASE_STATS, archerRange: 3.5 };
    const ranges = (Object.keys(CELLS) as FacilityKind[]).map((kind) => [kind, effectRange(kind, stats)]);
    expect(Object.fromEntries(ranges)).toEqual({ wall: null, pea: 1.5, archer: 3.5, cannon: 2.5, frost: 2.5, thorn: 1.25, ice: 1.25, magic: null });
  });

  it('押した施設の名前、段階、強さ、範囲を案内に出し、戦闘が進んでも残す', () => {
    const { session, events } = fighting(mustApply(allFacilities(), { type: 'upgrade', cell: CELLS.archer }));
    const texts = (['archer', 'cannon', 'frost', 'thorn', 'ice'] as const).map((kind) => {
      session.tapCell(CELLS[kind]);
      expect(session.inspected).toEqual(CELLS[kind]);
      return describeEvent(session, events.at(-1)!);
    });
    expect(texts).toEqual([
      'どんぐり小屋 Lv2：攻撃力18・射程2.5',
      'かぼちゃ砲 Lv1：攻撃力18・射程2.5',
      '霧吹きの塔 Lv1：攻撃力3・効果2秒・射程2.5',
      'バラの垣：0.5秒ごとに3ダメージ・範囲1.25',
      'ミントの垣：敵の速さを1/2にする・範囲1.25',
    ].map((text) => ({ text, rejected: false })));
    expect(events.every(({ type }) => type === 'inspect')).toBe(true);
    run(session, 300);
    session.togglePause();
    session.toggleSpeed();
    expect(session.inspected).toEqual(CELLS.ice);
    expect(currentMessage(session)).toContain('ミントの垣');
  });

  it.each([
    ['同じ塔', CELLS.archer], ['空き地', at(8, 8)], ['生け垣', CELLS.wall], ['月見草の垣', CELLS.magic], ['盤外', at(-1, 0)],
  ])('%sを押すと消え、今の状況の文に戻る', (_, cell) => {
    const { session, events } = fighting();
    session.tapCell(CELLS.archer);
    session.tapCell(cell);
    expect(session.inspected).toBeNull();
    expect(events.map(({ type }) => type)).toEqual(['inspect', 'inspect']);
    expect(currentMessage(session)).toBe('防衛中');
  });

  it('見ていないときに範囲のない所を押すと、これまでどおり理由を出す', () => {
    const { session, events } = fighting();
    session.tapCell(at(8, 8));
    expect(describeEvent(session, events[0]!)).toEqual({ text: '防衛中は配置を変えられません', rejected: true });
  });

  it('盤外の座標を、番号が同じになる塔と取り違えない', () => {
    const { session } = fighting();
    const outside = at(CELLS.archer.x + 10, CELLS.archer.y - 1);
    const collides = cellIndex(outside) === cellIndex(CELLS.archer);
    session.tapCell(outside);
    expect([collides, session.inspected]).toEqual([true, null]);
  });

  it('停止中も使え、魔法を選ぶと消えて、塔の上でも魔法が優先される', () => {
    const { session, events } = fighting();
    session.togglePause();
    session.tapCell(CELLS.archer);
    expect(session.inspected).toEqual(CELLS.archer);
    session.toggleAim('meteor');
    expect(session.inspected).toBeNull();
    session.tapCell(CELLS.archer);
    expect(events.at(-1)).toMatchObject({ type: 'cast', kind: 'meteor', result: { ok: true } });
    expect(session.inspected).toBeNull();
  });

  it('MPが足りず魔法を選べなかったときは、範囲を残す', () => {
    const { session } = fighting();
    session.toggleAim('meteor');
    session.tapCell(at(8, 8));
    session.tapCell(CELLS.archer);
    session.toggleAim('meteor');
    expect([session.aiming, session.inspected]).toEqual([null, CELLS.archer]);
  });

  it('範囲を見ても、戦闘の結果と配置が変わらない', () => {
    const { session: plain } = fighting();
    const { session: watched } = fighting();
    const { state } = watched;
    for (let i = 0; i < 5000 && plain.phase === 'battle'; i++) {
      if (i % 7 === 0) watched.tapCell(Object.values(CELLS)[(i / 7) % 7]!);
      run(plain, 1);
      run(watched, 1);
    }
    expect(plain.phase).not.toBe('battle');
    expect(watched.battle).toEqual(plain.battle);
    expect(watched.state).toBe(state);
  });

  it('決着、やり直し、建設中は残らない', () => {
    const { session } = fighting();
    session.tapCell(CELLS.archer);
    session.togglePause();
    session.retry();
    expect(session.inspected).toBeNull();
    session.tapCell(CELLS.archer);
    expect(session.inspected).toBeNull();
    session.startBattle();
    // 決着する刻みまで見続ける。
    session.tapCell(CELLS.archer);
    run(session, 5000);
    expect(session.phase).not.toBe('battle');
    expect(session.inspected).toBeNull();
  });

  it('強化した直後に出撃しても、続けて押して範囲を出し入れできる。建設中の連打は防ぐ', () => {
    const cell = CELLS.archer;
    const gesture = new TapGesture();
    const input = (time: number, tracing: boolean): PointerInput => ({
      field: OPEN_FIELD, id: 1, button: 0, wasTouch: true, wasCanceled: false, cell, position: { x: cell.x + 0.5, y: cell.y + 0.5 },
      frame: '', inView: true, tracing, time,
    });
    const tap = (time: number, tracing: boolean) => {
      gesture.down(input(time, tracing));
      return gesture.up(input(time + 50, tracing));
    };
    gesture.upgraded([cell], 0);
    expect(tap(100, true)).toBeNull();
    const { session } = fighting();
    const shown = [200, 400, 600].map((time) => {
      for (const target of tap(time, false) ?? []) session.tapCell(target);
      return session.inspected;
    });
    expect(shown).toEqual([cell, null, cell]);
  });
});
