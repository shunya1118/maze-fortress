import type * as Phaser from 'phaser';
import { describe, expect, it } from 'vitest';
import { OPEN_FIELD } from '../src/core/grid';
import { CASTLE_MAX_HP, UNITS_PER_CELL, createBattle, type Enemy } from '../src/core/battle';
import { createGame } from '../src/core/game';
import { BASE_STATS } from '../src/core/rewards';
import { createWave } from '../src/core/waves';
import { BOSS_MARK_COLOR, BattleView } from '../src/game/BattleView';
import { cellCenter, computeBoardLayout } from '../src/game/boardLayout';

/** 描画の命令だけを記録する、画面の代わり。 */
function fakeScene() {
  const bars: number[] = [];
  const depths = new Map<string, number>();
  /** 最後に描いた敵の絵の、縦の位置。 */
  const shown = { y: 0 };
  /** 魔法が当たるかを決める、ボスの中心の印。 */
  const marks: number[] = [];
  let color = 0;
  const graphics = {
    setDepth: () => graphics,
    clear: () => graphics,
    fillStyle: (value: number) => { color = value; return graphics; },
    lineStyle: () => graphics,
    strokeCircle: () => graphics,
    fillCircle: (_x: number, y: number) => { if (color === BOSS_MARK_COLOR) marks.push(y); return graphics; },
    // 赤い部分の幅だけを、描いた順に残す。
    fillRect: (_x: number, _y: number, width: number) => { if (color === 0xe25b45) bars.push(width); return graphics; },
  };
  const image = (_x: number, _y: number, key: string) => {
    const sprite = {
      texture: { key },
      setPosition: (_: number, y: number) => { shown.y = y; return sprite; },
      setFlipX: () => sprite,
      setTexture: () => sprite,
      setDepth: (depth: number) => { depths.set(key, depth); return sprite; },
      destroy: () => {},
    };
    return sprite;
  };
  const scene = { textures: { createCanvas: () => {} }, add: { graphics: () => graphics, image } };
  return { scene: scene as unknown as Phaser.Scene, bars, depths, shown, marks };
}

describe('重なった敵のHPバー（P2）', () => {
  const layout = computeBoardLayout(OPEN_FIELD, 390, 697);
  const { facilities, path } = createGame();
  const wave = createWave({ kind: 'slime', count: 1, hp: 60, interval: 14 }, { kind: 'wolf', count: 1, hp: 140, interval: 18 });
  const battle = createBattle(facilities, path, { stats: BASE_STATS, field: OPEN_FIELD, wave, castleHp: CASTLE_MAX_HP, mana: 0 });
  /** レビューの場面。先に出たHP 1/60のスライムと、後から出たHP 137/140のウルフ。 */
  const render = (wolfProgress: number) => {
    const { scene, bars, depths } = fakeScene();
    const enemies: Enemy[] = [{ id: 0, hp: 1, progress: 4608 }, { id: 1, hp: 137, progress: wolfProgress }];
    new BattleView(scene).draw(layout, { ...battle, enemies }, 0, 0, false, { slide: false, aiming: false });
    const full = layout.cellSize * 0.6;
    return {
      frontSprite: depths.get('slime-normal')! > depths.get('wolf-normal')! ? 'slime' : 'wolf',
      // 最後に描いたバーが手前に見える。
      bars: bars.map((width) => (width / full < 0.5 ? 'slime' : 'wolf')),
    };
  };

  it('同じ位置では先に出たスライムの絵とバーが手前になる', () => {
    expect(render(4608)).toEqual({ frontSprite: 'slime', bars: ['wolf', 'slime'] });
  });

  it('ウルフが追い抜くと、絵とバーの前後が一緒に入れ替わる', () => {
    expect(render(4609)).toEqual({ frontSprite: 'wolf', bars: ['slime', 'wolf'] });
  });
});

describe('停止中に魔法を狙うときの敵の位置（M4 トルネード P2）', () => {
  const layout = computeBoardLayout(OPEN_FIELD, 390, 697);
  const { facilities, path } = createGame();
  const wave = createWave({ kind: 'goblin', count: 1, hp: 50, interval: 24 });
  const battle = createBattle(facilities, path, { stats: BASE_STATS, field: OPEN_FIELD, wave, castleHp: CASTLE_MAX_HP, mana: 0 });
  const at = (cells: number) => ({ ...battle, enemies: [{ id: 0, hp: 50, progress: cells * UNITS_PER_CELL }] });

  /** 11マス目から6マス目へ押し戻され、滑り始めたところで止まった画面。 */
  const stopped = () => {
    const { scene, shown } = fakeScene();
    const view = new BattleView(scene);
    const draw = (cells: number, elapsedMs: number, aimingWhilePaused: boolean) => {
      view.draw(layout, at(cells), 0, elapsedMs, false, { slide: !aimingWhilePaused, aiming: aimingWhilePaused });
      return (shown.y - cellCenter(layout, { x: 4, y: 0 }).y) / layout.cellSize;
    };
    draw(11, 0, false);
    draw(6, 0, false);
    return draw;
  };

  it('狙っていなければ滑りの途中で止まり、狙うと計算と同じ位置に出す', () => {
    const draw = stopped();
    expect(draw(6, 0, false)).toBeCloseTo(11);
    expect(draw(6, 0, true)).toBeCloseTo(6);
  });

  it('狙うのをやめても、再開しても、途中の位置へ戻らない', () => {
    const draw = stopped();
    draw(6, 0, true);
    expect(draw(6, 0, false)).toBeCloseTo(6);
    expect(draw(6, 16, false)).toBeCloseTo(6);
  });
});

describe('魔法を狙うときのボスの中心（M4 ボス P2）', () => {
  const layout = computeBoardLayout(OPEN_FIELD, 390, 697);
  const { facilities, path } = createGame();
  const wave = createWave({ kind: 'boar', count: 1, hp: 1000, interval: 30 }, { kind: 'goblin', count: 1, hp: 50, interval: 30 });
  const battle = createBattle(facilities, path, { stats: BASE_STATS, field: OPEN_FIELD, wave, castleHp: CASTLE_MAX_HP, mana: 0 });
  const boss = (cells: number, hp: number) => ({ id: 0, hp, progress: cells * UNITS_PER_CELL });
  const rowOf = (y: number) => (y - cellCenter(layout, { x: 4, y: 0 }).y) / layout.cellSize;

  it.each([[1000, false], [500, false], [1000, true], [500, true]])(
    '絵は持ち上がっていても、印は判定と同じ中心に出す（HP %s、動き %s）', (hp, moving) => {
      const { scene, shown, marks } = fakeScene();
      new BattleView(scene).draw(layout, { ...battle, enemies: [boss(7.6, hp)] }, 0, 0, moving, { slide: moving, aiming: true });
      expect(marks.map(rowOf)).toEqual([expect.closeTo(7.6)]);
      expect(rowOf(shown.y)).toBeLessThan(7.4);
    });

  it('押し戻されて絵が滑っている間も、印は戻った先に出す', () => {
    const { scene, marks } = fakeScene();
    const view = new BattleView(scene);
    const draw = (cells: number) =>
      view.draw(layout, { ...battle, enemies: [boss(cells, 1000)] }, 0, 0, true, { slide: true, aiming: true });
    draw(8);
    draw(6);
    expect(marks.map(rowOf)).toEqual([expect.closeTo(8), expect.closeTo(6)]);
  });

  it('狙っていないときと、ボス以外には出さない', () => {
    const { scene, marks } = fakeScene();
    const view = new BattleView(scene);
    view.draw(layout, { ...battle, enemies: [boss(7, 1000)] }, 0, 0, false, { slide: false, aiming: false });
    view.draw(layout, { ...battle, enemies: [{ ...boss(7, 50), id: 1 }] }, 0, 0, false, { slide: false, aiming: true });
    expect(marks).toEqual([]);
  });
});
