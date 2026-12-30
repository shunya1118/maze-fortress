import { describe, expect, it, vi } from 'vitest';
import { INITIAL_MANA } from '../src/core/battle';
import { createGame } from '../src/core/game';
import { restoreRun, type SavedRun } from '../src/core/savedRun';
import { GameSession } from '../src/core/session';
import { LONG_STAGE, STAGES, type Stage, type StageId } from '../src/core/stages';
import { reachedTitles, titlesFor } from '../src/core/titles';
import { SavedTitles, TITLES_KEY, type RecordCounts } from '../src/ui/savedTitles';
import { titleGrowth, titleNews, titleProgress, titleSummary } from '../src/ui/titleSheet';
import { at } from './helpers';

const stageOf = (id: StageId): Stage => STAGES.find((stage) => stage.id === id)!;
const NONE = { cast: false, upgraded: false, leaked: false };
const stats = new GameSession(createGame()).stats;

/** 建設中のWaveから始める。 */
function building(stage: Stage, waveIndex: number, { gold = stage.gold, deeds = NONE }: { gold?: number; deeds?: typeof NONE } = {}): GameSession {
  const state = createGame(gold, stage.field);
  return GameSession.resume({ stage, seed: 1, state, firstSortie: waveIndex ? state : null, won: null, progress: { waveIndex, castleHp: 20, mana: INITIAL_MANA, stats, deeds } });
}
/** 決着しない間違いで、テストが止まらないようにする。 */
function tickWhile(session: GameSession, going: () => boolean): void {
  for (let ticks = 0; session.phase === 'battle' && going(); ticks++) {
    if (ticks > 20000) throw new Error('決着しない');
    session.tickBattle();
  }
}
function finish(session: GameSession): void {
  session.startBattle();
  tickWhile(session, () => true);
}
/** どんぐり小屋の列で折り返しの迷路を作り、最後のWaveも1体も通さずに守り切れる配置にする。 */
function fortify(session: GameSession): void {
  const { cols, rows } = session.state.field;
  session.setTool('archer');
  for (let y = 2; y < rows - 1; y += 2) {
    const gap = y % 4 === 2 ? cols - 1 : 0;
    for (let x = 0; x < cols; x++) if (x !== gap) session.tapCell(at(x, y));
  }
}
const reopen = (session: GameSession) => GameSession.resume(restoreRun(structuredClone(session.savedRun))!);

function storage(initial: string | null = null) {
  const local = { value: initial, readable: true, writable: true };
  const store = {
    getItem: () => { if (!local.readable) throw new Error('読めない'); return local.value; },
    setItem: (key: string, next: string) => { expect(key).toBe(TITLES_KEY); if (!local.writable) throw new Error('書けない'); local.value = next; },
  };
  return { local, store: () => store, saved: () => JSON.parse(local.value ?? 'null') as Record<string, unknown> | null };
}
const COUNTS: RecordCounts = { gardens: 0, stars: 0, long: 0 };
const titlesOf = (box: ReturnType<typeof storage>, counts: () => RecordCounts = () => COUNTS) => new SavedTitles(box.store, counts, STAGES.length);

describe('称号の条件', () => {
  it('15個あり、目標のちょうどの数でもらえる', () => {
    const titles = titlesFor(8);
    expect(titles).toHaveLength(15);
    const none = { kills: 99, bosses: 9, gardens: 7, stars: 7, long: 9 };
    expect(reachedTitles(titles, none)).toEqual([]);
    expect(reachedTitles(titles, { kills: 100, bosses: 10, gardens: 8, stars: 7, long: 20 }))
      .toEqual(['kills-100', 'bosses-10', 'gardens', 'long-10', 'long-20']);
  });

  it('まだの称号は進み具合を出し、目標を超えて見せない', () => {
    const titles = titlesFor(8);
    const achievements = { kills: 1240, bosses: 0, gardens: 0, stars: 0, long: 0 };
    expect(titleProgress(titles[2]!, achievements)).toBe('1,240/2,000体');
    expect(titleProgress(titles[0]!, achievements)).toBe('100/100体');
    expect(titleProgress(titles[12]!, achievements)).toBe('');
  });
});

describe('鉢植えの育ち方', () => {
  it('目標の1割で芽、半分でつぼみになり、もらうまでは咲かない', () => {
    const [title] = titlesFor(8);
    const at = (kills: number, earned = false) => titleGrowth(title!, { kills, bosses: 0, gardens: 0, stars: 0, long: 0 }, earned);
    expect([0, 9, 10, 49, 50, 99].map((kills) => at(kills))).toEqual(['seed', 'seed', 'sprout', 'sprout', 'bud', 'bud']);
    // 条件が変わっても、もらった称号は咲いたまま。
    expect(at(0, true)).toBe('flower');
    expect(at(100)).toBe('bud');
    expect(titleGrowth(titlesFor(8)[12]!, { kills: 9999, bosses: 0, gardens: 0, stars: 0, long: 0 }, false)).toBe('seed');
  });
});

describe('戦い方の記録', () => {
  it('魔法、塔の強化、突破を、Waveをまたいで覚える', () => {
    const session = building(stageOf('open'), 1, { gold: 9000 });
    fortify(session);
    session.setTool('upgrade');
    session.tapCell(at(0, 2));
    expect(session.state.levels.size).toBe(1);
    // 出撃していなければ、まだ使ったことにしない。
    expect(session.deeds).toEqual(NONE);
    finish(session);
    expect(session.phase).toBe('reward');
    expect(session.deeds).toEqual({ cast: false, upgraded: true, leaked: false });
    session.chooseReward(session.offers[0]!);
    expect(session.deeds).toEqual({ cast: false, upgraded: true, leaked: false });
    expect(reopen(session).deeds).toEqual({ cast: false, upgraded: true, leaked: false });
  });

  it('魔法を使って守り切り、報酬選びで閉じても残る。防衛中に閉じてやり直すWaveの分は残らない', () => {
    const session = building(stageOf('open'), 0, { gold: 9000 });
    fortify(session);
    session.startBattle();
    expect(session.canCast('blizzard')).toBe(true);
    session.toggleAim('blizzard');
    session.tapCell(at(4, 8));
    expect(session.deeds.cast).toBe(true);
    expect(reopen(session).deeds.cast).toBe(false);
    tickWhile(session, () => true);
    expect(session.phase).toBe('reward');
    const again = reopen(session);
    expect(again.deeds.cast).toBe(true);
    again.chooseReward(again.offers[0]!);
    expect(again.deeds.cast).toBe(true);
    // 最初からやり直せば、使っていないことに戻る。
    again.retry();
    expect(again.deeds).toEqual(NONE);
  });

  it('記録のない古い続きは、Wave 1の建設中なら最初から、それより後なら分からないので、したとみなす', () => {
    const old = (session: GameSession): SavedRun => {
      const { deeds: _, ...progress } = session.savedRun!.progress;
      return { ...session.savedRun!, progress };
    };
    const all = { cast: true, upgraded: true, leaked: true };
    expect(GameSession.resume(restoreRun(old(building(stageOf('open'), 0)))!).deeds).toEqual(NONE);
    expect(GameSession.resume(restoreRun(old(building(stageOf('open'), 2)))!).deeds).toEqual(all);
    const won = building(stageOf('open'), 0, { gold: 9000 });
    fortify(won);
    finish(won);
    const { cast: __, ...result } = won.savedRun!.won!;
    // Wave 1の報酬選びなら、強化と突破は残っている盤面と結果から分かる。魔法だけが分からない。
    expect(GameSession.resume(restoreRun({ ...old(won), won: result })!).deeds).toEqual({ cast: true, upgraded: false, leaked: false });
    expect(restoreRun({ ...won.savedRun!, progress: { ...won.savedRun!.progress, deeds: { cast: 1 } } })).toBeNull();
  });
});

describe('倒した敵の合計', () => {
  it('決着したWaveの分だけを、1回ずつ足す。報酬選びから開き直しても増えない', () => {
    const box = storage();
    const session = building(stageOf('open'), 0, { gold: 9000 });
    fortify(session);
    titlesOf(box).follow(session);
    session.startBattle();
    tickWhile(session, () => session.battle!.kills < 3);
    expect(session.phase).toBe('battle');
    expect(box.saved()).toBeNull();
    tickWhile(session, () => true);
    expect(box.saved()).toMatchObject({ kills: 12, bosses: 0 });

    const again = reopen(session);
    titlesOf(box).follow(again);
    again.chooseReward(again.offers[0]!);
    expect(box.saved()).toMatchObject({ kills: 12 });
  });

  it('負けたWaveで倒した分と、倒したボスも数える。温室に着いたボスは数えない', () => {
    const box = storage();
    const session = building(stageOf('open'), 4, { gold: 9000 });
    titlesOf(box).follow(session);
    finish(session);
    expect(session.battle!.outcome).toBe('defeat');
    expect(box.saved()?.bosses ?? 0).toBe(0);
    const strong = building(stageOf('open'), 4, { gold: 9000 });
    fortify(strong);
    titlesOf(box).follow(strong);
    finish(strong);
    expect(strong.cleared).toBe(true);
    expect(box.saved()).toMatchObject({ kills: 19, bosses: 1 });
  });

  it('端末に書けなかった分は覚えておき、次に書けたときに、別のタブの分と合わせる', () => {
    const box = storage();
    const session = building(stageOf('open'), 0, { gold: 9000 });
    fortify(session);
    const titles = titlesOf(box);
    titles.follow(session);
    box.local.writable = false;
    finish(session);
    expect(box.local.value).toBeNull();
    expect(titles.book().achievements.kills).toBe(12);
    box.local.writable = true;
    box.local.value = JSON.stringify({ kills: 90, bosses: 0, earned: [], fresh: [] });
    session.retry();
    finish(session);
    expect(box.saved()).toMatchObject({ kills: 114, earned: ['kills-100'] });
    // 読めないときは、少ない値で上書きしない。
    box.local.readable = false;
    session.retry();
    finish(session);
    box.local.readable = true;
    expect(box.saved()).toMatchObject({ kills: 114 });
    expect(titles.book().achievements.kills).toBe(126);
  });

  it('書けなかった分と別のタブの分を合わせて目標に届いたら、一覧を開いたときにもらえる', () => {
    const box = storage();
    const session = building(stageOf('open'), 0, { gold: 9000 });
    fortify(session);
    const titles = titlesOf(box);
    titles.follow(session);
    box.local.writable = false;
    finish(session);
    box.local.writable = true;
    box.local.value = JSON.stringify({ kills: 90, bosses: 0, earned: [], fresh: [] });
    const book = titles.book();
    expect(book.achievements.kills).toBe(102);
    expect([...book.earned]).toEqual(['kills-100']);
    expect([...book.fresh]).toEqual(['kills-100']);
    titles.markSeen();
    expect(box.saved()).toEqual({ kills: 102, bosses: 0, earned: ['kills-100'], fresh: [] });
  });

  it('壊れた記録は0から数え、使えない端末でも遊べる', () => {
    for (const broken of ['{', 'null', '[]', '{"kills":-1,"earned":3}', '{"kills":"9"}']) {
      expect(titlesOf(storage(broken)).book(), broken).toMatchObject({ achievements: { kills: 0 }, earned: new Set() });
    }
    const session = building(stageOf('open'), 0, { gold: 9000 });
    fortify(session);
    const titles = new SavedTitles(() => { throw new Error('使えない'); }, () => COUNTS, 8);
    titles.follow(session);
    finish(session);
    expect(titles.book().achievements.kills).toBe(12);
  });
});

describe('称号をもらう', () => {
  it('もらった決着の間だけ知らせ、次の場面では消す。同じ称号は二度知らせない', () => {
    const box = storage(JSON.stringify({ kills: 95, bosses: 0, earned: [], fresh: [] }));
    const session = building(stageOf('open'), 0, { gold: 9000 });
    fortify(session);
    const titles = titlesOf(box);
    titles.follow(session);
    finish(session);
    expect(titleNews(titles.latest)).toBe('称号「見習い庭師」を獲得！');
    session.retry();
    expect(titleNews(titles.latest)).toBe('');
    finish(session);
    expect(titles.latest).toEqual([]);
  });

  it('前の版の記録で条件を満たしていれば、開いたときにもらえる。庭が増えても取り消さない', () => {
    const box = storage();
    titlesOf(box, () => ({ gardens: STAGES.length, stars: 3, long: 12 })).follow(building(stageOf('open'), 0));
    expect(box.saved()).toMatchObject({ earned: ['gardens', 'long-10'], fresh: ['gardens', 'long-10'] });
    const later = new SavedTitles(box.store, () => ({ gardens: STAGES.length, stars: 3, long: 12 }), STAGES.length + 1);
    expect(later.book().earned.has('gardens')).toBe(true);
  });

  it('一覧で見たら新しい印が消える。記録しない開き方では、見ても何も変えない', () => {
    const value = JSON.stringify({ kills: 100, bosses: 0, earned: ['kills-100', 'future'], fresh: ['kills-100'] });
    const box = storage(value);
    const reader = titlesOf(box);
    reader.markSeen();
    expect(box.local.value).toBe(value);
    const titles = titlesOf(box);
    titles.follow(building(stageOf('open'), 0));
    expect(titles.book().fresh.size).toBe(1);
    titles.markSeen();
    expect(titles.book().fresh.size).toBe(0);
    // 知らない版の称号は、数に入れずに残す。
    expect(box.saved()).toMatchObject({ kills: 100, earned: ['kills-100', 'future'] });
    expect(titleSummary(titles.book())).toMatchObject({ count: '1/15', top: { name: '見習い庭師' } });
  });

  const clear = (stage: Stage, deeds = NONE) => {
    const session = building(stage, stage.waves.length - 1, { gold: 90000, deeds });
    fortify(session);
    const titles = titlesOf(storage());
    titles.follow(session);
    finish(session);
    expect(session.cleared).toBe(true);
    return titles.latest.map(({ id }) => id);
  };

  it('腕前の称号は、庭をクリアしたときの、全Waveの戦い方で決まる', () => {
    expect(clear(stageOf('open'))).toEqual(['no-spell', 'no-upgrade', 'no-leak']);
    expect(clear(stageOf('open'), { cast: true, upgraded: false, leaked: true })).toEqual(['no-upgrade']);
    expect(clear(stageOf('open'), { cast: false, upgraded: true, leaked: false })).toEqual(['no-spell', 'no-leak']);
  });

  it('腕前の称号は、最初の小さな庭でももらえる', () => {
    expect(clear(stageOf('small'))).toEqual(['no-spell', 'no-upgrade', 'no-leak']);
  });

  it('長い守りでは、腕前の称号を出さない', () => {
    const won = GameSession.resume({
      stage: LONG_STAGE, seed: 1, state: createGame(200, LONG_STAGE.field), firstSortie: null,
      progress: { waveIndex: 29, castleHp: 20, mana: 0, stats, deeds: NONE }, won: null,
    });
    vi.spyOn(won, 'cleared', 'get').mockReturnValue(true);
    const titles = titlesOf(storage());
    titles.follow(won);
    finish(won);
    expect(titles.latest).toEqual([]);
  });
});
