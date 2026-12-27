import * as Phaser from 'phaser';
import {
  GOBLIN, METEOR, UNITS_PER_CELL, enemySpeed, positionOnPath, type BattleState, type Enemy, type Shot,
} from '../core/battle';
import type { Cell } from '../core/grid';
import type { BattleUpdate } from '../core/session';
import { drawGoblin } from './boardArt';
import { cellCenter, type BoardLayout } from './boardLayout';

const GOBLIN_KEY = 'goblin';
/** 氷の壁のそばで遅くなっている敵。 */
const CHILLED_KEY = 'goblin-chilled';
const ARROW_FLIGHT_MS = 180;
const BLAST_MS = 420;

interface FlyingArrow {
  readonly shot: Shot;
  age: number;
}

interface Blast {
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
    for (const key of [GOBLIN_KEY, CHILLED_KEY]) scene.textures.createCanvas(key, 1, 1);
    this.#effects = scene.add.graphics().setDepth(2);
  }

  /** マスの大きさに合わせて敵の絵を描き直す。 */
  relayout(layout: BoardLayout): void {
    this.#removeSprites();
    for (const key of [GOBLIN_KEY, CHILLED_KEY]) {
      const texture = this.#scene.textures.get(key) as Phaser.Textures.CanvasTexture;
      texture.setSize(layout.cellSize, layout.cellSize);
      texture.context.clearRect(0, 0, layout.cellSize, layout.cellSize);
      drawGoblin(texture.context, layout.cellSize, key === CHILLED_KEY);
      texture.refresh();
    }
  }

  addEffects({ shots, blasts }: BattleUpdate): void {
    for (const shot of shots) this.#arrows.push({ shot, age: 0 });
    for (const cell of blasts) this.#blasts.push({ cell, age: 0 });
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
    for (const enemy of battle.enemies) this.#drawEnemy(layout, battle, enemy, fraction, bob);

    this.#arrows = this.#arrows.filter((arrow) => (arrow.age += elapsedMs) < ARROW_FLIGHT_MS);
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
  #drawBlast(layout: BoardLayout, { cell, age }: Blast, moving: boolean): void {
    const s = layout.cellSize;
    const { x, y } = cellCenter(layout, cell);
    const t = age / BLAST_MS;
    const radius = METEOR.radius * s * (moving ? Math.min(1, 0.5 + t * 1.5) : 1);
    const alpha = 1 - t;
    this.#effects.fillStyle(0xf26a2e, 0.65 * alpha).fillCircle(x, y, radius);
    this.#effects.fillStyle(0xffd36b, 0.8 * alpha).fillCircle(x, y, radius * 0.55);
    this.#effects.lineStyle(s * 0.12, 0x9c2f16, alpha).strokeCircle(x, y, radius);
  }

  #drawEnemy(layout: BoardLayout, battle: BattleState, enemy: Enemy, fraction: number, bob: boolean): void {
    const { path, wave: { hp: maxHp } } = battle;
    const s = layout.cellSize;
    const speed = enemySpeed(battle, enemy);
    const progress = enemy.progress + speed * fraction;
    const { x, y } = cellCenter(layout, positionOnPath(path, progress));
    const phase = (progress / UNITS_PER_CELL) * Math.PI * 4 + enemy.id;
    const lift = bob ? Math.abs(Math.sin(phase)) * s * 0.08 : 0;

    let sprite = this.#sprites.get(enemy.id);
    if (!sprite) {
      // 後から出た敵を奥に描き、先頭の敵が隠れないようにする。
      sprite = this.#scene.add.image(0, 0, GOBLIN_KEY).setDepth(1 - enemy.id / 1000);
      this.#sprites.set(enemy.id, sprite);
    }
    sprite.setPosition(x, y - lift);
    const key = speed < GOBLIN.speed ? CHILLED_KEY : GOBLIN_KEY;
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
    this.#effects.lineStyle(s * 0.09, 0x4a2c17, 1).lineBetween(a.x, a.y, b.x, b.y);
    this.#effects.fillStyle(0xfff4d2, 1).fillCircle(b.x, b.y, s * 0.07);
  }

  #removeSprites(): void {
    for (const sprite of this.#sprites.values()) sprite.destroy();
    this.#sprites.clear();
  }
}
