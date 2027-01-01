import { describe, expect, it } from 'vitest';
import { createGame, startBuilding, type ActionResult } from '../src/core/game';
import { restoreRun } from '../src/core/savedRun';
import { GameSession, type Tool } from '../src/core/session';
import { currentMessage, describeEvent, describeReward, formatDelta, isPassing, rewardTag, toolMessage } from '../src/ui/messages';
import { BOSS_GOLD, KILL_GOLD, MANA_UNITS, MAX_MANA, METEOR, positionOnPath } from '../src/core/battle';
import type { Action } from '../src/core/game';
import { NO_FACILITIES, type FacilityKind } from '../src/core/facility';
import { cellIndex, type Cell } from '../src/core/grid';
import { SEED_LIMIT, nextSeed } from '../src/core/random';
import { BASE_STATS, REWARDS, rewardOffers, upgradeLimit, type RewardId, type RewardSituation } from '../src/core/rewards';
import { CLEAR_GOLD } from '../src/core/waves';
import { STAGES } from '../src/core/stages';
import { ARCHER_ONLY, at, buildAll, row } from './helpers';

describe('GameSession', () => {
  it('プレビューは状態を変えず、確定したときと同じ結果を返す', () => {
    const session = new GameSession(buildAll(createGame(), row(7, 0, 8)));
    for (const cell of [at(9, 7), at(8, 7), at(4, 0), at(5, 10)]) {
      const before = session.state;
      const preview = session.preview(cell);
      expect(session.state).toBe(before);
      const results: ActionResult[] = [];
      const stop = session.subscribe((event) => event.type === 'action' && results.push(event.result));
      session.tapCell(cell);
      stop();
      expect(results).toEqual([preview]);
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
    session.tapCell(at(4, 7));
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
      '生け垣を建設：15歩 → 17歩（+2）',
      '1つ戻しました：17歩 → 15歩（−2）',
      '生け垣を建設：15歩のまま（±0）',
      '温室は変更できません',
    ]);
  });

  it('差分には必ず符号を付ける', () => {
    expect([2, 0, -10].map(formatDelta)).toEqual(['+2', '±0', '−10']);
  });
});

/** 決着まで進める。cast は毎刻み呼ばれ、メテオを落とすマスを返せる。 */
function finish(session: GameSession, cast?: (session: GameSession) => Cell | null): void {
  for (let n = 0; session.phase === 'battle'; n++) {
    if (n > 20_000) throw new Error('戦闘が終わらない');
    const target = session.canCast('meteor') ? cast?.(session) : null;
    if (target) {
      session.toggleAim('meteor');
      session.tapCell(target);
    }
    session.tickBattle();
  }
}

/** 最も多く巻き込めるマスへ落とす。6体に満たなければ待つ。 */
function densest(session: GameSession): Cell | null {
  const { enemies, path } = session.battle!;
  const points = enemies.map(({ progress }) => positionOnPath(path, progress));
  const count = (cell: Cell) =>
    points.filter(({ x, y }) => (x - cell.x) ** 2 + (y - cell.y) ** 2 <= METEOR.radius ** 2).length;
  const best = path.reduce((a, b) => (count(b) > count(a) ? b : a));
  return count(best) >= 6 ? best : null;
}

/** 図のとおりになるまで建てる。# は石壁、A は弓塔。すでにある施設は建て替える。 */
function draw(session: GameSession, rows: Readonly<Record<number, string>>): void {
  for (const [y, line] of Object.entries(rows)) {
    [...line].forEach((mark, x) => {
      const kind = mark === '#' ? 'wall' : mark === 'A' ? 'archer' : undefined;
      const cell = at(x, Number(y));
      const current = session.state.facilities.get(cellIndex(cell));
      if (kind === current) return;
      const actions: Action[] = [];
      if (current) actions.push({ type: 'remove', cell });
      if (kind) actions.push({ type: 'build', facility: kind, cell });
      for (const action of actions) expect(session.dispatch(action)).toMatchObject({ ok: true });
    });
  }
}

const MAZES: readonly Readonly<Record<number, string>>[] = [
  { 7: '###A#A#A#', 9: ' ####A####' },
  { 7: '#A#A#A#AA', 9: ' #A#A#A#A#' },
  { 7: '#A#A#A#AA', 9: ' #A#A#A#A#', 11: '#A#A#A###' },
  { 7: 'AAAAAAAAA', 9: ' #AAAAAAA#', 11: '#A#AAA###' },
  { 5: ' #########', 7: 'AAAAAAAAA', 9: ' AAAAAAAAA', 11: '#AAAAAA##' },
];

/** 報酬を受け取って次のWaveへ進む。指定がなければ最初の候補を選ぶ。 */
function next(session: GameSession, id: RewardId | undefined = session.offers[0]): void {
  if (id) session.chooseReward(id);
}

/** 弓塔の強化があれば選ぶ。最後のWaveまで守り切るため。 */
const sturdy = ({ offers }: GameSession): RewardId | undefined => offers.find((id) => id.startsWith('archer')) ?? offers[0];

/** Wave 1と2の候補に、指定した報酬がそれぞれ含まれるシードを探す。 */
function seedOffering(first: RewardId, second: RewardId): number {
  for (let seed = 0; seed < 1000; seed++) {
    if (rewardOffers(seed, 0, ARCHER_ONLY).includes(first) && rewardOffers(seed, 1, ARCHER_ONLY).includes(second)) return seed;
  }
  throw new Error('シードが見つからない');
}

describe('出撃', () => {
  it('戦闘中は建設・撤去・戻す・リセットを拒否し、配置と資金を保つ', () => {
    const session = new GameSession(buildAll(createGame(), [at(4, 7)]));
    session.startBattle();
    const before = session.state;
    const reject = { ok: false, reason: 'in-battle' };
    expect(session.preview(at(1, 1))).toEqual(reject);
    session.tapCell(at(1, 1));
    session.setTool('remove');
    session.tapCell(at(4, 7));
    expect(session.dispatch({ type: 'undo' })).toEqual(reject);
    expect(session.dispatch({ type: 'reset' })).toEqual(reject);
    expect(session.state).toBe(before);
  });

  it('二重に出撃しても戦闘はやり直しにならない', () => {
    const session = new GameSession(createGame());
    session.startBattle();
    for (let n = 0; n < 100; n++) session.tickBattle();
    session.startBattle();
    expect(session.battle?.tick).toBe(100);
  });

  it('決着は1回だけ通知し、結果を文字で伝える', () => {
    const session = new GameSession(createGame());
    const messages: string[] = [];
    session.subscribe((event) => messages.push(describeEvent(session, event).text));
    session.startBattle();
    finish(session);
    for (let n = 0; n < 100; n++) session.tickBattle();
    expect(messages.at(0)).toBe('Wave 1：ウサギ12');
    expect(messages.filter((text) => text.includes('敗北'))).toEqual(['敗北：Wave 1で温室のHPが0になりました']);
  });
});

describe('最後のWaveまでの進行（M3、M4）', () => {
  it('迷路とメテオと報酬で全Waveを守り切り、資金・HP・MPを持ち越す', () => {
    const rewards = ['archer-range', 'archer-damage'] as const;
    const session = new GameSession(createGame(), seedOffering(...rewards));
    MAZES.forEach((maze, i) => {
      expect(session.waveNumber).toBe(i + 1);
      draw(session, maze);
      const { gold } = session.state;
      session.startBattle();
      finish(session, densest);
      const battle = session.battle!;
      expect(battle.outcome).toBe('victory');
      const bosses = i === MAZES.length - 1 ? 1 : 0;
      expect(session.earnedGold).toBe((battle.kills - bosses) * KILL_GOLD + bosses * BOSS_GOLD + CLEAR_GOLD);
      const { earnedGold } = session;
      next(session, rewards[i]);
      if (i === MAZES.length - 1) {
        // 最終Waveの後に次はない。
        expect([session.phase, session.waveNumber]).toEqual(['result', 5]);
        return;
      }
      expect(session.phase).toBe('build');
      expect(session.state.gold).toBe(gold + earnedGold);
      expect(session.castleHp).toBe(battle.castleHp);
      expect(session.mana).toBe(Math.floor(battle.mana / MANA_UNITS));
      // 何度呼んでも、資金は1回しか入らない。
      next(session);
      expect([session.waveNumber, session.state.gold]).toEqual([i + 2, gold + earnedGold]);
    });
  });

  it('メテオを使わないのに強化をメテオに回すと、迷路があってもWave 3で敗れる', () => {
    const session = new GameSession(createGame(), seedOffering('meteor-damage', 'meteor-damage'));
    for (const maze of [
      MAZES[0]!,
      { 7: '#A#A#A#A#', 9: ' #A#A#A###' },
      { 7: '#A#A#A#A#', 9: ' #A#A#A#A#', 11: '#A#A#A###' },
    ]) {
      draw(session, maze);
      session.startBattle();
      finish(session);
      next(session, session.offers.length > 0 ? 'meteor-damage' : undefined);
    }
    expect([session.waveNumber, session.battle?.outcome]).toEqual([3, 'defeat']);
  });

  it('P1: 砲撃の境界の1体が勝敗を分ける配置で、Wave 2を城HP 2で守り切る', () => {
    let session = new GameSession(createGame(), seedOffering('archer-damage', 'archer-damage'));
    draw(session, MAZES[0]!);
    session.startBattle();
    finish(session);
    expect(session.castleHp).toBe(20);
    session.chooseReward('archer-damage');
    for (const cell of [...session.state.facilities.keys()].map((i) => at(i % 10, Math.floor(i / 10)))) {
      session.dispatch({ type: 'remove', cell });
    }
    expect(session.state.gold).toBe(320);
    const build = (facility: 'archer' | 'cannon', cells: readonly Cell[]) => cells.forEach((cell) =>
      expect(session.dispatch({ type: 'build', facility, cell })).toMatchObject({ ok: true }));
    build('cannon', [at(3, 0), at(5, 2), at(3, 8)]);
    build('archer', [at(3, 5), at(5, 10), at(3, 12), at(3, 13)]);
    // 境界の1体で勝敗が分かれるように、見つけたときの砲撃の強さで戦う。
    const run = restoreRun(session.savedRun)!;
    session = GameSession.resume({ ...run, progress: { ...run.progress, stats: { ...run.progress.stats, cannonDamage: 10 } } });
    session.startBattle();
    finish(session);
    expect(session.battle).toMatchObject({ outcome: 'victory', tick: 1120, kills: 9, leaks: 9, castleHp: 2 });
  });

  it('次のWaveの建設では前のWaveの操作に戻せず、リセットは建設開始時に戻る', () => {
    const session = new GameSession(createGame());
    draw(session, MAZES[0]!);
    session.startBattle();
    finish(session);
    next(session);
    const start = session.state;
    expect(session.dispatch({ type: 'undo' })).toEqual({ ok: false, reason: 'no-history' });
    session.tapCell(at(0, 3));
    session.setTool('remove');
    session.tapCell(at(0, 7));
    session.dispatch({ type: 'reset' });
    expect(session.state).toEqual(start);
    expect(session.state.facilities.size).toBe(18);
  });

  it('戦闘中と敗北後は次のWaveへ進めない', () => {
    const session = new GameSession(createGame());
    session.startBattle();
    next(session);
    expect(session.phase).toBe('battle');
    finish(session);
    next(session);
    expect([session.phase, session.waveNumber, session.offers]).toEqual(['result', 1, []]);
    session.chooseReward('thorn');
    expect([session.phase, session.waveNumber]).toEqual(['result', 1]);
  });
});

describe('報酬3択（M4）', () => {
  /** Wave 1を守り切り、報酬選びの画面まで進める。 */
  function atReward(seed: number): GameSession {
    const session = new GameSession(createGame(), seed);
    draw(session, MAZES[0]!);
    session.startBattle();
    finish(session);
    expect(session.phase).toBe('reward');
    return session;
  }
  const all = Object.keys(REWARDS) as RewardId[];
  /** 3種類の塔を持ち、どの報酬も役に立つ状態。 */
  const EVERYTHING: RewardSituation = {
    ...ARCHER_ONLY, castleHp: 12, facilities: new Map<number, FacilityKind>([[0, 'archer'], [1, 'cannon'], [2, 'frost']]),
  };

  it('どのシードでも互いに異なる3つを出し、すべての報酬に出番がある', () => {
    const seen = new Map(all.map((id) => [id, 0]));
    for (let seed = 0; seed < 1000; seed++) {
      for (const wave of [0, 1]) {
        const offers = rewardOffers(seed, wave, EVERYTHING);
        expect(new Set(offers).size).toBe(3);
        for (const id of offers) seen.set(id, seen.get(id)! + 1);
      }
    }
    // 10種類から3つなので、それぞれ約30%。
    expect(seen.size).toBe(10);
    for (const count of seen.values()) expect(count / 2000).toBeCloseTo(3 / 10, 1);
  });

  it('同じ配置とHPで守り切れば、操作の回数や何度見たかでは候補が変わらない', () => {
    const a = atReward(7);
    const b = new GameSession(createGame(), 7);
    for (let n = 0; n < 5; n++) b.tapCell(at(0, 0));
    b.dispatch({ type: 'reset' });
    b.setTool('wall');
    draw(b, MAZES[0]!);
    b.toggleSpeed();
    b.startBattle();
    finish(b, densest);
    expect(b.offers).toEqual(a.offers);
    expect(a.offers).toEqual(a.offers);
    expect(new Set([0, 1, 2, 3, 4].map((seed) => rewardOffers(seed, 0, ARCHER_ONLY).join())).size).toBeGreaterThan(1);
  });

  // 温室の修理は、無傷では候補に出ないので別に確かめる。
  it.each(all.filter((id) => id !== 'castle-repair'))('%s は1回だけ受け取れる', (id) => {
    const session = atReward(seedOffering(id, id));
    const { gold } = session.state;
    const { earnedGold } = session;
    session.chooseReward(id);
    session.chooseReward(id);
    const reward = REWARDS[id];
    expect([session.phase, session.waveNumber, session.state.gold]).toEqual(['build', 2, gold + earnedGold]);
    expect(session.state.stock).toEqual({
      ...NO_FACILITIES, ...(reward.type === 'supply' && { [reward.facility]: reward.amount }),
    });
    expect(session.stats).toEqual(
      reward.type === 'upgrade' ? { ...BASE_STATS, [reward.stat]: BASE_STATS[reward.stat] + reward.amount } : BASE_STATS,
    );
  });

  it('どの塔を持ち、どこまで強化し、温室のHPがいくつでも、異なる3つを出す。持っていない塔の強化は1つまで', () => {
    const towers = ['archer', 'cannon', 'frost'] as const;
    const upgrades = all.flatMap((id) => { const reward = REWARDS[id]; return reward.type === 'upgrade' ? [{ id, reward }] : []; });
    for (let owned = 0; owned < 8; owned++) {
      const have = towers.filter((_, i) => owned & (1 << i));
      for (let maxed = 0; maxed < 1 << upgrades.length; maxed++) {
        const done = upgrades.filter((_, i) => maxed & (1 << i));
        const stats = { ...BASE_STATS, ...Object.fromEntries(done.map(({ reward }) => [reward.stat, upgradeLimit(reward)])) };
        for (const [castleHp, magic] of [[20, 4], [20, 0], [1, 4]] as const) {
          for (let seed = 0; seed < 20; seed++) {
            const offers = rewardOffers(seed, seed % 4, {
              facilities: new Map(have.map((kind, i) => [i, kind])), stock: { ...NO_FACILITIES, magic }, stats, castleHp,
            });
            const missing = offers.filter((id) => {
              const reward = REWARDS[id];
              return reward.type === 'upgrade' && reward.tower !== undefined && !(have as readonly string[]).includes(reward.tower);
            });
            expect(new Set(offers).size).toBe(3);
            expect(missing.length).toBeLessThanOrEqual(1);
            expect(offers.filter((id) => done.some((upgrade) => upgrade.id === id))).toEqual([]);
            if (castleHp === 20) expect(offers).not.toContain('castle-repair');
            if (magic === 4) expect(offers).not.toContain('magic');
          }
        }
      }
    }
  });

  it('強化は決めた回数まで受け取れ、上限に達すると候補から消える', () => {
    const counts = { 'archer-damage': 3, 'archer-range': 2, 'cannon-damage': 3, 'frost-duration': 2, 'meteor-damage': 2 } as const;
    for (const [id, limit] of Object.entries(counts) as [keyof typeof counts, number][]) {
      const reward = REWARDS[id];
      if (reward.type !== 'upgrade') throw new Error('強化ではない');
      const offered = (times: number) => Array.from({ length: 200 }, (_, seed) => rewardOffers(seed, 0, {
        ...EVERYTHING, stats: { ...BASE_STATS, [reward.stat]: BASE_STATS[reward.stat] + reward.amount * times },
      })).some((offers) => offers.includes(id));
      expect([offered(limit - 1), offered(limit)], id).toEqual([true, false]);
    }
  });

  it('温室の修理は、傷ついたときだけ出て、HPを5回復する。20は超えない', () => {
    for (const [hp, after] of [[9, 14], [18, 20]] as const) {
      const seed = Array.from({ length: 200 }, (_, i) => i).find((i) => rewardOffers(i, 0, { ...ARCHER_ONLY, castleHp: hp }).includes('castle-repair'))!;
      const session = new GameSession(createGame(), seed);
      draw(session, MAZES[0]!);
      session.startBattle();
      while (session.phase === 'battle') {
        Object.assign(session.battle!, { castleHp: hp });
        session.tickBattle();
      }
      expect(describeReward('castle-repair', session)).toEqual({ name: '温室の修理', effect: `HP ${hp} → ${after}` });
      const { mana } = session;
      session.chooseReward('castle-repair');
      session.chooseReward('castle-repair');
      expect([session.waveNumber, session.castleHp, session.mana, session.stats]).toEqual([2, after, mana, BASE_STATS]);
      session.startBattle();
      expect(session.battle?.castleHp).toBe(after);
    }
    expect(atReward(0).castleHp).toBe(20);
  });

  it('強化の札に、今の値、受け取った後の値、上限を書く', () => {
    const now = { stats: BASE_STATS, castleHp: 20, state: createGame() };
    expect(describeReward('cannon-damage', now)).toEqual({ name: 'かぼちゃ砲の攻撃力アップ', effect: '18 → 23（最大33）' });
    expect(describeReward('meteor-damage', now)).toEqual({ name: 'スイカの威力アップ', effect: '30と最大HPの15%、ボスは3% → 60と最大HPの20%、ボスは4%（最大90と最大HPの25%、ボスは5%）' });
    expect(describeReward('frost-duration', now)).toEqual({ name: '霧吹きの効果時間アップ', effect: '2秒 → 3秒（最大4秒）' });
    expect(describeReward('archer-range', now).effect).toBe('2.5 → 3（最大3.5）');
    expect(rewardTag('archer-range', now)).toEqual({ name: 'どんぐり小屋の射程', value: '2.5 → 3', note: '最大3.5' });
    expect(rewardTag('meteor-damage', now)).toEqual({ name: 'スイカの威力', value: '30 → 60', note: '最大90。HPの15→20%も（ボス3→4%）' });
    expect(rewardTag('meteor-damage', { ...now, stats: { ...BASE_STATS, meteorDamage: 60 } })).toMatchObject({ value: '60 → 90', note: '最大90。HPの20→25%も（ボス4→5%）' });
    expect(rewardTag('wall', now)).toEqual({ name: '生け垣', value: '×15', note: '資金を使わずに置ける' });
    expect(rewardTag('castle-repair', { ...now, castleHp: 12 })).toEqual({ name: '温室の修理', value: '12 → 17', note: '温室のHP' });
  });

  it('候補にない報酬と、報酬選び以外での受け取りは無視する', () => {
    const session = atReward(7);
    const missing = all.find((id) => !session.offers.includes(id))!;
    session.chooseReward(missing);
    expect(session.phase).toBe('reward');
    const building = new GameSession(createGame(), 7);
    building.chooseReward(rewardOffers(7, 0, ARCHER_ONLY)[0]!);
    expect([building.waveNumber, building.stats]).toEqual([1, BASE_STATS]);
  });

  it('同じ強化は重ねて効き、次の戦闘に使われる', () => {
    const session = atReward(seedOffering('archer-damage', 'archer-damage'));
    session.chooseReward('archer-damage');
    draw(session, MAZES[1]!);
    session.startBattle();
    expect(session.battle?.stats.archerDamage).toBe(13);
    finish(session, densest);
    session.chooseReward('archer-damage');
    expect(session.stats.archerDamage).toBe(16);
  });

  it('やり直すと報酬を失い、次のシードで新しい候補になる', () => {
    const session = atReward(seedOffering('thorn', 'thorn'));
    const { seed } = session;
    session.chooseReward('thorn');
    session.setTool('thorn');
    session.startBattle();
    session.togglePause();
    session.retry();
    expect([session.state.stock.thorn, session.stats, session.tool]).toEqual([0, BASE_STATS, 'wall']);
    expect(session.seed).toBe(nextSeed(seed));
  });

  it('M4 P2-2: どの番号でもやり直すと別の番号に進み、同じ番号からは同じ順番になる', () => {
    const stuck: number[] = [];
    for (let seed = 0; seed < SEED_LIMIT; seed++) {
      const following = nextSeed(seed);
      if (following === seed || following < 0 || following >= SEED_LIMIT || !Number.isInteger(following)) stuck.push(seed);
    }
    expect(stuck).toEqual([]);
    // 計算した値が元の番号と同じになる2つ。
    expect([163286, 734164].map(nextSeed)).toEqual([163287, 734165]);
    expect(nextSeed(21)).toBe(432291);
  });

  it('同じシードと操作なら、最後まで同じ結果になる', () => {
    const play = () => {
      const session = new GameSession(createGame(), seedOffering('archer-range', 'archer-damage'));
      for (const maze of MAZES) {
        draw(session, maze);
        session.startBattle();
        finish(session, densest);
        next(session, sturdy(session));
      }
      expect([session.waveNumber, session.battle?.outcome]).toEqual([5, 'victory']);
      return [session.battle, session.state, session.stats];
    };
    expect(play()).toEqual(play());
  });
});

describe('特殊壁の選択（M4）', () => {
  const session = (stock: Partial<typeof NO_FACILITIES>) =>
    new GameSession(startBuilding({ ...createGame(), stock: { ...NO_FACILITIES, ...stock } }));

  it('選ぶと特徴を案内し、置き切った種類には手持ちがないと書く', () => {
    const playing = session({ thorn: 1, magic: 2 });
    expect(toolMessage(playing.state, 'magic')).toBe('月見草の垣（残2）：MPの回復が速くなる');
    playing.setTool('thorn');
    playing.tapCell(at(0, 0));
    expect(toolMessage(playing.state, 'thorn')).toBe('バラの垣（残0・手持ちなし）：隣の道の敵を傷つける');
  });

  it('資金が足りない施設も選べ、案内に理由を書く', () => {
    const playing = new GameSession(createGame(55));
    playing.setTool('cannon');
    expect(playing.tool).toBe('cannon');
    expect(describeEvent(playing, { type: 'tool' })).toEqual({
      text: 'かぼちゃ砲（60G・資金不足）：周りも攻撃、間隔は長い', rejected: false,
    });
    expect(toolMessage(playing.state, 'archer')).toBe('どんぐり小屋（30G）：1体を素早く攻撃');
  });

  it('出撃と次のWaveの案内に、敵の種類と数を出す', () => {
    const playing = new GameSession(createGame(), seedOffering('archer-damage', 'archer-damage'));
    const messages: string[] = [];
    playing.subscribe((event) => event.type === 'scene' && messages.push(describeEvent(playing, event).text));
    draw(playing, MAZES[0]!);
    playing.startBattle();
    finish(playing, densest);
    playing.chooseReward('archer-damage');
    playing.startBattle();
    expect(messages).toEqual([
      'Wave 1：ウサギ12',
      'どんぐり攻撃↑！ 次は18体（キツネ6）',
      'Wave 2：ウサギ12・キツネ6',
    ]);
  });

  it('特殊壁を選んだまま別の特殊壁をもらうと、もらった方に切り替わる。ほかの選択は変えない', () => {
    const toolAfter = (tool: 'wall' | 'remove' | 'thorn') => {
      const playing = new GameSession(createGame(), seedOffering('ice', 'magic'));
      draw(playing, MAZES[0]!);
      playing.setTool(tool);
      playing.startBattle();
      finish(playing, densest);
      playing.chooseReward('ice');
      return playing.tool;
    };
    expect([toolAfter('thorn'), toolAfter('wall'), toolAfter('remove')]).toEqual(['ice', 'wall', 'remove']);
  });

  it.each(['thorn', 'ice', 'magic'] as const)('%s を選んだままやり直すと、石壁の選択に戻る', (kind) => {
    const playing = new GameSession(createGame(), seedOffering(kind, kind));
    draw(playing, MAZES[0]!);
    playing.startBattle();
    finish(playing, densest);
    playing.chooseReward(kind);
    playing.setTool(kind);
    playing.startBattle();
    playing.togglePause();
    playing.retry();
    expect([playing.tool, playing.state.stock]).toEqual(['wall', NO_FACILITIES]);
  });
});

describe('撤去の案内（M4 P2-3）', () => {
  it('買った分は資金、もらった分は手持ちに戻り、案内はどちらにも合う', () => {
    const base = buildAll(createGame(), [at(0, 0)]);
    const session = new GameSession(startBuilding({ ...base, stock: { ...NO_FACILITIES, wall: 1, thorn: 1 } }));
    session.tapCell(at(1, 0));
    session.setTool('thorn');
    session.tapCell(at(2, 0));
    session.setTool('remove');
    expect(toolMessage(session.state, 'remove')).toBe('タップかなぞって撤去（資金か手持ちに戻る）');
    const after = [at(0, 0), at(1, 0), at(2, 0)].map((cell) => {
      session.tapCell(cell);
      const { gold, stock } = session.state;
      return [gold, stock.wall, stock.thorn];
    });
    expect(after).toEqual([[200, 0, 0], [200, 1, 0], [200, 1, 1]]);
  });
});

describe('リトライ（M3）', () => {
  it('Wave 1の配置と資金だけを残し、敵・HP・MP・停止・目標選び・時計を引き継がない', () => {
    const session = new GameSession(createGame());
    draw(session, MAZES[0]!);
    const sortie = session.state;
    const fresh = new GameSession(sortie);
    fresh.startBattle();
    fresh.advance(16);

    session.startBattle();
    finish(session);
    next(session);
    session.startBattle();
    session.advance(200);
    session.advance(7);
    session.toggleAim('meteor');
    session.togglePause();
    session.retry();
    expect([session.phase, session.waveNumber, session.castleHp, session.mana]).toEqual(['build', 1, 20, 50]);
    expect([session.paused, session.aiming, session.state]).toEqual([false, null, sortie]);

    session.startBattle();
    session.advance(16);
    expect(session.battle).toEqual(fresh.battle);
    expect(session.fraction).toBe(fresh.fraction);
  });

  it('戦闘中は、停止してからでないと受け付けない', () => {
    const session = new GameSession(createGame());
    session.startBattle();
    session.advance(100);
    session.retry();
    expect(session.phase).toBe('battle');
    session.togglePause();
    session.retry();
    expect(session.phase).toBe('build');
  });

  it('敗北後にやり直せる。出撃前は何もしない', () => {
    const session = new GameSession(createGame());
    session.retry();
    session.tapCell(at(4, 7));
    session.startBattle();
    finish(session);
    session.retry();
    expect([session.phase, session.state.gold, session.state.history.length]).toEqual(['build', 195, 1]);
  });
});

describe('停止と倍速（M3）', () => {
  it('停止中は、どれだけ時間がたっても何も進まず、再開後も取り戻さない', () => {
    const session = new GameSession(createGame());
    session.startBattle();
    session.advance(105);
    session.togglePause();
    const { battle, fraction } = session;
    for (let n = 0; n < 100; n++) {
      expect(session.advance(1000)).toEqual({ shots: [], blasts: [], fallen: [], heals: [], elapsedMs: 0 });
      session.tickBattle();
    }
    expect(session.battle).toBe(battle);
    expect(session.fraction).toBe(fraction);
    session.togglePause();
    session.advance(100);
    expect(session.battle?.tick).toBe(battle!.tick + 6);
  });

  it('停止中に唱えたメテオは、再開した次の刻みで落ちる', () => {
    const session = new GameSession(createGame());
    session.startBattle();
    for (let n = 0; n < 120; n++) session.tickBattle();
    session.togglePause();
    session.toggleAim('meteor');
    session.tapCell(at(4, 1));
    session.advance(1000);
    expect(session.mana).toBe(4);
    expect(session.battle?.enemies.every(({ hp }) => hp === 50)).toBe(true);
    session.togglePause();
    expect(session.advance(17).blasts).toEqual([{ kind: 'meteor', cell: at(4, 1) }]);
    expect(session.battle?.enemies.some(({ hp }) => hp === 50 - 30 - 8)).toBe(true);
  });

  /** 決まった刻みでメテオを落とし、1Waveを最後まで進める。 */
  function play(frameMs: number, toggles: (frame: number) => boolean): GameSession {
    const session = new GameSession(createGame());
    draw(session, MAZES[0]!);
    session.startBattle();
    const casts = new Map([[400, at(4, 5)]]);
    for (let frame = 0; session.phase === 'battle'; frame++) {
      if (toggles(frame)) session.toggleSpeed();
      const target = casts.get(session.battle!.tick);
      if (target) {
        casts.delete(session.battle!.tick);
        session.toggleAim('meteor');
        session.tapCell(target);
      }
      session.advance(frameMs);
    }
    expect(casts.size).toBe(0);
    return session;
  }

  it('同じ刻みに同じ操作をすれば、等速・倍速・途中の切り替えで結果が一致する', () => {
    // 1回の描画で、等速は1刻み、倍速は2刻み進む。
    const normal = play(1000 / 60, () => false);
    const fast = play(1000 / 60, (frame) => frame === 0);
    const mixed = play(1000 / 60, (frame) => frame % 50 === 0);
    expect(fast.battle).toEqual(normal.battle);
    expect(mixed.battle).toEqual(normal.battle);
  });

  it('倍速は、同じ実時間で2倍進む', () => {
    const session = new GameSession(createGame());
    session.toggleSpeed();
    session.startBattle();
    for (let n = 0; n < 60; n++) session.advance(1000 / 60);
    expect(session.battle?.tick).toBe(120);
  });

  it('画面が隠れている間は進まない。プレイヤーの停止とは独立している', () => {
    const session = new GameSession(createGame());
    session.startBattle();
    session.suspend();
    session.advance(1000);
    expect([session.battle?.tick, session.paused]).toEqual([0, false]);
    session.togglePause();
    session.resume();
    session.advance(1000);
    expect([session.battle?.tick, session.paused]).toEqual([0, true]);
  });
});

describe('停止と画面の非表示が重なったとき（M3 P2-1）', () => {
  const FRAME = 1000 / 60;

  /** 端数を残して停止し、メテオを予約してから再開する。hide なら停止中に画面を隠して戻す。 */
  function resumeAfterPause(hide: boolean, fast: boolean) {
    const session = new GameSession(createGame());
    session.startBattle();
    for (let n = 0; n < 120; n++) session.advance(FRAME);
    session.advance(7);
    session.togglePause();
    session.toggleAim('meteor');
    if (hide) {
      session.suspend();
      session.advance(5000);
      session.resume();
    }
    if (fast) session.toggleSpeed();
    session.tapCell(at(4, 1));
    for (let n = 0; n < 10; n++) session.advance(n === 0 ? 5000 : FRAME);
    session.togglePause();
    const first = session.advance(FRAME);
    const afterFirst = session.battle;
    for (let n = 1; n < 60; n++) session.advance(FRAME);
    return { first, afterFirst, battle: session.battle, fraction: session.fraction };
  }

  it.each([false, true])('再開した最初の更新から進み、隠さなかった場合と一致する（2倍速: %s）', (fast) => {
    const hidden = resumeAfterPause(true, fast);
    expect(hidden.first.blasts).toEqual([{ kind: 'meteor', cell: at(4, 1) }]);
    expect(hidden).toEqual(resumeAfterPause(false, fast));
  });

  it('停止していなければ、復帰直後の長い時間は戦闘にも演出にも使わない', () => {
    const session = new GameSession(createGame());
    session.startBattle();
    session.advance(100);
    session.suspend();
    expect(session.advance(1000)).toMatchObject({ elapsedMs: 0 });
    session.resume();
    expect(session.advance(8000)).toEqual({ shots: [], blasts: [], fallen: [], heals: [], elapsedMs: 0 });
    expect(session.battle?.tick).toBe(6);
    session.toggleSpeed();
    expect(session.advance(FRAME).elapsedMs).toBeCloseTo(FRAME * 2, 6);
    expect(session.battle?.tick).toBe(8);
  });

  it('非表示中は、1刻みずつ直接進めようとしても動かない', () => {
    const session = new GameSession(createGame());
    session.startBattle();
    session.suspend();
    session.tickBattle();
    expect(session.battle?.tick).toBe(0);
  });
});

describe('メテオの操作（M3）', () => {
  it('もう一度選ぶとMPを使わずにやめ、盤外のタップでは選択を続ける', () => {
    const session = new GameSession(createGame());
    session.startBattle();
    session.toggleAim('meteor');
    session.toggleAim('meteor');
    expect([session.aiming, session.mana]).toEqual([null, 50]);
    session.toggleAim('meteor');
    session.tapCell(at(-1, 3));
    expect([session.aiming, session.mana]).toEqual(['meteor', 50]);
    session.tapCell(at(4, 3));
    expect([session.aiming, session.mana]).toEqual([null, 0]);
  });

  it('続けてタップしても1回しか落とさない', () => {
    const session = new GameSession(createGame());
    session.startBattle();
    session.toggleAim('meteor');
    session.tapCell(at(4, 3));
    session.tapCell(at(4, 3));
    expect(session.battle?.pendingSpells).toHaveLength(1);
  });

  it('MPが足りないと選べず、理由を伝える。戦闘中以外は何もしない', () => {
    const session = new GameSession(createGame());
    const messages: string[] = [];
    session.toggleAim('meteor');
    expect(session.aiming).toBeNull();
    session.startBattle();
    session.toggleAim('meteor');
    session.tapCell(at(4, 3));
    session.subscribe((event) => messages.push(describeEvent(session, event).text));
    session.toggleAim('meteor');
    expect(session.aiming).toBeNull();
    expect(messages).toEqual(['MPが足りません（スイカ落としは50MP）']);
  });

  it('決着すると、目標選びも終わる', () => {
    const session = new GameSession(createGame());
    session.startBattle();
    session.toggleAim('meteor');
    finish(session);
    expect(session.aiming).toBeNull();
  });
});

describe('ブリザードの操作（M4）', () => {
  const started = () => {
    const session = new GameSession(createGame());
    session.startBattle();
    return session;
  };

  it('選んでいる途中で別の魔法を押すと持ち替え、選んだ方だけを1回使う', () => {
    const session = started();
    session.toggleAim('meteor');
    session.toggleAim('blizzard');
    expect([session.aiming, session.mana]).toEqual(['blizzard', 50]);
    session.tapCell(at(4, 3));
    session.tapCell(at(4, 3));
    expect([session.aiming, session.mana]).toEqual([null, 20]);
    expect(session.battle?.pendingSpells).toEqual([{ kind: 'blizzard', cell: at(4, 3) }]);
  });

  it('MPが足りない魔法への持ち替えは拒否し、前の選択を残す', () => {
    // 1秒に2MPずつ回復するので、使った後の20MPから10秒で40MPになる。
    const session = started();
    session.toggleAim('blizzard');
    session.tapCell(at(4, 3));
    for (let n = 0; n < 600; n++) session.tickBattle();
    expect([session.mana, session.canCast('meteor'), session.canCast('blizzard')]).toEqual([40, false, true]);
    const messages: string[] = [];
    session.subscribe((event) => messages.push(describeEvent(session, event).text));
    session.toggleAim('blizzard');
    session.toggleAim('meteor');
    expect(session.aiming).toBe('blizzard');
    session.toggleAim('blizzard');
    expect(session.aiming).toBeNull();
    expect(messages).toEqual([
      '霜おろしで止めるマスをタップ（ボタンでやめる）', 'MPが足りません（スイカ落としは50MP）', '防衛中',
    ]);
  });

  it('停止中に唱えると、再開した次の刻みから敵が止まる', () => {
    const session = started();
    for (let n = 0; n < 120; n++) session.tickBattle();
    session.togglePause();
    session.toggleAim('blizzard');
    session.tapCell(at(4, 1));
    session.advance(1000);
    expect(session.battle?.enemies.every(({ frozenUntil }) => frozenUntil === undefined)).toBe(true);
    session.togglePause();
    expect(session.advance(17).blasts).toEqual([{ kind: 'blizzard', cell: at(4, 1) }]);
    expect(session.battle?.enemies.some(({ frozenUntil }) => frozenUntil === 121 + 180)).toBe(true);
  });
});

describe('トルネードの操作（M4）', () => {
  it('3つの魔法を順に持ち替え、最後に選んだものだけを使う', () => {
    const session = new GameSession(createGame());
    session.startBattle();
    const messages: string[] = [];
    session.subscribe((event) => messages.push(describeEvent(session, event).text));
    session.toggleAim('meteor');
    session.toggleAim('blizzard');
    session.toggleAim('tornado');
    session.tapCell(at(4, 3));
    expect([session.aiming, session.mana]).toEqual([null, 10]);
    session.toggleAim('tornado');
    expect(messages.slice(2)).toEqual([
      'つむじ風で押し戻すマスをタップ（ボタンでやめる）', 'つむじ風を使いました', 'MPが足りません（つむじ風は40MP）',
    ]);
  });

  it('同じ刻みに唱えれば、等速と2倍速で結果が一致する', () => {
    const play = (fast: boolean) => {
      const session = new GameSession(createGame());
      session.startBattle();
      if (fast) session.toggleSpeed();
      for (let n = 0; session.phase === 'battle'; n++) {
        if (session.battle!.tick === 600) {
          session.toggleAim('tornado');
          session.tapCell(at(4, 9));
        }
        session.advance(fast ? 50 / 6 : 50 / 3);
      }
      return session.battle;
    };
    expect(play(true)).toEqual(play(false));
  });
});

describe('ボスのWave（M4）', () => {
  /** Wave 4までを守り切り、ボスの前の建設まで進める。 */
  const reachBoss = () => {
    const session = new GameSession(createGame(), seedOffering('archer-range', 'archer-damage'));
    const messages: string[] = [];
    session.subscribe((event) => messages.push(describeEvent(session, event).text));
    for (const maze of MAZES.slice(0, 4)) {
      draw(session, maze);
      session.startBattle();
      finish(session, densest);
      next(session, sturdy(session));
    }
    expect([session.phase, session.waveNumber]).toEqual(['build', 5]);
    return { session, messages };
  };

  /** 突進が始まるまで進める。始まらなければ失敗にする。 */
  const tickUntilCharge = (session: GameSession) => {
    for (let n = 0; n < 10_000 && session.phase === 'battle' && !session.charging; n++) session.tickBattle();
    expect(session.charging).toBe(true);
  };
  const charging = () => {
    const { session, messages } = reachBoss();
    draw(session, MAZES[4]!);
    session.startBattle();
    return { session, messages };
  };

  it('P2: 目標を選んでいる間に突進が始まっても伝え、唱えた後の案内にも残す', () => {
    const { session, messages } = charging();
    // 前のWaveでの魔法の使い方によらず、唱えられるようにする。
    Object.assign(session.battle!, { mana: MAX_MANA });
    session.toggleAim('blizzard');
    tickUntilCharge(session);
    expect(messages.at(-1)).toBe('鍋イノシシが突進中！ 霜おろしのマスをタップ');
    session.tapCell(at(0, 0));
    expect(messages.at(-1)).toBe('霜おろしを使いました。鍋イノシシが突進中！');
    expect(currentMessage(session)).toBe('鍋イノシシが突進中！');
  });

  it('モグラが潜っている間は当たらないと伝え、出てくると元に戻す', () => {
    const stage = STAGES.find(({ id }) => id === 'center')!;
    const wave = { spawns: [{ kind: 'mole', hp: 5000, tick: 0 }] } as const;
    const session = new GameSession(createGame(stage.gold, stage.field), 0, { ...stage, waves: [wave] });
    const messages: string[] = [];
    session.subscribe((event) => { if (event.type !== 'mana') messages.push(describeEvent(session, event).text); });
    session.startBattle();
    expect(messages).toEqual(['Wave 1：ボス モグラ']);
    const tick = (count: number) => { for (let n = 0; n < count; n++) session.tickBattle(); };
    tick(180);
    expect([session.burrowed, messages.at(-1)]).toEqual([true, 'モグラが潜行中！ 攻撃は当たりません']);
    session.toggleAim('blizzard');
    expect(messages.at(-1)).toBe('モグラが潜行中！ 霜おろしのマスをタップ');
    session.tapCell(at(4, 3));
    expect(messages.at(-1)).toBe('霜おろしを使いました。モグラが潜行中！');
    tick(120);
    expect([session.burrowed, messages.at(-1)]).toEqual([false, '防衛中']);
  });

  it('ハクチョウが子を呼ぶと伝え、少したつと元に戻す', () => {
    const stage = STAGES.find(({ id }) => id === 'pond')!;
    const wave = { spawns: [{ kind: 'swan', hp: 5000, tick: 0 }] } as const;
    const session = new GameSession(createGame(stage.gold, stage.field), 0, { ...stage, waves: [wave] });
    const messages: string[] = [];
    session.subscribe((event) => { if (event.type !== 'mana') messages.push(describeEvent(session, event).text); });
    session.startBattle();
    session.tickBattle();
    Object.assign(session.battle!.enemies[0]!, { hp: 3750 });
    session.tickBattle();
    expect([session.calling, session.battle!.enemies.length, messages.at(-1)]).toEqual([true, 4, 'ハクチョウが子ハクチョウを呼びました！']);
    for (let n = 0; n < 90; n++) session.tickBattle();
    expect([session.calling, messages.at(-1)]).toEqual([false, '防衛中']);
  });

  it('P2: 魔法の結果と拒否の理由は、少したつと今の状況に戻す。停止中の予告は残す', () => {
    const { session } = charging();
    tickUntilCharge(session);
    const passing: boolean[] = [];
    session.subscribe((event) => { if (event.type !== 'mana') passing.push(isPassing(session, event)); });
    session.toggleAim('blizzard');
    session.tapCell(at(-1, 0));
    session.tapCell(at(0, 0));
    session.tapCell(at(0, 0));
    session.togglePause();
    session.toggleAim('blizzard');
    session.tapCell(at(0, 0));
    // 選択、盤外の拒否、詠唱、配置の拒否、停止、選択、停止中の詠唱。
    expect(passing).toEqual([false, true, true, true, false, false, false]);
  });

  it('報酬の後の案内は、どの組み合わせでも狭い画面の1行に収まる（紙の絵 P2-2）', () => {
    // 半角は、全角の約0.6文字分の幅がある。
    const width = (text: string) => [...text].reduce((sum, char) => sum + (char.charCodeAt(0) < 256 ? 0.6 : 1), 0);
    for (const stage of STAGES) {
      for (let waveNumber = 2; waveNumber <= stage.waves.length; waveNumber++) {
        for (const reward of Object.keys(REWARDS) as RewardId[]) {
          const event = { type: 'scene', change: 'next', reward } as const;
          const view = { stage, waveNumber, wave: stage.waves[waveNumber - 1] } as unknown as GameSession;
          const { text } = describeEvent(view, event);
          expect(text).toMatch(/次は\d+体/);
          expect(width(text), text).toBeLessThanOrEqual(27);
        }
      }
    }
  });

  it('ボスが来ることを、報酬の後と出撃時に伝える', () => {
    const { session, messages } = reachBoss();
    expect(messages.at(-1)).toMatch(/！ 次は19体（ボス 鍋イノシシ）$/);
    session.startBattle();
    expect(messages.at(-1)).toBe('Wave 5：ボス 鍋イノシシ・ウサギ8・ハリネズミ10');
  });

  it('突進が始まった刻みに知らせ、突進中は案内に出し続ける', () => {
    const { session, messages } = reachBoss();
    draw(session, MAZES[4]!);
    session.startBattle();
    tickUntilCharge(session);
    const text = '鍋イノシシが突進中！';
    expect(messages.at(-1)).toBe(text);
    session.togglePause();
    expect(messages.at(-1)).toBe('停止中（配置は変えられません）');
    session.togglePause();
    expect(messages.at(-1)).toBe(text);
  });

  it('魔力の壁を、手持ちと盤面を合わせて4個持つと、報酬の候補に出なくなる', () => {
    const seed = seedOffering('magic', 'magic');
    const offers = (magic: number) => {
      const session = new GameSession(startBuilding({ ...createGame(), stock: { ...NO_FACILITIES, magic } }), seed);
      session.dispatch({ type: 'build', facility: 'magic', cell: at(0, 0) });
      draw(session, MAZES[0]!);
      session.startBattle();
      finish(session);
      expect(session.phase).toBe('reward');
      return session.offers;
    };
    expect(offers(3)).toEqual(rewardOffers(seed, 0, ARCHER_ONLY));
    expect(offers(3)).toContain('magic');
    expect(offers(4)).not.toContain('magic');
    expect(new Set(offers(4)).size).toBe(3);
  });
});

describe('なぞって建設（M4）', () => {
  const start = (tool: Tool, state = createGame()) => {
    const session = new GameSession(state);
    session.setTool(tool);
    const messages: string[] = [];
    session.subscribe((event) => messages.push(describeEvent(session, event).text));
    return { session, messages };
  };

  it('予告と同じ結果を1回で確定し、数と歩数を伝える', () => {
    const { session, messages } = start('wall');
    const cells = row(7, 0, 8);
    const preview = session.preview(...cells);
    session.traceCells(cells);
    expect(preview).toMatchObject({ ok: true, state: session.state });
    expect(messages).toEqual(['生け垣を9個建設（+10歩）']);
  });

  it('飛ばしたマスは、直せる理由があるときだけ伝える', () => {
    const wall = start('wall');
    wall.session.traceCells(row(7, 0, 9));
    wall.session.traceCells(row(0, 2, 5));
    expect(wall.messages).toEqual(['生け垣を9個建設（+10歩）。1マスは封鎖になる', '生け垣を3個建設（±0歩）']);
    const archer = start('archer', createGame(70));
    archer.session.traceCells(row(3, 5, 9));
    expect(archer.messages).toEqual(['どんぐり小屋を2基建設（±0歩）。3マスは資金不足']);
    archer.session.traceCells(row(4, 5, 9));
    expect(archer.messages.at(-1)).toBe('資金が足りません（どんぐり小屋は30G）');
  });

  it('建て替えと、まとめて撤去を伝える', () => {
    const { session, messages } = start('wall');
    session.traceCells(row(7, 2, 5));
    session.setTool('archer');
    session.tapCell(at(3, 7));
    session.setTool('remove');
    session.traceCells(row(7, 0, 9));
    expect(messages.filter((_, i) => i % 2 === 0)).toEqual([
      '生け垣を4個建設（+4歩）', expect.stringMatching(/^生け垣をどんぐり小屋に建て替え：19歩のまま（±0）$/), '4マスを撤去（−4歩）',
    ]);
  });

  it('戦闘中は、なぞっても配置を変えない', () => {
    const { session } = start('wall');
    session.startBattle();
    const { state } = session;
    session.traceCells(row(7, 0, 5));
    expect(session.state).toBe(state);
  });
});
