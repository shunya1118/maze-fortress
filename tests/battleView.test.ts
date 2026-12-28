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
  const shown = { y: 0, tilt: 0 };
  /** 敵の絵ごとの、縦の位置と傾き。作られた順に並ぶ。 */
  const sprites: { y: number; tilt: number }[] = [];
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
    const own = { y: 0, tilt: 0 };
    sprites.push(own);
    const sprite = {
      texture: { key },
      setPosition: (_: number, y: number) => { shown.y = own.y = y; return sprite; },
      setFlipX: () => sprite,
      setRotation: (tilt: number) => { shown.tilt = own.tilt = tilt; return sprite; },
      setTexture: () => sprite,
      setDepth: (depth: number) => { depths.set(key, depth); return sprite; },
      destroy: () => {},
    };
    return sprite;
  };
  const scene = { textures: { createCanvas: () => {} }, add: { graphics: () => graphics, image } };
  return { scene: scene as unknown as Phaser.Scene, bars, depths, shown, marks, sprites };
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
    expect(render(4608)).toEqual({ frontSprite: 'slime', bars: ['slime'] });
  });

  it('ウルフが追い抜くと、絵とバーの前後が一緒に入れ替わる', () => {
    expect(render(4609)).toEqual({ frontSprite: 'wolf', bars: ['wolf'] });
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

describe('停止して魔法を狙うときの、跳ねている敵（紙の絵 P2-3）', () => {
  const layout = computeBoardLayout(OPEN_FIELD, 390, 697);
  const { facilities, path } = createGame();

  it.each(['goblin', 'wolf', 'slime', 'orc'] as const)('%s は、判定と同じ中心に出す', (kind) => {
    const wave = createWave({ kind, count: 1, hp: 50, interval: 24 });
    const battle = createBattle(facilities, path, { stats: BASE_STATS, field: OPEN_FIELD, wave, castleHp: CASTLE_MAX_HP, mana: 0 });
    for (const cells of [1.2, 1.35, 2.6]) {
      const { scene, shown } = fakeScene();
      const enemies = [{ id: 0, hp: 50, progress: Math.round(cells * UNITS_PER_CELL) }];
      new BattleView(scene).draw(layout, { ...battle, enemies }, 0, 0, true, { slide: false, aiming: true });
      expect((shown.y - cellCenter(layout, { x: 4, y: 0 }).y) / layout.cellSize).toBeCloseTo(cells);
    }
  });

  it('防衛を進めたままでも判定と同じ中心に出し、停止・再開・選び直しで飛ばない', () => {
    const wave = createWave({ kind: 'goblin', count: 1, hp: 50, interval: 24 });
    const battle = createBattle(facilities, path, { stats: BASE_STATS, field: OPEN_FIELD, wave, castleHp: CASTLE_MAX_HP, mana: 0 });
    const { scene, shown } = fakeScene();
    const view = new BattleView(scene);
    const enemies = [{ id: 0, hp: 50, progress: Math.round(1.2 * UNITS_PER_CELL) }];
    const draw = (elapsedMs: number, slide: boolean, aiming: boolean) => {
      view.draw(layout, { ...battle, enemies }, 0, elapsedMs, true, { slide, aiming });
      return (shown.y - cellCenter(layout, { x: 4, y: 0 }).y) / layout.cellSize;
    };
    const hopping = draw(16, true, false);
    expect(hopping).toBeLessThan(1.1);
    expect(draw(16, true, true)).toBeCloseTo(1.2);
    // 狙ったまま停止し、停止中にやめる。時間が進まないうちは動かない。
    expect(draw(0, false, true)).toBeCloseTo(1.2);
    expect(draw(0, true, false)).toBeCloseTo(1.2);
    // 再開すると、少しずつ跳ねるようになる。
    const first = draw(16, true, false);
    expect(first).toBeLessThan(1.2);
    expect(first).toBeGreaterThan(1.15);
    expect(draw(1000, true, false)).toBeCloseTo(hopping);
  });
});

describe('凍っている敵の動き（紙の絵 P2-10）', () => {
  const layout = computeBoardLayout(OPEN_FIELD, 390, 697);
  const { facilities, path } = createGame();
  const wave = createWave({ kind: 'goblin', count: 2, hp: 50, interval: 24 });
  const battle = createBattle(facilities, path, { stats: BASE_STATS, field: OPEN_FIELD, wave, castleHp: CASTLE_MAX_HP, mana: 0 });
  const rowOf = (y: number) => (y - cellCenter(layout, { x: 4, y: 0 }).y) / layout.cellSize;

  it('狙う、停止、解除、再開を通して動かず、溶けると少しずつ歩き方に戻る', () => {
    const { scene, sprites } = fakeScene();
    const view = new BattleView(scene);
    // 奥の歩いている敵から先に絵が作られる。
    const draw = (elapsedMs: number, frozen: boolean, aiming = false) => {
      const enemies: Enemy[] = [
        { id: 0, hp: 50, progress: 5.25 * UNITS_PER_CELL, ...(frozen ? { frozenUntil: 1000 } : {}) },
        { id: 1, hp: 50, progress: 2.25 * UNITS_PER_CELL },
      ];
      view.draw(layout, { ...battle, enemies }, 0, elapsedMs, true, { slide: true, aiming });
      return { walker: { ...sprites[0]! }, ice: { ...sprites[1]! } };
    };
    const before = draw(16, false);
    expect(rowOf(before.ice.y)).toBeLessThan(5.2);

    // 凍結した直後、時間が進む、狙う、停止して狙う、停止中に解除、再開（等速と2倍速）。
    for (const [elapsedMs, aiming] of [[0, false], [16, false], [16, true], [0, true], [0, false], [16, false], [33, false], [1000, false]] as const) {
      const { ice } = draw(elapsedMs, true, aiming);
      expect(rowOf(ice.y)).toBeCloseTo(5.25);
      expect(ice.tilt).toBeCloseTo(0);
    }
    expect(draw(16, true).walker).toEqual(before.walker);

    const thawing = rowOf(draw(16, false).ice.y);
    expect(thawing).toBeLessThan(5.25);
    expect(thawing).toBeGreaterThan(5.2);
    expect(draw(1000, false).ice).toEqual(before.ice);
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
