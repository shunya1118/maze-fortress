import { describe, expect, it } from 'vitest';
import { UNITS_PER_CELL } from '../src/core/battle';
import { createGame } from '../src/core/game';
import { PUSH_BACK_MS, PushBack, drawOrder, facesLeft } from '../src/game/enemyView';
import { buildAll, row } from './helpers';

describe('敵の重なり（P2）', () => {
  it('城に近い敵を手前にし、同じ位置なら先に出た敵を手前にする', () => {
    const goblin = { id: 1, hp: 50, progress: 1000 };
    const front = (wolfProgress: number) => drawOrder([goblin, { id: 14, hp: 50, progress: wolfProgress }])[0]?.id;
    expect([front(990), front(1000), front(1010)]).toEqual([1, 1, 14]);
  });

  it('渡した並びを変えない', () => {
    const enemies = [{ id: 0, hp: 1, progress: 1 }, { id: 1, hp: 1, progress: 2 }];
    drawOrder(enemies);
    expect(enemies.map(({ id }) => id)).toEqual([0, 1]);
  });
});

describe('敵の向き（P2）', () => {
  // (4,6) から右へ (9,6)、下へ (9,8)、左へ (0,8)、下へ (0,15)、右へ城。
  const { path } = buildAll(createGame(), [...row(7, 0, 8), ...row(9, 1, 9)]);
  const at = (cells: number) => facesLeft(path, cells * UNITS_PER_CELL);

  it('横へ進む間は進む向き、縦へ進む間は直前の横向きを、位置だけから決める', () => {
    expect(at(0)).toBe(false);
    expect(at(8)).toBe(false);
    expect(at(12)).toBe(false);
    expect(at(13.5)).toBe(true);
    // 左へ進んだ後の縦の道。何度求めても左向きのまま。
    expect(path[22]).toEqual({ x: 0, y: 8 });
    expect([at(22.5), at(28.9)]).toEqual([true, true]);
    expect(at(29.5)).toBe(false);
    expect(at(99)).toBe(false);
  });
});

describe('押し戻しの見た目（M4）', () => {
  const enemy = (progress: number, id = 0) => ({ id, hp: 1, progress });

  it('押し戻された敵だけが、元の場所から戻った先まで滑る', () => {
    const view = new PushBack();
    view.update([enemy(9000), enemy(100, 1)], 16);
    expect([view.offset(0), view.offset(1)]).toEqual([0, 0]);
    view.update([enemy(3000), enemy(120, 1)], 0);
    expect([view.offset(0), view.offset(1)]).toEqual([6000, 0]);
    view.update([enemy(3000)], PUSH_BACK_MS / 2);
    expect(view.offset(0)).toBe(3000);
    view.update([enemy(3000)], PUSH_BACK_MS);
    expect(view.offset(0)).toBe(0);
  });

  it('滑っている途中でまた押し戻されると、見えている場所から続ける', () => {
    const view = new PushBack();
    view.update([enemy(12000)], 0);
    view.update([enemy(6000)], PUSH_BACK_MS / 2);
    view.update([enemy(0)], 0);
    expect(view.offset(0)).toBe(9000);
  });

  it('動きを減らす設定では滑らせず、やり直した後の同じ番号の敵にも影響しない', () => {
    const view = new PushBack();
    view.update([enemy(9000)], Infinity);
    view.update([enemy(3000)], Infinity);
    expect(view.offset(0)).toBe(0);
    view.clear();
    view.update([enemy(0)], 0);
    expect(view.offset(0)).toBe(0);
  });
});
