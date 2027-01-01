import { describe, expect, it } from 'vitest';
import { ENEMIES, createBattle, type BattleState, type Enemy, type EnemyKind } from '../src/core/battle';
import { createGame } from '../src/core/game';
import { OPEN_FIELD } from '../src/core/grid';
import { BASE_STATS } from '../src/core/rewards';
import { GameSession, type SessionEvent } from '../src/core/session';
import { DEFAULT_STAGE } from '../src/core/stages';
import { createWave } from '../src/core/waves';
import { nearestEnemy } from '../src/game/enemyView';
import { TapGesture, type PointerInput } from '../src/game/tapGesture';
import { describeEnemies, describeWatched } from '../src/ui/enemyGuide';
import { currentMessage, describeEvent, watchedMessage } from '../src/ui/messages';
import { at, mustApply } from './helpers';

const KINDS = Object.keys(ENEMIES) as EnemyKind[];
const TOWER = at(3, 3);

function fighting() {
  const state = mustApply(createGame(1000), { type: 'build', facility: 'archer', cell: TOWER });
  const session = new GameSession(state, 0, DEFAULT_STAGE);
  session.startBattle();
  const events: SessionEvent[] = [];
  session.subscribe((event) => events.push(event));
  return { session, events };
}

function run(session: GameSession, ticks: number): void {
  for (let i = 0; i < ticks; i++) session.tickBattle();
}

/** 1種類の敵が1体だけいる戦闘。 */
function alone(kind: EnemyKind, enemy: Partial<Enemy> = {}, state: Partial<BattleState> = {}) {
  const { facilities, path } = createGame();
  const wave = createWave({ kind, count: 1, hp: 400, interval: 10 });
  const battle = { ...createBattle(facilities, path, { field: OPEN_FIELD, stats: BASE_STATS, wave, castleHp: 20, mana: 0 }), ...state };
  return { wave, info: describeWatched(battle, { id: 0, hp: 400, progress: 2400, ...enemy }) };
}

describe('防衛中に敵の様子を見る', () => {
  it('15種類すべてで、残りHPと能力が出て、特徴は「次の敵」と同じ文になる', () => {
    const rows = KINDS.map((kind) => {
      const { info, wave } = alone(kind, { hp: 250 });
      expect(info.feature).toBe(describeEnemies(wave)[0]!.feature);
      return [info.name, info.hp, info.maxHp, info.speed, info.damage, info.statuses];
    });
    expect(rows).toEqual([
      ['ウサギ', 250, 400, 1, 2, []], ['キツネ', 250, 400, 1.6, 2, []], ['ハリネズミ', 250, 400, 0.8, 1, []],
      ['クマ', 250, 400, 0.7, 4, []], ['カエル', 250, 400, 1, 2, []],
      ['カモ', 250, 400, 0.8, 3, []], ['子ガモ', 250, 400, 1.4, 1, []],
      ['カタツムリ', 250, 400, 0.6, 3, []], ['ペンギン', 250, 400, 0.9, 2, []], ['ミツバチ', 250, 400, 1.2, 2, []], ['イタチ', 250, 400, 1.4, 2, ['身構え中']], ['子ハクチョウ', 250, 400, 1.2, 1, []],
      ['鍋イノシシ', 250, 400, 0.5, 10, []], ['モグラ', 250, 400, 0.6, 10, []], ['ハクチョウ', 250, 400, 0.5, 10, []],
    ]);
  });

  it('凍結、減速、突進、潜行を、重なっていても出し、今の速さに反映する', () => {
    const of = (...args: Parameters<typeof alone>) => {
      const { statuses, speed } = alone(...args).info;
      return [statuses, speed];
    };
    expect(of('goblin', { frozenUntil: 5 })).toEqual([['凍結中'], 0]);
    expect(of('goblin', { chilledUntil: 5 })).toEqual([['減速中'], 0.5]);
    expect(of('boar', { hp: 200 })).toEqual([['突進中'], 1]);
    expect(of('boar', { hp: 200, chilledUntil: 5 })).toEqual([['減速中', '突進中'], 0.5]);
    expect(of('boar', { hp: 200, chilledUntil: 5, frozenUntil: 5 })).toEqual([['凍結中', '減速中', '突進中'], 0]);
    expect(of('penguin', { progress: 6000 })).toEqual([['滑走中'], 2.2]);
    expect(of('weasel', { dodged: true, chilledUntil: 5 })).toEqual([['減速中'], 0.7]);
    expect(of('bee', { progress: 0 }, { field: { ...OPEN_FIELD, beds: new Set([4]) } })).toEqual([['花で加速中'], 2.4]);
    expect(of('mole', {}, { tick: 200 })).toEqual([['潜行中'], 0.6]);
    expect(of('mole', { frozenUntil: 210 }, { tick: 200 })).toEqual([['凍結中'], 0]);
  });

  it('HPが減ると知らせ、倒れると表示が消える', () => {
    const { session, events } = fighting();
    run(session, 1);
    session.tapEnemy(0);
    const seen: number[] = [];
    session.subscribe(({ type }) => { if (type === 'watch') seen.push(session.watched!.hp); });
    for (let i = 0; i < 3000 && session.watched; i++) run(session, 1);
    expect(seen).toEqual([40, 30, 20, 10]);
    expect(session.battle!.kills).toBe(1);
    expect(events.at(-1)!.type).toBe('battle');
    expect([session.watched, watchedMessage(session), currentMessage(session)]).toEqual([null, null, '防衛中']);
  });

  it('温室に着くと表示が消え、後から同じ番号を押しても何も起きない', () => {
    const session = new GameSession(createGame());
    session.startBattle();
    run(session, 30);
    session.tapEnemy(0);
    for (let i = 0; i < 3000 && session.watched; i++) run(session, 1);
    expect([session.battle!.leaks, session.watched]).toEqual([1, null]);
    const events: SessionEvent[] = [];
    session.subscribe((event) => events.push(event));
    session.tapEnemy(0);
    expect(events).toEqual([]);
  });

  it('停止中も選べる。同じ敵か空き地で消え、施設とは入れ替わる', () => {
    const { session, events } = fighting();
    run(session, 60);
    session.togglePause();
    session.tapEnemy(0);
    expect(describeEvent(session, events.at(-1)!)).toEqual({ text: '基準になる、ふつうの敵', rejected: false });
    session.tapEnemy(1);
    expect(session.watched!.id).toBe(1);
    session.tapEnemy(1);
    expect(session.watched).toBeNull();
    session.tapEnemy(0);
    session.tapCell(TOWER);
    expect([session.watched, session.inspected]).toEqual([null, TOWER]);
    session.tapEnemy(0);
    expect([session.watched!.id, session.inspected]).toEqual([0, null]);
    session.tapCell(at(8, 8));
    expect([session.watched, events.at(-1)!.type]).toEqual([null, 'inspect']);
  });

  it('魔法を選ぶと消え、狙っている間は敵を選ばない。場面が変わっても残らない', () => {
    const { session } = fighting();
    run(session, 60);
    session.tapEnemy(0);
    session.toggleAim('meteor');
    session.tapEnemy(0);
    expect([session.watched, session.aiming]).toEqual([null, 'meteor']);
    session.toggleAim('meteor');
    session.tapEnemy(0);
    session.togglePause();
    session.retry();
    session.startBattle();
    run(session, 60);
    expect(session.watched).toBeNull();
  });

  it('敵を選び続けても、戦闘の結果と、MPの通知が変わらない', () => {
    const plain = fighting();
    const watched = fighting();
    for (let i = 0; i < 5000 && plain.session.phase === 'battle'; i++) {
      const { enemies } = watched.session.battle!;
      if (i % 7 === 0 && enemies.length) watched.session.tapEnemy(enemies[i % enemies.length]!.id);
      run(plain.session, 1);
      run(watched.session, 1);
    }
    expect(plain.session.phase).not.toBe('battle');
    expect(watched.session.battle).toEqual(plain.session.battle);
    const others = ({ events }: typeof plain) => events.map(({ type }) => type).filter((type) => type !== 'inspect' && type !== 'watch');
    expect(others(watched)).toEqual(others(plain));
  });
});

describe('押した敵を決める', () => {
  it('最も近い敵を選び、同じ位置なら手前の敵、遠ければ選ばない', () => {
    const enemies = [{ id: 0, x: 2, y: 2 }, { id: 1, x: 2, y: 2 }, { id: 2, x: 2, y: 2.5 }];
    expect(nearestEnemy(enemies, { x: 2, y: 2.1 }, 1)?.id).toBe(0);
    expect(nearestEnemy(enemies, { x: 2, y: 3 }, 1)?.id).toBe(2);
    expect(nearestEnemy(enemies, { x: 2, y: 3.5 }, 1)?.id).toBe(2);
    expect(nearestEnemy(enemies, { x: 2, y: 3.6 }, 1)).toBeNull();
  });

  it('敵を押した指は、隣のマスへ少しずれても通し、大きく動かすと取り消す。敵がいなければ今までどおり', () => {
    const tap = (enemy: number | null, toY: number) => {
      const input = (y: number): PointerInput => ({
        field: OPEN_FIELD, id: 1, button: 0, wasTouch: true, wasCanceled: false, cell: at(4, Math.floor(y)), position: { x: 4.5, y },
        frame: '', inView: true, tracing: false, time: 0, enemy,
      });
      const gesture = new TapGesture();
      gesture.down(input(3.9));
      const pressed = gesture.pressedEnemy;
      return [pressed, gesture.up(input(toY))];
    };
    expect(tap(7, 4.2)).toEqual([7, [at(4, 3)]]);
    expect(tap(7, 4.5)).toEqual([7, null]);
    expect(tap(null, 4.2)).toEqual([null, null]);
  });
});
