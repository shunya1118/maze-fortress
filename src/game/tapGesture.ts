import type { Action, ActionResult } from '../core/game';
import { cellIndex, isInside, lineCells, sameCell, type Cell, type Field } from '../core/grid';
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
  /** 配置を変えられ、なぞって続けて操作できる場面か。防衛中は false で、押したマスのタップだけを受け付ける。 */
  readonly tracing: boolean;
  /** 防衛中に、押した位置にいた敵の番号。押したときだけ調べる。 */
  readonly enemy?: number | null;
  /** 入力を受け取った時刻（ミリ秒）。 */
  readonly time: number;
}

/** 押した位置からこのマス数だけ動かすまでは、隣のマスに入ってもタップとみなす。 */
const TRACE_DISTANCE = 0.5;
/** 端までなぞった指が、このマス数まで盤外へはみ出しても、端のマスとみなす。それより離せば取り消す。 */
const EDGE_SLACK = 1;
/** 強化した塔を続けて押したとき、この時間（ミリ秒）は受け付けない。 */
const REPEAT_MS = 500;

/** 操作で段階が上がった塔のマス。強化でなければ空。 */
export function upgradedCells(action: Action, result: ActionResult): readonly Cell[] {
  if (!result.ok) return [];
  if (action.type === 'upgrade') return [action.cell];
  if (action.type !== 'upgrade-line') return [];
  return action.cells.filter((cell) => !result.skipped?.some((skip) => sameCell(skip.cell, cell)));
}

/** 押す・動かす・離すの流れから、確定するマスと予告を出すマスを決める。1マスならタップ、2マス以上ならなぞり。 */
export class TapGesture {
  #press: PointerInput | null = null;
  #previewCells: readonly Cell[] | null = null;
  readonly #guard = new PhaseGuard();
  /** 強化したマスごとの、最後に強化したか押した時刻。キーはマス番号。 */
  readonly #upgraded = new Map<number, number>();

  /** 結果を予告するマス。押したマスから順に並ぶ。予告しないときは null。 */
  get previewCells(): readonly Cell[] | null {
    return this.#previewCells;
  }

  /** ボタンが消えて盤面が現れたときに呼ぶ。押していた分は取り消し、直後に始まる押下も受け付けない。 */
  phaseChanged(now: number): void {
    this.cancel();
    this.#guard.phaseChanged(now);
  }

  /** 塔を強化したときに呼ぶ。同じ塔の連打で、続けて次の段階へ進まないようにする。別の塔の分は覚えておく。空なら、すべて忘れる。 */
  upgraded(cells: readonly Cell[], now: number): void {
    if (cells.length === 0) this.#upgraded.clear();
    for (const cell of cells) this.#upgraded.set(cellIndex(cell), now);
  }

  /** 押している間の、押した位置にいた敵。いなければ null。 */
  get pressedEnemy(): number | null {
    return this.#press?.enemy ?? null;
  }

  /** 盤面が画面の中で動いていたら、押していた分を取り消す。指を動かさなくても、別のマスを指すようになるため。 */
  boardPlaced(frame: string): void {
    if (this.#press && this.#press.frame !== frame) this.cancel();
  }

  down(input: PointerInput): void {
    if (this.#press || !isPrimary(input) || !this.#guard.accepts(input.time)) return;
    if (this.#repeats(input, input.cell, input.time)) {
      this.#extend(input.cell, input.time);
      return;
    }
    this.#press = input;
    this.#previewCells = insideOrNull(input);
  }

  /** 強化したばかりの塔を、続けて押しているか。強化のできない防衛中は、範囲を見るために押すので数えない。 */
  #repeats({ field, tracing }: PointerInput, cell: Cell, time: number): boolean {
    if (!tracing) return false;
    // 盤外の座標は、別のマスと同じ番号になることがある。
    if (!isInside(field, cell)) return false;
    const last = this.#upgraded.get(cellIndex(cell));
    return last !== undefined && time - last < REPEAT_MS;
  }

  /** 連打が続く間は、最後に押した時刻から数え直す。長く連打しても、途中の1回が通らないようにするため。 */
  #extend(cell: Cell, time: number): void {
    this.#upgraded.set(cellIndex(cell), time);
  }

  /** 操作するマス。別の塔からなぞったときも、強化したばかりの塔は外す。予告と確定で変わらないように、押した時刻で決める。 */
  #targets(press: PointerInput, input: PointerInput): readonly Cell[] | null {
    const cells = targetCells(press, input);
    const left = cells?.filter((cell) => !this.#repeats(input, cell, press.time));
    return left?.length ? left : null;
  }

  move(input: PointerInput): void {
    this.boardPlaced(input.frame);
    if (this.#press) {
      if (this.#press.id !== input.id) return;
      // 離しても確定しない位置では、予告も出さない。
      this.#previewCells = isInside(input.field, this.#press.cell) ? this.#targets(this.#press, input) : null;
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
    if (input.wasCanceled) return null;
    const cells = this.#targets(press, input);
    for (const cell of targetCells(press, input) ?? []) {
      if (this.#repeats(input, cell, press.time)) this.#extend(cell, input.time);
    }
    return cells;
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
  // 動く敵を押した指は、隣のマスへずれやすい。マスの区切りではなく、動かした距離で決める。
  if (typeof press.enemy === 'number') return input.inView && movedDistance(press, input) < TRACE_DISTANCE ? [press.cell] : null;
  // 盤外にはマスの区切りがないので、盤外どうしは同じ場所とみなす。
  if (!isInside(input.field, press.cell)) return isInside(input.field, input.cell) ? null : [input.cell];
  // 端のマスとみなすより先に確かめる。小さい画面では、操作パネルも端から1マス以内に入る。
  if (!input.inView) return null;
  if (!input.tracing) return sameCell(press.cell, input.cell) ? [press.cell] : null;
  const cell = nearestCell(input);
  if (!cell) return null;
  return sameCell(press.cell, cell) || movedDistance(press, input) < TRACE_DISTANCE ? [press.cell] : lineCells(press.cell, cell);
}

function movedDistance({ position: from }: PointerInput, { position: to }: PointerInput): number {
  return Math.hypot(to.x - from.x, to.y - from.y);
}

/** 指している位置に最も近いマス。盤面から離れすぎていれば null。 */
function nearestCell({ field: { cols, rows }, position: { x, y } }: PointerInput): Cell | null {
  if (Math.min(x, y) < -EDGE_SLACK || x > cols + EDGE_SLACK || y > rows + EDGE_SLACK) return null;
  const clamp = (value: number, count: number) => Math.min(count - 1, Math.max(0, Math.floor(value)));
  return { x: clamp(x, cols), y: clamp(y, rows) };
}
