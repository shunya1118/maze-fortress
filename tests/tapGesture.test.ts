import { describe, expect, it } from 'vitest';
import { applyAction, createGame } from '../src/core/game';
import type { Cell } from '../src/core/grid';
import { TapGesture, type PointerInput } from '../src/game/tapGesture';
import { rejectMessage } from '../src/ui/messages';
import { at } from './helpers';

const LEFT = 0;
const RIGHT = 2;
const OUTSIDE = at(-1, 7);
const mouse = (cell: Cell, button = LEFT): PointerInput => ({
  id: 0, button, wasTouch: false, wasCanceled: false, cell, time: 0,
});
const touch = (cell: Cell, id = 1): PointerInput => ({
  id, button: 0, wasTouch: true, wasCanceled: false, cell, time: 0,
});

describe('TapGesture', () => {
  it.each([['マウス', mouse], ['タッチ', touch]])('%s: 同じマスで離すと1回だけ確定する', (_, input) => {
    const gesture = new TapGesture();
    gesture.down(input(at(4, 7)));
    expect(gesture.previewCell).toEqual(at(4, 7));
    expect(gesture.up(input(at(4, 7)))).toEqual(at(4, 7));
    expect(gesture.up(input(at(4, 7)))).toBeNull();
  });

  it.each([['別のマス', at(5, 7)], ['盤外', OUTSIDE]])('盤内から%sへ動かして離すと確定しない', (_, end) => {
    const gesture = new TapGesture();
    gesture.down(touch(at(4, 7)));
    gesture.move(touch(end));
    expect(gesture.previewCell).toBeNull();
    expect(gesture.up(touch(end))).toBeNull();
  });

  it('P2-1: 盤外から指を滑らせても、予告も確定もしない', () => {
    const gesture = new TapGesture();
    gesture.down(touch(OUTSIDE));
    gesture.move(touch(at(4, 7)));
    expect(gesture.previewCell).toBeNull();
    expect(gesture.up(touch(at(4, 7)))).toBeNull();
    expect(gesture.previewCell).toBeNull();
  });

  it('押していないタッチの移動では予告せず、マウスを乗せたときは予告する', () => {
    const gesture = new TapGesture();
    gesture.move(touch(at(4, 7)));
    expect(gesture.previewCell).toBeNull();
    gesture.move(mouse(at(4, 7)));
    expect(gesture.previewCell).toEqual(at(4, 7));
  });

  it('P2-2: 左ボタンを押している間の右ボタン操作では確定せず、左を離すまで取り消せる', () => {
    const gesture = new TapGesture();
    gesture.down(mouse(at(4, 7)));
    gesture.down(mouse(at(4, 7), RIGHT));
    expect(gesture.up(mouse(at(4, 7), RIGHT))).toBeNull();
    gesture.move(mouse(at(2, 10)));
    expect(gesture.up(mouse(at(2, 10)))).toBeNull();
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
    const result = applyAction(createGame(), { type: 'build', facility: 'wall', cell: tapped! });
    expect(result).toEqual({ ok: false, reason: 'outside' });
    expect(rejectMessage('outside')).toBe('盤面の外は選べません');
  });

  it.each([['マウス', mouse], ['タッチ', touch]])(
    'P2-4: %sの解放通知が欠けても、解除後の操作だけが1回確定する',
    (_, input) => {
      const gesture = new TapGesture();
      gesture.down(input(at(4, 7)));
      gesture.cancel();
      expect(gesture.previewCell).toBeNull();
      // 古い解放通知が遅れて届いても確定しない。
      expect(gesture.up(input(at(4, 7)))).toBeNull();

      gesture.down(input(at(2, 2)));
      expect(gesture.up(input(at(2, 2)))).toEqual(at(2, 2));
      expect(gesture.up(input(at(4, 7)))).toBeNull();
    },
  );

  describe.each([['マウス', mouse], ['タッチ', touch]])('M4 P2-1: 報酬を受け取った直後の%s', (_, input) => {
    /** 1000msに場面が切り替わり、pressed に押して released に離す。 */
    const tap = (gesture: TapGesture, pressed: number, released: number) => {
      gesture.down({ ...input(at(4, 10)), time: pressed });
      const { previewCell } = gesture;
      return [previewCell, gesture.up({ ...input(at(4, 10)), time: released })];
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
      expect(tap(gesture, 1500, 1550)).toEqual([at(4, 10), at(4, 10)]);
      expect(gesture.up({ ...input(at(4, 10)), time: 1560 })).toBeNull();
    });
  });

  it('中断されたタッチと2本目の指では確定しない', () => {
    const gesture = new TapGesture();
    gesture.down(touch(at(4, 7), 1));
    gesture.down(touch(at(6, 7), 2));
    expect(gesture.up(touch(at(6, 7), 2))).toBeNull();
    expect(gesture.up({ ...touch(at(4, 7), 1), wasCanceled: true })).toBeNull();
    expect(gesture.previewCell).toBeNull();
  });
});
