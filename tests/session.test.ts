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

  it('撤去モードのタップは撤去になる', () => {
    const session = new GameSession(buildAll(createGame(), [at(4, 7)]));
    session.setMode('remove');
    expect(session.tapCell(at(4, 7)).ok).toBe(true);
    expect(session.state.walls.size).toBe(0);
  });
});

describe('画面の文言', () => {
  it('歩数の変化と拒否理由を文字で伝える', () => {
    const session = new GameSession(createGame());
    const messages: string[] = [];
    session.subscribe((event) => messages.push(describeEvent(event)));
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
