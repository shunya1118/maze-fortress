import { isInside, lineCells, sameCell, type Cell, type Field } from '../core/grid';
import { PhaseGuard } from '../ui/phaseGuard';
import type { Point } from './boardLayout';

/** 判定に必要な分だけの入力情報。Phaserのポインターからも、テストからも作れる。 */
export interface PointerInput {
  /** 今の盤面。マスの範囲を決める。 */
  readonly field: Field;
  readonly id: number;
  /** 押した・離したボタン。左ボタンは0。タッチでは参照しない。 */
  readonly button: number;
  readonly wasTouch: boolean;
  readonly wasCanceled: boolean;
  /** 指している位置のマス座標。盤外では範囲外の値になる。 */
  readonly cell: Cell;
  /** 同じ位置を、マスの大きさを1として表したもの。 */
  readonly position: Point;
  /** 画面の中での、盤面の位置と大きさ。変わったかどうかだけを見る。 */
  readonly frame: string;
  /** 指している位置に盤面が見えているか。操作パネルや上部の表示の上なら false。 */
  readonly inView: boolean;
  /** なぞって続けて操作できる場面か。魔法の目標を選ぶときなどは false で、押したマスのタップだけを受け付ける。 */
  readonly tracing: boolean;
  /** 入力を受け取った時刻（ミリ秒）。 */
  readonly time: number;
}

/** 押した位置からこのマス数だけ動かすまでは、隣のマスに入ってもタップとみなす。 */
const TRACE_DISTANCE = 0.5;
/** 端までなぞった指が、このマス数まで盤外へはみ出しても、端のマスとみなす。それより離せば取り消す。 */
const EDGE_SLACK = 1;
/** 強化した塔を続けて押したとき、この時間（ミリ秒）は受け付けない。 */
const REPEAT_MS = 500;

/** 押す・動かす・離すの流れから、確定するマスと予告を出すマスを決める。1マスならタップ、2マス以上ならなぞり。 */
export class TapGesture {
  #press: PointerInput | null = null;
  #previewCells: readonly Cell[] | null = null;
  readonly #guard = new PhaseGuard();
  /** 強化したばかりのマスと、そこを最後に押した時刻。 */
  #upgraded: { readonly cells: readonly Cell[]; readonly time: number } | null = null;

  /** 結果を予告するマス。押したマスから順に並ぶ。予告しないときは null。 */
  get previewCells(): readonly Cell[] | null {
    return this.#previewCells;
  }

  /** ボタンが消えて盤面が現れたときに呼ぶ。押していた分は取り消し、直後に始まる押下も受け付けない。 */
  phaseChanged(now: number): void {
    this.cancel();
    this.#guard.phaseChanged(now);
  }

  /** 塔を強化したときに呼ぶ。同じ塔の連打で、続けて次の段階へ進まないようにする。空なら、覚えていた分を忘れる。 */
  upgraded(cells: readonly Cell[], now: number): void {
    this.#upgraded = cells.length > 0 ? { cells, time: now } : null;
  }

  /** 盤面が画面の中で動いていたら、押していた分を取り消す。指を動かさなくても、別のマスを指すようになるため。 */
  boardPlaced(frame: string): void {
    if (this.#press && this.#press.frame !== frame) this.cancel();
  }

  down(input: PointerInput): void {
    if (this.#press || !isPrimary(input) || !this.#guard.accepts(input.time) || this.#repeats(input)) return;
    this.#press = input;
    this.#previewCells = insideOrNull(input);
  }

  /** 連打が続く間は、最後に押した時刻から数え直す。長く連打しても、途中の1回が通らないようにするため。 */
  #repeats({ cell, time }: PointerInput): boolean {
    const last = this.#upgraded;
    if (!last || time - last.time >= REPEAT_MS || !last.cells.some((other) => sameCell(other, cell))) return false;
    this.#upgraded = { cells: last.cells, time };
    return true;
  }

  move(input: PointerInput): void {
    this.boardPlaced(input.frame);
    if (this.#press) {
      if (this.#press.id !== input.id) return;
      // 離しても確定しない位置では、予告も出さない。
      this.#previewCells = isInside(input.field, this.#press.cell) ? targetCells(this.#press, input) : null;
      return;
    }
    // 指には「乗せているだけ」の状態がない。
    this.#previewCells = input.wasTouch ? null : insideOrNull(input);
  }

  /** 確定するマスを返す。盤内から盤外へ大きく外して離したら取り消す。盤外のタップなら盤外の座標を返す。 */
  up(input: PointerInput): readonly Cell[] | null {
    this.boardPlaced(input.frame);
    const press = this.#press;
    if (!press || press.id !== input.id || !isPrimary(input)) return null;
    this.#press = null;
    this.#previewCells = input.wasTouch ? null : insideOrNull(input);
    return input.wasCanceled ? null : targetCells(press, input);
  }

  cancel(): void {
    this.#press = null;
    this.#previewCells = null;
  }
}

function isPrimary(input: PointerInput): boolean {
  return input.wasTouch || input.button === 0;
}

function insideOrNull({ field, cell }: PointerInput): readonly Cell[] | null {
  return isInside(field, cell) ? [cell] : null;
}

function targetCells(press: PointerInput, input: PointerInput): readonly Cell[] | null {
  // 盤外にはマスの区切りがないので、盤外どうしは同じ場所とみなす。
  if (!isInside(input.field, press.cell)) return isInside(input.field, input.cell) ? null : [input.cell];
  // 端のマスとみなすより先に確かめる。小さい画面では、操作パネルも端から1マス以内に入る。
  if (!input.inView) return null;
  if (!input.tracing) return sameCell(press.cell, input.cell) ? [press.cell] : null;
  const cell = nearestCell(input);
  if (!cell) return null;
  const distance = Math.hypot(input.position.x - press.position.x, input.position.y - press.position.y);
  return sameCell(press.cell, cell) || distance < TRACE_DISTANCE ? [press.cell] : lineCells(press.cell, cell);
}

/** 指している位置に最も近いマス。盤面から離れすぎていれば null。 */
function nearestCell({ field: { cols, rows }, position: { x, y } }: PointerInput): Cell | null {
  if (Math.min(x, y) < -EDGE_SLACK || x > cols + EDGE_SLACK || y > rows + EDGE_SLACK) return null;
  const clamp = (value: number, count: number) => Math.min(count - 1, Math.max(0, Math.floor(value)));
  return { x: clamp(x, cols), y: clamp(y, rows) };
}
