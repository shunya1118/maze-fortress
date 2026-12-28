import type { Point } from './boardLayout';

/**
 * 揺れてずれた盤面でも、見えているマスを指せるように、画面の位置を盤面の位置に直す。
 * 押している間に揺れが動いても、指を動かさなければ同じ場所を指すように、押したときのずれを使い続ける。
 */
export class ShownOffset {
  readonly #pressed = new Map<number, Point>();

  press(id: number, { x, y }: Point): void {
    this.#pressed.set(id, { x, y });
  }

  release(id: number): void {
    this.#pressed.delete(id);
  }

  clear(): void {
    this.#pressed.clear();
  }

  /** scroll は、最後に表示した画面でのカメラの移動量。 */
  toBoard(id: number, point: Point, scroll: Point): Point {
    const { x, y } = this.#pressed.get(id) ?? scroll;
    return { x: point.x + x, y: point.y + y };
  }
}
