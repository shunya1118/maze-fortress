import { describe, expect, it } from 'vitest';
import { UNITS_PER_CELL, positionOnPath, type EnemyKind } from '../src/core/battle';
import { createGame } from '../src/core/game';
import { PUSH_BACK_MS, PushBack, drawOrder, facesLeft, gait, shownBars } from '../src/game/enemyView';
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

describe('歩き方', () => {
  const KINDS = ['goblin', 'wolf', 'slime', 'orc', 'shaman', 'duck', 'duckling', 'snail', 'penguin', 'bee', 'weasel', 'cygnet', 'boar', 'mole', 'swan'] as const;
  const phases = Array.from({ length: 200 }, (_, i) => (i * Math.PI * 2) / 100);

  it('地面より下がらず、隣のマスにいるように見えるほど動かない', () => {
    for (const kind of KINDS) {
      for (const phase of phases) {
        const { lift, tilt } = gait(kind, phase);
        expect(lift, kind).toBeGreaterThanOrEqual(0);
        expect(lift, kind).toBeLessThan(0.25);
        expect(Math.abs(tilt), kind).toBeLessThan(0.2);
      }
    }
  });

  it('種類ごとに動きが違い、1マス進むと同じ姿勢に戻る', () => {
    const shape = (kind: (typeof KINDS)[number]) => phases.map((phase) => gait(kind, phase).lift.toFixed(3)).join();
    expect(new Set(KINDS.map(shape)).size).toBe(KINDS.length);
    for (const kind of KINDS) expect(gait(kind, 1 + Math.PI * 2).lift).toBeCloseTo(gait(kind, 1).lift);
  });
});

describe('密集した敵のHPバー（紙の絵 P2-4）', () => {
  const enemy = (id: number, kind: EnemyKind, y: number, hurt = true) => ({ id, kind, x: 0, y, hurt });
  /** 手前の敵から順に渡す。 */
  const shown = (...enemies: ReturnType<typeof enemy>[]) => [...shownBars(enemies)];

  it('離れていれば、傷ついた敵のすべてに出す', () => {
    expect(shown(enemy(0, 'goblin', 4), enemy(1, 'goblin', 2), enemy(2, 'orc', 0))).toEqual([0, 1, 2]);
    expect(shown(enemy(0, 'goblin', 4, false), enemy(1, 'goblin', 2))).toEqual([1]);
  });

  it('重なった敵では、手前の敵のバーだけを残す', () => {
    expect(shown(enemy(0, 'slime', 1), enemy(1, 'wolf', 1))).toEqual([0]);
    expect(shown(...[0, 1, 2, 3, 4, 5].map((id) => enemy(id, 'goblin', 5 - id * 0.2)))).toEqual([0, 3]);
  });

  it('先頭の1本を除き、違う種類の敵の顔に重なるバーは出さない', () => {
    // 下へ進む列。ウサギのバーが、すぐ後ろのクマの顔の高さに来る。
    expect(shown(enemy(0, 'goblin', 5), enemy(1, 'goblin', 3), enemy(2, 'orc', 2.55, false))).toEqual([0]);
    expect(shown(enemy(0, 'goblin', 3), enemy(1, 'orc', 2.55, false))).toEqual([0]);
  });

  it('0.5マス間隔で進む列では、どの位置でも同じ敵に出し続ける（紙の絵 P2-8）', () => {
    const path = Array.from({ length: 12 }, (_, y) => ({ x: 4, y }));
    const column = (spacing: number, front: number) => shown(...[0, 1, 2, 3, 4, 5].map((id) =>
      enemy(id, 'goblin', positionOnPath(path, front - id * spacing).y)));
    for (let step = 0; step < 400; step++) {
      const front = 6 * UNITS_PER_CELL + step * 7.3;
      expect(column(UNITS_PER_CELL / 2, front), `${step}`).toEqual([0, 1, 2, 3, 4, 5]);
      expect(column(UNITS_PER_CELL * 0.45, front), `${step}`).toEqual([0, 2, 4]);
    }
  });
});
