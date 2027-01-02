import { describe, expect, it } from 'vitest';
import { STAGES } from '../src/core/stages';
import { eraseProgress } from '../src/ui/eraseProgress';
import { STORIES_KEY, SavedStories } from '../src/ui/savedStories';
import { STORIES, STORY_ORDER, storyButton, storyTitle, type StoryId } from '../src/ui/stories';

function localStore(value: string | null = null) {
  const data = new Map(value === null ? [] : [[STORIES_KEY, value]]);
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

  it('別のタブで見た分を消さず、知らない値は無視する', () => {
    const { data, store } = localStore('small,unknown');
    const stories = new SavedStories(store);
    data.set(STORIES_KEY, 'small,rocks');
    stories.add('open');
    expect(data.get(STORIES_KEY)).toBe('small,open,rocks');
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
    const { store } = localStore('small,open');
    expect(await eraseProgress({ clear: async () => {} }, store)).toBe(true);
    expect(new SavedStories(store).isNew('small')).toBe(true);
  });
});
