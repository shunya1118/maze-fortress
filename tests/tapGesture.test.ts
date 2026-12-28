import { describe, expect, it } from 'vitest';
import { applyAction, createGame } from '../src/core/game';
import { OPEN_FIELD, type Cell } from '../src/core/grid';
import type { Point } from '../src/game/boardLayout';
import { TapGesture, type PointerInput } from '../src/game/tapGesture';
import { rejectMessage } from '../src/ui/messages';
import { at, row } from './helpers';

const LEFT = 0;
const RIGHT = 2;
const OUTSIDE = at(-1, 7);
const centerOf = ({ x, y }: Cell) => ({ x: x + 0.5, y: y + 0.5 });
const mouse = (cell: Cell, button = LEFT): PointerInput => ({
  id: 0, button, wasTouch: false, wasCanceled: false, cell, position: centerOf(cell), time: 0,
  inView: true, tracing: true, field: OPEN_FIELD, frame: '0,0',
});
const touch = (cell: Cell, id = 1): PointerInput => ({
  id, button: 0, wasTouch: true, wasCanceled: false, cell, position: centerOf(cell), time: 0,
  inView: true, tracing: true, field: OPEN_FIELD, frame: '0,0',
});

describe('TapGesture', () => {
  it.each([['マウス', mouse], ['タッチ', touch]])('%s: 同じマスで離すと1回だけ確定する', (_, input) => {
    const gesture = new TapGesture();
    gesture.down(input(at(4, 7)));
    expect(gesture.previewCells).toEqual([at(4, 7)]);
    expect(gesture.up(input(at(4, 7)))).toEqual([at(4, 7)]);
    expect(gesture.up(input(at(4, 7)))).toBeNull();
  });

  it.each([['上部の表示', at(4, -3)], ['操作パネル', at(4, 18)]])('盤内から%sまで動かして離すと確定しない', (_, end) => {
    const gesture = new TapGesture();
    gesture.down(touch(at(4, 7)));
    gesture.move(touch(end));
    expect(gesture.previewCells).toBeNull();
    expect(gesture.up(touch(end))).toBeNull();
  });

  it('P2-1: 盤外から指を滑らせても、予告も確定もしない', () => {
    const gesture = new TapGesture();
    gesture.down(touch(OUTSIDE));
    gesture.move(touch(at(4, 7)));
    expect(gesture.previewCells).toBeNull();
    expect(gesture.up(touch(at(4, 7)))).toBeNull();
    expect(gesture.previewCells).toBeNull();
  });

  it('押していないタッチの移動では予告せず、マウスを乗せたときは予告する', () => {
    const gesture = new TapGesture();
    gesture.move(touch(at(4, 7)));
    expect(gesture.previewCells).toBeNull();
    gesture.move(mouse(at(4, 7)));
    expect(gesture.previewCells).toEqual([at(4, 7)]);
  });

  it('P2-2: 左ボタンを押している間の右ボタン操作では確定せず、左を離すまで取り消せる', () => {
    const gesture = new TapGesture();
    gesture.down(mouse(at(4, 7)));
    gesture.down(mouse(at(4, 7), RIGHT));
    expect(gesture.up(mouse(at(4, 7), RIGHT))).toBeNull();
    gesture.move(mouse(at(2, 18)));
    expect(gesture.up(mouse(at(2, 18)))).toBeNull();
  });

  it('右クリックだけでは確定しない', () => {
    const gesture = new TapGesture();
    gesture.down(mouse(at(4, 7), RIGHT));
    expect(gesture.up(mouse(at(4, 7), RIGHT))).toBeNull();
  });

  it('P2-3: 盤外の直接タップは、盤外の拒否理由につながる', () => {
    const gesture = new TapGesture();
    gesture.down(touch(OUTSIDE));
    const tapped = gesture.up(touch(at(-1, 8)));
    expect(tapped).not.toBeNull();
    const result = applyAction(createGame(), { type: 'build', facility: 'wall', cell: tapped![0]! });
    expect(result).toEqual({ ok: false, reason: 'outside' });
    expect(rejectMessage('outside')).toBe('盤面の外は選べません');
  });

  it.each([['マウス', mouse], ['タッチ', touch]])(
    'P2-4: %sの解放通知が欠けても、解除後の操作だけが1回確定する',
    (_, input) => {
      const gesture = new TapGesture();
      gesture.down(input(at(4, 7)));
      gesture.cancel();
      expect(gesture.previewCells).toBeNull();
      // 古い解放通知が遅れて届いても確定しない。
      expect(gesture.up(input(at(4, 7)))).toBeNull();

      gesture.down(input(at(2, 2)));
      expect(gesture.up(input(at(2, 2)))).toEqual([at(2, 2)]);
      expect(gesture.up(input(at(4, 7)))).toBeNull();
    },
  );

  describe.each([['マウス', mouse], ['タッチ', touch]])('M4 P2-1: 報酬を受け取った直後の%s', (_, input) => {
    /** 1000msに場面が切り替わり、pressed に押して released に離す。 */
    const tap = (gesture: TapGesture, pressed: number, released: number) => {
      gesture.down({ ...input(at(4, 10)), time: pressed });
      const { previewCells } = gesture;
      return [previewCells, gesture.up({ ...input(at(4, 10)), time: released })];
    };

    it.each([[1100, 1150], [1400, 1600], [1499, 3000]])('%dmsに押して%dmsに離しても確定しない', (pressed, released) => {
      const gesture = new TapGesture();
      gesture.phaseChanged(1000);
      expect(tap(gesture, pressed, released)).toEqual([null, null]);
    });

    it('500ms過ぎてから押すと、1回だけ確定する', () => {
      const gesture = new TapGesture();
      gesture.phaseChanged(1000);
      tap(gesture, 1100, 1150);
      expect(tap(gesture, 1500, 1550)).toEqual([[at(4, 10)], [at(4, 10)]]);
      expect(gesture.up({ ...input(at(4, 10)), time: 1560 })).toBeNull();
    });
  });

  it('中断されたタッチと2本目の指では確定しない', () => {
    const gesture = new TapGesture();
    gesture.down(touch(at(4, 7), 1));
    gesture.down(touch(at(6, 7), 2));
    expect(gesture.up(touch(at(6, 7), 2))).toBeNull();
    expect(gesture.up({ ...touch(at(4, 7), 1), wasCanceled: true })).toBeNull();
    expect(gesture.previewCells).toBeNull();
  });

  describe.each([['マウス', mouse], ['タッチ', touch]])('%sでなぞる（M4）', (_, input) => {
    /** 押した位置と離した位置。単位はマス。 */
    const trace = (from: Point, to: Point) => {
      const point = (position: Point) => ({ ...input(at(Math.floor(position.x), Math.floor(position.y))), position });
      const gesture = new TapGesture();
      gesture.down(point(from));
      gesture.move(point(to));
      const shown = gesture.previewCells;
      const cells = gesture.up(point(to));
      expect(cells).toEqual(shown);
      return cells;
    };

    it('押したマスから順に、まっすぐ並んだマスを返す。予告と確定は同じになる', () => {
      expect(trace({ x: 2.5, y: 7.5 }, { x: 5.5, y: 7.5 })).toEqual(row(7, 2, 5));
      expect(trace({ x: 5.5, y: 7.5 }, { x: 2.5, y: 7.5 })).toEqual(row(7, 2, 5).reverse());
      expect(trace({ x: 2.5, y: 7.5 }, { x: 2.5, y: 9.5 })).toEqual([at(2, 7), at(2, 8), at(2, 9)]);
      expect(trace({ x: 2.5, y: 9.5 }, { x: 2.5, y: 7.5 })).toEqual([at(2, 9), at(2, 8), at(2, 7)]);
    });

    it('斜めにずれても、離れている方向の一直線にそろえる', () => {
      expect(trace({ x: 1.5, y: 7.5 }, { x: 4.5, y: 9.5 })).toEqual(row(7, 1, 4));
      expect(trace({ x: 1.5, y: 7.5 }, { x: 2.5, y: 9.5 })).toEqual([at(1, 7), at(1, 8), at(1, 9)]);
      expect(trace({ x: 1.5, y: 7.5 }, { x: 3.5, y: 9.5 })).toEqual(row(7, 1, 3));
    });

    it('半マス未満のずれは、隣のマスに入ってもタップのままにする', () => {
      expect(trace({ x: 4.9, y: 7.5 }, { x: 5.39, y: 7.5 })).toEqual([at(4, 7)]);
      expect(trace({ x: 4.9, y: 7.5 }, { x: 5.41, y: 7.5 })).toEqual(row(7, 4, 5));
    });

    it('端から1マスまでのはみ出しは端のマスとみなし、それより離すと取り消す', () => {
      expect(trace({ x: 7.5, y: 7.5 }, { x: 10.9, y: 7.5 })).toEqual(row(7, 7, 9));
      expect(trace({ x: 2.5, y: 7.5 }, { x: -0.9, y: 7.5 })).toEqual(row(7, 0, 2).reverse());
      expect(trace({ x: 7.5, y: 7.5 }, { x: 11.1, y: 7.5 })).toBeNull();
      expect(trace({ x: 2.5, y: 14.5 }, { x: 2.5, y: 16.9 })).toEqual([at(2, 14), at(2, 15)]);
      expect(trace({ x: 2.5, y: 14.5 }, { x: 2.5, y: 17.1 })).toBeNull();
    });

    it('なぞってから押したマスへ戻すと、1マスのタップになる', () => {
      const gesture = new TapGesture();
      gesture.down(input(at(2, 7)));
      gesture.move(input(at(6, 7)));
      gesture.move(input(at(2, 7)));
      expect(gesture.previewCells).toEqual([at(2, 7)]);
      expect(gesture.up(input(at(2, 7)))).toEqual([at(2, 7)]);
    });

    it('なぞっている途中で取り消すと、離しても確定しない', () => {
      const gesture = new TapGesture();
      gesture.down(input(at(2, 7)));
      gesture.move(input(at(6, 7)));
      gesture.cancel();
      expect(gesture.up(input(at(6, 7)))).toBeNull();
    });
  });

  describe.each([['マウス', mouse], ['タッチ', touch]])('m4-trace P2: %s', (_, input) => {
    const point = (x: number, y: number, extra: Partial<PointerInput> = {}): PointerInput =>
      ({ ...input(at(Math.floor(x), Math.floor(y))), position: { x, y }, ...extra });

    it.each([['移動の通知あり', true], ['移動の通知なし', false]])('P2-1: 端から1マス以内でも、操作パネルで離せば取り消す（%s）', (_, moved) => {
      const gesture = new TapGesture();
      gesture.down(point(1.5, 10.5));
      gesture.move(point(1.5, 14.5));
      const panel = point(1.5, 16.6, { inView: false });
      if (moved) {
        gesture.move(panel);
        expect(gesture.previewCells).toBeNull();
      }
      expect(gesture.up(panel)).toBeNull();
    });

    it('P2-1: 盤面の画像の中の余白で離せば、端のマスまで確定する', () => {
      const gesture = new TapGesture();
      gesture.down(point(1.5, 14.5));
      expect(gesture.up(point(1.5, 16.4))).toEqual([at(1, 14), at(1, 15)]);
    });

    it.each([
      ['左', 0.5, 7.5, -0.18, 7.5], ['右', 9.5, 7.5, 10.2, 7.5], ['上', 2.5, 0.5, 2.5, -0.6], ['下', 2.5, 15.5, 2.5, 16.4],
    ])('P2-2: 魔法の目標は、%sの盤外で離すと確定せず、予告も消す', (_, x, y, outX, outY) => {
      const tracing = false;
      const gesture = new TapGesture();
      gesture.down(point(x, y, { tracing }));
      gesture.move(point(4.5, 7.5, { tracing }));
      expect(gesture.previewCells).toBeNull();
      gesture.move(point(outX, outY, { tracing }));
      expect(gesture.previewCells).toBeNull();
      expect(gesture.up(point(outX, outY, { tracing }))).toBeNull();

      gesture.down(point(x, y, { tracing }));
      expect(gesture.up(point(x, y, { tracing }))).toEqual([at(Math.floor(x), Math.floor(y))]);
    });
  });
});

describe('押している間に盤面が動いたとき（紙の絵 P2-7）', () => {
  const moved = (cell: Cell): PointerInput => ({ ...touch(cell), frame: '90,0' });

  it('指を動かしていなくても、別のマスまでなぞったことにしない', () => {
    const gesture = new TapGesture();
    gesture.down(touch(at(6, 5)));
    expect(gesture.up(moved(at(3, 5)))).toBeNull();
    // 次の操作は受け付ける。
    gesture.down(moved(at(3, 5)));
    expect(gesture.up(moved(at(3, 5)))).toEqual([at(3, 5)]);
  });

  it('動いた後の移動や通知で予告を消し、元の位置へ戻っても確定しない', () => {
    for (const notify of [(g: TapGesture) => g.move(moved(at(3, 5))), (g: TapGesture) => g.boardPlaced('90,0')]) {
      const gesture = new TapGesture();
      gesture.down(touch(at(6, 5)));
      notify(gesture);
      expect(gesture.previewCells).toBeNull();
      expect(gesture.up(touch(at(6, 5)))).toBeNull();
    }
  });

  it('位置が同じ通知では、なぞりを続けられる', () => {
    const gesture = new TapGesture();
    gesture.down(touch(at(6, 5)));
    gesture.boardPlaced('0,0');
    expect(gesture.up(touch(at(4, 5)))).toEqual([at(6, 5), at(5, 5), at(4, 5)]);
  });
});
