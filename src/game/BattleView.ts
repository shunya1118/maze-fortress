import * as Phaser from 'phaser';
import {
  GOBLIN, UNITS_PER_CELL, positionOnPath, type BattleState, type Enemy, type Shot,
} from '../core/battle';
import type { Cell } from '../core/grid';
import { drawGoblin } from './boardArt';
import { cellCenter, type BoardLayout } from './boardLayout';

const GOBLIN_KEY = 'goblin';
const ARROW_FLIGHT_MS = 180;

interface FlyingArrow {
  readonly shot: Shot;
  age: number;
}

/** 敵、HP、矢の表示。計算結果を読むだけで、戦闘の状態は変えない。 */
export class BattleView {
  readonly #scene: Phaser.Scene;
  readonly #effects: Phaser.GameObjects.Graphics;
  readonly #sprites = new Map<number, Phaser.GameObjects.Image>();
  #arrows: FlyingArrow[] = [];

  constructor(scene: Phaser.Scene) {
    this.#scene = scene;
    scene.textures.createCanvas(GOBLIN_KEY, 1, 1);
    this.#effects = scene.add.graphics().setDepth(2);
  }

  /** マスの大きさに合わせて敵の絵を描き直す。 */
  relayout(layout: BoardLayout): void {
    this.#removeSprites();
    const texture = this.#scene.textures.get(GOBLIN_KEY) as Phaser.Textures.CanvasTexture;
    texture.setSize(layout.cellSize, layout.cellSize);
    texture.context.clearRect(0, 0, layout.cellSize, layout.cellSize);
    drawGoblin(texture.context, layout.cellSize);
    texture.refresh();
  }

  addShots(shots: readonly Shot[]): void {
    for (const shot of shots) this.#arrows.push({ shot, age: 0 });
  }

  clear(): void {
    this.#removeSprites();
    this.#arrows = [];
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
    for (const enemy of battle.enemies) this.#drawEnemy(layout, battle.path, enemy, fraction, bob);

    this.#arrows = this.#arrows.filter((arrow) => (arrow.age += elapsedMs) < ARROW_FLIGHT_MS);
    for (const arrow of this.#arrows) this.#drawArrow(layout, arrow);
  }

  #drawEnemy(layout: BoardLayout, path: readonly Cell[], enemy: Enemy, fraction: number, bob: boolean): void {
    const s = layout.cellSize;
    const progress = enemy.progress + GOBLIN.speed * fraction;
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

    // 密集すると顔が隠れるので、HPは傷ついた敵だけに出す。
    if (enemy.hp === GOBLIN.maxHp) return;
    const width = s * 0.6;
    const top = y - s * 0.56;
    this.#effects.fillStyle(0x3d2b1f, 0.9).fillRect(x - width / 2 - 1, top - 1, width + 2, s * 0.1 + 2);
    this.#effects.fillStyle(0xe25b45, 1).fillRect(x - width / 2, top, (width * enemy.hp) / GOBLIN.maxHp, s * 0.1);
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
