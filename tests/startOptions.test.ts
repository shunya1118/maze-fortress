import { describe, expect, it } from 'vitest';
import { readStartOptions } from '../src/ui/startOptions';

describe('URLの指定', () => {
  it('指定がなければ、途中の状態も記録も使う', () => {
    for (const search of ['', '?', '?other=1']) {
      expect(readStartOptions(search), search).toEqual({ seed: null, stage: null, keepsProgress: true, keepsRun: true });
    }
  });

  it('レビューP2-5: 番号の指定があれば、空や正しくない値でも途中の状態には触れない', () => {
    for (const [search, seed] of [['?seed=84', 84], ['?seed=0', 0], ['?seed=999999', 999999], ['?seed=', null], ['?seed', null], ['?seed=abc', null], ['?seed=1000000', null], ['?seed=-1', null]] as const) {
      expect(readStartOptions(search), search).toEqual({ seed, stage: null, keepsProgress: true, keepsRun: false });
    }
  });

  it('レビューP2-5: ステージの指定があれば、空や知らない名前でも、途中の状態も記録も変えない', () => {
    for (const [search, id] of [['?stage=rocks', 'rocks'], ['?stage=', undefined], ['?stage=unknown', undefined], ['?seed=84&stage=beds', 'beds']] as const) {
      const options = readStartOptions(search);
      expect([options.stage?.id, options.keepsProgress, options.keepsRun], search).toEqual([id, false, false]);
    }
  });
});
