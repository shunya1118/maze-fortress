import type { StageId } from '../core/stages';
import { LANDMARK, LANDMARK_SIZE, drawCloud, drawLock } from './landmarkArt';
import { PAPER, Pen, castShadow, cutOut, fixedRandom, paperGrain, type Art, type Context } from './paper';
import { STAGE_THEME } from './stageTheme';

/** 1つ目の庭が始まる高さ。それより上は、空と、長く続けるモードの丘。 */
export const MAP_TOP = 150;
/** 庭1つ分の丘の高さ。 */
export const MAP_STEP = 124;
/** 丘の端の波が、隣の庭の範囲へ入り込む分。 */
export const MAP_REACH = 30;
/** 紙のむらと影の細かさ。絵の1単位が画面のどれだけかで表す。 */
const GRAIN = 0.45;
const SHADE = 0.4;

export interface MapHill {
  readonly id: StageId;
  readonly open: boolean;
  /** 次に遊ぶ庭。目印を少し大きくする。 */
  readonly next: boolean;
}

export interface MapView {
  readonly width: number;
  readonly height: number;
  /** 画面の1pxあたりの画素数。 */
  readonly ratio: number;
  readonly hills: readonly MapHill[];
  /** 長く続けるモードを選べるか。 */
  readonly longOpen: boolean;
}

export const mapHeight = (count: number): number => MAP_TOP + MAP_STEP * count;

/** 目印の中心。左右に振り分け、札は反対側に置く。 */
export const landmarkSpot = (index: number, width: number): readonly [number, number] =>
  [width * (index % 2 ? 0.72 : 0.28), MAP_TOP + MAP_STEP * index + 52];

/** 丘の上の端。2つの曲線をつなぐ点で、横は幅に対する割合、縦は波の高さに対する割合。左右の縁が見えないように、少しはみ出させる。 */
const EDGE = [[-0.025, 0], [0.2, -1], [0.36, 1], [0.55, 0], [0.74, -1], [0.86, -1], [1.025, 0.3]] as const;

/** 庭の丘の、上の端の高さと波の高さ。 */
const hillTop = (index: number) => [MAP_TOP + MAP_STEP * index - 6, index % 2 ? -20 : 20] as const;

/** 上の端が波打ち、下まで続く紙。 */
function slope(width: number, height: number, y: number, depth: number): string {
  const [start, ...rest] = EDGE.map(([dx, dy]) => `${width * dx} ${y + depth * dy}`);
  return `M${start} C${rest.join(' ')} V${height + 9} H${width * EDGE[0][0]}Z`;
}

/** 丘の上の端を通る点。横は幅に対する割合、縦は地図の上からの高さ。 */
export function hillEdge(index: number): readonly (readonly [number, number])[] {
  const [y, depth] = hillTop(index);
  return [0, 3].flatMap((from) => Array.from({ length: 13 }, (_, i) => {
    const t = i / 12;
    const weights = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3];
    const sum = (axis: 0 | 1) => weights.reduce((total, weight, k) => total + weight * EDGE[from + k]![axis], 0);
    return [sum(0), y + depth * sum(1)] as const;
  }));
}

/** 押す範囲を、見えている丘の形に切り抜く指定。上と下に MAP_REACH ずつ広げたボタンに使う。長い守りの丘は index を -1 とする。 */
export function hillClip(index: number, count: number): string {
  const top = index < 0 ? 0 : MAP_TOP + MAP_STEP * index;
  const bottom = MAP_TOP + MAP_STEP * (index + 1);
  const upper = index < 0 ? [[0, 0], [1, 0]] as const : hillEdge(index);
  const lower = index + 1 < count ? hillEdge(index + 1) : [[0, bottom], [1, bottom]] as const;
  const point = ([x, y]: readonly [number, number]) => `${(x * 100).toFixed(2)}% ${(y - top + MAP_REACH).toFixed(1)}px`;
  return `polygon(${[...upper, ...[...lower].reverse()].map(point).join(', ')})`;
}

/** 上から下へ、点をなめらかに結ぶ。 */
export function winding(points: readonly (readonly [number, number])[]): string {
  return points.map(([x, y], i) => {
    if (i === 0) return `M${x} ${y}`;
    const [fromX, fromY] = points[i - 1]!;
    const middle = (fromY + y) / 2;
    return `C${fromX} ${middle} ${x} ${middle} ${x} ${y}`;
  }).join('');
}

/** 季節の丘を道が下っていく、庭のマップの絵。文字は重ねる画面の側で出す。 */
export function drawMap(canvas: HTMLCanvasElement, view: MapView): void {
  const { width, height, ratio, hills, longOpen } = view;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
  const pen = new Pen(ctx);
  // 影の大きさは画素で決まるので、画面の細かさに合わせる。
  const shaded = (depth: number, draw: () => void) => {
    ctx.save();
    castShadow(ctx, SHADE * ratio, depth);
    draw();
    ctx.restore();
  };
  const put = (art: Art, x: number, y: number, size: number) => {
    const image = cutOut(Math.round(size * ratio), { x: 0, y: 0, size: LANDMARK_SIZE }, art);
    ctx.drawImage(image, x - size / 2, y - size / 2, size, size);
  };
  /** まだ選べない所は、雲で隠して鍵を付ける。 */
  const putHidden = (x: number, y: number) => {
    put(drawCloud, x - 12, y + 12, 109);
    put(drawCloud, x + 17, y - 2, 88);
    put(drawLock, x, y + 5, 83);
  };
  const paper = (y: number, depth: number, colors: readonly [string, string]) => {
    shaded(0.9, () => pen.path(slope(width, height, y, depth), PAPER));
    pen.path(slope(width, height, y + 4, depth), colors[0]);
    pen.path(slope(width, height, y + MAP_STEP * 0.52, -depth * 0.8), colors[1]);
  };

  pen.path(`M0 0 H${width} V${height} H0Z`, '#bfe0ea');
  shaded(0.5, () => pen.ellipse(width * 0.86, 34, 19, 19, '#ffe08a'));
  put(drawCloud, width * 0.12, 30, 62);
  put(drawCloud, width * 0.6, 24, 50);
  const night = STAGE_THEME.long.sheets;
  paper(78, 20, [night[2], night[2]]);

  for (const [i, { id }] of hills.entries()) {
    const theme = STAGE_THEME[id];
    const top = MAP_TOP + MAP_STEP * i;
    paper(...hillTop(i), [theme.sheets[1], theme.sheets[2]]);
    shaded(0.45, () => drawBushes(pen, width, top, i, theme.bushes, theme.flowers));
  }

  const stops = hills.map((_, i) => {
    const [x, y] = landmarkSpot(i, width);
    return [x, y + 26] as const;
  });
  const reached = hills.map(({ open }) => open).lastIndexOf(true);
  if (reached < hills.length - 1) {
    shaded(0.4, () => pen.line(winding(stops.slice(Math.max(reached, 0))), PAPER, 9, { dash: [1, 16] }));
  }
  if (reached > 0) {
    const road = winding(stops.slice(0, reached + 1));
    shaded(0.6, () => pen.line(road, PAPER, 20));
    pen.line(road, '#f3ddb3', 15);
    pen.line(road, '#cfae76', 1.6, { dash: [5, 6] });
  }

  if (longOpen) put(LANDMARK.long, width * 0.24, 76, 112);
  else putHidden(width * 0.24, 76);
  for (const [i, { id, open, next }] of hills.entries()) {
    const [x, y] = landmarkSpot(i, width);
    if (open) put(LANDMARK[id], x, y, next ? 134 : 122);
    else putHidden(x, y);
  }
  coverWithGrain(ctx, ratio, width, height);
}

/** 札を置く側に散らす茂みと花。描き直しても同じ場所に出す。 */
function drawBushes(
  pen: Pen, width: number, top: number, index: number, bushes: readonly [string, string], flowers: readonly [string, string, string],
): void {
  const random = fixedRandom(31 + index * 7);
  const left = index % 2 ? 0 : 0.62;
  for (let i = 0; i < 9; i++) {
    const [x, y, size] = [width * (left + random() * 0.38), top + 18 + random() * (MAP_STEP - 34), 7 + random() * 6];
    pen.ellipse(x, y, size, size * 0.8, bushes[i % 2]!);
    if (i % 2) pen.flower(x, y - 1, 2.6, flowers[i % 3]!, '#e5785f');
  }
}

function coverWithGrain(ctx: Context, ratio: number, width: number, height: number): void {
  const grain = paperGrain(ctx, GRAIN * ratio);
  if (!grain) return;
  // むらは画素の大きさで作ってあるので、拡大せずに敷く。
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = grain;
  ctx.fillRect(0, 0, width * ratio + 1, height * ratio + 1);
  ctx.restore();
}
