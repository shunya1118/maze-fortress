import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGame } from '../src/core/game';
import { GameSession } from '../src/core/session';
import { STAGES } from '../src/core/stages';
import { eraseProgress } from '../src/ui/eraseProgress';
import { MotionSetting } from '../src/ui/motionSetting';
import { SavedRecords } from '../src/ui/savedRecords';
import { SavedRuns, type RunStore } from '../src/ui/savedRuns';
import { SavedStage } from '../src/ui/savedStage';
import { SavedTutorial } from '../src/ui/savedTutorial';
import { createQueue, type Turn } from '../src/ui/saveTurn';
import { escapeStep } from '../src/ui/settings';
import { stageProgress } from '../src/ui/stageProgress';
import { startsTutorial } from '../src/ui/tutorial';
import { at } from './helpers';

const unavailable = () => { throw new Error('使えない'); };

/** 端末の保存先の代わり。 */
function localStore(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    store: () => ({
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => { data.set(key, value); },
      removeItem: (key: string) => { data.delete(key); },
    }),
  };
}

function runStore() {
  const state: { value: unknown; broken: boolean } = { value: undefined, broken: false };
  const store: RunStore = {
    read: async () => state.value,
    write: async (entry) => { state.value = structuredClone(entry); },
    clear: async () => {
      if (state.broken) throw new Error('消せない');
      state.value = undefined;
    },
  };
  return { state, store };
}

const begin = (stage = STAGES[0]!) => new GameSession(createGame(stage.gold, stage.field), 1, stage);

describe('演出を減らす設定', () => {
  it('最初は端末に合わせ、端末の設定が変わればすぐに従う', () => {
    const system = { matches: false };
    const motion = new MotionSetting(localStore().store, system);
    expect([motion.choice, motion.reduced]).toEqual(['system', false]);
    system.matches = true;
    expect(motion.reduced).toBe(true);
  });

  it('選んだ設定は端末の設定より優先し、開き直しても残る', () => {
    const { store } = localStore();
    for (const [choice, matches, reduced] of [['reduce', false, true], ['full', true, false], ['system', true, true]] as const) {
      expect(new MotionSetting(store, { matches }).choose(choice)).toBe(true);
      const reopened = new MotionSetting(store, { matches });
      expect([reopened.choice, reopened.reduced], choice).toEqual([choice, reduced]);
    }
  });

  it('知らない値は端末に合わせる', () => {
    expect(new MotionSetting(localStore({ 'maze-fortress.motion': '?' }).store, { matches: true }).choice).toBe('system');
  });

  it('保存を使えない端末でも、開いている間は効く', () => {
    const motion = new MotionSetting(unavailable, { matches: false });
    expect(motion.choose('reduce')).toBe(false);
    expect(motion.reduced).toBe(true);
  });
});

describe('進み具合と記録を消す', () => {
  afterEach(() => { vi.useRealTimers(); });

  const played = () => localStore({
    'maze-fortress.stage': '2:rocks', 'maze-fortress.tutorial': 'done', 'maze-fortress.motion': 'reduce', 'maze-fortress.sound.music': 'off', other: 'x',
    'maze-fortress.long.waves': '12',
    ...Object.fromEntries(STAGES.map(({ id }) => [`maze-fortress.best.${id}`, '12'])),
  });

  it('消した後に開き直すと、最初の庭だけが開き、遊び方の案内から始まる。設定は残る', async () => {
    const local = played();
    const { store } = runStore();
    const runs = new SavedRuns(store, createQueue());
    const session = begin(STAGES[2]);
    runs.follow(session, () => 2, () => {});
    session.tapCell(at(5, 5));
    await runs.settled();
    expect((await new SavedRuns(store, createQueue()).load())).toMatchObject({ ok: true, saved: { lap: 2 } });

    expect(await eraseProgress(runs, local.store)).toBe(true);
    expect(Object.fromEntries(local.data)).toEqual({ 'maze-fortress.motion': 'reduce', 'maze-fortress.sound.music': 'off', other: 'x' });

    const reopened = new SavedRuns(store, createQueue());
    expect(await reopened.load()).toEqual({ ok: true, saved: null });
    expect(reopened.found).toBe(false);
    const saved = new SavedStage(local.store);
    expect(saved.load()).toBe(STAGES[0]);
    const records = new SavedRecords(local.store);
    const progress = stageProgress(saved.reached, (id) => records.best(id), begin());
    expect(progress.map(({ open, cleared, best }) => [open, cleared, best]))
      .toEqual(STAGES.map((_, i) => [i === 0, false, null]));
    expect(startsTutorial(new SavedTutorial(local.store).load(), false, begin())).toBe(true);
  });

  it('直前の操作の書き込みが待っていても、消した後に書き戻さない', async () => {
    const { state, store } = runStore();
    let release = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const turn = createQueue();
    void turn(() => gate);
    const runs = new SavedRuns(store, turn);
    const session = begin();
    runs.follow(session, () => 1, () => {});
    session.tapCell(at(5, 5));
    const erasing = eraseProgress(runs, localStore().store);
    release();
    expect(await erasing).toBe(true);
    await runs.settled();
    expect(state.value).toBeUndefined();
  });

  it('片方の保存先を使えなくても、もう片方は消し、失敗を伝える', async () => {
    const local = played();
    const { state, store } = runStore();
    state.broken = true;
    expect(await eraseProgress(new SavedRuns(store, createQueue()), local.store)).toBe(false);
    expect([...local.data.keys()]).toEqual(['maze-fortress.motion', 'maze-fortress.sound.music', 'other']);

    state.broken = false;
    state.value = { lap: 1, run: null };
    expect(await eraseProgress(new SavedRuns(store, createQueue()), unavailable)).toBe(false);
    expect(state.value).toBeUndefined();
  });

  it('順番が来ないまま5秒たったら失敗とし、後から順番が来ても消さない', async () => {
    vi.useFakeTimers();
    const { state, store } = runStore();
    state.value = 'まだある';
    let arrive = () => Promise.resolve();
    const turn: Turn = (work) => new Promise((resolve, reject) => { arrive = () => work().then(resolve, reject); });
    const erasing = eraseProgress(new SavedRuns(store, turn), localStore().store);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await erasing).toBe(false);
    await arrive();
    expect(state.value).toBe('まだある');
  });
});

describe('設定の画面でのEscape', () => {
  it('レビューP2: 確認、設定、マップの順に1段ずつ戻り、消している間は閉じない', () => {
    expect(escapeStep({ open: true, asking: true, erasing: false })).toBe('cancel');
    expect(escapeStep({ open: true, asking: false, erasing: false })).toBe('close');
    expect(escapeStep({ open: false, asking: false, erasing: false })).toBe('pass');
    expect(escapeStep({ open: true, asking: true, erasing: true })).toBe('ignore');
  });
});
