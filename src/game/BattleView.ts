import type * as Phaser from 'phaser';
import {
  CANNON, ENEMIES, FROST, SPELLS, UNITS_PER_CELL, enemySpeed, isBoss, isBurrowed, isCalling, isCharging, isChilled, isSliding,
  isFrozen, positionOnPath, spawnOf, ticksToBurrow,
  type BattleState, type Cast, type Defeat, type Enemy, type EnemyKind, type Heal, type Shot, type SpellKind,
} from '../core/battle';
import type { Cell } from '../core/grid';
import type { BattleUpdate } from '../core/session';
import { cellCenter, type BoardLayout, type Point } from './boardLayout';
import { ENEMY_LOOKS, ENEMY_SCALE, drawEnemy, enemySize, type EnemyLook } from './enemyArt';
import { UNIT } from './paper';
import { BAR, PushBack, drawOrder, facesLeft, gait, nearestEnemy, shownBars } from './enemyView';
import { SPELL_PIECES, drawSpellPiece, type SpellPiece } from './spellArt';
import { SPELL_MS, fallMs, spellFrame, windTrail } from './spellEffect';

const ENEMY_KINDS = Object.keys(ENEMIES) as EnemyKind[];
/** 敵の絵の名前。changed は、突進中や潜っている間のボス、滑るペンギン、葉っぱを落としたイタチ、子を呼ぶハクチョウの姿。 */
const enemyKey = (kind: EnemyKind, look: EnemyLook, changed: boolean) => `${kind}-${changed ? 'changed-' : ''}${look}`;
/** 用意する絵の組み合わせ。姿が変わるのはボスだけ。 */
const ENEMY_ART = ENEMY_KINDS.flatMap((kind) =>
  (ENEMIES[kind].boss || ENEMIES[kind].slide || ENEMIES[kind].dodges ? [false, true] : [false]).flatMap((changed) =>
    ENEMY_LOOKS.map((look) => ({ kind, look, changed, key: enemyKey(kind, look, changed) }))));
/** 絵の中心から足元まで。単位は、大きさが1のときのマス。 */
const FOOT = 0.44;
/** 魔法の範囲を示す色。目標選びと、停止中に唱えた後の表示で同じにする。 */
export const SPELL_COLOR: Readonly<Record<SpellKind, { fill: number; line: number }>> = {
  meteor: { fill: 0xf4808f, line: 0xb02a45 },
  blizzard: { fill: 0x9fdcff, line: 0x2a6fb5 },
  tornado: { fill: 0xc4f0d8, line: 0x1f7a55 },
};
/** 様子を見ている敵を囲む輪の色。選んだ施設の枠と同じ。 */
export const WATCH_COLOR = 0x1d5fa8;
/** 敵を指で押せる、絵の中心からの距離。大きい方を使う。 */
const REACH = { cells: 1, pixels: 24 };
export const BOSS_MARK_COLOR = 0xe0001b;
/** 潜っていて何も当たらない間の、ボスの印とHPバーの色。 */
export const BURROWED_COLOR = 0x9c8f86;
const HP_COLOR = 0xe25b45;
/** 潜る前に、足元の土を盛り上げて知らせる刻み数。30なら0.5秒。 */
const DIG_WARNING = 30;
/** 魔法を狙い終えてからや、氷が溶けてから、元の歩き方に戻るまでの時間。 */
const HOP_BACK_MS = 250;
export const ARROW_FLIGHT_MS = 180;
const BLAST_MS = 420;
/** 回復の輪とハートが消えるまでの時間。 */
export const HEAL_MS = 700;
export const HEAL_COLOR = 0xe2476a;
/** 広がる大きさ。効果の範囲と同じにする。 */
const BLAST_RADIUS = { cannon: CANNON.radius, frost: FROST.radius, thaw: 0 } as const;
const PIECES = Object.keys(SPELL_PIECES) as SpellPiece[];
const pieceKey = (piece: SpellPiece) => `spell-${piece}`;
/** 重ねる順。盤面は0、敵は1以下、HPバーなどは2、予告は3。 */
const UNDER_ENEMIES = 0.5;
const OVER_EFFECTS = 2.5;
/** 倒した敵が消えるまでの時間。 */
const FALLEN_MS = 240;
/** 見えていた場所よりこのマス数以上手前で倒れたら、押し戻されたとみなす。 */
const PUSHED = 0.5;
/** HPバーとボスの印。魔法の部品で隠れないように、その手前に描く。 */
const OVER_PIECES = 2.6;
/** 魔法を狙う間の、残っている部品の濃さ。敵が見えるように薄くする。 */
const AIMING_ALPHA = 0.3;

interface FlyingArrow {
  readonly shot: Shot;
  age: number;
}

/** 今見えている位置。x と y はマスの座標。 */
interface Place extends Cell {
  readonly progress: number;
}

interface Spell extends Cast {
  age: number;
  readonly windAt: (age: number) => Cell;
}

/** 最後に描いたときの敵。画面の大きさが変わっても同じ場所に描けるように、マスの単位で持つ。 */
interface Look {
  readonly key: string;
  readonly progress: number;
  /** 判定の中心から持ち上げた高さ。 */
  readonly rise: number;
  readonly left: boolean;
  readonly turn: number;
  readonly depth: number;
  readonly frozen: boolean;
}

/** 倒した敵。age が負の間は、スイカや弾が着くのを待ちながら、倒れた場所へ移る。 */
interface Fallen {
  readonly look: Look;
  readonly path: readonly Cell[];
  /** 倒れた場所。 */
  readonly progress: number;
  /** 着くのを待つ時間。 */
  readonly wait: number;
  sprite: Phaser.GameObjects.Image | null;
  age: number;
}

interface Blast {
  readonly kind: keyof typeof BLAST_RADIUS;
  readonly cell: Cell;
  age: number;
}

interface Healing extends Heal {
  age: number;
}

/** 一度も描いていない敵の、立っている姿。 */
function firstLook(kind: EnemyKind, path: readonly Cell[], progress: number): Look {
  return { key: enemyKey(kind, 'normal', false), progress, rise: footRise(kind), left: facesLeft(path, progress), turn: 0, depth: 1, frozen: false };
}

/** ボスの大きな絵は、足元がほかの敵とそろうように持ち上げる。ほかの敵は、魔法が当たる中心に合わせておく。 */
const footRise = (kind: EnemyKind) => (ENEMIES[kind].boss ? (ENEMY_SCALE[kind] - ENEMY_SCALE.goblin) * FOOT : 0);

/** 敵、HP、塔の攻撃、魔法の表示。計算結果を読むだけで、戦闘の状態は変えない。 */
export class BattleView {
  readonly #scene: Phaser.Scene;
  readonly #effects: Phaser.GameObjects.Graphics;
  readonly #gauges: Phaser.GameObjects.Graphics;
  readonly #sprites = new Map<number, Phaser.GameObjects.Image>();
  readonly #pushBack = new PushBack();
  #cellSize = 0;
  /** 敵ごとの、歩くときの跳ねの強さ。0から1。 */
  readonly #hops = new Map<number, number>();
  #arrows: FlyingArrow[] = [];
  #blasts: Blast[] = [];
  #heals: Healing[] = [];
  #spells: Spell[] = [];
  #pieces: Phaser.GameObjects.Image[] = [];
  #fallen: Fallen[] = [];
  readonly #last = new Map<number, Look>();
  /** 前に描いてから倒した敵。 */
  readonly #defeats = new Map<number, Defeat>();
  #shake: Point = { x: 0, y: 0 };

  constructor(scene: Phaser.Scene) {
    this.#scene = scene;
    for (const { key } of ENEMY_ART) scene.textures.createCanvas(key, 1, 1);
    for (const piece of PIECES) scene.textures.createCanvas(pieceKey(piece), 1, 1);
    this.#effects = scene.add.graphics().setDepth(2);
    this.#gauges = scene.add.graphics().setDepth(OVER_PIECES);
  }

  /** マスの大きさが変わったときだけ、敵の絵を描き直す。 */
  relayout(layout: BoardLayout): void {
    if (layout.cellSize === this.#cellSize) return;
    this.#cellSize = layout.cellSize;
    this.#removeSprites();
    for (const { kind, look, changed, key } of ENEMY_ART) {
      this.#paint(key, layout.cellSize * enemySize(kind), (ctx, size) => drawEnemy(ctx, size, kind, look, changed));
    }
    for (const piece of PIECES) {
      this.#paint(pieceKey(piece), (layout.cellSize * SPELL_PIECES[piece].box.size) / UNIT, (ctx, size) => drawSpellPiece(ctx, size, piece));
    }
  }

  #paint(key: string, pixels: number, draw: (ctx: CanvasRenderingContext2D, size: number) => void): void {
    const size = Math.round(pixels);
    const texture = this.#scene.textures.get(key) as Phaser.Textures.CanvasTexture;
    texture.setSize(size, size);
    texture.context.clearRect(0, 0, size, size);
    draw(texture.context, size);
    texture.refresh();
  }

  /** 盤面の揺れ。単位は画素。 */
  get shake(): Point {
    return this.#shake;
  }

  addEffects({ shots, blasts, fallen, heals }: BattleUpdate, path: readonly Cell[]): void {
    for (const shot of shots) this.#arrows.push({ shot, age: 0 });
    for (const { kind, cell } of blasts) this.#spells.push({ kind, cell, age: 0, windAt: windTrail(path, cell) });
    for (const defeat of fallen) this.#defeats.set(defeat.id, defeat);
    for (const heal of heals) this.#heals.push({ ...heal, age: 0 });
  }

  clear(): void {
    this.#removeSprites();
    this.#pushBack.clear();
    this.#arrows = [];
    this.#blasts = [];
    this.#heals = [];
    this.#spells = [];
    this.#shake = { x: 0, y: 0 };
    this.#hops.clear();
    this.#last.clear();
    this.#defeats.clear();
    this.#fallen = [];
    this.#effects.clear();
    this.#gauges.clear();
  }

  /**
   * fraction は次の刻みまでの進み具合。刻みの間も敵を滑らかに動かす。
   * slide が false なら、押し戻された敵を滑らせずに、計算と同じ位置へすぐに出す。
   * aiming は魔法の目標を選んでいるか。ボスの絵は中心より上にあるので、当たる位置の印を出す。
   * watched は様子を見ている敵の番号。重なっていても分かるように、手前に出して輪で囲む。
   */
  draw(
    layout: BoardLayout, battle: BattleState, fraction: number, elapsedMs: number, bob: boolean,
    { slide, aiming, watched = null }: { readonly slide: boolean; readonly aiming: boolean; readonly watched?: number | null },
  ): void {
    this.#effects.clear();
    this.#gauges.clear();
    const alive = new Set(battle.enemies.map(({ id }) => id));
    for (const id of this.#last.keys()) if (!alive.has(id)) this.#dropEnemy(battle, id, bob);
    // 出てすぐ倒した敵は、まだ一度も描いていない。
    for (const id of this.#defeats.keys()) this.#dropEnemy(battle, id, bob);
    this.#defeats.clear();
    for (const id of this.#hops.keys()) if (!alive.has(id)) this.#hops.delete(id);
    for (const enemy of battle.enemies) {
      // 狙う間は、見えている中心と判定をそろえる。凍っている敵も動かさない。その後は、時間が進む分だけ跳ねを戻す。
      const still = aiming || !bob || isFrozen(battle, enemy);
      this.#hops.set(enemy.id, still ? 0 : Math.min(1, (this.#hops.get(enemy.id) ?? 1) + elapsedMs / HOP_BACK_MS));
    }
    this.#pushBack.update(battle.enemies, slide ? elapsedMs : Infinity);
    // HPバーは同じ面に描き重ねるので、奥の敵から描いて、手前の敵のバーを残す。
    const order = drawOrder(battle.enemies);
    const places = new Map(order.map((enemy) => {
      const progress = enemy.progress + enemySpeed(battle, enemy) * fraction + this.#pushBack.offset(enemy.id);
      return [enemy.id, { progress, ...positionOnPath(battle.path, progress) }];
    }));
    for (const enemy of battle.enemies) {
      if (this.#last.get(enemy.id)?.frozen && !isFrozen(battle, enemy)) this.#blasts.push({ kind: 'thaw', cell: places.get(enemy.id)!, age: 0 });
    }
    const bars = shownBars(order.filter((enemy) => !isBoss(battle.wave, enemy)).map((enemy) => {
      const { kind, hp } = spawnOf(battle.wave, enemy.id);
      return { ...places.get(enemy.id)!, id: enemy.id, kind, hurt: enemy.hp < hp };
    }));
    for (let rank = order.length - 1; rank >= 0; rank--) {
      const enemy = order[rank]!;
      // 見ている敵は、先頭の敵（rank 0）よりも手前に出す。
      this.#drawEnemy(layout, battle, enemy, enemy.id === watched ? -1 : rank, places.get(enemy.id)!, bars.has(enemy.id), slide && !aiming);
    }
    if (watched !== null) this.#drawWatched(layout, battle, watched);

    if (aiming) this.#drawBossMarks(layout, battle, fraction);

    this.#arrows = this.#arrows.filter((arrow) => {
      arrow.age += elapsedMs;
      if (arrow.age < ARROW_FLIGHT_MS) return true;
      // 砲弾と氷は、着いたところで広がる。
      const { kind, to } = arrow.shot;
      if (kind === 'cannon' || kind === 'frost') this.#blasts.push({ kind, cell: to, age: 0 });
      return false;
    });
    for (const arrow of this.#arrows) this.#drawArrow(layout, arrow);

    // 停止中に唱えた魔法は、再開するまで目標だけを示す。
    for (const cast of battle.pendingSpells) this.#drawTarget(layout, cast);
    this.#blasts = this.#blasts.filter((blast) => (blast.age += elapsedMs) < BLAST_MS);
    for (const blast of this.#blasts) this.#drawBlast(layout, blast, bob);
    this.#heals = this.#heals.filter((heal) => (heal.age += elapsedMs) < HEAL_MS);
    for (const heal of this.#heals) this.#drawHeal(layout, heal, bob);
    this.#drawFallen(layout, elapsedMs, bob);
    this.#spells = this.#spells.filter((spell) => (spell.age += elapsedMs) < SPELL_MS[spell.kind]);
    this.#drawSpells(layout, bob, aiming);
  }

  /** 押した位置にいる敵の番号。今見えている絵の場所で決める。position はマスの大きさを1とした、盤面の左上からの位置。 */
  enemyAt({ enemies, path }: BattleState, position: Point): number | null {
    const shown = enemies.flatMap(({ id }) => {
      const look = this.#last.get(id);
      if (!look) return [];
      const { x, y } = positionOnPath(path, look.progress);
      return [{ id, x: x + 0.5, y: y + 0.5 - look.rise, depth: look.depth }];
    });
    // 重なっているときは、実際に手前に見えている敵にする。見ている敵は、描く順が変わっている。
    shown.sort((a, b) => b.depth - a.depth);
    return nearestEnemy(shown, position, Math.max(REACH.cells, REACH.pixels / this.#cellSize))?.id ?? null;
  }

  /** 見ている敵を囲む輪。ほかの敵を塗りつぶさないように、線だけにする。 */
  #drawWatched(layout: BoardLayout, { path, wave }: BattleState, id: number): void {
    const look = this.#last.get(id);
    if (!look) return;
    const s = layout.cellSize;
    const { kind } = spawnOf(wave, id);
    const { x, y } = cellCenter(layout, positionOnPath(path, look.progress));
    // 歩くときの跳ねには合わせず、輪を揺らさない。
    const center = y - footRise(kind) * s;
    const radius = s * 0.62 * ENEMY_SCALE[kind];
    this.#gauges.lineStyle(s * 0.16, 0xffffff, 0.95).strokeCircle(x, center, radius);
    this.#gauges.lineStyle(s * 0.09, WATCH_COLOR, 1).strokeCircle(x, center, radius);
  }

  /** いなくなった敵の絵を片付ける。倒した敵なら、消える動きに回す。 */
  #dropEnemy({ path, wave }: BattleState, id: number, moving: boolean): void {
    const sprite = this.#sprites.get(id) ?? null;
    const defeat = this.#defeats.get(id);
    const look = this.#last.get(id);
    this.#sprites.delete(id);
    this.#last.delete(id);
    this.#defeats.delete(id);
    if (!defeat) {
      sprite?.destroy();
      return;
    }
    const { progress, crushed } = defeat;
    const pushed = look !== undefined && look.progress - progress >= PUSHED * UNITS_PER_CELL;
    const wait = !moving ? 0 : crushed ? fallMs(moving) : pushed ? ARROW_FLIGHT_MS : 0;
    this.#fallen.push({ look: look ?? firstLook(spawnOf(wave, id).kind, path, progress), path, sprite, progress, wait, age: -wait });
  }

  /** 魔法が当たるかを決める、ボスの中心。絵が滑っている間も、計算の位置に出す。 */
  #drawBossMarks(layout: BoardLayout, battle: BattleState, fraction: number): void {
    const s = layout.cellSize;
    for (const enemy of battle.enemies) {
      if (!isBoss(battle.wave, enemy)) continue;
      const progress = enemy.progress + enemySpeed(battle, enemy) * fraction;
      const { x, y } = cellCenter(layout, positionOnPath(battle.path, progress));
      this.#gauges.fillStyle(0x2b1a10, 1).fillCircle(x, y, s * 0.17);
      this.#gauges.fillStyle(0xffffff, 1).fillCircle(x, y, s * 0.13);
      this.#gauges.fillStyle(isBurrowed(battle, enemy) ? BURROWED_COLOR : BOSS_MARK_COLOR, 1).fillCircle(x, y, s * 0.07);
    }
  }

  #drawTarget(layout: BoardLayout, { kind, cell }: Cast): void {
    const { x, y } = cellCenter(layout, cell);
    const radius = SPELLS[kind].radius * layout.cellSize;
    this.#effects.fillStyle(SPELL_COLOR[kind].fill, 0.35).fillCircle(x, y, radius);
    this.#effects.lineStyle(layout.cellSize * 0.08, SPELL_COLOR[kind].line, 1).strokeCircle(x, y, radius);
  }

  /** 効果の範囲いっぱいに広がって消える。動きを減らす設定では、広がらずに消える。 */
  #drawBlast(layout: BoardLayout, { kind, cell, age }: Blast, moving: boolean): void {
    const s = layout.cellSize;
    const { x, y } = cellCenter(layout, cell);
    const t = age / BLAST_MS;
    const radius = BLAST_RADIUS[kind] * s * (moving ? Math.min(1, 0.5 + t * 1.5) : 1);
    const alpha = 1 - t;
    if (kind === 'frost') {
      this.#effects.fillStyle(0xbfe6ff, 0.4 * alpha).fillCircle(x, y, radius);
      // 霜おろしの結晶と見分けられるように、霧は丸い粒にする。
      for (let n = 0; n < 6; n++) {
        const angle = (n * Math.PI) / 3;
        this.#effects.fillStyle(0xffffff, 0.75 * alpha)
          .fillCircle(x + Math.cos(angle) * radius * 0.62, y + Math.sin(angle) * radius * 0.62, radius * 0.24);
      }
      this.#effects.lineStyle(s * 0.05, 0x3f86d8, 0.8 * alpha).strokeCircle(x, y, radius);
      return;
    }
    if (kind === 'thaw') {
      if (!moving) return;
      // 割れて飛び散る氷のかけら。
      for (let n = 0; n < 5; n++) {
        const angle = (n * Math.PI * 2) / 5 + 0.4;
        const [cx, cy] = [x + Math.cos(angle) * s * (0.25 + t * 0.5), y + s * (0.15 + t * t * 0.4) + Math.sin(angle) * s * (0.15 + t * 0.35)];
        const r = s * 0.11 * (1 - t * 0.5);
        this.#effects.fillStyle(n % 2 ? 0xffffff : 0x9fdcff, alpha)
          .fillTriangle(cx - r, cy + r, cx + r, cy + r * 0.6, cx + r * 0.2, cy - r);
      }
      return;
    }
    // かぼちゃ。何度も撃つので、敵が隠れないように薄くする。
    this.#effects.fillStyle(0xfff0c0, 0.35 * alpha).fillCircle(x, y, radius);
    this.#effects.lineStyle(s * 0.07, 0xe07a26, 0.9 * alpha).strokeCircle(x, y, radius);
  }

  /** 回復の範囲いっぱいに輪を広げ、回復した敵からハートを上げる。動きを減らす設定では、その場で消える。 */
  #drawHeal(layout: BoardLayout, { from, radius, to, age }: Healing, moving: boolean): void {
    const s = layout.cellSize;
    const t = age / HEAL_MS;
    const alpha = 1 - t * t;
    const { x, y } = cellCenter(layout, from);
    this.#effects.lineStyle(s * 0.06, HEAL_COLOR, 0.8 * alpha).strokeCircle(x, y, radius * s * (moving ? Math.min(1, 0.3 + t * 1.6) : 1));
    for (const cell of to) {
      const center = cellCenter(layout, cell);
      const top = center.y - s * (0.45 + (moving ? t * 0.35 : 0));
      this.#drawHeart(center.x, top, s * 0.17, 0xfffaf0, alpha);
      this.#drawHeart(center.x, top, s * 0.115, HEAL_COLOR, alpha);
    }
  }

  #drawHeart(x: number, y: number, r: number, color: number, alpha: number): void {
    this.#effects.fillStyle(color, alpha)
      .fillCircle(x - r * 0.5, y - r * 0.3, r * 0.6).fillCircle(x + r * 0.5, y - r * 0.3, r * 0.6)
      .fillTriangle(x - r * 1.05, y - r * 0.05, x + r * 1.05, y - r * 0.05, x, y + r * 1.1);
  }

  /** 魔法の演出。部品の絵は使い回し、足りないときだけ増やす。 */
  #drawSpells(layout: BoardLayout, moving: boolean, aiming: boolean): void {
    const s = layout.cellSize;
    let used = 0;
    this.#shake = { x: 0, y: 0 };
    for (const { kind, cell, age, windAt } of this.#spells) {
      const center = cellCenter(layout, cell);
      const { stamps, ring, shade, shake } = spellFrame(kind, age, moving, windAt, center.y / s);
      this.#shake = { x: this.#shake.x + shake.x * s, y: this.#shake.y + shake.y * s };
      if (shade > 0) this.#effects.fillStyle(0x2b2a1e, 0.35).fillEllipse(center.x, center.y + s * 0.2, shade * s * 2, shade * s * 1.2);
      if (ring) {
        const { fill, line } = SPELL_COLOR[kind];
        this.#effects.fillStyle(fill, 0.4 * ring.alpha).fillCircle(center.x, center.y, ring.radius * s);
        this.#effects.lineStyle(s * 0.1, line, ring.alpha).strokeCircle(center.x, center.y, ring.radius * s);
      }
      for (const { piece, x, y, scale, turn, alpha, under } of stamps) {
        const image = this.#pieces[used] ??= this.#scene.add.image(0, 0, pieceKey(piece));
        used++;
        if (image.texture.key !== pieceKey(piece)) image.setTexture(pieceKey(piece));
        image.setPosition(center.x + x * s, center.y + y * s).setScale(scale).setRotation(turn)
          .setAlpha(aiming && !under ? alpha * AIMING_ALPHA : alpha)
          .setDepth(under ? UNDER_ENEMIES : OVER_EFFECTS).setVisible(true);
      }
    }
    for (const image of this.#pieces.slice(used)) image.setVisible(false);
  }

  /** 倒した敵を、少し跳ねさせてから消す。スイカで倒した敵は、着地するまで残す。 */
  #drawFallen(layout: BoardLayout, elapsedMs: number, moving: boolean): void {
    const s = layout.cellSize;
    this.#fallen = this.#fallen.filter((fallen) => {
      fallen.age += elapsedMs;
      if (fallen.age < FALLEN_MS) return true;
      fallen.sprite?.destroy();
      return false;
    });
    for (const fallen of this.#fallen) {
      const { look, path, wait, age } = fallen;
      const waiting = age < 0 ? -age / wait : 0;
      const center = cellCenter(layout, positionOnPath(path, fallen.progress + (look.progress - fallen.progress) * waiting));
      const [x, y] = [center.x, center.y - look.rise * s];
      const t = Math.max(0, age / FALLEN_MS);
      fallen.sprite ??= this.#scene.add.image(0, 0, look.key).setFlipX(look.left).setRotation(look.turn).setDepth(look.depth);
      const { sprite } = fallen;
      sprite.setPosition(x, moving ? y - t * s * 0.3 : y).setAlpha(1 - t * t);
      if (!moving || t === 0) continue;
      sprite.setScale(t < 0.3 ? 1 + t * 0.6 : (1.18 * (1 - t)) / 0.7);
      for (let n = 0; n < 5; n++) {
        const angle = (n * Math.PI * 2) / 5 - Math.PI / 2;
        const reach = s * (0.2 + t * 0.4);
        this.#effects.fillStyle(0xfffaf0, 0.9 * (1 - t)).fillCircle(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach, s * 0.07);
      }
    }
  }

  #drawEnemy(layout: BoardLayout, battle: BattleState, enemy: Enemy, rank: number, place: Place, bar: boolean, blown: boolean): void {
    const { path } = battle;
    const { kind, hp: maxHp } = spawnOf(battle.wave, enemy.id);
    const s = layout.cellSize;
    const { progress } = place;
    const { x, y } = cellCenter(layout, place);
    const phase = (progress / UNITS_PER_CELL) * Math.PI * 2 + enemy.id;
    const { lift, tilt } = gait(kind, phase);
    const boss = isBoss(battle.wave, enemy);
    const charging = isCharging(battle.wave, enemy);
    const burrowed = isBurrowed(battle, enemy);
    const sliding = isSliding(battle, enemy);
    const frozen = isFrozen(battle, enemy);
    // 土の山と、滑っている敵は跳ねない。
    const hop = burrowed || sliding ? 0 : this.#hops.get(enemy.id)!;
    const key = enemyKey(kind, frozen ? 'frozen' : isChilled(battle, enemy) ? 'chilled' : 'normal', charging || burrowed || sliding || enemy.dodged === true || isCalling(battle, enemy));
    let sprite = this.#sprites.get(enemy.id);
    if (!sprite) {
      sprite = this.#scene.add.image(0, 0, key);
      this.#sprites.set(enemy.id, sprite);
    }
    // つむじ風で戻る間は、浮いて回る。重いボスは浮くだけにする。
    const blow = blown ? this.#pushBack.blow(enemy.id) : 0;
    const rise = footRise(kind) + lift * hop + Math.sin(Math.PI * blow) * (boss ? 0.15 : 0.35);
    // 先頭の敵が隠れないように手前へ描く。追い抜くと前後が入れ替わる。盤面(0)と効果(2)の間に収める。
    const depth = 1 - rank / 1000;
    // 絵は右向きに描いてある。
    const left = facesLeft(path, progress);
    const turn = (left ? -tilt : tilt) * hop + (boss ? 0 : blow * Math.PI * 2);
    sprite.setPosition(x, y - rise * s).setDepth(depth).setFlipX(left).setRotation(turn);
    this.#last.set(enemy.id, { key, progress, rise, left, turn, depth, frozen });
    if (sprite.texture.key !== key) sprite.setTexture(key);

    // 密集すると顔が隠れるので、HPは傷ついた敵の一部だけに出す。
    if (!bar && !boss) return;
    const width = s * (boss ? 1.5 : BAR.width);
    const height = s * (boss ? 0.18 : BAR.height);
    const top = boss ? y - s * (kind === 'swan' ? 1.28 : 0.98) : y + s * (BAR.y - BAR.height / 2);
    this.#gauges.fillStyle(0x3d2b1f, 0.9).fillRect(x - width / 2 - 1, top - 1, width + 2, height + 2);
    this.#gauges.fillStyle(burrowed ? BURROWED_COLOR : HP_COLOR, 1).fillRect(x - width / 2, top, (width * enemy.hp) / maxHp, height);
    if (!boss) return;
    // 突進が始まる、半分の位置に印を付ける。
    if (ENEMIES[kind].boss?.chargeSpeed) this.#gauges.fillStyle(0xfff4d2, 1).fillRect(x - 1, top, 2, height);
    // 子を呼ぶ割合にも、同じ印を付ける。
    for (const percent of ENEMIES[kind].boss?.call?.at ?? []) this.#gauges.fillStyle(0xfff4d2, 1).fillRect(x - width / 2 + (width * percent) / 100 - 1, top, 2, height);
    if (charging && !frozen) this.#drawDust(layout, path, progress);
    const soon = ticksToBurrow(battle, enemy);
    if (soon && soon <= DIG_WARNING) this.#drawSoil(layout, { x, y }, 1 - soon / DIG_WARNING);
  }

  /** もうすぐ潜るボスの足元に盛り上がる土。grown は0から1。動きを減らす設定でも分かるように、大きさだけで伝える。 */
  #drawSoil(layout: BoardLayout, { x, y }: Point, grown: number): void {
    const s = layout.cellSize;
    for (const [dx, size, color] of [[-0.55, 0.15, 0x6e452d], [0.55, 0.15, 0x6e452d], [-0.3, 0.2, 0x8a5a3c], [0.3, 0.2, 0x8a5a3c], [0, 0.22, 0xab7850]] as const) {
      this.#effects.fillStyle(color, 1).fillCircle(x + dx * s, y + s * 0.36, s * size * (0.4 + 0.6 * grown));
    }
  }

  /** 突進するボスの後ろに上がる土ぼこり。 */
  #drawDust(layout: BoardLayout, path: readonly Cell[], progress: number): void {
    const s = layout.cellSize;
    for (const [back, size] of [[0.8, 0.16], [1.1, 0.12], [1.4, 0.08]] as const) {
      const { x, y } = cellCenter(layout, positionOnPath(path, progress - back * UNITS_PER_CELL));
      this.#effects.fillStyle(0xfff0d0, 0.75).fillCircle(x, y + s * 0.25, s * size);
    }
  }

  #drawArrow(layout: BoardLayout, { shot, age }: FlyingArrow): void {
    const s = layout.cellSize;
    const from = cellCenter(layout, shot.from);
    const to = cellCenter(layout, shot.to);
    const startY = from.y - s * 0.25;
    const length = Math.hypot(to.x - from.x, to.y - startY) || 1;
    const head = Math.min(1, (age / ARROW_FLIGHT_MS) * 1.1);
    const tail = Math.max(0, head - (s * 0.6) / length);
    const point = (t: number) => ({ x: from.x + (to.x - from.x) * t, y: startY + (to.y - startY) * t });
    const a = point(tail);
    const b = point(head);
    if (shot.kind === 'cannon') {
      this.#effects.fillStyle(0xfff0c0, 0.7).fillCircle(a.x, a.y, s * 0.09);
      this.#drawPaperBall(b.x, b.y, s * 0.14, 0xf08a2c);
      this.#effects.fillStyle(0x4f7a35, 1).fillCircle(b.x, b.y - s * 0.13, s * 0.05);
      return;
    }
    if (shot.kind === 'frost') {
      this.#effects.fillStyle(0xd6f1ff, 0.7).fillCircle(a.x, a.y, s * 0.08);
      this.#drawPaperBall(b.x, b.y, s * 0.12, 0x5fb4e6);
      return;
    }
    if (shot.kind === 'pea') {
      this.#drawPaperBall(b.x, b.y, s * 0.06, 0x8dbb2f);
      return;
    }
    this.#effects.lineStyle(s * 0.05, 0xffffff, 0.7).lineBetween(a.x, a.y, b.x, b.y);
    this.#drawPaperBall(b.x, b.y, s * 0.09, 0xb9713a);
    this.#effects.fillStyle(0x6b4329, 1).fillCircle(b.x, b.y - s * 0.05, s * 0.06);
  }

  /** 白い縁の付いた、飛んでいる弾。 */
  #drawPaperBall(x: number, y: number, radius: number, color: number): void {
    this.#effects.fillStyle(0xfffaf0, 1).fillCircle(x, y, radius * 1.35);
    this.#effects.fillStyle(color, 1).fillCircle(x, y, radius);
  }

  /** 絵を消す。演出の進み具合は残すので、次に描くときに作り直せる。 */
  #removeSprites(): void {
    for (const sprite of this.#sprites.values()) sprite.destroy();
    this.#sprites.clear();
    for (const fallen of this.#fallen) {
      fallen.sprite?.destroy();
      fallen.sprite = null;
    }
    for (const image of this.#pieces) image.destroy();
    this.#pieces = [];
  }
}
