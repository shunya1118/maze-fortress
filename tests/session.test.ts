import { describe, expect, it } from 'vitest';
import { createGame } from '../src/core/game';
import { GameSession } from '../src/core/session';
import { describeEvent, formatDelta } from '../src/ui/messages';
import { at, buildAll, row } from './helpers';

describe('GameSession', () => {
  it('プレビューは状態を変えず、確定したときと同じ結果を返す', () => {
    const session = new GameSession(buildAll(createGame(), row(7, 0, 8)));
    for (const cell of [at(9, 7), at(8, 7), at(4, 0), at(5, 10)]) {
      const before = session.state;
      const preview = session.preview(cell);
      expect(session.state).toBe(before);
      expect(session.tapCell(cell)).toEqual(preview);
    }
  });

  it('同じマスを連続タップしても建設は1回', () => {
    const session = new GameSession(createGame());
    session.tapCell(at(4, 7));
    session.tapCell(at(4, 7));
    expect(session.state.gold).toBe(195);
    expect(session.state.history).toHaveLength(1);
  });

  it('撤去を選んだときのタップは撤去になる', () => {
    const session = new GameSession(buildAll(createGame(), [at(4, 7)]));
    session.setTool('remove');
    expect(session.tapCell(at(4, 7)).ok).toBe(true);
    expect(session.state.facilities.size).toBe(0);
  });
});

describe('画面の文言', () => {
  it('歩数の変化と拒否理由を文字で伝える', () => {
    const session = new GameSession(createGame());
    const messages: string[] = [];
    session.subscribe((event) => messages.push(describeEvent(session, event).text));
    session.tapCell(at(4, 7));
    session.dispatch({ type: 'undo' });
    session.tapCell(at(0, 0));
    session.tapCell(at(4, 15));
    expect(messages).toEqual([
      '石壁を建設：15歩 → 17歩（+2）',
      '1つ戻しました：17歩 → 15歩（−2）',
      '石壁を建設：15歩のまま（±0）',
      '城は変更できません',
    ]);
  });

  it('差分には必ず符号を付ける', () => {
    expect([2, 0, -10].map(formatDelta)).toEqual(['+2', '±0', '−10']);
  });
});

describe('出撃', () => {
  const drain = (session: GameSession) => {
    for (let n = 0; n < 20_000 && session.battle?.outcome === 'fighting'; n++) session.tickBattle();
  };

  it('戦闘中は建設・撤去・戻す・リセットを拒否し、配置と資金を保つ', () => {
    const session = new GameSession(buildAll(createGame(), [at(4, 7)]));
    session.startBattle();
    const before = session.state;
    expect(session.tapCell(at(1, 1))).toEqual({ ok: false, reason: 'in-battle' });
    expect(session.dispatch({ type: 'undo' })).toEqual({ ok: false, reason: 'in-battle' });
    expect(session.dispatch({ type: 'reset' })).toEqual({ ok: false, reason: 'in-battle' });
    session.setTool('remove');
    expect(session.tapCell(at(4, 7))).toEqual({ ok: false, reason: 'in-battle' });
    expect(session.state).toBe(before);
  });

  it('二重に出撃しても戦闘はやり直しにならない', () => {
    const session = new GameSession(createGame());
    session.startBattle();
    for (let n = 0; n < 100; n++) session.tickBattle();
    session.startBattle();
    expect(session.battle?.tick).toBe(100);
  });

  it('建設に戻ると配置と履歴が残り、次の出撃に前回の敵や被害を持ち込まない', () => {
    const session = new GameSession(buildAll(createGame(), [at(4, 7)]));
    session.startBattle();
    drain(session);
    expect(session.battle?.outcome).toBe('defeat');
    session.returnToBuild();
    expect([session.battle, session.state.gold, session.state.history.length]).toEqual([null, 195, 1]);

    session.startBattle();
    expect(session.battle).toMatchObject({ tick: 0, spawned: 0, enemies: [], castleHp: 20, kills: 0, leaks: 0 });
  });

  it('決着は1回だけ通知し、結果を文字で伝える', () => {
    const session = new GameSession(createGame());
    const messages: string[] = [];
    session.subscribe((event) => messages.push(describeEvent(session, event).text));
    session.startBattle();
    drain(session);
    for (let n = 0; n < 100; n++) session.tickBattle();
    expect(messages.at(0)).toBe('ゴブリン12体が来ます');
    expect(messages.filter((text) => text.includes('敗北'))).toEqual(['敗北：城のHPが0になりました（撃破0体）']);
  });
});
