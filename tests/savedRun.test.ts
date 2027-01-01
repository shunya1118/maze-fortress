import { describe, expect, it, vi } from 'vitest';
import { createGame } from '../src/core/game';
import { restoreRun } from '../src/core/savedRun';
import { BASE_STATS, REWARDS, rewardOffers, type RewardId } from '../src/core/rewards';
import { GameSession } from '../src/core/session';
import { LONG_STAGE, STAGES, type Stage } from '../src/core/stages';
import { currentMessage, resumeMessage } from '../src/ui/messages';
import { SavedRuns, type RunStore, type StoredRun } from '../src/ui/savedRuns';
import { createQueue, tabTurn, type Turn } from '../src/ui/saveTurn';
import { SavedStage } from '../src/ui/savedStage';
import { choiceOf } from '../src/ui/stageChooser';
import { stageProgress } from '../src/ui/stageProgress';
import { ARCHER_ONLY, at, goNext, row } from './helpers';

const open = (stage: Stage = STAGES[1]!, seed = 84) => new GameSession(createGame(stage.gold, stage.field), seed, stage);
/** 端末に残して、開き直す。IndexedDBと同じ方法で複製する。 */
const reopen = (session: GameSession): GameSession => GameSession.resume(restoreRun(structuredClone(session.savedRun))!);
/** 遊び方の続きに関わる、画面と計算のすべての値。 */
const look = (session: GameSession) => ({
  stage: session.stage.id, seed: session.seed, phase: session.phase, wave: session.waveNumber, hp: session.castleHp, mana: session.mana,
  earned: session.earnedGold, offers: session.offers, stats: session.stats, message: currentMessage(session),
  state: { ...session.state, history: [], stepDelta: null },
});
/** 敗北しないように温室のHPを固定して、1つのWaveを守り切る。 */
function defend(session: GameSession, hp = 14): void {
  session.startBattle();
  while (session.phase === 'battle') {
    Object.assign(session.battle!, { castleHp: hp });
    session.tickBattle();
  }
}
function build(session: GameSession): void {
  session.setTool('wall');
  session.traceCells(row(3, 0, 7));
  session.setTool('archer');
  for (const x of [2, 4, 6]) session.tapCell(at(x, 5));
}
/** 報酬を1つ受け取り、Wave 2の建設を途中まで進めた状態。 */
function second(): GameSession {
  const session = open();
  build(session);
  defend(session);
  session.chooseReward(session.offers[0]!);
  session.setTool('wall');
  session.tapCell(at(0, 8));
  return session;
}

describe('途中の状態の保存と再開', () => {
  it('建設中は、盤面、資金、手持ち、HP、MP、強化、番号がそのまま戻る', () => {
    const session = second();
    const resumed = reopen(session);
    expect(look(resumed)).toEqual(look(session));
    expect([resumed.waveNumber, resumed.castleHp, resumed.state.facilities.size]).toEqual([2, session.castleHp, 12]);
    expect(resumeMessage(resumed)).toBe('ステージ2 Wave 2の準備から再開しました');
  });

  it('再開した後も、同じ操作なら最後まで同じ結果になる', () => {
    const [a, b] = [second(), reopen(second())];
    for (const session of [a, b]) {
      while (session.phase !== 'result') {
        defend(session);
        if (session.phase === 'reward') session.chooseReward(session.offers[1]!);
      }
    }
    expect(look(b)).toEqual(look(a));
    expect(b.cleared).toBe(true);
  });

  it('報酬選びの間は、同じ候補から選び直せて、資金と報酬は1回だけ入る', () => {
    const session = open();
    build(session);
    // 選んでいた施設は残さないので、最初の選択にそろえて比べる。
    session.setTool('wall');
    defend(session);
    const resumed = reopen(session);
    expect(look(resumed)).toEqual(look(session));
    expect(resumed.phase).toBe('reward');
    expect(resumeMessage(resumed)).toBe('ステージ2 Wave 1の報酬選びから再開しました');
    const gold = resumed.state.gold + resumed.earnedGold;
    const [id] = resumed.offers;
    for (const s of [session, resumed]) s.chooseReward(id!);
    resumed.chooseReward(id!);
    expect(look(resumed)).toEqual(look(session));
    expect([resumed.state.gold, resumed.waveNumber]).toEqual([gold, 2]);
    // 受け取った後に開き直しても、もう一度は受け取れない。
    const again = reopen(resumed);
    expect([again.phase, again.state.gold]).toEqual(['build', gold]);
  });

  it('防衛中に閉じると、そのWaveに出撃する前へ戻る', () => {
    const session = second();
    const before = look(session);
    session.startBattle();
    for (let i = 0; i < 200; i++) session.tickBattle();
    expect(look(reopen(session))).toEqual(before);
  });

  it('「リセット」はそのWaveの始まりへ、「最初から」はWave 1の配置へ戻る。「戻す」の履歴は残さない', () => {
    const session = second();
    const resumed = reopen(session);
    expect(resumed.dispatch({ type: 'undo' })).toEqual({ ok: false, reason: 'no-history' });
    for (const s of [session, resumed]) s.dispatch({ type: 'reset' });
    expect(look(resumed)).toEqual(look(session));
    for (const s of [session, resumed]) {
      s.startBattle();
      s.togglePause();
      s.retry();
    }
    expect(look(resumed)).toEqual(look(session));
    expect([resumed.waveNumber, resumed.state.facilities.size]).toEqual([1, 11]);
    resumed.dispatch({ type: 'reset' });
    expect(resumed.state).toEqual(createGame());
  });

  it('決着後は続きがないので、残さない', () => {
    const session = open();
    session.startBattle();
    while (session.phase === 'battle') session.tickBattle();
    expect([session.phase, session.savedRun]).toEqual(['result', null]);
  });

  it('壊れた記録、知らない版、今の地形で置けない配置は使わない', () => {
    const base = structuredClone(second().savedRun!);
    expect(restoreRun(base)).not.toBeNull();
    const broken: Record<string, (run: any) => unknown> = {
      'なし': () => undefined, '文字': () => 'x', '空': () => ({}),
      '版': (r) => ({ ...r, version: 2 }), 'ステージ': (r) => ({ ...r, stage: 'unknown' }), '番号': (r) => ({ ...r, seed: -1 }),
      'Wave': (r) => ({ ...r, progress: { ...r.progress, waveIndex: 5 } }), 'HP 0': (r) => ({ ...r, progress: { ...r.progress, castleHp: 0 } }),
      'HP 21': (r) => ({ ...r, progress: { ...r.progress, castleHp: 21 } }), 'MP': (r) => ({ ...r, progress: { ...r.progress, mana: 1e9 } }),
      '強化': (r) => ({ ...r, progress: { ...r.progress, stats: { archerDamage: NaN } } }),
      '資金': (r) => ({ ...r, board: { ...r.board, gold: -5 } }), '手持ち': (r) => ({ ...r, board: { ...r.board, stock: {} } }),
      '種類': (r) => ({ ...r, board: { ...r.board, facilities: [[30, 'castle']] } }),
      '盤外': (r) => ({ ...r, board: { ...r.board, facilities: [[160, 'wall']] } }),
      '入口': (r) => ({ ...r, board: { ...r.board, facilities: [[4, 'wall']] } }),
      '封鎖': (r) => ({ ...r, start: { ...r.start, facilities: row(3, 0, 9).map(({ x }) => [30 + x, 'wall']) } }),
      '岩の上': (r) => ({ ...r, stage: 'rocks', board: { ...r.board, facilities: [[42, 'wall']] } }),
      '花壇の上': (r) => ({ ...r, stage: 'beds', board: { ...r.board, facilities: [[62, 'wall']] } }),
      '出撃の記録なし': (r) => ({ ...r, first: null }),
      'レビューP2-4 出撃の記録が未定義': ({ first, ...r }) => r,
      'レビューP2-4 残高だけ増えた': (r) => ({ ...r, board: { ...r.board, gold: r.board.gold + 5 } }),
      'レビューP2-4 出撃時の残高だけ増えた': (r) => ({ ...r, first: { ...r.first, board: { ...r.first.board, gold: 999 } } }),
      '置いた数より多い購入': (r) => ({ ...r, board: { ...r.board, gold: r.board.gold - 60, bought: { ...r.board.bought, cannon: 1 } } }),
      '手持ちだけ増えた': (r) => ({ ...r, board: { ...r.board, stock: { ...r.board.stock, magic: 2 } } }),
      '同じマスに2つ': (r) => ({ ...r, board: { ...r.board, facilities: [...r.board.facilities, r.board.facilities[0]] } }),
      '最後の報酬': (r) => ({ ...r, progress: { ...r.progress, waveIndex: 4 }, won: { castleHp: 9, mana: 0, kills: 1, leaks: 0, bounty: 5 } }),
    };
    for (const [name, change] of Object.entries(broken)) expect(restoreRun(change(structuredClone(base))), name).toBeNull();
  });
});

describe('増やした報酬と途中の状態（#8）', () => {
  /** v0.8.0が残した形。かぼちゃ砲と霧吹きの塔の強化がない。 */
  const old = (session: GameSession, stats = { archerDamage: 10, archerRange: 2.5, meteorDamage: 30 }) => {
    const saved = structuredClone(session.savedRun!);
    return { ...saved, progress: { ...saved.progress, stats } };
  };

  it('塔の種類、強化の回数、温室のHPが違っても、開き直すと同じ候補が出る', () => {
    // 塔3種類とHP2通りの組み合わせを、2回ずつ。最後のWaveまで戦うので、公開の処理でも時間内に終わる数にする。
    for (let seed = 0; seed < 12; seed++) {
      const session = open(STAGES[1], seed);
      session.setTool((['archer', 'cannon', 'frost'] as const)[seed % 3]!);
      session.tapCell(at(2, 5));
      while (session.phase !== 'result') {
        defend(session, seed % 2 ? 20 : 9);
        if (session.phase !== 'reward') break;
        const resumed = reopen(session);
        expect(look(resumed), `${seed} ${session.waveNumber}`).toEqual(look(session));
        const id = session.offers.find((offer) => REWARDS[offer].type !== 'supply') ?? session.offers[0]!;
        for (const s of [session, resumed]) s.chooseReward(id);
        expect(look(reopen(session))).toEqual(look(resumed));
      }
    }
  });

  it('前の版の建設中と報酬選びの記録を続けられ、ない強化は最初の値になる', () => {
    const session = second();
    const building = GameSession.resume(restoreRun(old(session))!);
    expect([building.phase, building.stats]).toEqual(['build', BASE_STATS]);
    defend(session);
    const choosing = GameSession.resume(restoreRun(old(session))!);
    expect([choosing.phase, choosing.offers.length]).toEqual(['reward', 3]);
    choosing.chooseReward(choosing.offers[0]!);
    while (choosing.phase !== 'result') {
      defend(choosing);
      if (choosing.phase === 'reward') choosing.chooseReward(choosing.offers[0]!);
    }
    expect(choosing.cleared).toBe(true);
  });

  it('前の版で上限より多く強化した記録は、その値のまま続き、同じ強化は候補に出ない', () => {
    const session = second();
    defend(session);
    const full: readonly RewardId[] = ['archer-damage', 'archer-range', 'meteor-damage'];
    for (let seed = 0; seed < 100; seed++) {
      const run = restoreRun({ ...old(session, { archerDamage: 22, archerRange: 4.5, meteorDamage: 150 }), seed })!;
      const resumed = GameSession.resume(run);
      expect(resumed.stats).toEqual({ ...BASE_STATS, archerDamage: 22, archerRange: 4.5, meteorDamage: 150 });
      expect(new Set(resumed.offers).size).toBe(3);
      expect(resumed.offers.filter((id) => full.includes(id))).toEqual([]);
    }
  });

  it('v0.22.0までのかぼちゃ砲の攻撃力は、同じ回数だけ強化した今の値になる。もう一度残しても変わらない', () => {
    const saved = structuredClone(second().savedRun!);
    const restored = (cannonDamage: number) => restoreRun({ ...saved, progress: { ...saved.progress, stats: { ...saved.progress.stats, cannonDamage } } })!;
    expect([10, 13, 16, 19].map((old) => restored(old).progress.stats.cannonDamage)).toEqual([18, 23, 28, 33]);
    for (const now of [18, 23, 28, 33]) expect(restored(now).progress.stats.cannonDamage).toBe(now);
  });

  it('増やした強化の値が壊れた記録は使わない', () => {
    const saved = structuredClone(second().savedRun!);
    for (const stats of [{ cannonDamage: NaN }, { cannonDamage: 9 }, { frostDuration: '180' }, { frostDuration: null }]) {
      const broken = { ...saved, progress: { ...saved.progress, stats: { ...saved.progress.stats, ...stats } } };
      expect(restoreRun(broken), JSON.stringify(stats)).toBeNull();
    }
  });
});

describe('issue #8 レビューの指摘', () => {
  it('P2-1: 増やした強化が、上限を超えるか半端な値の記録は使わない。前からある強化は上限を超えていても使う', () => {
    const saved = structuredClone(second().savedRun!);
    const restore = (stats: object) => restoreRun({ ...saved, progress: { ...saved.progress, stats: { ...saved.progress.stats, ...stats } } });
    for (const stats of [{ cannonDamage: 17 }, { cannonDamage: 24 }, { cannonDamage: 38 }, { frostDuration: 239 }, { frostDuration: 300 }]) {
      expect(restore(stats), JSON.stringify(stats)).toBeNull();
    }
    for (const stats of [{ cannonDamage: 33 }, { frostDuration: 240 }, { archerDamage: 22 }]) {
      expect(restore(stats)?.progress.stats, JSON.stringify(stats)).toMatchObject(stats);
    }
  });

  it('P2-2: 同じ番号と配置でも、温室が傷ついたかで候補が変わる。どちらも開き直して同じ順に出る', () => {
    const play = (meteor: boolean) => {
      const session = open(STAGES[1], 3);
      session.setTool('archer');
      for (const cell of [at(4, 6), at(4, 9), at(5, 9)]) session.tapCell(cell);
      session.setTool('wall');
      session.traceCells(row(9, 0, 3));
      session.startBattle();
      while (session.phase === 'battle') {
        if (meteor && session.battle!.tick === 480) {
          session.toggleAim('meteor');
          session.tapCell(at(4, 6));
        }
        session.tickBattle();
      }
      expect(reopen(session).offers).toEqual(session.offers);
      return [session.castleHp, session.offers];
    };
    expect(play(false)).toEqual([6, ['archer-range', 'castle-repair', 'cannon-damage']]);
    expect(play(true)).toEqual([20, ['archer-range', 'cannon-damage', 'magic']]);
  });
});

describe('報酬選びの記録の検証', () => {
  it('再レビューP2-3: 撃破数と撃破金がWaveの敵と合わなければ使わない', () => {
    const session = open();
    session.setTool('archer');
    for (const x of [2, 4, 6]) session.tapCell(at(x, 5));
    defend(session);
    const saved = structuredClone(session.savedRun!);
    const won = saved.won!;
    // 一部だけ倒した記録でないと、撃破金0が正しい値になってしまう。
    expect(won).toMatchObject({ kills: 4, leaks: 8, bounty: 20 });
    const change = (next: Partial<typeof won>) => restoreRun({ ...saved, won: { ...won, ...next } });
    expect(change({})).not.toBeNull();
    for (const next of [
      { bounty: 999999 }, { bounty: won.bounty + 1 }, { bounty: 0 }, { kills: won.kills + 1 }, { leaks: won.leaks + 1 },
      { kills: won.kills - 1, leaks: won.leaks + 1 },
    ]) expect(change(next), JSON.stringify(next)).toBeNull();
  });

  it('回復する敵がいなかったv0.6.0の、報酬選びの間の記録も続けられる', () => {
    for (const id of ['beds', 'uturn', 'center']) {
      const stage = STAGES.find((s) => s.id === id)!;
      for (const waveIndex of [2, 3]) {
        const session = open(stage);
        while (session.waveNumber <= waveIndex) { defend(session); session.chooseReward(session.offers[0]!); }
        defend(session);
        const saved = structuredClone(session.savedRun!);
        const count = stage.waves[waveIndex]!.spawns.length;
        const resume = (kills: number, leaks: number, bounty: number) => restoreRun({ ...saved, won: { ...saved.won!, kills, leaks, bounty } });
        const old = resume(count - 2 - 3, 3, (count - 5) * 5);
        expect(old, `${id} ${waveIndex}`).not.toBeNull();
        expect(GameSession.resume(old!).phase).toBe('reward');
        // 数か資金が合わない記録は、これまでどおり使わない。
        expect([resume(count - 4, 3, (count - 4) * 5), resume(count - 5, 3, (count - 4) * 5)]).toEqual([null, null]);
      }
    }
  });

  it('特徴のある庭は、途中から再開しても、やり直しても特徴が変わらない', () => {
    for (const stage of STAGES.slice(2)) {
      const session = open(stage);
      session.setTool('wall');
      session.traceCells(row(2, 0, 1));
      defend(session);
      session.chooseReward(session.offers[0]!);
      const resumed = reopen(reopen(session));
      expect(look(resumed), stage.id).toEqual(look(session));
      expect(resumed.state.field.perk).toBe(stage.field.perk);
      for (const each of [session, resumed]) { defend(each); each.chooseReward(each.offers[0]!); each.startBattle(); each.togglePause(); each.retry(); }
      expect(look(resumed), stage.id).toEqual(look(session));
    }
  });

  it('庭の特徴がなかったv0.24.0の続きは、初めから特徴があったのと同じになる', () => {
    const play = (stage: Stage, perk: boolean) => {
      const { perk: _, ...plain } = stage.field;
      const session = new GameSession(createGame(600, perk ? stage.field : plain), 84, stage);
      const place = (kind: 'archer' | 'cannon' | 'frost', x: number, y: number) => session.dispatch({ type: 'build', facility: kind, cell: at(x, y) });
      const [a, b, c] = stage.id === 'uturn' ? [0, 2, 3] : [0, 2, 1];
      for (const result of [place('archer', a, 2), place('cannon', b, 2), place('frost', c, 1)]) expect(result.ok, stage.id).toBe(true);
      session.dispatch({ type: 'upgrade', cell: at(a, 2) });
      defend(session);
      const won = reopen(session);
      session.chooseReward(session.offers.find((id) => id !== 'archer-range')!);
      session.dispatch({ type: 'remove', cell: at(b, 2) });
      session.dispatch({ type: 'build', facility: 'archer', cell: at(b, 2) });
      return { session, won };
    };
    for (const stage of STAGES.slice(2).filter(({ id }) => id !== 'lane')) {
      const [old, now] = [play(stage, false), play(stage, true)];
      // 前の版は版が1の記録だけを使うので、新しい記録を書き直して、特徴の分を重ねることはない。
      expect([old.session.savedRun!.version, now.session.savedRun!.version]).toEqual([1, 2]);
      // MPと戦いの結果は、遊んだときの特徴で変わるので比べない。
      const board = (session: GameSession) => ({ state: { ...session.state, history: [], stepDelta: null }, stats: session.stats });
      const resumed = reopen(old.session);
      const earned = now.session.state.gold - resumed.state.gold;
      expect(board(resumed), stage.id).toEqual({
        ...board(now.session), state: { ...board(now.session).state, gold: resumed.state.gold, start: { ...now.session.state.start, gold: now.session.state.start.gold - earned } },
      });
      expect(resumed.state.field.perk).toBe(stage.field.perk);
      expect(board(old.won).stats).toEqual(board(now.won).stats);
      expect([old.won.phase, old.won.state.gold]).toEqual(['reward', now.won.state.gold]);
      // もう一度残しても、特徴の分は2回入らない。
      expect(look(reopen(resumed))).toEqual(look(resumed));
    }
    const { perk: _, ...plain } = STAGES.find(({ id }) => id === 'lane')!.field;
    const lane = reopen(new GameSession(createGame(200, plain), 84, STAGES.find(({ id }) => id === 'lane')!));
    expect([lane.state.stock.thorn, lane.state.start.stock.thorn, reopen(lane).state.stock.thorn]).toEqual([3, 3, 3]);
    expect([STAGES[1]!, LONG_STAGE].map((stage) => open(stage).savedRun!.version)).toEqual([1, 1]);
  });

  it('最初の3Waveが広い庭と同じだったv0.23.0の、報酬選びの間の記録も続けられる', () => {
    const resume = (id: string, waveIndex: number, kills: number, leaks: number, bounty: number) => {
      const saved = structuredClone(open(STAGES.find((s) => s.id === id)!).savedRun!);
      return restoreRun({
        ...saved, first: { board: saved.board, start: saved.start }, progress: { ...saved.progress, waveIndex },
        won: { castleHp: 9, mana: 0, kills, leaks, bounty },
      } as never);
    };
    // 水鳥の池は、今のWave 1と2にカモが出る。前は全部5Gの敵で、Wave 3だけカモが4体いた。
    for (const [waveIndex, count] of [[0, 12], [1, 18]] as const) {
      for (const leaks of [0, 3]) {
        const old = resume('pond', waveIndex, count - leaks, leaks, (count - leaks) * 5);
        expect(GameSession.resume(old!)).toMatchObject({ phase: 'reward', waveNumber: waveIndex + 1 });
        expect(resume('pond', waveIndex, count - leaks, leaks, (count - leaks) * 5 + 1)).toBeNull();
      }
    }
    expect(resume('pond', 2, 44, 0, 160)).not.toBeNull();
    expect(resume('meadow', 2, 44, 0, 160)).not.toBeNull();
    expect(resume('rocks', 2, 32, 0, 160)).not.toBeNull();
    expect(resume('beds', 2, 34, 0, 170)).not.toBeNull();
    // レビューP2: ほかの庭の前の並びは使わない。カエルがいなかった版の花壇の庭は続けられる。
    expect(resume('beds', 2, 32, 0, 160)).not.toBeNull();
    for (const [id, kills, bounty] of [['rocks', 34, 170], ['rocks', 44, 160], ['beds', 44, 160], ['pond', 34, 170]] as const) {
      expect(resume(id, 2, kills, 0, bounty), `${id} ${kills}`).toBeNull();
    }
    // 今の並びの記録も続けられる。カモ4体が子ガモ12羽に分かれる。
    expect(resume('pond', 0, 24, 0, 60)).not.toBeNull();
    // 数が合わない記録と、変えていない庭の知らない並びは使わない。
    expect([resume('pond', 0, 13, 0, 65), resume('open', 0, 24, 0, 60)]).toEqual([null, null]);
  });

  it('カモの出るWaveは、分かれた数を含む記録と、カモがいなかった版の記録のどちらも続けられる', () => {
    const saved = structuredClone(open(LONG_STAGE).savedRun!);
    const first = { board: saved.board, start: saved.start };
    const resume = (kills: number, leaks: number, bounty: number, waveIndex = 6) => restoreRun({
      ...saved, first, progress: { ...saved.progress, waveIndex }, won: { castleHp: 9, mana: 0, kills, leaks, bounty },
    } as never);
    // Wave 7は、ウサギ6、カモ4、キツネ20。
    const accepted = [[42, 0, 150], [30, 0, 150], [27, 3, 135], [0, 30, 0], [1, 32, 2], [38, 4, 146], [38, 4, 130]] as const;
    for (const [kills, leaks, bounty] of accepted) expect(resume(kills, leaks, bounty), `${kills} ${leaks} ${bounty}`).not.toBeNull();
    const refused = [[42, 0, 149], [41, 0, 150], [31, 0, 150], [45, 0, 153], [0, 33, 0], [38, 4, 147], [38, 4, 129], [30, 0, 149]] as const;
    // レビューP2: 上限と下限の間でも、ありえない額は使わない。
    expect([145, 146, 147, 148, 149].map((bounty) => resume(41, 1, bounty) !== null)).toEqual([true, false, false, false, true]);
    // レビューP2: Wave 6にカモがいてカエルがいない版はない。
    expect([[46, 170], [34, 170], [44, 160]].map(([kills, bounty]) => resume(kills!, 0, bounty!, 5) !== null)).toEqual([true, true, false]);
    for (const [kills, leaks, bounty] of refused) expect(resume(kills, leaks, bounty), `${kills} ${leaks} ${bounty}`).toBeNull();
  });

  it('どの庭のどのWaveでも、全撃破、一部到達、全到達の記録を同じ資金で復元できる', () => {
    for (const stage of STAGES) {
      for (const towers of [0, 2, 8]) {
        const session = open(stage);
        session.setTool('archer');
        // 資金に関わらず置けるだけ置く。
        for (let y = 2; y < 9 && session.state.facilities.size < towers; y++) for (const x of [2, 4, 5]) session.tapCell(at(x, y));
        while (session.phase !== 'result') {
          defend(session);
          if (session.phase !== 'reward') break;
          const resumed = reopen(session);
          expect([resumed.phase, resumed.earnedGold], `${stage.id} ${session.waveNumber}`).toEqual(['reward', session.earnedGold]);
          session.chooseReward(session.offers[0]!);
        }
        expect(session.cleared, stage.id).toBe(true);
      }
    }
  });
});

describe('正常な記録の検証', () => {
  it('特殊な壁の支給を受け取って置いた後も復元できる', () => {
    for (const kind of ['thorn', 'ice', 'magic'] as const) {
      const seed = Array.from({ length: 200 }, (_, i) => i).find((i) => rewardOffers(i, 0, { ...ARCHER_ONLY, castleHp: 14 }).includes(kind))!;
      const session = open(STAGES[1], seed);
      build(session);
      defend(session);
      session.chooseReward(kind);
      session.setTool(kind);
      session.tapCell(at(1, 8));
      expect([...session.state.facilities.values()], kind).toContain(kind);
      const resumed = reopen(session);
      resumed.setTool(session.tool);
      expect(look(resumed), kind).toEqual(look(session));
      // 撤去して手持ちに戻しても、数が合う。
      session.setTool('remove');
      session.tapCell(at(1, 8));
      expect(reopen(session).state.stock[kind], kind).toBe(session.state.stock[kind]);
    }
  });

  it('支給と購入の壁の混在、建て替え、撤去、リセットをした後も復元できる', () => {
    const seed = Array.from({ length: 100 }, (_, i) => i).find((i) => rewardOffers(i, 0, { ...ARCHER_ONLY, castleHp: 14 }).includes('wall'))!;
    const session = open(STAGES[1], seed);
    const same = () => {
      const resumed = reopen(session);
      // 選んでいた施設は残さないので、そろえて比べる。
      resumed.setTool(session.tool);
      expect(look(resumed)).toEqual(look(session));
    };
    build(session);
    defend(session);
    session.chooseReward('wall');
    same();
    for (const tool of ['wall', 'thorn', 'ice', 'magic', 'archer', 'cannon'] as const) {
      session.setTool(tool);
      session.traceCells(row(8, 0, 5));
      session.tapCell(at(0, 3));
      session.tapCell(at(7, 3));
      same();
    }
    session.setTool('remove');
    session.traceCells(row(8, 0, 9));
    same();
    session.traceCells(row(3, 0, 9));
    same();
    session.dispatch({ type: 'undo' });
    same();
    session.dispatch({ type: 'reset' });
    same();
  });
});

describe('途中の状態の書き込み', () => {
  /** 書き込みの完了を1つずつ待てる保存先。 */
  function memory(initial: unknown = undefined) {
    let value = initial;
    const log: string[] = [];
    const started = { count: 0 };
    let gate: Promise<void> = Promise.resolve();
    let broken = false;
    const store: RunStore = {
      read: async () => { if (broken) throw new Error('読めない'); return value; },
      write: async (entry) => {
        started.count++;
        await gate;
        if (broken) throw new Error('書けない');
        log.push('write');
        value = structuredClone(entry);
      },
      clear: async () => {
        await gate;
        if (broken) throw new Error('消せない');
        log.push('clear');
        value = undefined;
      },
    };
    return {
      store, log, started, value: () => (value as StoredRun | undefined)?.run, break: (on: boolean) => { broken = on; },
      hold: () => { let release = () => {}; gate = new Promise((resolve) => { release = resolve; }); return release; },
    };
  }
  function follow(session: GameSession, store: RunStore, turn: Turn = createQueue()) {
    const runs = new SavedRuns(store, turn);
    const onFailure = vi.fn();
    runs.follow(session, () => 1, onFailure);
    return { runs, onFailure };
  }

  it('建設のたびに残し、選択や拒否では書かず、防衛中は出撃前のまま、負けたら消す', async () => {
    const shared = memory();
    const session = open();
    const { runs } = follow(session, shared.store);
    const writes = async (act: () => void) => { const n = shared.log.length; act(); await runs.settled(); return shared.log.length - n; };
    expect(await writes(() => session.setTool('archer'))).toBe(0);
    expect(await writes(() => session.tapCell(at(4, 0)))).toBe(0);
    expect(await writes(() => session.tapCell(at(0, 2)))).toBe(1);
    const before = shared.value();
    session.startBattle();
    for (let i = 0; i < 700; i++) session.tickBattle();
    await runs.settled();
    expect([session.phase, shared.value()]).toEqual(['battle', before]);
    while (session.phase === 'battle') session.tickBattle();
    await runs.settled();
    expect([session.phase, shared.value()]).toEqual(['result', null]);
    // やり直したら、また残す。
    expect(await writes(() => session.retry())).toBe(1);
    expect(await runs.load()).toMatchObject({ ok: true, saved: { lap: 1, run: { seed: session.seed } } });
  });

  it('クリアしたら消し、次のステージへ進んだら、その始まりを残す', async () => {
    const shared = memory();
    const session = open(STAGES[0]);
    const { runs } = follow(session, shared.store);
    while (session.phase !== 'result') {
      defend(session);
      if (session.phase === 'reward') session.chooseReward(session.offers[0]!);
    }
    await runs.settled();
    expect(shared.value()).toBeNull();
    goNext(session);
    await runs.settled();
    const loaded = await runs.load();
    expect(loaded.ok && resumeMessage(GameSession.resume(loaded.saved!.run))).toBe('ステージ2 広い庭：何もない広い庭で、自由に迷路を作る');
  });

  it('書いている間に進んでも、最後は一番新しい状態になる', async () => {
    const shared = memory();
    const session = open();
    const { runs } = follow(session, shared.store);
    const release = shared.hold();
    session.tapCell(at(0, 3));
    await vi.waitFor(() => expect(shared.started.count).toBe(1));
    for (const x of [1, 2, 3]) session.tapCell(at(x, 3));
    release();
    await runs.settled();
    expect(shared.value()?.board.facilities).toHaveLength(4);
    expect(shared.log).toHaveLength(2);
  });

  it('書けないときは1回だけ知らせて遊び続けられ、直ったら次の操作で残す', async () => {
    const shared = memory();
    const session = open();
    const { runs, onFailure } = follow(session, shared.store);
    shared.break(true);
    for (const x of [0, 1]) { session.tapCell(at(x, 3)); await runs.settled(); }
    expect(onFailure).toHaveBeenCalledTimes(1);
    shared.break(false);
    session.tapCell(at(2, 3));
    await runs.settled();
    expect(shared.value()?.board.facilities).toHaveLength(3);
  });

  it('記録なし、壊れた記録、読み取りの失敗を区別する', async () => {
    const run = open().savedRun;
    for (const value of [undefined, null, 'x', { version: 1 }, { lap: 1, run: null }, { lap: 0, run }, { run }]) {
      expect(await new SavedRuns(memory(value).store, createQueue()).load()).toEqual({ ok: true, saved: null });
    }
    expect(await new SavedRuns(memory({ lap: 3, run }).store, createQueue()).load()).toMatchObject({ ok: true, saved: { lap: 3 } });
    const failing = memory({ lap: 1, run });
    failing.break(true);
    expect(await new SavedRuns(failing.store, createQueue()).load()).toEqual({ ok: false });
  });

  /** 今のステージを終わりまで守り切る。 */
  function finish(session: GameSession): void {
    while (session.phase !== 'result') {
      defend(session);
      if (session.phase === 'reward') session.chooseReward(session.offers[0]!);
    }
    expect(session.cleared).toBe(true);
  }

  /** 同じ保存先を使う2つのタブ。順番待ちは共有する。 */
  function tabs() {
    const shared = memory();
    const turn = createQueue();
    const [a, b] = [open(), open()];
    return { shared, a, b, ofA: follow(a, shared.store, turn), ofB: follow(b, shared.store, turn) };
  }

  it('再レビューP1-1: 時計が止まっていても戻っても、保存中に続けた操作の最後が残る', async () => {
    vi.spyOn(Date, 'now').mockImplementation(() => 100);
    try {
      const shared = memory();
      const session = open();
      const { runs } = follow(session, shared.store);
      let release = shared.hold();
      session.tapCell(at(0, 3));
      await vi.waitFor(() => expect(shared.started.count).toBe(1));
      for (const x of [1, 2]) session.tapCell(at(x, 3));
      const first = release;
      release = shared.hold();
      first();
      await vi.waitFor(() => expect(shared.started.count).toBe(2));
      vi.mocked(Date.now).mockReturnValue(1);
      session.tapCell(at(3, 3));
      release();
      await runs.settled();
      expect(shared.value()?.board.facilities).toHaveLength(4);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('再レビューP1-1: 先のタブの保存が遅れても、どちらの順でも、後から操作したタブが残る', async () => {
    for (const swap of [false, true]) {
      const { shared, a, b, ofA, ofB } = tabs();
      const [early, late] = swap ? [b, a] : [a, b];
      const release = shared.hold();
      early.tapCell(at(0, 3));
      await vi.waitFor(() => expect(shared.started.count).toBe(1));
      late.traceCells([at(0, 3), at(1, 3)]);
      release();
      await Promise.all([ofA.runs.settled(), ofB.runs.settled()]);
      expect(shared.value()?.board.facilities).toHaveLength(2);
    }
  });

  it('再レビューP1-1: 建設と決着が別のタブで重なっても、最後の操作が残る', async () => {
    for (const buildLast of [false, true]) {
      const { shared, a, b, ofA, ofB } = tabs();
      a.startBattle();
      const lose = () => { while (a.phase === 'battle') a.tickBattle(); };
      const act = () => b.tapCell(at(0, 3));
      const release = shared.hold();
      for (const step of buildLast ? [lose, act] : [act, lose]) step();
      release();
      await Promise.all([ofA.runs.settled(), ofB.runs.settled()]);
      expect(shared.value()?.board.facilities.length ?? null).toBe(buildLast ? 1 : null);
    }
  });

  it('ほかのタブの順番が終わらないときは知らせ、終わったら残す', async () => {
    vi.useFakeTimers();
    try {
      const shared = memory();
      const turn = createQueue();
      let finish = () => {};
      void turn(() => new Promise((resolve) => { finish = resolve; }));
      const session = open();
      const { runs, onFailure } = follow(session, shared.store, turn);
      session.tapCell(at(0, 3));
      await vi.advanceTimersByTimeAsync(4900);
      expect(onFailure).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(200);
      expect([onFailure.mock.calls.length, shared.started.count]).toEqual([1, 0]);
      finish();
      await runs.settled();
      expect(shared.value()?.board.facilities).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ブラウザの順番待ちがあれば決まった名前で使い、なければタブの中で並べる', async () => {
    const names: string[] = [];
    const locks = { request: async (name: string, work: () => Promise<void>) => { names.push(name); return work(); } } as unknown as LockManager;
    const log: number[] = [];
    await tabTurn(locks)(async () => { log.push(1); });
    expect([names, log]).toEqual([['maze-fortress.run'], [1]]);
    const queue = createQueue();
    const failed = queue(async () => { await Promise.resolve(); log.push(2); throw new Error('失敗'); });
    const next = queue(async () => { log.push(3); });
    await expect(failed).rejects.toThrow('失敗');
    await next;
    expect(log).toEqual([1, 2, 3]);
  });

  /** 進んだステージの保存先を持つ端末で、開く、閉じるをくり返す。 */
  function device(position: string) {
    const shared = memory();
    const local = { position, broken: false };
    const storage = {
      getItem: () => local.position,
      setItem: (_: string, next: string) => { if (local.broken) throw new Error('書けない'); local.position = next; },
    };
    const start = async () => {
      const saved = new SavedStage(() => storage);
      const runs = new SavedRuns(shared.store, createQueue());
      const loaded = await runs.load();
      const resumed = loaded.ok ? loaded.saved : null;
      const stage = saved.load();
      if (resumed) saved.resume({ lap: resumed.lap, stage: resumed.run.stage });
      const session = resumed ? GameSession.resume(resumed.run) : open(stage);
      saved.follow(session);
      runs.follow(session, () => saved.lap, () => {});
      return { session, runs, saved };
    };
    return { local, start };
  }

  it('レビューP2-3: 進んだステージの書き込みだけが失敗しても、再開した後に正しい周で残す', async () => {
    const { local, start } = device('2:small');
    const first = await start();
    local.broken = true;
    finish(first.session);
    goNext(first.session);
    await first.runs.settled();
    local.broken = false;
    expect(local.position).toBe('2:small');
    const { session } = await start();
    expect(session.stage.id).toBe('open');
    finish(session);
    expect(local.position).toBe('2:rocks');
  });

  it('進んだステージの書き込みだけが失敗しても、再開した庭は、前の庭を選んだ後も選べる', async () => {
    const { local, start } = device('1:small');
    const first = await start();
    local.broken = true;
    finish(first.session);
    goNext(first.session);
    await first.runs.settled();
    const { session, saved } = await start();
    expect([local.position, session.stage.id]).toEqual(['1:small', 'open']);
    session.selectStage(STAGES[0]!);
    expect(stageProgress(saved.reached, () => null, session).map(({ open }) => open)).toEqual([true, true, ...Array<boolean>(8).fill(false)]);
  });

  it('issue 7 レビューP2-1: 2周目に細道の庭を始めて再開しても、クリアするまでは次の庭のままで、クリアすると芽吹きの庭が開く', async () => {
    const { local, start } = device('2:small');
    const marks = ({ session, saved }: Awaited<ReturnType<typeof start>>) =>
      stageProgress(saved.reached, () => null, session).slice(5, 8).map(({ cleared, open }) => [cleared, open]);
    const first = await start();
    expect(marks(first)).toEqual([[true, true], [false, true], [false, false]]);
    first.session.selectStage(STAGES[6]!);
    await first.runs.settled();
    const again = await start();
    expect([again.session.stage.id, local.position]).toEqual(['lane', '2:small']);
    expect(marks(again)).toEqual([[true, true], [false, true], [false, false]]);
    finish(again.session);
    goNext(again.session);
    await again.runs.settled();
    const last = await start();
    expect([last.session.stage.id, local.position]).toEqual(['sprout', '2:sprout']);
    expect(marks(last)).toEqual([[true, true], [true, true], [false, true]]);
  });

  it.each(['1:small', '1:open'])('レビューP2-1: 起動時のマップで今の庭を選ぶと、何も置かなくても同じ庭と番号で再開する（%s）', async (position) => {
    const { start } = device(position);
    const { session, runs } = await start();
    // 選ばずに閉じただけなら、何も残さない。
    expect(await runs.load()).toEqual({ ok: true, saved: null });
    expect(choiceOf(session, session.stage, true)).toBe('start');
    const id = session.stage.id;
    session.selectStage(session.stage);
    await runs.settled();
    expect(await runs.load()).toMatchObject({ ok: true, saved: { lap: 1, run: { seed: session.seed } } });
    expect((await start()).session.stage.id).toBe(id);
  });

  it('マップで選んだ庭の始まりを途中の状態として残し、前の庭の状態は残さない', async () => {
    const { local, start } = device('1:beds');
    const { session, runs } = await start();
    session.dispatch({ type: 'build', facility: 'wall', cell: { x: 0, y: 1 } });
    session.selectStage(STAGES[1]!);
    await runs.settled();
    const again = await start();
    expect([again.session.stage.id, again.session.inProgress, local.position]).toEqual(['open', false, '1:beds']);
  });

  it('次の周の記録が残った後に、前の周の最後の庭をやり直して再開しても、記録は飛ばない', async () => {
    const { local, start } = device('1:meadow');
    const first = await start();
    finish(first.session);
    expect(local.position).toBe('2:small');
    first.session.retry();
    await first.runs.settled();
    const { session } = await start();
    expect(session.stage.id).toBe('meadow');
    finish(session);
    expect(local.position).toBe('2:small');
    goNext(session);
    finish(session);
    expect(local.position).toBe('2:open');
  });
});
