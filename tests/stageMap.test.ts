import { describe, expect, it } from 'vitest';
import { createGame } from '../src/core/game';
import { restoreRun } from '../src/core/savedRun';
import { GameSession } from '../src/core/session';
import { STAGES, type StageId } from '../src/core/stages';
import { SavedStage } from '../src/ui/savedStage';
import { choiceOf } from '../src/ui/stageChooser';
import { STAR_RULE, resumeLabel, resumeMessage } from '../src/ui/messages';
import { clearedNote, leaveMessage, progressLabel } from '../src/ui/stageMap';
import { nextToPlay, stageProgress } from '../src/ui/stageProgress';
import { at } from './helpers';

const stageOf = (id: StageId) => STAGES.find((stage) => stage.id === id)!;
const begin = (id: StageId = 'small', seed = 1) => {
  const stage = stageOf(id);
  return new GameSession(createGame(stage.gold, stage.field), seed, stage);
};
/** 決着までの戦い方は確かめたいことではないので、最後のWaveに勝った状態から始める。 */
function winning(id: StageId): GameSession {
  const stage = stageOf(id);
  const session = GameSession.resume({
    stage, seed: 1, state: createGame(stage.gold, stage.field), firstSortie: null,
    progress: { waveIndex: stage.waves.length - 1, castleHp: 20, mana: 0, stats: begin().stats },
    won: { castleHp: 20, mana: 0, kills: 0, leaks: 0, bounty: 0 },
  });
  expect(session.cleared).toBe(true);
  return session;
}
function memory(value: string | null) {
  const local = { value };
  const store = { getItem: () => local.value, setItem: (_: string, next: string) => { local.value = next; } };
  return { local, saved: new SavedStage(() => store) };
}
const openIds = (value: string | null, best: Partial<Record<StageId, number>> = {}, session = begin()) =>
  stageProgress(memory(value).saved.reached, (id) => best[id] ?? null, session).filter(({ open }) => open).map(({ stage }) => stage.id);

describe('選べる庭', () => {
  it('クリアした庭と、その次の庭だけが開く。先の庭は飛ばせない', () => {
    expect(openIds(null)).toEqual(['small']);
    expect(openIds('1:open')).toEqual(['small', 'open']);
    expect(openIds('1:beds')).toEqual(['small', 'open', 'rocks', 'beds']);
    expect(openIds('1:center')).toHaveLength(6);
    expect(openIds('1:sprout')).toHaveLength(8);
    expect(openIds('1:meadow')).toHaveLength(10);
  });

  it('2周目以降は、どこまで進んでいても、クリアした庭とその次の庭が開く', () => {
    for (const value of ['2:small', '2:rocks', '7:open']) {
      expect(openIds(value), value).toHaveLength(7);
      expect(openIds(value, { lane: 5 }), value).toHaveLength(8);
      expect(openIds(value, { sprout: 5 }), value).toHaveLength(9);
      expect(openIds(value, { meadow: 5 }), value).toHaveLength(10);
    }
  });

  it('庭が8つの頃に最後までクリアした人は、水鳥の池だけが新しく開き、次の庭として示す', () => {
    const rows = stageProgress(memory('2:small').saved.reached, (id) => (id === 'pond' || id === 'meadow' ? null : 12), begin());
    expect(rows.map(({ cleared, open }) => [cleared, open]).slice(7)).toEqual([[true, true], [false, true], [false, false]]);
    expect(nextToPlay(rows, begin())?.stage.id).toBe('pond');
  });

  it('庭が6つの頃に最後までクリアした人は、新しい庭を選べる。クリア済みにはせず、次の庭として示す', () => {
    const best = { small: 20, open: 18, rocks: 12, beds: 12, uturn: 9, center: 4 };
    // 記録を残す前にクリアした人と、2周目の途中の人も同じ。
    for (const [value, hp] of [['2:small', best], ['2:small', {}], ['2:beds', best], ['3:open', {}]] as const) {
      const rows = stageProgress(memory(value).saved.reached, (id) => (hp as Partial<Record<StageId, number>>)[id] ?? null, begin());
      expect(rows.map(({ cleared }) => cleared), value).toEqual([true, true, true, true, true, true, false, false, false, false]);
      expect(rows.find(({ open, cleared }) => open && !cleared)?.stage.id).toBe('lane');
      // レビューP2-1: 細道の庭を飛ばして先へは進めない。飛ばせると、先の庭の記録や途中の状態から、クリア済みと誤って数える。
      expect(rows.map(({ open }) => open)).toEqual([true, true, true, true, true, true, true, false, false, false]);
    }
  });

  it('2周目に入っている人が新しい庭をクリアすると、その次まで進み、開き直しても残る', () => {
    const { local, saved } = memory('2:small');
    expect(saved.load().id).toBe('small');
    const session = winning('center');
    saved.follow(session);
    session.selectStage(stageOf('lane'));
    const next = winning('lane');
    saved.follow(next);
    next.toggleSpeed();
    expect(local.value).toBe('2:sprout');
    const rows = stageProgress(memory(local.value).saved.reached, () => null, begin());
    expect(rows.map(({ cleared }) => cleared)).toEqual([true, true, true, true, true, true, true, false, false, false]);
  });

  it('進んだステージが残っていなくても、庭ごとの記録があれば次の庭まで開く', () => {
    expect(openIds(null, { small: 12, open: 3 })).toEqual(['small', 'open', 'rocks']);
    expect(openIds('1:unknown', { small: 12 })).toEqual(['small', 'open']);
    expect(openIds(null, { center: 1 })).toHaveLength(7);
  });

  it('決着の画面では、保存できなくても、今クリアした庭の次が開く', () => {
    expect(openIds(null, {}, winning('small'))).toEqual(['small', 'open']);
  });

  it('保存を使えない端末でも、このタブで進んだ分は開いたままになる', () => {
    const saved = new SavedStage(() => { throw new Error('使えない'); });
    const session = begin('small');
    saved.resume({ lap: 1, stage: stageOf('rocks') });
    expect(stageProgress(saved.reached, () => null, session).filter(({ open }) => open)).toHaveLength(3);
  });

  it('レビューP2-2: 後の庭の記録だけが残っていても、そこまでをクリア済みとし、次の庭を正しく示す', () => {
    const labels = (value: string | null, best: Partial<Record<StageId, number>>) => {
      const rows = stageProgress(memory(value).saved.reached, (id) => best[id] ?? null, begin());
      return [rows.map(progressLabel), rows.findIndex(({ open, cleared }) => open && !cleared)];
    };
    expect(labels('1:open', { rocks: 12 })).toEqual([['クリア済み', 'クリア済み', 'HP 12/20', 'まだクリアなし', ...Array<string>(6).fill('前の庭をクリア')], 3]);
    expect(labels(null, { center: 5 })).toEqual([[...Array<string>(5).fill('クリア済み'), 'HP 5/20', 'まだクリアなし', ...Array<string>(3).fill('前の庭をクリア')], 6]);
    expect(labels(null, { meadow: 5 })).toEqual([[...Array<string>(9).fill('クリア済み'), 'HP 5/20'], -1]);
  });

  it('URLで指定した庭は開くだけで、それより前の庭をクリア済みにはしない', () => {
    for (const session of [begin('rocks'), winning('rocks')]) {
      const rows = stageProgress(memory(null).saved.reached, () => null, session);
      expect(rows.map(({ cleared }) => cleared)).toEqual([false, false, session.cleared, ...Array<boolean>(7).fill(false)]);
      expect(rows.filter(({ open }) => open)).toHaveLength(session.cleared ? 4 : 3);
    }
  });

  it('クリア済みと最高を分けて出す', () => {
    const rows = stageProgress(memory('1:rocks').saved.reached, (id) => (id === 'small' ? 18 : null), begin());
    expect(rows.map(progressLabel)).toEqual(['HP 18/20', 'クリア済み', 'まだクリアなし', ...Array<string>(7).fill('前の庭をクリア')]);
  });
});

describe('クリアした後の、次に遊ぶ庭', () => {
  const next = (value: string | null, session: GameSession, best: Partial<Record<StageId, number>> = {}) =>
    nextToPlay(stageProgress(memory(value).saved.reached, (id) => best[id] ?? null, session), session)?.stage;

  it('新しく開いた庭を示し、1回選べば始まる', () => {
    const session = winning('small');
    const target = next('1:open', session)!;
    expect([target.id, clearedNote(target)]).toEqual(['open', `次は「広い庭」。押すと始まります\n${STAR_RULE}`]);
    expect(choiceOf(session, target, false)).toBe('start');
  });

  it('前の庭をもう一度クリアしたときは、まだクリアしていない庭を示す', () => {
    expect(next('1:beds', winning('small'))?.id).toBe('beds');
  });

  it('URLで指定した庭をクリアしたときは、飛ばした庭ではなく、その次の庭を示す', () => {
    expect(next(null, winning('rocks'))?.id).toBe('beds');
  });

  it('すべてクリアしていれば、次の庭はない', () => {
    const session = winning('meadow');
    expect(next('2:small', session, { meadow: 20 })).toBeUndefined();
    expect(clearedNote(undefined)).toBe(`すべての庭をクリアしました！\n${STAR_RULE}`);
  });
});

describe('庭を選ぶ', () => {
  it('選んだ庭を、新しい番号で最初から始める。配置と資金は持ち越さない', () => {
    const session = begin();
    session.dispatch({ type: 'build', facility: 'wall', cell: at(0, 1) });
    const events: string[] = [];
    session.subscribe((event) => { if (event.type === 'scene') events.push(event.change); });
    session.selectStage(stageOf('rocks'));
    expect([session.stage.id, session.phase, session.waveNumber, session.state.gold, session.state.facilities.size]).toEqual(['rocks', 'build', 1, 200, 0]);
    expect(session.state.field).toBe(stageOf('rocks').field);
    expect(session.seed).not.toBe(1);
    expect(events).toEqual(['select']);
    // 前の庭の配置へは戻れない。
    session.retry();
    expect(session.stage.id).toBe('rocks');
    expect(events).toEqual(['select']);
  });

  it('防衛中は受け付けない。報酬選びの途中から再開したときは、今の庭なら続きに戻り、別の庭なら確かめる', () => {
    const session = begin();
    session.dispatch({ type: 'build', facility: 'archer', cell: at(2, 1) });
    session.startBattle();
    session.selectStage(stageOf('open'));
    expect([session.phase, session.stage.id]).toEqual(['battle', 'small']);
    const stage = stageOf('small');
    const reward = GameSession.resume({
      stage, seed: 1, state: createGame(stage.gold, stage.field), firstSortie: null,
      progress: { waveIndex: 0, castleHp: 20, mana: 0, stats: begin().stats }, won: { castleHp: 20, mana: 0, kills: 8, leaks: 0, bounty: 0 },
    });
    expect([resumeLabel(reward), resumeMessage(reward)]).toEqual(['ステージ1 小さな庭 Wave 1', 'ステージ1 Wave 1の報酬選びから再開しました']);
    expect([choiceOf(reward, stage, false), choiceOf(reward, stageOf('open'), false)]).toEqual(['stay', 'ask']);
    reward.selectStage(stageOf('open'));
    expect([reward.phase, reward.stage.id]).toEqual(['build', 'open']);
  });

  it('確かめるのは、失うものがあるときだけ', () => {
    const session = begin();
    expect(session.inProgress).toBe(false);
    session.dispatch({ type: 'build', facility: 'wall', cell: at(0, 1) });
    expect(session.inProgress).toBe(true);
    expect(leaveMessage(session, stageOf('open'))).toBe('「小さな庭」の途中の状態（Wave 1）は消えます。「広い庭」を始めますか？');
    session.dispatch({ type: 'undo' });
    expect(session.inProgress).toBe(false);
    expect(winning('small').inProgress).toBe(false);
  });

  it('建設中に今の庭を選ぶと続きに戻り、起動時なら始める。別の庭は、失うものがあるときだけ確かめる', () => {
    const session = begin();
    const [small, open] = [stageOf('small'), stageOf('open')];
    expect([choiceOf(session, small, true), choiceOf(session, small, false), choiceOf(session, open, false)]).toEqual(['start', 'stay', 'start']);
    session.dispatch({ type: 'build', facility: 'wall', cell: at(0, 1) });
    expect([choiceOf(session, small, false), choiceOf(session, open, false)]).toEqual(['stay', 'ask']);
    expect(choiceOf(winning('small'), small, false)).toBe('start');
  });

  it('issue 32 レビューP2-1: 何も置いていない続きも、今の庭を選べば番号を変えずに戻り、別の庭は確かめずに始める', () => {
    const session = GameSession.resume(restoreRun(begin('small', 7).savedRun)!);
    expect([resumeLabel(session), session.seed]).toEqual(['ステージ1 小さな庭 Wave 1', 7]);
    expect([choiceOf(session, stageOf('small'), false), choiceOf(session, stageOf('open'), false)]).toEqual(['stay', 'start']);
  });

  it('前の庭や最初の庭を選んでも、進んだところは戻らず、周も増えない', () => {
    const { local, saved } = memory('1:beds');
    const session = begin('beds');
    saved.load();
    saved.follow(session);
    for (const id of ['small', 'open', 'small'] as const) session.selectStage(stageOf(id));
    expect([local.value, saved.lap]).toEqual(['1:beds', 1]);
  });

  it('最後の庭をクリアした画面から選ぶと、次の周として数える', () => {
    const { local, saved } = memory('2:small');
    const session = winning('center');
    saved.follow(session);
    session.selectStage(stageOf('open'));
    expect([local.value, saved.lap]).toEqual(['2:small', 2]);
  });
});
