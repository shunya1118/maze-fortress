import type * as Phaser from 'phaser';
import {
  BLIZZARD, CANNON, ENEMIES, FROST, METEOR, SPELLS, TORNADO, UNITS_PER_CELL, enemySpeed, isBoss, isCharging, isChilled, isFrozen, positionOnPath,
  type BattleState, type Cast, type Enemy, type EnemyKind, type Shot, type SpellKind,
} from '../core/battle';
import type { Cell } from '../core/grid';
import type { BattleUpdate } from '../core/session';
import { ENEMY_LOOKS, drawEnemy, type EnemyLook } from './boardArt';
import { cellCenter, type BoardLayout } from './boardLayout';
import { PushBack, drawOrder, facesLeft } from './enemyView';

const ENEMY_KINDS = Object.keys(ENEMIES) as EnemyKind[];
/** 敵の絵の名前。 */
const enemyKey = (kind: EnemyKind, look: EnemyLook, charging: boolean) => `${kind}-${charging ? 'charge-' : ''}${look}`;
/** 用意する絵の組み合わせ。突進する絵はボスだけにある。 */
const ENEMY_ART = ENEMY_KINDS.flatMap((kind) =>
  (ENEMIES[kind].boss ? [false, true] : [false]).flatMap((charging) =>
    ENEMY_LOOKS.map((look) => ({ kind, look, charging, key: enemyKey(kind, look, charging) }))));
/** ボスの絵の大きさ。単位はマス。 */
const BOSS_SIZE = 1.7;
const artSize = (kind: EnemyKind) => (ENEMIES[kind].boss ? BOSS_SIZE : 1);
/** 魔法の範囲を示す色。目標選びと、停止中に唱えた後の表示で同じにする。 */
export const SPELL_COLOR: Readonly<Record<SpellKind, { fill: number; line: number }>> = {
  meteor: { fill: 0xf08a3c, line: 0xb3401e },
  blizzard: { fill: 0x9fdcff, line: 0x2a6fb5 },
  tornado: { fill: 0xc4f0d8, line: 0x1f7a55 },
};
export const BOSS_MARK_COLOR = 0xe0001b;
const ARROW_FLIGHT_MS = 180;
const BLAST_MS = 420;
/** 広がる大きさ。効果の範囲と同じにする。 */
const BLAST_RADIUS = {
  meteor: METEOR.radius, blizzard: BLIZZARD.radius, tornado: TORNADO.radius, cannon: CANNON.radius, frost: FROST.radius,
} as const;

interface FlyingArrow {
  readonly shot: Shot;
  age: number;
}

interface Blast {
  readonly kind: keyof typeof BLAST_RADIUS;
  readonly cell: Cell;
  age: number;
}

/** 敵、HP、塔の攻撃、魔法の表示。計算結果を読むだけで、戦闘の状態は変えない。 */
export class BattleView {
  readonly #scene: Phaser.Scene;
  readonly #effects: Phaser.GameObjects.Graphics;
  readonly #sprites = new Map<number, Phaser.GameObjects.Image>();
  readonly #pushBack = new PushBack();
  #arrows: FlyingArrow[] = [];
  #blasts: Blast[] = [];

  constructor(scene: Phaser.Scene) {
    this.#scene = scene;
    for (const { key } of ENEMY_ART) scene.textures.createCanvas(key, 1, 1);
    this.#effects = scene.add.graphics().setDepth(2);
  }

  /** マスの大きさに合わせて敵の絵を描き直す。 */
  relayout(layout: BoardLayout): void {
    this.#removeSprites();
    for (const { kind, look, charging, key } of ENEMY_ART) {
      const size = Math.round(layout.cellSize * artSize(kind));
      const texture = this.#scene.textures.get(key) as Phaser.Textures.CanvasTexture;
      texture.setSize(size, size);
      texture.context.clearRect(0, 0, size, size);
      drawEnemy(texture.context, size, kind, look, charging);
      texture.refresh();
    }
  }

  addEffects({ shots, blasts }: BattleUpdate): void {
    for (const shot of shots) this.#arrows.push({ shot, age: 0 });
    for (const { kind, cell } of blasts) this.#blasts.push({ kind, cell, age: 0 });
  }

  clear(): void {
    this.#removeSprites();
    this.#pushBack.clear();
    this.#arrows = [];
    this.#blasts = [];
    this.#effects.clear();
  }

  /**
   * fraction は次の刻みまでの進み具合。刻みの間も敵を滑らかに動かす。
   * slide が false なら、押し戻された敵を滑らせずに、計算と同じ位置へすぐに出す。
   * aiming は魔法の目標を選んでいるか。ボスの絵は中心より上にあるので、当たる位置の印を出す。
   */
  draw(
    layout: BoardLayout, battle: BattleState, fraction: number, elapsedMs: number, bob: boolean,
    { slide, aiming }: { readonly slide: boolean; readonly aiming: boolean },
  ): void {
    this.#effects.clear();
    const alive = new Set(battle.enemies.map(({ id }) => id));
    for (const [id, sprite] of this.#sprites) {
      if (alive.has(id)) continue;
      sprite.destroy();
      this.#sprites.delete(id);
    }
    this.#pushBack.update(battle.enemies, slide ? elapsedMs : Infinity);
    // HPバーは同じ面に描き重ねるので、奥の敵から描いて、手前の敵のバーを残す。
    const order = drawOrder(battle.enemies);
    for (let rank = order.length - 1; rank >= 0; rank--) {
      this.#drawEnemy(layout, battle, order[rank]!, rank, fraction, bob);
    }

    if (aiming) this.#drawBossMarks(layout, battle, fraction);

    this.#arrows = this.#arrows.filter((arrow) => {
      arrow.age += elapsedMs;
      if (arrow.age < ARROW_FLIGHT_MS) return true;
      // 砲弾と氷は、着いたところで広がる。
      const { kind, to } = arrow.shot;
      if (kind !== 'archer') this.#blasts.push({ kind, cell: to, age: 0 });
      return false;
    });
    for (const arrow of this.#arrows) this.#drawArrow(layout, arrow);

    // 停止中に唱えた魔法は、再開するまで目標だけを示す。
    for (const cast of battle.pendingSpells) this.#drawTarget(layout, cast);
    this.#blasts = this.#blasts.filter((blast) => (blast.age += elapsedMs) < BLAST_MS);
    for (const blast of this.#blasts) this.#drawBlast(layout, blast, bob);
  }

  /** 魔法が当たるかを決める、ボスの中心。絵が滑っている間も、計算の位置に出す。 */
  #drawBossMarks(layout: BoardLayout, battle: BattleState, fraction: number): void {
    const s = layout.cellSize;
    for (const enemy of battle.enemies) {
      if (!isBoss(battle.wave, enemy)) continue;
      const progress = enemy.progress + enemySpeed(battle, enemy) * fraction;
      const { x, y } = cellCenter(layout, positionOnPath(battle.path, progress));
      this.#effects.fillStyle(0x2b1a10, 1).fillCircle(x, y, s * 0.17);
      this.#effects.fillStyle(0xffffff, 1).fillCircle(x, y, s * 0.13);
      this.#effects.fillStyle(BOSS_MARK_COLOR, 1).fillCircle(x, y, s * 0.07);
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
    if (kind === 'blizzard') {
      this.#effects.fillStyle(0xe4f6ff, 0.7 * alpha).fillCircle(x, y, radius);
      this.#effects.lineStyle(s * 0.12, 0x2a6fb5, alpha).strokeCircle(x, y, radius);
      this.#drawFlake(x, y, radius * 0.85, s * 0.1, 0x2a6fb5, alpha);
      return;
    }
    if (kind === 'tornado') {
      this.#effects.fillStyle(0xe2f7ea, 0.6 * alpha).fillCircle(x, y, radius);
      this.#drawSwirl(x, y, radius, s * 0.12, moving ? t * Math.PI * 2 : 0, alpha);
      return;
    }
    if (kind === 'frost') {
      this.#effects.fillStyle(0xbfe6ff, 0.4 * alpha).fillCircle(x, y, radius);
      this.#drawFlake(x, y, radius * 0.9, s * 0.06, 0x3f86d8, 0.9 * alpha);
      return;
    }
    if (kind === 'cannon') {
      // 何度も撃つので、敵が隠れないように薄くする。
      this.#effects.fillStyle(0xfff0c0, 0.35 * alpha).fillCircle(x, y, radius);
      this.#effects.lineStyle(s * 0.07, 0x5b5f69, 0.8 * alpha).strokeCircle(x, y, radius);
      return;
    }
    this.#effects.fillStyle(0xf26a2e, 0.65 * alpha).fillCircle(x, y, radius);
    this.#effects.fillStyle(0xffd36b, 0.8 * alpha).fillCircle(x, y, radius * 0.55);
    this.#effects.lineStyle(s * 0.12, 0x9c2f16, alpha).strokeCircle(x, y, radius);
  }

  /** 半径の違う3つの弧で渦を描く。 */
  #drawSwirl(x: number, y: number, radius: number, width: number, turn: number, alpha: number): void {
    this.#effects.lineStyle(width, 0x1f7a55, alpha);
    for (let n = 1; n <= 3; n++) {
      const start = turn * (4 - n) + n * 2;
      this.#effects.beginPath().arc(x, y, (radius * n) / 3, start, start + Math.PI * 1.4).strokePath();
    }
  }

  /** 6本の線で雪の結晶を描く。 */
  #drawFlake(x: number, y: number, radius: number, width: number, color: number, alpha: number): void {
    this.#effects.lineStyle(width, color, alpha);
    for (let n = 0; n < 3; n++) {
      const dx = Math.cos((n * Math.PI) / 3 + Math.PI / 6) * radius;
      const dy = Math.sin((n * Math.PI) / 3 + Math.PI / 6) * radius;
      this.#effects.lineBetween(x - dx, y - dy, x + dx, y + dy);
    }
  }

  #drawEnemy(layout: BoardLayout, battle: BattleState, enemy: Enemy, rank: number, fraction: number, bob: boolean): void {
    const { path } = battle;
    const { kind, hp: maxHp } = battle.wave.spawns[enemy.id]!;
    const s = layout.cellSize;
    const progress = enemy.progress + enemySpeed(battle, enemy) * fraction + this.#pushBack.offset(enemy.id);
    const { x, y } = cellCenter(layout, positionOnPath(path, progress));
    const phase = (progress / UNITS_PER_CELL) * Math.PI * 4 + enemy.id;
    const lift = bob ? Math.abs(Math.sin(phase)) * s * 0.08 : 0;

    const boss = isBoss(battle.wave, enemy);
    const charging = isCharging(battle.wave, enemy);
    const frozen = isFrozen(battle, enemy);
    const key = enemyKey(kind, frozen ? 'frozen' : isChilled(battle, enemy) ? 'chilled' : 'normal', charging);
    let sprite = this.#sprites.get(enemy.id);
    if (!sprite) {
      sprite = this.#scene.add.image(0, 0, key);
      this.#sprites.set(enemy.id, sprite);
    }
    // 大きな絵は、足元がほかの敵とそろうように持ち上げる。
    const rise = (artSize(kind) - 1) * 0.36 * s;
    sprite.setPosition(x, y - rise - lift);
    // 先頭の敵が隠れないように手前へ描く。追い抜くと前後が入れ替わる。盤面(0)と効果(2)の間に収める。
    sprite.setDepth(1 - rank / 1000);
    // 絵は右向きに描いてある。
    sprite.setFlipX(facesLeft(path, progress));
    if (sprite.texture.key !== key) sprite.setTexture(key);

    // 密集すると顔が隠れるので、HPは傷ついた敵だけに出す。
    if (enemy.hp === maxHp && !boss) return;
    const width = s * (boss ? 1.5 : 0.6);
    const height = s * (boss ? 0.18 : 0.1);
    const top = y - s * (boss ? 1.12 : 0.56);
    this.#effects.fillStyle(0x3d2b1f, 0.9).fillRect(x - width / 2 - 1, top - 1, width + 2, height + 2);
    this.#effects.fillStyle(0xe25b45, 1).fillRect(x - width / 2, top, (width * enemy.hp) / maxHp, height);
    if (!boss) return;
    // 突進が始まる、半分の位置に印を付ける。
    this.#effects.fillStyle(0xfff4d2, 1).fillRect(x - 1, top, 2, height);
    if (charging && !frozen) this.#drawDust(layout, path, progress);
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
      this.#effects.fillStyle(0x2b2d33, 1).fillCircle(b.x, b.y, s * 0.13);
      return;
    }
    if (shot.kind === 'frost') {
      this.#effects.fillStyle(0xd6f1ff, 0.7).fillCircle(a.x, a.y, s * 0.08);
      this.#effects.fillStyle(0xffffff, 0.9).fillCircle(b.x, b.y, s * 0.13);
      this.#drawFlake(b.x, b.y, s * 0.17, s * 0.05, 0x3f86d8, 1);
      return;
    }
    this.#effects.lineStyle(s * 0.09, 0x4a2c17, 1).lineBetween(a.x, a.y, b.x, b.y);
    this.#effects.fillStyle(0xfff4d2, 1).fillCircle(b.x, b.y, s * 0.07);
  }

  #removeSprites(): void {
    for (const sprite of this.#sprites.values()) sprite.destroy();
    this.#sprites.clear();
  }
}
