import * as Phaser from 'phaser';
import {
  CANNON, ENEMIES, METEOR, UNITS_PER_CELL, enemySpeed, isChilled, positionOnPath,
  type BattleState, type Enemy, type EnemyKind, type Shot,
} from '../core/battle';
import type { Cell } from '../core/grid';
import type { BattleUpdate } from '../core/session';
import { drawEnemy } from './boardArt';
import { cellCenter, type BoardLayout } from './boardLayout';
import { drawOrder, facesLeft } from './enemyView';

const ENEMY_KINDS = Object.keys(ENEMIES) as EnemyKind[];
/** 敵の絵の名前。chilled は、氷の壁のそばで遅くなっている絵。 */
const enemyKey = (kind: EnemyKind, chilled: boolean) => `${kind}${chilled ? '-chilled' : ''}`;
const ARROW_FLIGHT_MS = 180;
const BLAST_MS = 420;

interface FlyingArrow {
  readonly shot: Shot;
  age: number;
}

interface Blast {
  readonly kind: 'meteor' | 'shell';
  readonly cell: Cell;
  age: number;
}

/** 敵、HP、矢、メテオの表示。計算結果を読むだけで、戦闘の状態は変えない。 */
export class BattleView {
  readonly #scene: Phaser.Scene;
  readonly #effects: Phaser.GameObjects.Graphics;
  readonly #sprites = new Map<number, Phaser.GameObjects.Image>();
  #arrows: FlyingArrow[] = [];
  #blasts: Blast[] = [];

  constructor(scene: Phaser.Scene) {
    this.#scene = scene;
    for (const kind of ENEMY_KINDS) {
      for (const chilled of [false, true]) scene.textures.createCanvas(enemyKey(kind, chilled), 1, 1);
    }
    this.#effects = scene.add.graphics().setDepth(2);
  }

  /** マスの大きさに合わせて敵の絵を描き直す。 */
  relayout(layout: BoardLayout): void {
    this.#removeSprites();
    for (const kind of ENEMY_KINDS) {
      for (const chilled of [false, true]) {
        const texture = this.#scene.textures.get(enemyKey(kind, chilled)) as Phaser.Textures.CanvasTexture;
        texture.setSize(layout.cellSize, layout.cellSize);
        texture.context.clearRect(0, 0, layout.cellSize, layout.cellSize);
        drawEnemy(texture.context, layout.cellSize, kind, chilled);
        texture.refresh();
      }
    }
  }

  addEffects({ shots, blasts }: BattleUpdate): void {
    for (const shot of shots) this.#arrows.push({ shot, age: 0 });
    for (const cell of blasts) this.#blasts.push({ kind: 'meteor', cell, age: 0 });
  }

  clear(): void {
    this.#removeSprites();
    this.#arrows = [];
    this.#blasts = [];
    this.#effects.clear();
  }

  /** fraction は次の刻みまでの進み具合。刻みの間も敵を滑らかに動かす。 */
  draw(layout: BoardLayout, battle: BattleState, fraction: number, elapsedMs: number, bob: boolean): void {
    this.#effects.clear();
    const alive = new Set(battle.enemies.map(({ id }) => id));
    for (const [id, sprite] of this.#sprites) {
      if (alive.has(id)) continue;
      sprite.destroy();
      this.#sprites.delete(id);
    }
    drawOrder(battle.enemies).forEach((enemy, rank) => this.#drawEnemy(layout, battle, enemy, rank, fraction, bob));

    this.#arrows = this.#arrows.filter((arrow) => {
      arrow.age += elapsedMs;
      if (arrow.age < ARROW_FLIGHT_MS) return true;
      // 砲弾は、着いたところで破裂する。
      if (arrow.shot.kind === 'cannon') this.#blasts.push({ kind: 'shell', cell: arrow.shot.to, age: 0 });
      return false;
    });
    for (const arrow of this.#arrows) this.#drawArrow(layout, arrow);

    // 停止中に唱えたメテオは、再開するまで目標だけを示す。
    for (const cell of battle.pendingMeteors) this.#drawTarget(layout, cell);
    this.#blasts = this.#blasts.filter((blast) => (blast.age += elapsedMs) < BLAST_MS);
    for (const blast of this.#blasts) this.#drawBlast(layout, blast, bob);
  }

  #drawTarget(layout: BoardLayout, cell: Cell): void {
    const { x, y } = cellCenter(layout, cell);
    const radius = METEOR.radius * layout.cellSize;
    this.#effects.fillStyle(0xf08a3c, 0.35).fillCircle(x, y, radius);
    this.#effects.lineStyle(layout.cellSize * 0.08, 0xb3401e, 1).strokeCircle(x, y, radius);
  }

  /** 効果の範囲いっぱいに広がって消える。動きを減らす設定では、広がらずに消える。 */
  #drawBlast(layout: BoardLayout, { kind, cell, age }: Blast, moving: boolean): void {
    const s = layout.cellSize;
    const { x, y } = cellCenter(layout, cell);
    const t = age / BLAST_MS;
    const radius = (kind === 'meteor' ? METEOR : CANNON).radius * s * (moving ? Math.min(1, 0.5 + t * 1.5) : 1);
    const alpha = 1 - t;
    if (kind === 'shell') {
      // 何度も撃つので、敵が隠れないように薄くする。
      this.#effects.fillStyle(0xfff0c0, 0.35 * alpha).fillCircle(x, y, radius);
      this.#effects.lineStyle(s * 0.07, 0x5b5f69, 0.8 * alpha).strokeCircle(x, y, radius);
      return;
    }
    this.#effects.fillStyle(0xf26a2e, 0.65 * alpha).fillCircle(x, y, radius);
    this.#effects.fillStyle(0xffd36b, 0.8 * alpha).fillCircle(x, y, radius * 0.55);
    this.#effects.lineStyle(s * 0.12, 0x9c2f16, alpha).strokeCircle(x, y, radius);
  }

  #drawEnemy(layout: BoardLayout, battle: BattleState, enemy: Enemy, rank: number, fraction: number, bob: boolean): void {
    const { path } = battle;
    const { kind, hp: maxHp } = battle.wave.spawns[enemy.id]!;
    const s = layout.cellSize;
    const progress = enemy.progress + enemySpeed(battle, enemy) * fraction;
    const { x, y } = cellCenter(layout, positionOnPath(path, progress));
    const phase = (progress / UNITS_PER_CELL) * Math.PI * 4 + enemy.id;
    const lift = bob ? Math.abs(Math.sin(phase)) * s * 0.08 : 0;

    const key = enemyKey(kind, isChilled(battle, enemy));
    let sprite = this.#sprites.get(enemy.id);
    if (!sprite) {
      sprite = this.#scene.add.image(0, 0, key);
      this.#sprites.set(enemy.id, sprite);
    }
    sprite.setPosition(x, y - lift);
    // 先頭の敵が隠れないように手前へ描く。追い抜くと前後が入れ替わる。盤面(0)と効果(2)の間に収める。
    sprite.setDepth(1 - rank / 1000);
    // 絵は右向きに描いてある。
    sprite.setFlipX(facesLeft(path, progress));
    if (sprite.texture.key !== key) sprite.setTexture(key);

    // 密集すると顔が隠れるので、HPは傷ついた敵だけに出す。
    if (enemy.hp === maxHp) return;
    const width = s * 0.6;
    const top = y - s * 0.56;
    this.#effects.fillStyle(0x3d2b1f, 0.9).fillRect(x - width / 2 - 1, top - 1, width + 2, s * 0.1 + 2);
    this.#effects.fillStyle(0xe25b45, 1).fillRect(x - width / 2, top, (width * enemy.hp) / maxHp, s * 0.1);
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
    this.#effects.lineStyle(s * 0.09, 0x4a2c17, 1).lineBetween(a.x, a.y, b.x, b.y);
    this.#effects.fillStyle(0xfff4d2, 1).fillCircle(b.x, b.y, s * 0.07);
  }

  #removeSprites(): void {
    for (const sprite of this.#sprites.values()) sprite.destroy();
    this.#sprites.clear();
  }
}
