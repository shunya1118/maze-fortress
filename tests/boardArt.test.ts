import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_LEVELS, type FacilityKind } from '../src/core/facility';
import { OPEN_FIELD, cellIndex } from '../src/core/grid';
import { STAGES } from '../src/core/stages';
import { BoardPainter } from '../src/game/boardArt';
import { computeBoardLayout } from '../src/game/boardLayout';
import { FACILITY_BOX, drawLevel, drawTower, facilityImage } from '../src/game/facilityArt';
import type { Context, Pen } from '../src/game/paper';
import { STAGE_THEME } from '../src/game/stageTheme';

/** 描画の命令を受け取るだけの、画面の代わり。canvasを作った数と、画像を置いた位置を残す。 */
let created = 0;
let draws: unknown[][] = [];
function fakeContext(): Context {
  const values: Record<string, unknown> = { globalAlpha: 1 };
  return new Proxy(values, {
    get: (target, key: string) => target[key] ?? ((...args: unknown[]) => {
      if (key === 'drawImage') draws.push(args);
      return {};
    }),
    set: (target, key: string, value) => { target[key] = value; return true; },
  }) as unknown as Context;
}

beforeEach(() => {
  created = 0;
  draws = [];
  vi.stubGlobal('document', {
    createElement: () => {
      created++;
      const ctx = fakeContext();
      return { width: 0, height: 0, getContext: () => ctx };
    },
  });
  vi.stubGlobal('Path2D', class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
});

const wall = new Map<number, FacilityKind>([0, 1, 2].map((x) => [cellIndex({ x, y: 3 }), 'wall']));
const path = [OPEN_FIELD.entrance, OPEN_FIELD.castle];

const layoutOf = (width: number, height: number, field = OPEN_FIELD) => computeBoardLayout(field, width, height);
const count = (work: () => void) => {
  const before = created;
  work();
  return created - before;
};

describe('絵の使い回し（紙の絵 P2-1）', () => {
  it('同じ大きさの通知では何も作らず、マスの大きさが同じなら施設の絵を作り直さない', () => {
    const painter = new BoardPainter();
    const draw = () => painter.draw(fakeContext(), wall, NO_LEVELS, path, true);
    painter.relayout(layoutOf(750, 966), STAGE_THEME.open);
    expect(count(draw)).toBeGreaterThan(0);
    expect(count(() => { painter.relayout(layoutOf(750, 966), STAGE_THEME.open); draw(); })).toBe(0);
    expect(layoutOf(750, 968).cellSize).toBe(layoutOf(750, 966).cellSize);
    painter.relayout(layoutOf(750, 968), STAGE_THEME.open);
    expect(count(draw)).toBe(0);
  });

  it('マスの大きさが同じでも、庭が変われば地面を描き直す', () => {
    const painter = new BoardPainter();
    const [open, rocks] = [STAGES.find(({ id }) => id === 'open')!, STAGES.find(({ id }) => id === 'rocks')!];
    painter.relayout(layoutOf(750, 966, open.field), STAGE_THEME.open);
    const same = painter.repaints;
    painter.relayout(layoutOf(750, 966, open.field), STAGE_THEME.open);
    expect(painter.repaints).toBe(same);
    painter.relayout(layoutOf(750, 966, rocks.field), STAGE_THEME.rocks);
    expect(painter.repaints).toBe(same + 1);
  });

  it('マスの大きさが変われば、施設の絵も作り直す', () => {
    const painter = new BoardPainter();
    painter.relayout(layoutOf(750, 966), STAGE_THEME.open);
    painter.draw(fakeContext(), wall, NO_LEVELS, path, true);
    painter.relayout(layoutOf(500, 966), STAGE_THEME.open);
    expect(count(() => painter.draw(fakeContext(), wall, NO_LEVELS, path, true))).toBeGreaterThan(0);
  });
});

describe('強化した塔の札', () => {
  it('段階が変わった塔だけ、絵を作り直す', () => {
    const painter = new BoardPainter();
    painter.relayout(layoutOf(750, 966), STAGE_THEME.open);
    const tower = new Map([[31, 'archer' as const]]);
    const draw = (level?: 2 | 3) => painter.draw(fakeContext(), tower, level ? new Map([[31, level]]) : NO_LEVELS, path, true);
    draw();
    expect(count(() => draw())).toBe(0);
    expect(count(() => draw(2))).toBeGreaterThan(0);
    expect(count(() => draw(3))).toBeGreaterThan(0);
    expect(count(() => { draw(2); draw(3); draw(); })).toBe(0);
  });

  it.each([2, 3] as const)('Lv%iの札は、押せるマスからはみ出さない', (level) => {
    const { left, right, top, bottom } = measureArt((pen) => drawLevel(pen, level));
    expect(Math.min(left, top)).toBeGreaterThanOrEqual(-50);
    expect(Math.max(right, bottom)).toBeLessThanOrEqual(50);
  });
});

describe('つないだ生け垣の境目（紙の絵 P2-6）', () => {
  it.each([37, 45, 56, 74, 111])('1マス%i画素で、切り抜いた幅がちょうど1マスになり、隣との間が空かない', (cellSize) => {
    const joined = { left: true, right: true, down: false };
    const margin = Math.round(((FACILITY_BOX.size - 100) / 200) * cellSize);
    facilityImage(cellSize, 'wall', joined, 0);
    // 最後に置く生け垣は、切り抜く範囲を指定する。
    const [, from, , width] = draws.filter((args) => args.length === 9).at(-1)!;
    expect([from, width]).toEqual([margin, cellSize]);

    draws = [];
    const painter = new BoardPainter();
    const layout = computeBoardLayout(OPEN_FIELD, Math.ceil(cellSize * 10.5), cellSize * 40);
    expect(layout.cellSize).toBe(cellSize);
    painter.relayout(layout, STAGE_THEME.open);
    // 1回目は部品を作る描画も混ざるので、使い回す2回目を見る。
    painter.draw(fakeContext(), wall, NO_LEVELS, path, false);
    draws = [];
    painter.draw(fakeContext(), wall, NO_LEVELS, path, false);
    const lefts = draws.filter((args) => args.length === 3).slice(-3).map(([, x]) => x as number);
    expect(lefts.map((x) => x + margin)).toEqual([0, 1, 2].map((x) => layout.left + x * cellSize));
  });
});

/** 描いた図形の端を測る、Penの代わり。曲線は細かく区切り、回転と拡大も反映する。 */
function measureArt(draw: (pen: Pen) => void) {
  const box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
  let place = (x: number, y: number) => [x, y] as const;
  let scale = 1;
  const add = (x: number, y: number, pad = 0) => {
    const [px, py] = place(x, y);
    const r = pad * scale;
    box.left = Math.min(box.left, px - r);
    box.right = Math.max(box.right, px + r);
    box.top = Math.min(box.top, py - r);
    box.bottom = Math.max(box.bottom, py + r);
  };
  const path = (d: string, pad: number) => {
    let [x, y, cx, cy] = [0, 0, 0, 0];
    for (const [, command, rest] of d.matchAll(/([A-Z])([^A-Z]*)/g)) {
      const n = (rest!.match(/-?[\d.]+/g) ?? []).map(Number);
      const size = { M: 2, L: 2, H: 1, V: 1, C: 6, Q: 4, T: 2, Z: 0 }[command!];
      if (size === undefined) throw new Error(`知らない命令: ${command}`);
      for (let i = 0; i < n.length; i += size) {
        const p = n.slice(i, i + size);
        const from = [x, y] as const;
        if (command === 'H') x = p[0]!;
        else if (command === 'V') y = p[0]!;
        else [x, y] = [p.at(-2)!, p.at(-1)!];
        // 二次の曲線（QとT）も、三次の曲線の式で表す。
        if (command === 'Q') [cx, cy] = [p[0]!, p[1]!];
        else if (command === 'T') [cx, cy] = [2 * from[0] - cx, 2 * from[1] - cy];
        const third = (a: number, b: number) => a + ((b - a) * 2) / 3;
        const [ax, ay, bx, by] = command === 'C' ? p as [number, number, number, number]
          : command === 'Q' || command === 'T' ? [third(from[0], cx), third(from[1], cy), third(x, cx), third(y, cy)]
            : [from[0], from[1], x, y];
        for (let k = command === 'M' ? 20 : 0; k <= 20; k++) {
          const t = k / 20;
          const at = (a: number, b: number, c: number, e: number) =>
            a * (1 - t) ** 3 + 3 * b * t * (1 - t) ** 2 + 3 * c * t * t * (1 - t) + e * t ** 3;
          add(at(from[0], ax, bx, x), at(from[1], ay, by, y), pad);
        }
      }
    }
  };
  const pen = {
    path: (d: string) => path(d, 0),
    line: (d: string, _color: string, width: number) => path(d, width / 2),
    ellipse: (x: number, y: number, rx: number, ry: number) => {
      for (let k = 0; k < 40; k++) add(x + Math.cos((k * Math.PI) / 20) * rx, y + Math.sin((k * Math.PI) / 20) * ry);
    },
    rect: (x: number, y: number, w: number, h: number) => {
      for (const [px, py] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]] as const) add(px, py);
    },
    at: (x: number, y: number, inner: () => void, { turn = 0, scale: by = 1 } = {}) => {
      const [outer, outerScale] = [place, scale];
      const [cos, sin] = [Math.cos(turn) * by, Math.sin(turn) * by];
      place = (px, py) => outer(x + px * cos - py * sin, y + px * sin + py * cos);
      scale *= by;
      inner();
      [place, scale] = [outer, outerScale];
    },
  };
  draw(pen as unknown as Pen);
  return box;
}

describe('塔の絵の範囲（紙の絵 P2-5、P2-9）', () => {
  it.each(['archer', 'cannon', 'frost'] as const)('%s の絵は、押せるマスから上下左右にはみ出さない', (kind) => {
    const { left, right, top, bottom } = measureArt((pen) => drawTower(pen, kind));
    expect(Math.min(left, top)).toBeGreaterThanOrEqual(-50);
    expect(Math.max(right, bottom)).toBeLessThanOrEqual(50);
  });
});
