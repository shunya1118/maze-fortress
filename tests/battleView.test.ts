import type * as Phaser from 'phaser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OPEN_FIELD, type Cell } from '../src/core/grid';
import { CASTLE_MAX_HP, ENEMIES, UNITS_PER_CELL, createBattle, type Defeat, type Enemy, type SpellKind } from '../src/core/battle';
import { createGame } from '../src/core/game';
import { BASE_STATS } from '../src/core/rewards';
import { createWave } from '../src/core/waves';
import { ARROW_FLIGHT_MS, BOSS_MARK_COLOR, BURROWED_COLOR, BattleView, HEAL_COLOR, HEAL_MS } from '../src/game/BattleView';
import { cellCenter, computeBoardLayout } from '../src/game/boardLayout';
import { PUSH_BACK_MS } from '../src/game/enemyView';
import { FALL_MS, SPELL_MS } from '../src/game/spellEffect';

beforeEach(() => {
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: fakeContext }) });
  vi.stubGlobal('Path2D', class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
});

/** 描画の命令だけを記録する、画面の代わり。 */
function fakeScene() {
  const bars: number[] = [];
  /** HPバーとボスの印を描いた面の、重ねる順。 */
  const gaugeDepths = new Set<number>();
  const depths = new Map<string, number>();
  /** 最後に描いた敵の絵の、縦の位置。 */
  const shown = { y: 0, tilt: 0 };
  /** 敵の絵ごとの、縦の位置と傾き。作られた順に並ぶ。 */
  const sprites: { key: string; y: number; tilt: number; alpha: number; depth: number; alive: boolean }[] = [];
  /** 魔法が当たるかを決める、ボスの中心の印。 */
  const marks: number[] = [];
  /** 溶けた氷のかけらを描いた回数。 */
  const shards = { count: 0 };
  /** 潜る前の土と、当たらない色で描いた印とHPバーの数。 */
  const soil = { count: 0 };
  const faded = { count: 0 };
  /** 回復した敵から上がるハートの、縦の位置。 */
  const hearts: number[] = [];
  const createGraphics = () => {
    let color = 0;
    let own = 0;
    const graphics = {
      setDepth: (depth: number) => { own = depth; return graphics; },
      clear: () => graphics,
      fillStyle: (value: number) => { color = value; return graphics; },
      lineStyle: () => graphics,
      strokeCircle: () => graphics,
      fillEllipse: () => graphics,
      lineBetween: () => graphics,
      fillTriangle: (_x: number, y: number) => { if (color === HEAL_COLOR) hearts.push(y); else shards.count++; return graphics; },
      fillCircle: (_x: number, y: number) => {
        if (color === BOSS_MARK_COLOR) { marks.push(y); gaugeDepths.add(own); }
        if (color === 0x8a5a3c) soil.count++;
        if (color === BURROWED_COLOR) faded.count++;
        return graphics;
      },
      // 赤い部分の幅だけを、描いた順に残す。
      fillRect: (_x: number, _y: number, width: number) => {
        if (color === 0xe25b45) { bars.push(width); gaugeDepths.add(own); }
        if (color === BURROWED_COLOR) faded.count++;
        return graphics;
      },
    };
    return graphics;
  };
  const image = (_x: number, _y: number, key: string) => {
    const own = { key, y: 0, tilt: 0, alpha: 1, depth: 0, alive: true };
    sprites.push(own);
    const sprite = {
      texture: { key },
      setPosition: (_: number, y: number) => { shown.y = own.y = y; return sprite; },
      setFlipX: () => sprite,
      setRotation: (tilt: number) => { shown.tilt = own.tilt = tilt; return sprite; },
      setTexture: (next: string) => { own.key = sprite.texture.key = next; return sprite; },
      setDepth: (depth: number) => { own.depth = depth; depths.set(own.key, depth); return sprite; },
      setScale: () => sprite,
      setAlpha: (alpha: number) => { own.alpha = alpha; return sprite; },
      setVisible: (visible: boolean) => { own.alive = visible; return sprite; },
      destroy: () => { own.alive = false; },
    };
    return sprite;
  };
  const texture = { setSize: () => {}, refresh: () => {}, context: fakeContext() };
  const scene = { textures: { createCanvas: () => {}, get: () => texture }, add: { graphics: createGraphics, image } };
  /** 今見えている絵。 */
  const visible = () => sprites.filter(({ alive }) => alive);
  return { scene: scene as unknown as Phaser.Scene, bars, gaugeDepths, depths, shown, marks, sprites, shards, soil, faded, hearts, visible };
}

/** 絵を描く命令を受け流す。 */
function fakeContext(): unknown {
  return new Proxy({ globalAlpha: 1 } as Record<string, unknown>, {
    get: (target, key: string) => target[key] ?? (() => ({})),
    set: (target, key: string, value) => { target[key] = value; return true; },
  });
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

describe('潜るボスの見た目（モグラ）', () => {
  const layout = computeBoardLayout(OPEN_FIELD, 390, 697);
  const { facilities, path } = createGame();
  const wave = createWave({ kind: 'mole', count: 1, hp: 1000, interval: 30 });
  const battle = createBattle(facilities, path, { stats: BASE_STATS, field: OPEN_FIELD, wave, castleHp: CASTLE_MAX_HP, mana: 0 });
  const { walk, dig } = ENEMIES.mole.boss!.burrow!;
  const show = (tick: number, moving: boolean, more: Partial<Enemy> = {}) => {
    const { scene, visible, bars, marks, soil, faded } = fakeScene();
    const enemies = [{ id: 0, hp: 600, progress: 7 * UNITS_PER_CELL, ...more }];
    new BattleView(scene).draw(layout, { ...battle, tick, enemies }, 0, 16, moving, { slide: moving, aiming: true });
    const [{ key, tilt }] = visible() as [ReturnType<typeof visible>[number]];
    return { key, tilt, hittable: [bars.length, marks.length], faded: faded.count, soil: soil.count };
  };

  it.each([true, false])('潜ると土の山に変わり、HPバーと狙う印は当たらない色になる（動き %s）', (moving) => {
    expect(show(0, moving)).toEqual({ key: 'mole-normal', tilt: expect.any(Number), hittable: [1, 1], faded: 0, soil: 0 });
    expect(show(walk, moving)).toEqual({ key: 'mole-changed-normal', tilt: 0, hittable: [0, 0], faded: 2, soil: 0 });
    expect(show(walk + dig, moving).key).toBe('mole-normal');
    expect(show(walk, moving, { frozenUntil: walk + 31 })).toMatchObject({ key: 'mole-frozen', hittable: [1, 1], soil: 0 });
  });

  it.each([true, false])('潜る0.5秒前から、足元の土で知らせる（動き %s）', (moving) => {
    expect([walk - 31, walk - 30, walk - 1, walk].map((tick) => show(tick, moving).soil > 0)).toEqual([false, true, true, false]);
  });
});

describe('回復の表示（カエル）', () => {
  it.each([true, false])('回復した敵の数だけハートを出し、時間が過ぎると消す。動きを減らすと上がらない（動き %s）', (moving) => {
    const layout = computeBoardLayout(OPEN_FIELD, 390, 697);
    const { facilities, path } = createGame();
    const wave = createWave({ kind: 'shaman', count: 1, hp: 100, interval: 30 });
    const battle = createBattle(facilities, path, { stats: BASE_STATS, field: OPEN_FIELD, wave, castleHp: CASTLE_MAX_HP, mana: 0 });
    const { scene, hearts } = fakeScene();
    const view = new BattleView(scene);
    const frame = (elapsedMs: number) => {
      hearts.length = 0;
      view.draw(layout, battle, 0, elapsedMs, moving, { slide: moving, aiming: false });
      return [...hearts];
    };
    const from = { x: 4, y: 5 };
    view.addEffects({ shots: [], blasts: [], fallen: [], heals: [{ from, radius: 1.5, to: [from, { x: 4, y: 6 }] }], elapsedMs: 0 }, path);
    const first = frame(0);
    expect(first).toHaveLength(2);
    // 停止中は進まない。
    expect(frame(0)).toEqual(first);
    const later = frame(HEAL_MS / 2);
    expect(later[0]! < first[0]!).toBe(moving);
    expect(frame(HEAL_MS / 2)).toEqual([]);
  });
});

describe('凍った後に潜るボスの予告（庭とモグラ P2-1）', () => {
  it.each([true, false])('氷が溶けた瞬間に潜るときも、0.5秒前から氷と土を一緒に出す（動き %s）', (moving) => {
    const layout = computeBoardLayout(OPEN_FIELD, 390, 697);
    const { facilities, path } = createGame();
    const wave = createWave({ kind: 'mole', count: 1, hp: 1000, interval: 30 });
    const battle = createBattle(facilities, path, { stats: BASE_STATS, field: OPEN_FIELD, wave, castleHp: CASTLE_MAX_HP, mana: 0 });
    const seen = [180, 181, 210, 211, 300].map((tick) => {
      const { scene, visible, soil, faded } = fakeScene();
      // 120刻みで霜おろしを使うと、211刻みに溶ける。
      const enemies = [{ id: 0, hp: 600, progress: 2 * UNITS_PER_CELL, frozenUntil: 211 }];
      new BattleView(scene).draw(layout, { ...battle, tick, enemies }, 0, 16, moving, { slide: moving, aiming: false });
      return [visible()[0]!.key, soil.count > 0, faded.count > 0];
    });
    expect(seen).toEqual([
      ['mole-frozen', false, false], ['mole-frozen', true, false], ['mole-frozen', true, false],
      ['mole-changed-normal', false, true], ['mole-normal', false, false],
    ]);
  });
});

describe('魔法の演出', () => {
  const layout = computeBoardLayout(OPEN_FIELD, 390, 697);
  const { facilities, path } = createGame();
  const wave = createWave({ kind: 'goblin', count: 2, hp: 50, interval: 24 }, { kind: 'boar', count: 1, hp: 1000, interval: 24 });
  const battle = createBattle(facilities, path, { stats: BASE_STATS, field: OPEN_FIELD, wave, castleHp: CASTLE_MAX_HP, mana: 0 });
  const enemy = (id: number, cells: number, more: Partial<Enemy> = {}): Enemy => ({ id, hp: 50, progress: cells * UNITS_PER_CELL, ...more });
  const fell = (id: number, cells: number, crushed: boolean): Defeat => ({ id, progress: cells * UNITS_PER_CELL, crushed });
  const setup = (moving = true) => {
    const fake = fakeScene();
    const view = new BattleView(fake.scene);
    let shownLayout = layout;
    const draw = (elapsedMs: number, enemies: readonly Enemy[], { tick = 0, aiming = false } = {}) =>
      view.draw(shownLayout, { ...battle, tick, enemies }, 0, elapsedMs, moving, { slide: moving, aiming });
    const cast = (kind: SpellKind, cell: Cell, fallen: readonly Defeat[] = []) =>
      view.addEffects({ shots: [], blasts: [{ kind, cell }], fallen, heals: [], elapsedMs: 0 }, path);
    const defeat = (...fallen: Defeat[]) => view.addEffects({ shots: [], blasts: [], fallen, heals: [], elapsedMs: 0 }, path);
    const goblins = () => fake.visible().filter(({ key }) => key.startsWith('goblin'));
    const rowOf = (y: number) => (y - cellCenter(shownLayout, { x: 4, y: 0 }).y) / shownLayout.cellSize;
    const resize = (width: number, height: number) => view.relayout(shownLayout = computeBoardLayout(OPEN_FIELD, width, height));
    return { ...fake, view, draw, cast, defeat, goblins, rowOf, resize };
  };
  const target = { x: 4, y: 5 };

  it('スイカで倒した敵は着地まで残り、その後に消える。塔で倒した敵はすぐに消え始める', () => {
    const { draw, cast, goblins } = setup();
    draw(16, [enemy(0, 5), enemy(1, 6)]);
    // すぐ近くでも、塔で倒した敵は待たない。
    cast('meteor', target, [fell(0, 5, true), fell(1, 6, false)]);
    draw(0, []);
    draw(FALL_MS - 1, []);
    // 絵は、入口に近い敵（スイカで倒した敵）から先に作られる。
    expect(goblins().map(({ alpha }) => alpha === 1)).toEqual([true, false]);
    draw(120, []);
    expect(goblins()).toHaveLength(1);
    draw(130, []);
    expect(goblins()).toHaveLength(0);
  });

  it('P2-6: 動きを減らす設定では、スイカで倒した敵も待たずに消える', () => {
    const { draw, cast, goblins } = setup(false);
    draw(16, [enemy(0, 5)]);
    cast('meteor', target, [fell(0, 5, true)]);
    draw(0, []);
    draw(120, []);
    expect(goblins()[0]!.alpha).toBeLessThan(0.8);
    draw(120, []);
    expect(goblins()).toHaveLength(0);
  });

  it('P2-4: 押し戻された直後にスイカで倒した敵は、着地までに命中した場所へ移って消える', () => {
    const { draw, cast, goblins, rowOf } = setup();
    draw(16, [enemy(0, 6)]);
    cast('tornado', { x: 4, y: 6 });
    cast('meteor', { x: 4, y: 1 }, [fell(0, 1, true)]);
    draw(0, []);
    draw(FALL_MS, []);
    expect(goblins()).toHaveLength(1);
    expect(goblins()[0]!.alpha).toBe(1);
    expect(rowOf(goblins()[0]!.y)).toBeGreaterThan(0.7);
    expect(rowOf(goblins()[0]!.y)).toBeLessThan(1.1);
    draw(241, []);
    expect(goblins()).toHaveLength(0);
  });

  it.each([[16.7, '等速'], [33.4, '2倍速']])('P2-8: 一度も描く前に倒した敵も、倒れた場所に1体だけ出して消す（%f ms、%s）', (frame) => {
    for (const moving of [true, false]) {
      const { draw, defeat, goblins, rowOf } = setup(moving);
      defeat(fell(0, 0.1, false));
      draw(frame, []);
      expect(goblins()).toHaveLength(1);
      expect(rowOf(goblins()[0]!.y)).toBeCloseTo(0.1, 0);
      expect(goblins()[0]!.alpha).toBeGreaterThan(0.9);
      draw(frame, []);
      expect(goblins()).toHaveLength(1);
      draw(240, []);
      expect(goblins()).toHaveLength(0);
    }
  });

  it('P2-9: 押し戻した先で塔が倒した敵は、弾が着くまでに命中した場所へ移って消える', () => {
    const { draw, defeat, goblins, rowOf } = setup();
    draw(16, [enemy(0, 6.4)]);
    defeat(fell(0, 1.4, false));
    draw(0, []);
    draw(ARROW_FLIGHT_MS, []);
    expect(goblins()).toHaveLength(1);
    expect(goblins()[0]!.alpha).toBe(1);
    // 跳ねていた分だけ、中心より上に見える。
    expect(rowOf(goblins()[0]!.y)).toBeGreaterThan(1.1);
    expect(rowOf(goblins()[0]!.y)).toBeLessThan(1.5);
    draw(241, []);
    expect(goblins()).toHaveLength(0);

    // 動きを減らす設定では、移る動きを見せずに命中した場所で消す。
    const reduced = setup(false);
    reduced.draw(16, [enemy(0, 6.4)]);
    reduced.defeat(fell(0, 1.4, false));
    reduced.draw(16, []);
    expect(reduced.rowOf(reduced.goblins()[0]!.y)).toBeCloseTo(1.4);
    expect(reduced.goblins()[0]!.alpha).toBeLessThan(1);
  });

  it('P2-5: 温室の直前で倒した敵は残し、着いた敵はすぐに消す', () => {
    const { draw, defeat, goblins } = setup();
    const near = path.length - 1.1;
    draw(16, [enemy(0, near), enemy(1, near)]);
    defeat(fell(0, near, false));
    draw(0, []);
    expect(goblins()).toHaveLength(1);
  });

  it.each([['余白だけ', 390, 760], ['マスの大きさ', 320, 420]])('P2-3: 停止中に画面の%sが変わっても、倒した敵は同じマスに残る', (_, width, height) => {
    for (const wait of [0, FALL_MS + 100]) {
      const { draw, cast, goblins, rowOf, resize } = setup();
      draw(16, [enemy(0, 5)]);
      cast('meteor', target, [fell(0, 5, true)]);
      draw(0, []);
      draw(wait, []);
      const before = { row: rowOf(goblins()[0]!.y), alpha: goblins()[0]!.alpha };
      resize(width, height);
      draw(0, []);
      expect(goblins()).toHaveLength(1);
      expect(rowOf(goblins()[0]!.y)).toBeCloseTo(before.row, 1);
      expect(goblins()[0]!.alpha).toBeCloseTo(before.alpha);
      draw(FALL_MS + 241 - wait, []);
      expect(goblins()).toHaveLength(0);
    }
  });

  it.each([true, false])('P2-1: HPバーとボスの印は魔法の部品より手前に描き、狙う間は部品を薄くする（動き %s）', (moving) => {
    const { draw, cast, visible, gaugeDepths, marks } = setup(moving);
    const boss = [enemy(2, 5, { hp: 900 })];
    draw(16, boss);
    cast('blizzard', target);
    draw(16, boss);
    const pieces = () => visible().filter(({ key }) => key.startsWith('spell'));
    const alpha = pieces()[0]!.alpha;
    draw(0, boss, { aiming: true });
    expect(marks.length).toBeGreaterThan(0);
    expect(Math.min(...gaugeDepths)).toBeGreaterThan(Math.max(...pieces().map(({ depth }) => depth)));
    expect(pieces()[0]!.alpha).toBeLessThan(alpha / 2);
  });

  it('停止中は進まず、終わると部品をすべて隠す。揺れも残らない', () => {
    const { view, draw, cast, visible } = setup();
    cast('meteor', target);
    draw(FALL_MS + 30, []);
    const keys = () => visible().map(({ key }) => key);
    const [shown, shake] = [keys(), view.shake];
    expect(shown).toContain('spell-slice');
    expect(shake).not.toEqual({ x: 0, y: 0 });
    draw(0, []);
    expect(keys()).toEqual(shown);
    expect(view.shake).toEqual(shake);
    draw(SPELL_MS.meteor, []);
    expect(visible()).toHaveLength(0);
    expect(view.shake).toEqual({ x: 0, y: 0 });
  });

  it('場面が変わると、演出も倒した敵も残さない', () => {
    const { view, draw, cast, visible } = setup();
    draw(16, [enemy(0, 5)]);
    cast('meteor', target, [fell(0, 5, true)]);
    draw(16, []);
    expect(visible().length).toBeGreaterThan(1);
    view.clear();
    expect(visible()).toHaveLength(0);
    expect(view.shake).toEqual({ x: 0, y: 0 });
    draw(16, []);
    expect(visible()).toHaveLength(0);
  });

  it('氷のかけらは溶けたときだけ出し、動きを減らす設定では出さない', () => {
    for (const moving of [true, false]) {
      const { draw, shards } = setup(moving);
      draw(16, [enemy(0, 5, { frozenUntil: 10 })], { tick: 9 });
      expect(shards.count).toBe(0);
      draw(16, [enemy(0, 5, { frozenUntil: 10 })], { tick: 10 });
      expect(shards.count > 0).toBe(moving);
    }
  });

  it('つむじ風で戻る敵は回り、着くと元の向きに戻る', () => {
    const { draw, sprites } = setup();
    draw(16, [enemy(0, 11)]);
    draw(0, [enemy(0, 6)]);
    draw(PUSH_BACK_MS / 2, [enemy(0, 6)]);
    expect(Math.abs(sprites[0]!.tilt)).toBeGreaterThan(2.5);
    draw(PUSH_BACK_MS, [enemy(0, 6)]);
    expect(Math.abs(sprites[0]!.tilt)).toBeLessThan(0.2);
  });
});

describe('重なった敵を押す（#34 P2）', () => {
  const layout = computeBoardLayout(OPEN_FIELD, 390, 697);
  const { facilities, path } = createGame();
  const wave = createWave({ kind: 'goblin', count: 3, hp: 50, interval: 24 });
  const battle = createBattle(facilities, path, { stats: BASE_STATS, field: OPEN_FIELD, wave, castleHp: CASTLE_MAX_HP, mana: 0 });
  /** 0と1は入口に押し戻されて重なり、2は1マス先にいる。 */
  const enemies: Enemy[] = [{ id: 0, hp: 50, progress: 0 }, { id: 1, hp: 50, progress: 0 }, { id: 2, hp: 50, progress: UNITS_PER_CELL }];
  const press = (watched: number | null, cell: Cell) => {
    const { scene } = fakeScene();
    const view = new BattleView(scene);
    view.relayout(layout);
    view.draw(layout, { ...battle, enemies }, 0, 0, false, { slide: false, aiming: false, watched });
    return view.enemyAt({ ...battle, enemies }, { x: cell.x + 0.5, y: cell.y + 0.5 });
  };

  it('手前に見えている敵を選ぶ。見ている敵は手前に出るので、もう一度押すとその敵になる', () => {
    expect([press(null, path[0]!), press(1, path[0]!)]).toEqual([0, 1]);
  });

  it('見ている敵より、押した位置に近い敵を優先する', () => {
    expect(press(1, path[1]!)).toBe(2);
  });
});
