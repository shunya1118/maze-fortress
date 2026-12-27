import { isInside, sameCell, type Cell } from '../core/grid';
import { PhaseGuard } from '../ui/phaseGuard';

/** 判定に必要な分だけの入力情報。Phaserのポインターからも、テストからも作れる。 */
export interface PointerInput {
  readonly id: number;
  /** 押した・離したボタン。左ボタンは0。タッチでは参照しない。 */
  readonly button: number;
  readonly wasTouch: boolean;
  readonly wasCanceled: boolean;
  /** 指している位置のマス座標。盤外では範囲外の値になる。 */
  readonly cell: Cell;
  /** 入力を受け取った時刻（ミリ秒）。 */
  readonly time: number;
}

/** 押す・動かす・離すの流れから、確定するタップと予告を出すマスを決める。 */
export class TapGesture {
  #press: { readonly pointerId: number; readonly cell: Cell } | null = null;
  #previewCell: Cell | null = null;
  readonly #guard = new PhaseGuard();

  /** 結果を予告するマス。予告しないときは null。 */
  get previewCell(): Cell | null {
    return this.#previewCell;
  }

  /** ボタンが消えて盤面が現れたときに呼ぶ。押していた分は取り消し、直後に始まる押下も受け付けない。 */
  phaseChanged(now: number): void {
    this.cancel();
    this.#guard.phaseChanged(now);
  }

  down(input: PointerInput): void {
    if (this.#press || !isPrimary(input) || !this.#guard.accepts(input.time)) return;
    this.#press = { pointerId: input.id, cell: input.cell };
    this.#previewCell = insideOrNull(input.cell);
  }

  move(input: PointerInput): void {
    if (this.#press) {
      if (this.#press.pointerId !== input.id) return;
      // 離しても確定しない位置では、予告も出さない。
      this.#previewCell = isSameTarget(this.#press.cell, input.cell) ? insideOrNull(input.cell) : null;
      return;
    }
    // 指には「乗せているだけ」の状態がない。
    this.#previewCell = input.wasTouch ? null : insideOrNull(input.cell);
  }

  /** 押した場所と同じ場所で離したときだけ、そのマスを返す。盤外のタップなら盤外の座標を返す。 */
  up(input: PointerInput): Cell | null {
    const press = this.#press;
    if (!press || press.pointerId !== input.id || !isPrimary(input)) return null;
    this.#press = null;
    this.#previewCell = input.wasTouch ? null : insideOrNull(input.cell);
    return !input.wasCanceled && isSameTarget(press.cell, input.cell) ? input.cell : null;
  }

  cancel(): void {
    this.#press = null;
    this.#previewCell = null;
  }
}

function isPrimary(input: PointerInput): boolean {
  return input.wasTouch || input.button === 0;
}

function insideOrNull(cell: Cell): Cell | null {
  return isInside(cell) ? cell : null;
}

/** 盤外にはマスの区切りがないので、盤外どうしは同じ場所とみなす。 */
function isSameTarget(a: Cell, b: Cell): boolean {
  return sameCell(a, b) || (!isInside(a) && !isInside(b));
}
