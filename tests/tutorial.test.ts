import { describe, expect, it } from 'vitest';
import { createGame } from '../src/core/game';
import type { Cell } from '../src/core/grid';
import { restoreRun } from '../src/core/savedRun';
import { GameSession } from '../src/core/session';
import { STAGES } from '../src/core/stages';
import { canGuide, nextGuide, type GuideButton } from '../src/core/tutorial';
import { SavedRuns } from '../src/ui/savedRuns';
import { createQueue } from '../src/ui/saveTurn';
import { SavedTutorial } from '../src/ui/savedTutorial';
import { leaveMessage } from '../src/ui/stageMap';
import { Tutorial, guideMessage, startsTutorial } from '../src/ui/tutorial';
import { at, row } from './helpers';

const begin = (index = 0) => {
  const stage = STAGES[index]!;
  return new GameSession(createGame(stage.gold, stage.field), 1, stage);
};
const reopen = (session: GameSession) => GameSession.resume(restoreRun(structuredClone(session.savedRun))!);
const step = (session: GameSession) => nextGuide(session).step;

function press(session: GameSession, button: GuideButton): void {
  if (button === 'wall' || button === 'archer') session.setTool(button);
  if (button === 'start') session.startBattle();
  if (button === 'meteor') session.toggleAim('meteor');
  if (button === 'pause') session.togglePause();
}
/** 案内で示されたとおりに1つ操作する。待つ場面では、戦闘を1刻み進める。 */
function follow(session: GameSession): void {
  const { step: now, button, cells } = nextGuide(session);
  if (button) press(session, button);
  else if (now === 'line' || now === 'back') session.traceCells(cells);
  else if (cells.length) session.tapCell(cells[0]!);
  else if (now === 'reward') session.chooseReward(session.offers[0]!);
  else session.tickBattle();
}
function followUntil(session: GameSession, target: string): void {
  for (let i = 0; step(session) !== target; i++) {
    if (i > 5000) throw new Error(`${target} に進まない。今は ${step(session)}`);
    follow(session);
  }
}
function memory(initial: string | null = null) {
  const local = { value: initial };
  const saved = new SavedTutorial(() => ({ getItem: () => local.value, setItem: (_: string, next: string) => { local.value = next; } }));
  return { local, saved };
}

describe('案内の順番', () => {
  it('示されたとおりに進めると、生け垣、道、塔、出撃、魔法、報酬の順に進み、温室を無傷で守り切る', () => {
    const session = begin();
    session.setTool('remove');
    const steps: string[] = [];
    for (let i = 0; session.waveNumber === 1 && i < 5000; i++) {
      const { step: now, button } = nextGuide(session);
      const name = button ? `${now}:${button}` : now;
      if (steps.at(-1) !== name) steps.push(name);
      follow(session);
    }
    expect(steps).toEqual([
      'wall:wall', 'wall', 'line', 'back', 'tower:archer', 'tower', 'start:start', 'spell:meteor', 'aim', 'watch', 'reward',
    ]);
    expect([session.waveNumber, session.castleHp]).toEqual([2, 20]);
  });

  it('生け垣を置くたびに道が延びる', () => {
    const session = begin();
    const steps = [session.state.path.length - 1];
    for (let i = 0; i < 3; i++) {
      follow(session);
      steps.push(session.state.path.length - 1);
    }
    expect(steps).toEqual([11, 13, 19, 25]);
  });

  it('魔法を狙う間は、敵のいるマスを示す', () => {
    const session = begin();
    followUntil(session, 'aim');
    expect(nextGuide(session).cells).toEqual([]);
    for (let i = 0; i < 90; i++) session.tickBattle();
    const [cell] = nextGuide(session).cells as [Cell];
    expect(session.state.path).toContainEqual(cell);
    session.tapCell(cell);
    expect(step(session)).toBe('watch');
    session.togglePause();
    expect(nextGuide(session)).toMatchObject({ step: 'paused', button: 'pause' });
  });

  it('魔法を使わないままでも、守り切れば報酬へ進む', () => {
    const session = begin();
    followUntil(session, 'spell');
    while (session.phase === 'battle') session.tickBattle();
    expect(step(session)).toBe('reward');
  });
});

describe('案内と違う操作をしたとき', () => {
  it('戻すと、案内も戻る', () => {
    const session = begin();
    followUntil(session, 'line');
    session.dispatch({ type: 'undo' });
    expect(step(session)).toBe('wall');
  });

  it('1マスずつ置いても、先に別の迷路を作っても、次へ進む', () => {
    const tapped = begin();
    for (const cell of row(4, 0, 6)) tapped.tapCell(cell);
    expect(step(tapped)).toBe('back');

    const own = begin();
    own.traceCells(row(2, 0, 6));
    own.traceCells([...row(9, 1, 7)].reverse());
    expect(own.state.path.length - 1).toBeGreaterThanOrEqual(23);
    expect(step(own)).toBe('tower');
  });

  it('資金を使い切っても、塔を置く場所が埋まっていても、できない操作を求めない', () => {
    const broke = begin();
    broke.setTool('cannon');
    for (const x of [0, 1, 2]) broke.tapCell(at(x, 1));
    broke.setTool('wall');
    for (const x of [5, 6, 7, 5]) broke.tapCell(at(x, 1));
    broke.tapCell(at(0, 10));
    expect(broke.state.gold).toBe(0);
    expect(nextGuide(broke)).toMatchObject({ step: 'start', button: 'start' });

    const filled = begin();
    followUntil(filled, 'tower');
    filled.setTool('frost');
    filled.tapCell(at(2, 5));
    filled.setTool('archer');
    expect(nextGuide(filled)).toEqual({ step: 'tower', button: null, cells: [at(5, 5)] });
  });

  it('レビューP2-1: 示すマスに塔を建てられなければ、出撃へ進む。建て替えで足りるなら、そのマスを示す', () => {
    const fill = (session: GameSession) => {
      for (const y of [1, 2, 3, 4]) session.traceCells(row(y, 0, 6));
      session.traceCells(row(7, 1, 7));
    };
    const session = begin();
    fill(session);
    expect([session.state.gold, session.state.path.length - 1]).toEqual([25, 25]);
    for (const tool of ['wall', 'archer'] as const) {
      session.setTool(tool);
      expect(nextGuide(session), tool).toEqual({ step: 'start', button: 'start', cells: [] });
    }
    const rebuild = begin();
    for (const y of [1, 2, 4]) rebuild.traceCells(row(y, 0, 6));
    rebuild.traceCells(row(7, 1, 7));
    rebuild.traceCells(row(5, 0, 6));
    expect(rebuild.state.gold).toBe(25);
    rebuild.setTool('archer');
    expect(nextGuide(rebuild)).toEqual({ step: 'tower', button: null, cells: [at(2, 5), at(5, 5)] });
  });

  it('レビューP2-2: 敵がいない間に停止したら、狙う前でも狙っている間でも再開を示す', () => {
    const session = begin();
    session.setTool('archer');
    for (const x of [2, 4, 1, 5, 0, 6]) session.tapCell(at(x, 0));
    session.startBattle();
    for (let i = 0; i < 49; i++) session.tickBattle();
    expect([session.battle!.kills, session.battle!.enemies.length]).toEqual([2, 0]);
    session.togglePause();
    expect(nextGuide(session)).toMatchObject({ step: 'paused', button: 'pause' });
    session.toggleAim('meteor');
    expect(nextGuide(session)).toMatchObject({ step: 'paused', button: 'pause' });
    session.togglePause();
    while (session.battle!.enemies.length === 0) session.tickBattle();
    expect(nextGuide(session)).toMatchObject({ step: 'aim', button: null });
    expect(nextGuide(session).cells).toHaveLength(1);
    // 敵がいれば、停止中も狙える。
    session.togglePause();
    expect(nextGuide(session)).toMatchObject({ step: 'aim', button: null });
  });

  it('でたらめに操作しても、示したボタンとマスは必ず操作できる', () => {
    let seed = 7;
    const random = (limit: number) => (seed = (seed * 16807) % 2147483647) % limit;
    for (let game = 0; game < 30; game++) {
      const session = begin();
      for (let i = 0; i < 25; i++) {
        session.setTool((['wall', 'wall', 'archer', 'cannon', 'remove'] as const)[random(5)]!);
        session.tapCell(at(random(8), random(12)));
        const guide = nextGuide(session);
        if (guide.button === 'wall' || guide.button === 'archer') session.setTool(guide.button);
        const { step: now, cells } = nextGuide(session);
        if (now === 'line' || now === 'back') expect(session.preview(...cells).ok).toBe(true);
        else for (const cell of cells) expect(session.preview(cell).ok).toBe(true);
      }
      // 示されたとおりに続ければ、必ず出撃までたどり着く。
      for (let i = 0; i < 20 && step(session) !== 'start'; i++) follow(session);
      expect(step(session)).toBe('start');
      session.startBattle();
      expect(session.phase).toBe('battle');
    }
  });
});

describe('閉じて開き直したとき', () => {
  it('建設中と報酬選びでは同じ案内から、防衛中なら出撃の前から続く', () => {
    for (const target of ['wall', 'line', 'back', 'tower', 'start', 'reward']) {
      const session = begin();
      followUntil(session, target);
      const resumed = reopen(session);
      expect(canGuide(resumed), target).toBe(true);
      expect(step(resumed), target).toBe(target);
      while (resumed.waveNumber === 1) follow(resumed);
      expect(resumed.phase).toBe('build');
    }
    const fighting = begin();
    followUntil(fighting, 'spell');
    expect(step(reopen(fighting))).toBe('start');
  });
});

describe('案内を始めるか', () => {
  it('初めてのときと、途中だったときだけ始める', () => {
    const session = begin();
    expect(startsTutorial('new', false, session)).toBe(true);
    expect(startsTutorial('new', true, session)).toBe(false);
    expect(startsTutorial('active', true, session)).toBe(true);
    for (const record of ['done', 'unknown'] as const) expect(startsTutorial(record, false, session), record).toBe(false);
    expect(startsTutorial('active', true, begin(1))).toBe(false);
  });

  it('敗北して続きがない人も、遊んだことがあると分かる', async () => {
    const runs = (value: unknown) => new SavedRuns({ read: () => Promise.resolve(value), write: () => Promise.resolve(), clear: () => Promise.resolve() }, createQueue());
    for (const [value, found] of [[undefined, false], [{ lap: 1, run: null }, true], [{ lap: 1, run: { version: 99 } }, true]] as const) {
      const target = runs(value);
      expect(await target.load()).toEqual({ ok: true, saved: null });
      expect(target.found).toBe(found);
    }
  });

  it('端末の記録を読み書きし、知らない値は終えたものとみなす', () => {
    const { local, saved } = memory();
    expect(saved.load()).toBe('new');
    saved.save('active');
    expect([local.value, saved.load()]).toEqual(['active', 'active']);
    expect(memory('?').saved.load()).toBe('done');
    const broken = new SavedTutorial(() => { throw new Error('使えない'); });
    expect(broken.load()).toBe('unknown');
    expect(() => broken.save('done')).not.toThrow();
  });
});

describe('案内の始まりと終わり', () => {
  it('報酬を受け取ると終わったと残し、最後の一言は次の出撃で消える', () => {
    const { local, saved } = memory();
    const session = begin();
    const tutorial = new Tutorial(session, saved);
    follow(session);
    expect([tutorial.state, tutorial.guide, local.value]).toEqual(['off', null, null]);
    tutorial.start();
    expect(local.value).toBe('active');
    while (session.waveNumber === 1) follow(session);
    expect([tutorial.state, tutorial.guide, local.value]).toEqual(['end', null, 'done']);
    session.tapCell(at(0, 10));
    expect(tutorial.state).toBe('end');
    session.startBattle();
    expect(tutorial.state).toBe('off');
  });

  it('いつでも飛ばせて、その後は出ない', () => {
    for (const target of ['wall', 'tower', 'aim', 'reward']) {
      const { local, saved } = memory();
      const session = begin();
      const tutorial = new Tutorial(session, saved);
      tutorial.start();
      followUntil(session, target);
      tutorial.close();
      session.setTool('wall');
      expect([tutorial.state, tutorial.mark.cells, local.value], target).toEqual(['off', [], 'done']);
    }
  });

  it('別の庭を選ぶと終わる。最初からやり直しても続く', () => {
    const { local, saved } = memory();
    const session = begin();
    const tutorial = new Tutorial(session, saved);
    tutorial.start();
    followUntil(session, 'spell');
    session.togglePause();
    session.retry();
    expect([tutorial.state, tutorial.guide?.step]).toEqual(['on', 'start']);
    session.selectStage(STAGES[1]!);
    expect([tutorial.state, local.value]).toEqual(['off', 'done']);
    tutorial.start();
    expect(tutorial.state).toBe('off');
  });

  it('終えた後も見直せる。途中の状態が消えるときは、案内を始めると分かる文で確かめる', () => {
    const { local, saved } = memory('done');
    const session = begin(2);
    session.tapCell(at(0, 1));
    expect(leaveMessage(session, STAGES[0]!, true)).toBe('「岩の庭」の途中の状態（Wave 1）は消えます。遊び方の案内を始めますか？');
    const tutorial = new Tutorial(session, saved);
    session.selectStage(STAGES[0]!);
    tutorial.start();
    expect([tutorial.state, tutorial.guide?.step, local.value]).toEqual(['on', 'wall', 'active']);
  });

  it('魔法を狙う間、示すマスは操作がなくても敵を追う', () => {
    const session = begin();
    const tutorial = new Tutorial(session, null);
    tutorial.start();
    followUntil(session, 'aim');
    const seen = new Set<string>();
    for (let i = 0; i < 180; i++) {
      session.tickBattle();
      seen.add(JSON.stringify(tutorial.mark.cells));
    }
    expect(seen.size).toBeGreaterThan(2);
  });
});

it('案内の文は、幅320pxの2行（36文字）に収まる', () => {
  const session = begin();
  session.setTool('remove');
  for (let i = 0; session.waveNumber === 1 && i < 5000; i++) {
    const message = guideMessage(nextGuide(session));
    expect(message.length, message).toBeLessThanOrEqual(36);
    follow(session);
  }
});
