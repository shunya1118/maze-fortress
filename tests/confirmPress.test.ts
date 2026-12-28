import { describe, expect, it } from 'vitest';
import { ConfirmPress } from '../src/ui/confirmPress';

describe('2回押しの確認', () => {
  it('1回目は確認を出し、500ms以上空けた2回目で進む', () => {
    const confirm = new ConfirmPress<string>();
    expect([confirm.press('岩', true, 0), confirm.asking]).toEqual([false, '岩']);
    expect(confirm.press('岩', true, 500)).toBe(true);
  });

  it('180ms間隔で8回押しても進まず、手を止めた後の1回で進む', () => {
    const confirm = new ConfirmPress<string>();
    for (let i = 0; i < 8; i++) expect(confirm.press('岩', true, i * 180)).toBe(false);
    expect(confirm.press('岩', true, 7 * 180 + 499)).toBe(false);
    expect(confirm.press('岩', true, 7 * 180 + 999)).toBe(true);
  });

  it('別のものを押すと、そちらの確認から待ち直す', () => {
    const confirm = new ConfirmPress<string>();
    confirm.press('岩', true, 0);
    expect([confirm.press('花壇', true, 600), confirm.asking]).toEqual([false, '花壇']);
    expect(confirm.press('花壇', true, 700)).toBe(false);
    expect(confirm.press('花壇', true, 1200)).toBe(true);
  });

  it('P2-6: 確認の直後でも、失うものがなくなれば1回で進む', () => {
    const confirm = new ConfirmPress<string>();
    confirm.press('岩', true, 0);
    confirm.cancel();
    expect(confirm.press('花壇', false, 340)).toBe(true);
  });

  it('取り消した後は、同じものでも確認からやり直す', () => {
    const confirm = new ConfirmPress<string>();
    confirm.press('岩', true, 0);
    confirm.cancel();
    expect(confirm.press('岩', true, 1000)).toBe(false);
  });
});
