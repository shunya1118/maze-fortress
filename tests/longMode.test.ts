import { describe, expect, it } from 'vitest';
import { ENEMIES, createBattle, stepBattle } from '../src/core/battle';
import { cheapestUpgrade, createGame } from '../src/core/game';
import { restoreRun, type SavedRun } from '../src/core/savedRun';
import { GameSession } from '../src/core/session';
import { LONG_STAGE, STAGES, findStage, type Stage, type StageId } from '../src/core/stages';
import { WAVES } from '../src/core/waves';
import { describeEvent, resumeMessage, stageLabel, stageMessage, wavesMessage } from '../src/ui/messages';
import { RunSlots, describeKept, type SlotId } from '../src/ui/runSlots';
import { SavedRecords } from '../src/ui/savedRecords';
import { SavedRuns, type RunStore } from '../src/ui/savedRuns';
import { SavedStage } from '../src/ui/savedStage';
import { SavedWaves, WAVES_KEY } from '../src/ui/savedWaves';
import { createQueue } from '../src/ui/saveTurn';
import { StageChooser, choiceOf, losing } from '../src/ui/stageChooser';
import { leaveMessage, longLabel } from '../src/ui/stageMap';
import { stageProgress } from '../src/ui/stageProgress';
import { readStartOptions } from '../src/ui/startOptions';
import { at } from './helpers';
import { buildPlan, fight, takeReward } from './longPlan';

const LAST = LONG_STAGE.waves.length;
const stageOf = (id: StageId) => findStage(id)!;
const begin = (stage = LONG_STAGE, seed = 1) => new GameSession(createGame(stage.gold, stage.field), seed, stage);
const reopen = (session: GameSession) => GameSession.resume(restoreRun(structuredClone(session.savedRun))!);
const look = (session: GameSession) => ({
  seed: session.seed, phase: session.phase, wave: session.waveNumber, hp: session.castleHp, mana: session.mana,
  offers: session.offers, stats: session.stats, state: { ...session.state, history: [], stepDelta: null },
});
/** waveIndex 番目のWaveを、守り切った直後の状態。 */
function defended(waveIndex: number, stage = LONG_STAGE): GameSession {
  return GameSession.resume({
    stage, seed: 1, state: createGame(stage.gold, stage.field), firstSortie: createGame(stage.gold, stage.field),
    progress: { waveIndex, castleHp: 20, mana: 0, stats: begin().stats },
    won: { castleHp: 20, mana: 0, kills: 0, leaks: 0, bounty: 0 },
  });
}
/** waveIndex 番目のWaveの建設中。 */
function building(waveIndex: number): GameSession {
  const { state, seed, firstSortie } = { state: createGame(), seed: 1, firstSortie: createGame() };
  return GameSession.resume({
    stage: LONG_STAGE, seed, state, firstSortie, won: null, progress: { waveIndex, castleHp: 20, mana: 0, stats: begin().stats },
  });
}

describe('全30Waveの敵', () => {
  const { waves } = LONG_STAGE;
  const bosses = waves.map(({ spawns }) => spawns.filter(({ kind }) => ENEMIES[kind].boss).map(({ kind }) => kind));

  it('30Waveあり、5Waveごとにだけボスが出る。最後は2体', () => {
    expect(waves).toHaveLength(30);
    expect(bosses.flatMap((kinds, i) => (kinds.length ? [[i + 1, ...kinds]] : [])))
      .toEqual([[5, 'boar'], [10, 'mole'], [15, 'boar'], [20, 'mole'], [25, 'boar'], [30, 'boar', 'mole']]);
  });

  it('最初の5つは広い庭と同じで、順に進む庭には含めない', () => {
    expect(waves.slice(0, 5)).toEqual(WAVES);
    expect(STAGES).not.toContain(LONG_STAGE);
    expect([findStage('long'), findStage('unknown'), findStage(undefined)]).toEqual([LONG_STAGE, null, null]);
  });

  it('同じ編成のWaveは、くり返すたびに硬くなる。数は最大でも42体で、終わりのWaveでも増えない', () => {
    for (let i = 10; i < 29; i++) {
      if (i % 5 === 4) continue;
      const [before, after] = [waves[i - 5]!.spawns, waves[i]!.spawns];
      expect(after.map(({ kind }) => kind)).toEqual(before.map(({ kind }) => kind));
      after.forEach(({ hp }, n) => {
        expect(hp).toBeGreaterThan(before[n]!.hp);
        expect(hp % 5).toBe(0);
      });
    }
    expect(Math.max(...waves.map(({ spawns }) => spawns.length))).toBe(42);
  });

  it('出てくる刻みは必ず増えていく', () => {
    for (const { spawns } of waves) spawns.slice(1).forEach(({ tick }, i) => expect(tick).toBeGreaterThan(spawns[i]!.tick));
  });
});

describe('30Waveの難しさと再現', () => {
  /** 自動の建設で最後まで遊ぶ。each は建設を終えて出撃する前に呼び、返した状態で続ける。 */
  function play(seed: number, upgrades: boolean, each: (session: GameSession) => GameSession = (s) => s): GameSession {
    let session = begin(LONG_STAGE, seed);
    for (;;) {
      buildPlan(session, upgrades);
      session = each(session);
      fight(session);
      if (session.phase === 'result') return session;
      takeReward(session);
    }
  }

  it('強化すれば魔法なしで守り切れ、Wave 30でも強化に使える塔が残る。資金は各Waveで使い切れる', () => {
    const left: number[] = [];
    const session = play(1, true, (s) => {
      expect(cheapestUpgrade(s.state), `Wave ${s.waveNumber}`).not.toBeNull();
      left.push(s.state.gold);
      return s;
    });
    expect([session.cleared, session.waveNumber]).toEqual([true, LAST]);
    // 残りは、いちばん安い強化か建設の1回分に届かない。
    expect(Math.max(...left)).toBeLessThan(120);
  });

  it('限界のHPに対する割合が、ボスごとに上がり、直後のWaveだけ少し下がる。最後がいちばん手ごわい', () => {
    // 報酬の並びによる差がほとんどなくなる、Wave 15から後を確かめる。値は%で、前後3ポイントまでのずれを認める。
    const targets: Record<number, number> = { 15: 72, 16: 64, 20: 78, 21: 70, 25: 84, 26: 76, 30: 90 };
    const measured: number[] = [];
    play(1, true, (s) => {
      const target = targets[s.waveNumber];
      if (target === undefined) return s;
      measured.push(s.waveNumber);
      const holds = (percent: number) => {
        const spawns = LONG_STAGE.waves[s.waveNumber - 1]!.spawns.map((spawn) => ({ ...spawn, hp: Math.round((spawn.hp * 100) / percent) }));
        let battle = createBattle(s.state.facilities, s.state.path, {
          stats: s.stats, field: s.state.field, castleHp: s.castleHp, mana: s.mana, wave: { spawns },
        }, s.state.levels);
        while (battle.outcome === 'fighting' && battle.leaks === 0) battle = stepBattle(battle);
        return battle.leaks === 0;
      };
      expect([holds(target + 3), holds(target - 3)], `Wave ${s.waveNumber}`).toEqual([true, false]);
      return s;
    });
    expect(measured).toEqual(Object.keys(targets).map(Number));
  });

  it('強化しないと資金が余り、終わりのWaveで負ける', () => {
    const session = play(1, false);
    expect(session.battle!.outcome).toBe('defeat');
    expect(session.waveNumber).toBeGreaterThan(20);
    expect(session.state.gold).toBeGreaterThan(3000);
  });

  it('同じ番号と操作なら、毎回閉じて開き直しても、30Waveの結果が同じになる', () => {
    const logs = [false, true].map((closing) => {
      const log: unknown[] = [];
      const session = play(3, true, (s) => {
        const next = closing ? reopen(s) : s;
        log.push(look(next));
        return next;
      });
      return [...log, look(session), session.battle!.kills];
    });
    expect(logs[1]).toEqual(logs[0]);
    expect(logs[0]).toHaveLength(LAST + 2);
  });

  it('何も建てなければ負け、Wave 1からやり直せる', () => {
    const session = begin();
    fight(session);
    while (session.phase === 'reward') { takeReward(session); fight(session); }
    expect(session.battle!.outcome).toBe('defeat');
    session.retry();
    expect([session.isLong, session.waveNumber, session.phase]).toEqual([true, 1, 'build']);
  });
});

describe('途中の状態と切り替え', () => {
  it('途中のWaveの建設と報酬選びから、そのまま続けられる', () => {
    for (const session of [building(17), defended(17)]) {
      const saved = session.savedRun!;
      const valid = { ...saved, won: saved.won && { ...saved.won, kills: LONG_STAGE.waves[17]!.spawns.length, bounty: 5 * LONG_STAGE.waves[17]!.spawns.length } };
      const run = restoreRun(structuredClone(valid))!;
      expect([run.stage, run.progress.waveIndex, run.won !== null]).toEqual([LONG_STAGE, 17, session.phase === 'reward']);
    }
    expect(restoreRun({ ...building(29).savedRun, progress: { ...building(29).savedRun!.progress, waveIndex: 30 } })).toBeNull();
  });

  it('続きへ切り替えると盤面ごと替わり、防衛中と報酬選びの間は受け付けない', () => {
    const run = restoreRun(building(11).savedRun)!;
    const session = begin(stageOf('rocks'));
    const messages: string[] = [];
    session.subscribe((event) => { messages.push(describeEvent(session, event).text); });
    session.setTool('upgrade');
    expect(session.switchTo(run)).toBe(true);
    expect([session.isLong, session.waveNumber, session.phase, session.tool]).toEqual([true, 12, 'build', 'wall']);
    expect(messages.at(-1)).toBe('長い守り Wave 12の準備から再開しました');
    session.startBattle();
    expect([session.switchTo(run), session.phase]).toEqual([false, 'battle']);
    // 報酬選びの途中から再開したときは、マップから切り替えられる。
    expect(defended(3).switchTo(run)).toBe(true);
  });

  it('30Waveを守り切ると決着し、次のステージへは進まない', () => {
    const session = defended(LAST - 1);
    expect([session.phase, session.cleared, session.nextStage, session.savedRun]).toEqual(['result', true, null, null]);
  });
});

/** 端末の代わり。2つの枠と、最後に残した枠を持つ。 */
function device() {
  const data: Record<string, unknown> = {};
  /** full は、読めるが書けない状態。 */
  const state = { broken: false, full: false };
  const store = (id: SlotId): RunStore => ({
    read: async () => { if (state.broken) throw new Error('読めない'); return data[id]; },
    write: async (entry) => { if (state.broken || state.full) throw new Error('書けない'); data[id] = structuredClone(entry); data.last = id; },
    clear: async () => { delete data[id]; delete data.last; },
  });
  // 端末と同じように、すべてのタブで1つの順番を使う。
  const turn = createQueue();
  const open = () => {
    const [garden, long] = [new SavedRuns(store('garden'), turn), new SavedRuns(store('long'), turn)];
    return { slots: new RunSlots({ garden, long }, async () => data.last), settled: () => Promise.all([garden.settled(), long.settled()]) };
  };
  return { data, state, turn, open };
}

describe('2つの枠', () => {
  const wall = (session: GameSession, x: number) => session.dispatch({ type: 'build', facility: 'wall', cell: at(x, 1) });

  it('片方を遊んでも、もう片方の続きは消えない。最後に遊んだ方が開く', async () => {
    const { open } = device();
    const { slots, settled } = open();
    expect(await slots.open()).toEqual({ ok: true, saved: null });
    expect(slots.found).toBe(false);
    const session = begin(stageOf('small'));
    slots.follow(session, () => 1, () => {});
    wall(session, 0);
    // すぐに切り替えても、直前の庭の操作は捨てない。
    session.selectStage(LONG_STAGE);
    expect(slots.kept(session)).toEqual({ stage: stageOf('small'), waveNumber: 1, inProgress: true });
    wall(session, 0);
    wall(session, 1);
    await settled();

    const again = open();
    const opened = await again.slots.open();
    expect(opened).toMatchObject({ ok: true, saved: { run: { stage: LONG_STAGE } } });
    if (!opened.ok) return;
    const next = GameSession.resume(opened.saved!.run);
    expect(next.state.facilities.size).toBe(2);
    const garden = await again.slots.read('garden');
    expect(garden).toMatchObject({ ok: true, saved: { run: { stage: stageOf('small') } } });
    again.slots.follow(next, () => 1, () => {});
    next.switchTo((garden as { saved: { run: NonNullable<ReturnType<typeof restoreRun>> } }).saved.run);
    await again.settled();
    // 切り替えただけでも、次は切り替えた先から始まる。
    expect(await open().slots.open()).toMatchObject({ saved: { run: { stage: stageOf('small') } } });
  });

  it('枠を分ける前の記録は、庭の続きとして開く', async () => {
    const { data, open } = device();
    data.garden = { lap: 2, run: begin(stageOf('rocks')).savedRun };
    expect(await open().slots.open()).toMatchObject({ ok: true, saved: { lap: 2, run: { stage: stageOf('rocks') } } });
  });

  it('最後に遊んだ方が決着していれば、もう片方の続きを開く', async () => {
    const { data, open } = device();
    Object.assign(data, { garden: { lap: 1, run: begin(stageOf('open')).savedRun }, long: { lap: 1, run: null }, last: 'long' });
    expect(await open().slots.open()).toMatchObject({ ok: true, saved: { run: { stage: stageOf('open') } } });
  });

  it('書けなかった続きも、開いている間は切り替えて戻れる。読めないときは失敗を返す', async () => {
    const { state, open } = device();
    const { slots, settled } = open();
    const session = begin(stageOf('small'));
    slots.follow(session, () => 1, () => {});
    state.full = true;
    wall(session, 0);
    session.selectStage(LONG_STAGE);
    await settled();
    expect(await slots.read('garden')).toMatchObject({ ok: true, saved: { run: { stage: stageOf('small'), state: { gold: 195 } } } });
    // 読めない間は、ほかのタブの続きを消すかもしれないので切り替えない。書けなかった分は、読めるようになれば使える。
    state.broken = true;
    expect(await slots.read('garden')).toEqual({ ok: false });
    state.broken = false;
    expect(await slots.read('garden')).toMatchObject({ ok: true, saved: { run: { state: { gold: 195 } } } });
    state.broken = true;
    expect(await open().slots.open()).toEqual({ ok: false });
  });

  it('消すと、両方の枠が空になる', async () => {
    const { data, open } = device();
    Object.assign(data, { garden: { lap: 1, run: null }, long: { lap: 1, run: null }, last: 'long' });
    await open().slots.clear();
    expect(data).toEqual({});
  });
});

describe('ほかのタブで残した続き', () => {
  const wall = (session: GameSession) => session.dispatch({ type: 'build', facility: 'wall', cell: at(0, 1) });
  /** main.ts と同じつなぎ方で、1つのタブを開く。 */
  async function tab(shared: ReturnType<typeof device>, stage = stageOf('rocks')) {
    const { slots, settled } = shared.open();
    await slots.open();
    const session = begin(stage);
    let latest: Awaited<ReturnType<typeof slots.read>> | null = null;
    slots.follow(session, () => 1, () => {});
    const chooser = new StageChooser(session, {
      kept: () => slots.kept(session), version: () => slots.version(session), refresh: async (target, act) => {
        await slots.read(target === LONG_STAGE ? 'long' : 'garden', (read) => { latest = read; act(read.ok); });
      },
    });
    /** マップと同じように、選んだ結果をその場で盤面に反映する。 */
    const pick = (target: Stage, options: Parameters<StageChooser['choose']>[1] = {}) => chooser.choose(target, options, (choice) => {
      if (choice === 'start') session.selectStage(target);
      if (choice === 'resume' && latest?.ok) session.switchTo(latest.saved!.run);
    });
    return { slots, session, chooser, settled, pick };
  }

  it('レビューP0: 先に開いていたタブで選んでも、後から残した長い守りの続きから再開する', async () => {
    const shared = device();
    const [a, b] = [await tab(shared), await tab(shared)];
    b.session.selectStage(LONG_STAGE);
    wall(b.session);
    await b.settled();
    expect(a.slots.kept(a.session)).toBeNull();
    expect(await a.chooser.choose(LONG_STAGE)).toBe('resume');
    expect(await a.slots.read('long')).toMatchObject({ ok: true, saved: { run: { seed: b.session.seed, state: { gold: 195 } } } });
  });

  it('レビューP0: 逆方向でも、別の庭と遊び方の案内は、最新の庭の名前で確かめる。読めなければ始めない', async () => {
    const shared = device();
    const a = await tab(shared, LONG_STAGE);
    const b = await tab(shared, stageOf('beds'));
    wall(b.session);
    await b.settled();
    expect(await a.chooser.choose(stageOf('small'))).toBe('ask');
    expect(await a.chooser.choose(stageOf('small'), { guided: true })).toBe('ask');
    expect(losing(a.session, stageOf('small'), a.slots.kept(a.session))!.stage).toBe(stageOf('beds'));
    const before = structuredClone(shared.data);
    shared.state.broken = true;
    for (const guided of [false, true]) expect(await a.chooser.choose(stageOf('small'), { guided })).toBe('failed');
    expect(shared.data).toEqual(before);
  });

  it('続きが別のタブで終わっていたら、始めずに伝え、次に選ぶと始める', async () => {
    const shared = device();
    shared.data.long = { lap: 1, run: building(4).savedRun };
    const a = await tab(shared);
    shared.data.long = { lap: 1, run: null };
    const shown = LONG_STAGE;
    expect([await a.chooser.choose(LONG_STAGE, { shown }), await a.chooser.choose(LONG_STAGE)]).toEqual(['gone', 'start']);
  });

  it('再レビューP2: 読み直しを取り消しても、画面に出している続きがなくなったことを、次に選んだときに伝える', async () => {
    const shared = device();
    shared.data.long = { lap: 1, run: building(4).savedRun };
    const a = await tab(shared);
    shared.data.long = { lap: 1, run: null };
    const shown = a.slots.kept(a.session)!.stage;
    const waiting = a.chooser.choose(LONG_STAGE, { shown });
    a.chooser.cancel();
    expect([await waiting, await a.chooser.choose(LONG_STAGE, { shown })]).toEqual(['cancelled', 'gone']);
  });

  it('再レビューP0: 自分の保存に失敗した後でも、ほかのタブで残した続きを使う', async () => {
    const shared = device();
    const [a, b] = [await tab(shared), await tab(shared)];
    shared.state.full = true;
    a.session.selectStage(LONG_STAGE);
    await a.settled();
    shared.state.full = false;
    a.session.selectStage(stageOf('rocks'));
    b.session.selectStage(LONG_STAGE);
    wall(b.session);
    await b.settled();
    expect(await a.chooser.choose(LONG_STAGE)).toBe('resume');
    const read = await a.slots.read('long');
    expect(read).toMatchObject({ ok: true, saved: { run: { seed: b.session.seed, state: { gold: 195 } } } });
    if (read.ok) a.session.switchTo(read.saved!.run);
    await a.settled();
    expect(shared.data.long).toMatchObject({ run: { seed: b.session.seed, board: { facilities: [{}] } } });
  });

  it('続けて操作した直後に読み直しても、書いている途中の古い状態には戻らない', async () => {
    const a = await tab(device());
    a.session.selectStage(LONG_STAGE);
    wall(a.session);
    a.session.selectStage(stageOf('rocks'));
    expect(await a.slots.read('long')).toMatchObject({ ok: true, saved: { run: { state: { gold: 195 } } } });
  });

  it('再レビューP0: 確かめている間にほかのタブで中身が変わったら、始めずにもう一度確かめる', async () => {
    for (const guided of [false, true]) {
      for (const change of ['別の庭', '同じ庭の先']) {
        const shared = device();
        shared.data.garden = { lap: 1, run: reopen(begin(stageOf('rocks'))).savedRun };
        const a = await tab(shared, LONG_STAGE);
        const b = await tab(shared);
        wall(b.session);
        await b.settled();
        const small = stageOf('small');
        expect(await a.chooser.choose(small, { guided })).toBe('ask');
        if (change === '別の庭') b.session.selectStage(stageOf('open'));
        b.session.dispatch({ type: 'build', facility: 'wall', cell: at(1, 1) });
        await b.settled();
        const before = structuredClone(shared.data);
        expect(await a.chooser.choose(small, { guided, confirmed: true }), change).toBe('ask');
        expect(losing(a.session, small, a.slots.kept(a.session))!.stage).toBe(b.session.stage);
        shared.state.broken = true;
        expect(await a.chooser.choose(small, { guided, confirmed: true })).toBe('failed');
        shared.state.broken = false;
        expect(shared.data).toEqual(before);
        expect(await a.chooser.choose(small, { guided, confirmed: true })).toBe('start');
      }
    }
  });

  it('レビューP2: 読んでいる間にほかの操作をしたら、遅れて届いた結果を使わない', async () => {
    const a = await tab(device());
    const waiting = a.chooser.choose(LONG_STAGE);
    a.chooser.cancel();
    expect(await waiting).toBe('cancelled');
    const first = a.chooser.choose(LONG_STAGE);
    expect([await a.chooser.choose(LONG_STAGE), await first]).toEqual(['start', 'cancelled']);
  });

  it('3回目のレビューP0: 順番を待つ間に、ほかのタブで後から建てた分は消さない', async () => {
    for (const how of ['遊び方', '別の庭', '再開'] as const) {
      const shared = device();
      const a = await tab(shared, LONG_STAGE);
      const b = await tab(shared);
      wall(b.session);
      await b.settled();
      const [target, options] = how === '再開' ? [stageOf('rocks'), {}] : [stageOf('small'), { guided: how === '遊び方' }];
      if (how !== '再開') expect(await a.pick(target, options)).toBe('ask');
      let release = () => {};
      await new Promise<void>((started) => {
        void shared.turn(() => new Promise<void>((resolve) => { release = resolve; started(); }));
      });
      const waiting = a.pick(target, { ...options, confirmed: true });
      b.session.dispatch({ type: 'build', facility: 'wall', cell: at(1, 1) });
      release();
      expect(await waiting, how).toBe(how === '再開' ? 'resume' : 'start');
      await Promise.all([a.settled(), b.settled()]);
      expect(await shared.open().slots.open(), how)
        .toMatchObject({ saved: { run: { seed: b.session.seed, stage: stageOf('rocks'), state: { gold: 190 } } } });
    }
  });

  it('別の枠を始めた最初の保存に失敗しても、順番を止めず、次の操作で残す', async () => {
    const shared = device();
    const a = await tab(shared);
    shared.state.full = true;
    expect(await a.pick(LONG_STAGE)).toBe('start');
    expect(shared.data.long).toBeUndefined();
    shared.state.full = false;
    wall(a.session);
    await a.settled();
    expect(shared.data.long).toMatchObject({ run: { seed: a.session.seed, board: { facilities: [{}] } } });
  });

  it('3回目のレビューP2: 続きだけで開いていた庭は、続きがなくなったら始めずに伝える', async () => {
    const shared = device();
    shared.data.long = { lap: 1, run: building(4).savedRun };
    const a = await tab(shared, stageOf('small'));
    shared.data.long = { lap: 1, run: null };
    const open = () => a.slots.kept(a.session) !== null;
    const waiting = a.pick(LONG_STAGE, { shown: LONG_STAGE, open });
    a.chooser.cancel();
    expect(await waiting).toBe('cancelled');
    for (const shown of [LONG_STAGE, null]) expect(await a.pick(LONG_STAGE, { shown, open })).toBe('gone');
    expect(a.session.stage).toBe(stageOf('small'));
  });

  it('レビューP1: 進み具合の記録がなくても読めなくても、続きの残っている庭は選べる。クリア済みにはしない', () => {
    for (const store of [() => ({ getItem: () => null, setItem: () => {} }), () => { throw new Error('使えない'); }]) {
      const reached = new SavedStage(store).reached;
      const rows = stageProgress(reached, () => null, building(4), stageOf('rocks'));
      expect(rows.map(({ open, cleared }) => [open, cleared])).toEqual(STAGES.map((_, i) => [i <= 2, false]));
      expect(stageProgress(reached, () => null, building(4), LONG_STAGE).filter(({ open }) => open)).toHaveLength(1);
    }
  });
});

describe('マップでの選び方', () => {
  const kept = (session: GameSession) => describeKept(session.savedRun as SavedRun);

  it('続きがあれば切り替え、互いの続きは消さない。同じ枠の別の庭を始めるときだけ確かめる', () => {
    const session = building(4);
    const rocks = begin(stageOf('rocks'));
    rocks.dispatch({ type: 'build', facility: 'wall', cell: at(0, 1) });
    expect(choiceOf(session, stageOf('rocks'), false, kept(rocks))).toBe('resume');
    expect(choiceOf(session, stageOf('small'), false, kept(rocks))).toBe('ask');
    expect(leaveMessage(losing(session, stageOf('small'), kept(rocks))!, stageOf('small')))
      .toBe('「岩の庭」の途中の状態（Wave 1）は消えます。「小さな庭」を始めますか？');
    // 庭の続きがなければ、長い守りの途中でも、確かめずに始められる。
    expect(choiceOf(session, stageOf('small'), false, null)).toBe('start');
    expect(choiceOf(rocks, LONG_STAGE, false, null)).toBe('start');
    expect(choiceOf(rocks, LONG_STAGE, false, kept(session))).toBe('resume');
    expect(choiceOf(rocks, stageOf('small'), false, kept(session))).toBe('ask');
    // 起動時のマップでも、続きのある今の庭は始め直さない。
    expect(choiceOf(session, LONG_STAGE, true, null)).toBe('stay');
  });

  it('カードの文', () => {
    expect([longLabel(false, null), longLabel(true, null), longLabel(true, 12), longLabel(true, 30)])
      .toEqual(['「広い庭」をクリアすると選べます', 'まだ記録なし', '最高 Wave 12まで防衛', '全30Waveを防衛']);
  });
});

describe('守り切ったWaveの記録', () => {
  function local(initial: Record<string, string> = {}) {
    const data = new Map(Object.entries(initial));
    const state = { broken: false };
    const store = () => {
      if (state.broken) throw new Error('使えない');
      return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
    };
    return { data, state, store };
  }
  const lose = (session: GameSession) => {
    session.startBattle();
    while (session.phase === 'battle') session.tickBattle();
    expect(session.battle!.outcome).toBe('defeat');
  };

  it('1つ守り切るたびに残り、負けた画面で今回と最高を出す。低い記録では上書きしない', () => {
    const { data, store } = local();
    const waves = new SavedWaves(store);
    const session = begin();
    waves.follow(session);
    expect(waves.best()).toBeNull();
    buildPlan(session);
    fight(session);
    expect([session.phase, data.get(WAVES_KEY), waves.latest]).toEqual(['reward', '1', null]);

    data.set(WAVES_KEY, '12');
    const again = building(8);
    waves.follow(again);
    lose(again);
    expect([waves.latest, data.get(WAVES_KEY)]).toEqual([{ waves: 8, best: 12, saved: true }, '12']);
    again.retry();
    expect(waves.latest).toBeNull();
  });

  it('ほかの庭では残さず、長い守りは庭の記録と進んだところを変えない', () => {
    const { data, store } = local({ 'maze-fortress.stage': '1:rocks' });
    const waves = new SavedWaves(store);
    const garden = begin(stageOf('small'));
    waves.follow(garden);
    buildPlan(garden);
    garden.startBattle();
    while (garden.phase === 'battle') garden.tickBattle();
    expect(data.has(WAVES_KEY)).toBe(false);

    const session = defended(LAST - 1);
    const [records, saved] = [new SavedRecords(store), new SavedStage(store)];
    saved.load();
    records.follow(session);
    saved.follow(session);
    session.toggleSpeed();
    expect([Object.fromEntries(data), records.latest, saved.lap]).toEqual([{ 'maze-fortress.stage': '1:rocks' }, null, 1]);
  });

  it('保存できなくても開いている間は覚え、壊れた値は使わない', () => {
    const { state, store } = local();
    const waves = new SavedWaves(store);
    const session = building(5);
    waves.follow(session);
    state.broken = true;
    lose(session);
    expect([waves.latest, waves.best()]).toEqual([{ waves: 5, best: 5, saved: false }, 5]);
    for (const value of ['31', '-1', 'x', '0']) expect(new SavedWaves(local({ [WAVES_KEY]: value }).store).best(), value).toBeNull();
  });

  it('決着の画面の文', () => {
    expect(wavesMessage(8, { waves: 8, best: 12, saved: true })).toBe('Wave 8まで防衛（最高はWave 12）');
    expect(wavesMessage(12, { waves: 12, best: 12, saved: true })).toBe('Wave 12まで防衛（これまでの最高）');
    expect(wavesMessage(0, { waves: 0, best: 0, saved: true })).toBe('Wave 1を守り切れませんでした');
    expect(wavesMessage(3, null)).toBe('Wave 3まで防衛（確認用なので記録しません）');
  });
});

describe('長い守りの文', () => {
  it('番号の代わりに名前を出し、URLでも指定できる', () => {
    const session = begin();
    expect([stageLabel(session), stageMessage(session), resumeMessage(session)])
      .toEqual(['長い守り', '長い守り：広い庭で、全30Waveを守り切る', '長い守り：広い庭で、全30Waveを守り切る']);
    expect(stageLabel(begin(stageOf('rocks')))).toBe('ステージ3');
    expect(readStartOptions('?stage=long')).toMatchObject({ stage: LONG_STAGE, keepsRun: false, keepsProgress: false });
  });
});
