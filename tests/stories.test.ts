import { describe, expect, it } from 'vitest';
import { STAGES } from '../src/core/stages';
import { eraseProgress } from '../src/ui/eraseProgress';
import { STORIES_KEY, SavedStories } from '../src/ui/savedStories';
import { STORIES, STORY_ORDER, endingReady, storyButton, storyTitle, type StoryId } from '../src/ui/stories';

function localStore(...seen: readonly string[]) {
  const data = new Map(seen.map((id) => [STORIES_KEY + id, 'seen']));
  return {
    data,
    store: () => ({
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, next: string) => { data.set(key, next); },
      removeItem: (key: string) => { data.delete(key); },
    }),
  };
}

describe('お話の台本', () => {
  it('すべての庭の始まりと、結びがある', () => {
    expect(STORY_ORDER).toEqual([...STAGES.map(({ id }) => id), 'ending']);
    expect(Object.keys(STORIES).sort()).toEqual([...STORY_ORDER].sort());
  });

  it('話す動物は、必ず場面にいる', () => {
    for (const id of STORY_ORDER) {
      const { cast, lines } = STORIES[id];
      expect(new Set(cast).size, id).toBe(cast.length);
      for (const { who } of lines) if (who) expect(cast, id).toContain(who);
    }
  });

  it('庭に出てくる敵だけが話す', () => {
    for (const stage of STAGES) {
      const kinds = new Set(stage.waves.flatMap(({ spawns }) => spawns.map(({ kind }) => kind)));
      for (const kind of STORIES[stage.id as StoryId].cast) expect([...kinds], `${stage.id} ${kind}`).toContain(kind);
    }
  });

  it('始まりは3つまでで、どのせりふも狭い画面で2行に収まる長さ', () => {
    for (const id of STORY_ORDER) {
      if (id !== 'ending') expect(STORIES[id].lines.length, id).toBeLessThanOrEqual(3);
      for (const { text } of STORIES[id].lines) expect(text.length, text).toBeLessThanOrEqual(26);
    }
  });

  it('最後のせりふのときだけ、ボタンの文が変わる', () => {
    expect([1, 2, 3].map((step) => storyButton('small', step))).toEqual(['次へ', '次へ', '庭へ']);
    expect(storyButton('ending', STORIES.ending.lines.length)).toBe('おしまい');
    expect(storyTitle('pond')).toBe('水鳥の池');
  });
});

describe('見たお話の記録', () => {
  it('一度見たら、開き直しても新しくない。見直す一覧は庭の順に並ぶ', () => {
    const { store } = localStore();
    const stories = new SavedStories(store);
    expect(stories.isNew('open')).toBe(true);
    stories.add('open');
    stories.add('small');
    const reopened = new SavedStories(store);
    expect([reopened.isNew('open'), reopened.isNew('rocks')]).toEqual([false, true]);
    expect(reopened.seen).toEqual(['small', 'open']);
  });

  it('別のタブと同時に閉じても、互いの記録を消さない', () => {
    const { data, store } = localStore('small');
    // 読んだ内容が古いままでも、書き込むのは自分が見たお話だけ。
    const old = new Map(data);
    const stale = () => ({ ...store(), getItem: (key: string) => old.get(key) ?? null });
    new SavedStories(stale).add('open');
    new SavedStories(stale).add('rocks');
    expect(new SavedStories(store).seen).toEqual(['small', 'open', 'rocks']);
  });

  it('記録を読めない端末では、開くたびに出さない', () => {
    const stories = new SavedStories(() => { throw new Error('使えない'); });
    expect(stories.isNew('small')).toBe(false);
    expect(() => stories.add('small')).not.toThrow();
    expect(stories.seen).toEqual(['small']);
  });

  it('残せなくても、開いている間は繰り返さない', () => {
    const stories = new SavedStories(() => ({ getItem: () => null, setItem: () => { throw new Error('いっぱい'); } }));
    stories.add('small');
    expect(stories.isNew('small')).toBe(false);
  });

  it('進み具合を消すと、また最初から出る', async () => {
    const { store } = localStore('small', 'open');
    expect(await eraseProgress({ clear: async () => {} }, store)).toBe(true);
    expect(new SavedStories(store).isNew('small')).toBe(true);
  });
});

describe('結びを出す条件', () => {
  const build = { phase: 'build', isLong: false, inProgress: false } as const;
  const result = { ...build, phase: 'result' } as const;

  it('すべての庭をクリアした直後に出す。長い守りに続きが残っていても出す', () => {
    expect(endingReady(result, true, false)).toBe(true);
    expect(endingReady(result, true, true)).toBe(true);
    expect(endingReady(result, false, false)).toBe(false);
  });

  it('クリアした後に閉じても、次に開いたときに出す', () => {
    expect(endingReady(build, true, false)).toBe(true);
  });

  it('何も置いていない続きや、別に残した続きがあれば、邪魔をしない', () => {
    expect(endingReady(build, true, true)).toBe(false);
    expect(endingReady({ ...build, inProgress: true }, true, false)).toBe(false);
  });

  it('長い守りの決着では出さない', () => {
    expect(endingReady({ ...result, isLong: true }, true, false)).toBe(false);
  });
});
