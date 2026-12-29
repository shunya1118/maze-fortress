import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGame } from '../src/core/game';
import { GameSession, type SessionEvent } from '../src/core/session';
import { MessageLine, PASSING_MS } from '../src/ui/messageLine';
import type { Message } from '../src/ui/messages';
import { at, mustApply } from './helpers';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const SHORT_OF_MP = { text: 'MPが足りません（スイカ落としは50MP）', rejected: true };
const WATCHED = { text: '基準になる、ふつうの敵', rejected: false };
const FIGHTING = { text: '防衛中', rejected: false };

/** MPを使い切ってから ticks だけ進めた戦闘。塔があれば撃破、なければ到達が起きる。 */
function fighting(ticks: number, tower = false) {
  const start = createGame(1000);
  const session = new GameSession(tower ? mustApply(start, { type: 'build', facility: 'archer', cell: at(3, 3) }) : start);
  const shown: { now: Message | null } = { now: null };
  const line = new MessageLine(session, (message) => { shown.now = message; });
  const types: SessionEvent['type'][] = [];
  session.subscribe((event) => { types.push(event.type); line.onEvent(event); });
  session.startBattle();
  session.toggleAim('meteor');
  session.tapCell(at(8, 14));
  run(session, ticks);
  types.length = 0;
  return { session, line, shown, types };
}

function run(session: GameSession, ticks: number): void {
  for (let i = 0; i < ticks; i++) session.tickBattle();
}

/** 進める間に回復したMPを使い、スイカ落としの分に足りなくする。効果は敵のいない所に出す。 */
function spendMana(session: GameSession): void {
  while (session.canCast('meteor')) {
    session.toggleAim('meteor');
    session.tapCell(at(8, 14));
  }
}

/** 次に撃破か到達が起きるまで進める。 */
function untilBattleEvent(session: GameSession, types: readonly string[]): void {
  for (let i = 0; i < 3000 && !types.includes('battle'); i++) run(session, 1);
  expect(types).toContain('battle');
}

describe('一時的な案内（#43）', () => {
  it.each([['到達', 890, false], ['撃破', 1, true]] as const)('MP不足の直後に%sがあっても2秒間残り、その後は今の状況の文に戻る', (_, ticks, tower) => {
    const { session, shown, types } = fighting(ticks, tower);
    spendMana(session);
    session.toggleAim('meteor');
    expect(shown.now).toEqual(SHORT_OF_MP);
    types.length = 0;
    untilBattleEvent(session, types);
    expect(session.battle![tower ? 'kills' : 'leaks']).toBe(1);
    expect(shown.now).toEqual(SHORT_OF_MP);
    vi.advanceTimersByTime(PASSING_MS - 1);
    expect(shown.now).toEqual(SHORT_OF_MP);
    vi.advanceTimersByTime(1);
    expect(shown.now).toEqual(FIGHTING);
  });

  it('魔法の結果も、敵の到達で消えない', () => {
    // 1体目が着いた後の、霜おろしの分のMPがたまったところ。
    const { session, shown, types } = fighting(905);
    session.toggleAim('blizzard');
    session.tapCell(at(8, 14));
    types.length = 0;
    untilBattleEvent(session, types);
    expect(shown.now).toEqual({ text: '霜おろしを使いました', rejected: false });
  });

  it('敵を見ている間も理由を残し、2秒後はその敵の案内に戻る', () => {
    const { session, shown, types } = fighting(890);
    spendMana(session);
    session.tapEnemy(5);
    session.toggleAim('meteor');
    types.length = 0;
    untilBattleEvent(session, types);
    expect(shown.now).toEqual(SHORT_OF_MP);
    vi.advanceTimersByTime(PASSING_MS);
    expect(shown.now).toEqual(WATCHED);
  });

  it('一時的な案内がなければ、戦闘の変化に合わせて今の状況の文にする', () => {
    const { session, line, shown, types } = fighting(890);
    line.show({ text: '前の文', rejected: false });
    types.length = 0;
    untilBattleEvent(session, types);
    expect(shown.now).toEqual(FIGHTING);
  });

  it('新しい操作をしたら、すぐに切り替え、前の予約で消さない', () => {
    const { session, shown } = fighting(100);
    spendMana(session);
    session.toggleAim('meteor');
    vi.advanceTimersByTime(PASSING_MS - 1);
    session.tapCell(at(8, 8));
    const rejected = { text: '防衛中は配置を変えられません', rejected: true };
    expect(shown.now).toEqual(rejected);
    vi.advanceTimersByTime(1);
    expect(shown.now).toEqual(rejected);
    session.togglePause();
    expect(shown.now).toEqual({ text: '停止中（配置は変えられません）', rejected: false });
  });

  it('決着したら、すぐに決着の文を出し、後から消さない', () => {
    const { session, shown } = fighting(100);
    for (let i = 0; i < 5000 && session.phase === 'battle'; i++) {
      // 決着する刻みまで、一時的な案内を出し続ける。
      session.tapCell(at(8, 8));
      run(session, 1);
    }
    expect(session.phase).toBe('result');
    const result = { text: '敗北：Wave 1で温室のHPが0になりました', rejected: false };
    expect(shown.now).toEqual(result);
    vi.advanceTimersByTime(PASSING_MS * 2);
    expect(shown.now).toEqual(result);
  });
});
