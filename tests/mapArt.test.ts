import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LONG_STAGE, STAGES } from '../src/core/stages';
import { LANDMARK } from '../src/game/landmarkArt';
import { MAP_REACH, MAP_STEP, MAP_TOP, drawMap, hillClip, hillEdge, landmarkSpot, mapHeight, winding, type MapHill } from '../src/game/mapArt';
import type { Context } from '../src/game/paper';

/** 描画の命令を受け取るだけの、画面の代わり。地図に置いた絵の位置と、線の破線を残す。 */
function fakeCanvas() {
  const [images, dashes]: [unknown[][], number[][]] = [[], []];
  const values: Record<string, unknown> = { globalAlpha: 1 };
  const context = new Proxy(values, {
    get: (target, key: string) => target[key] ?? ((...args: unknown[]) => {
      if (key === 'drawImage') images.push(args);
      if (key === 'setLineDash') dashes.push(args[0] as number[]);
      return {};
    }),
    set: (target, key: string, value) => { target[key] = value; return true; },
  }) as unknown as Context;
  return { canvas: { width: 0, height: 0, getContext: () => context } as unknown as HTMLCanvasElement, images, dashes };
}

const ALL = STAGES.length;
const hills = (opened: number): readonly MapHill[] =>
  STAGES.map(({ id }, i) => ({ id, open: i < opened, next: i === opened - 1 }));

function draw(opened: number, longOpen = true) {
  const target = fakeCanvas();
  drawMap(target.canvas, { width: 390, height: mapHeight(STAGES.length), ratio: 2, hills: hills(opened), longOpen });
  return target;
}

beforeEach(() => {
  vi.stubGlobal('document', { createElement: () => fakeCanvas().canvas });
  vi.stubGlobal('Path2D', class { ellipse() {} moveTo() {} arcTo() {} closePath() {} });
});

describe('庭のマップの絵', () => {
  it('目印を庭ごとに用意し、使い回さない', () => {
    const arts = [...STAGES, LONG_STAGE].map(({ id }) => LANDMARK[id]);
    expect(new Set(arts).size).toBe(STAGES.length + 1);
  });

  it('目印は左右に振り分け、庭が増えても、押す範囲と同じ1つ分の高さに収まる', () => {
    for (let i = 0; i < 12; i++) {
      const [x, y] = landmarkSpot(i, 320);
      expect(x < 160).toBe(i % 2 === 0);
      expect(y).toBeGreaterThan(MAP_TOP + MAP_STEP * i);
      expect(y).toBeLessThan(MAP_TOP + MAP_STEP * (i + 1));
    }
    expect(mapHeight(12)).toBe(MAP_TOP + MAP_STEP * 12);
  });

  /** 押す範囲の切り抜きを、地図の上の点に戻したもの。 */
  const area = (index: number, width: number, count = STAGES.length) =>
    [...hillClip(index, count).matchAll(/(-?[\d.]+)% (-?[\d.]+)px/g)].map(([, x, y]) =>
      [(Number(x) / 100) * width, Number(y) - MAP_REACH + (index < 0 ? 0 : MAP_TOP + MAP_STEP * index)] as const);
  const contains = (points: readonly (readonly [number, number])[], x: number, y: number) =>
    points.reduce((inside, [ax, ay], i) => {
      const [bx, by] = points.at(i - 1)!;
      return ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !inside : inside;
    }, false);
  const pressed = (x: number, y: number, width: number) =>
    [-1, ...STAGES.keys()].filter((index) => contains(area(index, width), x, y));

  it('丘の境目の波のどちら側を押しても、見えている丘の庭だけが選ばれる', () => {
    for (const width of [320, 390, 560]) {
      for (const index of STAGES.keys()) {
        for (const [dx, y] of hillEdge(index).filter(([x]) => x > 0.01 && x < 0.99)) {
          expect(pressed(dx * width, y - 2, width), `${width}px ${index}の上`).toEqual([index - 1]);
          expect(pressed(dx * width, y + 2, width), `${width}px ${index}の下`).toEqual([index]);
        }
      }
    }
    // 茶色い岩の庭が見えているのに、広い庭が始まっていた場所。
    expect(pressed(256, 393, 320)).toEqual([STAGES.findIndex(({ id }) => id === 'rocks')]);
  });

  it('波がいちばん高い所でも、広げたボタンに収まり、目印と札を切り落とさない', () => {
    for (const index of STAGES.keys()) {
      const top = MAP_TOP + MAP_STEP * index;
      for (const [, y] of hillEdge(index)) expect(Math.abs(y - top)).toBeLessThan(MAP_REACH);
      for (const width of [320, 560]) {
        const [x, y] = landmarkSpot(index, width);
        for (const [dx, dy] of [[-40, -36], [40, -36], [-40, 36], [40, 36]] as const) expect(pressed(x + dx, y + dy, width)).toEqual([index]);
        for (const [dx, dy] of [[-66, -37], [66, -37], [-66, 37], [66, 37]] as const) {
          expect(pressed(width * (index % 2 ? 0.27 : 0.73) + dx, top + 58 + dy, width)).toEqual([index]);
        }
      }
    }
  });

  it('画面の細かさに合わせた画素で描く', () => {
    const { canvas } = draw(ALL);
    expect([canvas.width, canvas.height]).toEqual([780, mapHeight(ALL) * 2]);
  });

  it('まだ選べない庭と長い守りは、目印の代わりに雲と鍵の3枚で隠す', () => {
    const all = draw(ALL).images.length;
    expect(draw(ALL - 1).images.length).toBe(all + 2);
    expect(draw(1).images.length).toBe(all + 2 * (ALL - 1));
    expect(draw(ALL, false).images.length).toBe(all + 2);
  });

  it('開いた庭までは道、その先は点線でつなぐ。端の庭でも崩れない', () => {
    const dotted = (opened: number) => draw(opened).dashes.some(([dash]) => dash === 1);
    const paved = (opened: number) => draw(opened).dashes.some(([dash]) => dash === 5);
    expect([1, 4, ALL].map(dotted)).toEqual([true, true, false]);
    expect([1, 4, ALL].map(paved)).toEqual([false, true, true]);
  });

  it('道は、すべての点を順に通る', () => {
    expect(winding([[10, 0], [90, 100]])).toBe('M10 0C10 50 90 50 90 100');
    expect(winding([[10, 0]])).toBe('M10 0');
  });
});
