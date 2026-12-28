import type { EnemyKind } from '../core/battle';
import type { Facilities, FacilityKind } from '../core/facility';
import { OPEN_FIELD, cellAt, cellIndex, isInside, type Cell } from '../core/grid';
import { cellCenter, type BoardLayout } from './boardLayout';
import type { StageTheme } from './stageTheme';

type Context = CanvasRenderingContext2D;

/** 描き直しても装飾の位置が変わらないように、固定の数列から乱数を作る。 */
function decorationRandom(): () => number {
  let seed = 11;
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

const DRAW = { archer: drawArcher, cannon: drawCannon, frost: drawFrost, thorn: drawThorn, ice: drawIce, magic: drawMagic } as const;

/** s四方の領域に施設を1つ描く。ボタンの絵に使う。屋根が切れないように、少し縮める。 */
export function drawFacility(ctx: Context, s: number, kind: FacilityKind): void {
  const cellSize = s * 0.94;
  const layout: BoardLayout = { field: OPEN_FIELD, width: s, height: s, left: (s - cellSize) / 2, top: s - cellSize, cellSize };
  const cell = { x: 0, y: 0 };
  if (kind === 'wall') drawWall(ctx, layout, cell, new Map());
  else DRAW[kind](ctx, layout, cell);
}

/** 草地、洞窟、城、道、施設を1枚に描く。仮素材で、画像ファイルは使わない。 */
export function drawBoard(
  ctx: Context,
  layout: BoardLayout,
  facilities: Facilities,
  path: readonly Cell[],
  theme: StageTheme,
): void {
  ctx.clearRect(0, 0, layout.width, layout.height);
  drawMeadow(ctx, layout, theme);
  for (const index of layout.field.beds) drawBed(ctx, layout, cellAt(index));
  drawRoad(ctx, layout, path);
  drawGrid(ctx, layout);
  drawCave(ctx, layout);
  drawCastle(ctx, layout);
  for (const index of layout.field.rocks) drawRock(ctx, layout, cellAt(index));
  // 上の行から描き、下の施設が手前に重なるようにする。
  for (const [index, kind] of [...facilities].sort(([a], [b]) => a - b)) {
    if (kind === 'wall') drawWall(ctx, layout, cellAt(index), facilities);
    else DRAW[kind](ctx, layout, cellAt(index));
  }
}

function drawMeadow(ctx: Context, layout: BoardLayout, theme: StageTheme): void {
  const { width, height, left, top, cellSize: s, field } = layout;
  const random = decorationRandom();
  ctx.fillStyle = theme.ground;
  ctx.fillRect(0, 0, width, height);

  // 水彩のにじみ。
  for (let i = 0; i < 45; i++) {
    const x = random() * width;
    const y = random() * height;
    const r = s * (1 + random() * 2.5);
    const color = theme.washes[random() < 0.5 ? 0 : 1];
    const wash = ctx.createRadialGradient(x, y, 0, x, y, r);
    wash.addColorStop(0, `rgba(${color}, 0.3)`);
    wash.addColorStop(1, `rgba(${color}, 0)`);
    ctx.fillStyle = wash;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // 建設できる範囲を明るくする。
  ctx.fillStyle = theme.field;
  ctx.fillRect(left, top, field.cols * s, field.rows * s);

  // 茂みと花は盤外だけに置く。
  for (let i = 0; i < 90; i++) {
    const y = random() * height;
    const nearEdge = random() * Math.max(left - s * 0.15, 0);
    const x = random() < 0.5 ? nearEdge : width - nearEdge;
    const r = s * (0.14 + random() * 0.2);
    ctx.fillStyle = theme.bushes[i % 3]!;
    circle(ctx, x, y, r);
    if (i % 3 === 0) {
      ctx.fillStyle = theme.flowers[i % 2 === 0 ? 0 : 1];
      for (let petal = 0; petal < 5; petal++) {
        const angle = (petal * Math.PI * 2) / 5;
        circle(ctx, x + Math.cos(angle) * s * 0.07, y + Math.sin(angle) * s * 0.07, s * 0.05);
      }
      ctx.fillStyle = '#eebf45';
      circle(ctx, x, y, s * 0.04);
    }
  }
}

/** 花壇。敵は踏んで通れるので、道より先に描く。 */
function drawBed(ctx: Context, layout: BoardLayout, cell: Cell): void {
  const s = layout.cellSize;
  const { x, y } = cellCenter(layout, cell);
  ctx.fillStyle = (cell.x + cell.y) % 2 ? '#b98a62' : '#c1946b';
  ctx.fillRect(x - s / 2, y - s / 2, s, s);
  for (const [i, [dx, dy]] of ([[-0.24, -0.22], [0.24, -0.22], [-0.24, 0.24], [0.24, 0.24]] as const).entries()) {
    ctx.fillStyle = '#5f9147';
    circle(ctx, x + dx * s, y + (dy + 0.07) * s, s * 0.13);
    ctx.fillStyle = ['#f08fa6', '#fff6e0', '#f3c04b', '#c79be0'][(i + cell.x + cell.y * 3) % 4]!;
    circle(ctx, x + dx * s, y + dy * s, s * 0.1);
    ctx.fillStyle = '#8a5a22';
    circle(ctx, x + dx * s, y + dy * s, s * 0.035);
  }
}

/** 最初からある岩。四角い石壁と見分けられるように、丸く、こげ茶にする。 */
function drawRock(ctx: Context, layout: BoardLayout, cell: Cell): void {
  const s = layout.cellSize;
  const { x, y } = cellCenter(layout, cell);
  const shape = (color: string, points: readonly (readonly [number, number])[]) => {
    ctx.beginPath();
    for (const [dx, dy] of points) ctx.lineTo(x + dx * s, y + dy * s);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  };
  ctx.fillStyle = 'rgba(40, 45, 20, 0.35)';
  ctx.fillRect(x - 0.4 * s, y + 0.34 * s, 0.84 * s, 0.12 * s);
  shape('#4b4038', [[-0.46, 0.4], [-0.48, 0.02], [-0.3, -0.34], [0.06, -0.47], [0.36, -0.32], [0.48, 0.06], [0.45, 0.4]]);
  shape('#7b6b5d', [[-0.41, 0.35], [-0.42, 0.04], [-0.26, -0.29], [0.06, -0.41], [0.31, -0.27], [0.42, 0.08], [0.39, 0.35]]);
  shape('#a59483', [[-0.36, 0.02], [-0.23, -0.25], [0.05, -0.36], [0.26, -0.24], [0.08, -0.04], [-0.14, 0.08]]);
  shape('#5f5147', [[0.08, -0.04], [0.26, -0.24], [0.42, 0.08], [0.39, 0.35], [0.14, 0.35]]);
}

function drawRoad(ctx: Context, layout: BoardLayout, path: readonly Cell[]): void {
  const s = layout.cellSize;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [color, lineWidth] of [['#c29a55', 0.78], ['#ecd193', 0.66]] as const) {
    ctx.beginPath();
    for (const cell of path) {
      const { x, y } = cellCenter(layout, cell);
      ctx.lineTo(x, y);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = s * lineWidth;
    ctx.stroke();
  }
}

function drawGrid(ctx: Context, { left, top, cellSize: s, field: { cols, rows } }: BoardLayout): void {
  ctx.beginPath();
  for (let x = 1; x < cols; x++) {
    ctx.moveTo(left + x * s, top);
    ctx.lineTo(left + x * s, top + rows * s);
  }
  for (let y = 1; y < rows; y++) {
    ctx.moveTo(left, top + y * s);
    ctx.lineTo(left + cols * s, top + y * s);
  }
  ctx.strokeStyle = 'rgba(70, 95, 40, 0.28)';
  ctx.lineWidth = Math.max(1, s * 0.025);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(70, 95, 40, 0.7)';
  ctx.lineWidth = Math.max(1, s * 0.05);
  ctx.strokeRect(left, top, cols * s, rows * s);
}

function drawCave(ctx: Context, layout: BoardLayout): void {
  const s = layout.cellSize;
  const { x, y } = cellCenter(layout, layout.field.entrance);
  const rocks = [
    [-0.62, -0.45, 0.34], [0.62, -0.45, 0.34], [-0.5, -0.8, 0.38], [0.5, -0.8, 0.38],
    [0, -0.95, 0.42], [-0.92, -0.62, 0.22], [0.92, -0.62, 0.22],
  ] as const;
  for (const [dx, dy, r] of rocks) {
    ctx.fillStyle = '#77756b';
    circle(ctx, x + dx * s, y + dy * s, r * s);
    ctx.fillStyle = '#a3a092';
    circle(ctx, x + (dx - 0.04) * s, y + (dy - 0.05) * s, r * s * 0.82);
  }
  ctx.fillStyle = '#2f2620';
  archPath(ctx, x, y - 0.1 * s, 0.4 * s, 0.75 * s);
  ctx.fill();
  ctx.fillStyle = '#638f45';
  for (const dx of [-0.55, -0.3, 0.35, 0.6]) circle(ctx, x + dx * s, y - 0.98 * s, 0.13 * s);
}

function drawCastle(ctx: Context, layout: BoardLayout): void {
  const s = layout.cellSize;
  const { x, y } = cellCenter(layout, layout.field.castle);
  const box = (dx: number, dy: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x + dx * s, y + dy * s, w * s, h * s);
  };
  const roof = (dx: number, baseY: number, halfWidth: number, h: number) => {
    ctx.beginPath();
    ctx.moveTo(x + (dx - halfWidth) * s, y + baseY * s);
    ctx.lineTo(x + dx * s, y + (baseY - h) * s);
    ctx.lineTo(x + (dx + halfWidth) * s, y + baseY * s);
    ctx.closePath();
    ctx.fillStyle = '#c4503a';
    ctx.fill();
    ctx.strokeStyle = '#7d2f25';
    ctx.lineWidth = Math.max(1, s * 0.03);
    ctx.stroke();
  };

  box(-0.46, 0.05, 0.92, 0.8, '#8d8371');
  box(-0.43, 0.08, 0.86, 0.75, '#d8ccb0');
  for (const dx of [-0.36, 0.36]) {
    box(dx - 0.14, -0.12, 0.28, 0.97, '#8d8371');
    box(dx - 0.11, -0.09, 0.22, 0.92, '#e6dcc2');
    roof(dx, -0.1, 0.19, 0.3);
  }
  box(-0.17, -0.16, 0.34, 0.3, '#e6dcc2');
  roof(0, -0.14, 0.25, 0.34);
  ctx.fillStyle = '#6b4425';
  archPath(ctx, x, y + 0.85 * s, 0.17 * s, 0.5 * s);
  ctx.fill();
}

function drawWall(ctx: Context, layout: BoardLayout, cell: Cell, facilities: Facilities): void {
  const s = layout.cellSize;
  const center = cellCenter(layout, cell);
  const x = center.x - s / 2;
  const y = center.y - s / 2;
  const connected = (dx: number, dy: number) => {
    const next = { x: cell.x + dx, y: cell.y + dy };
    return isInside(layout.field, next) && facilities.get(cellIndex(next)) === 'wall';
  };
  // 隣の壁とつながる側は隙間を空けない。
  const inset = s * 0.06;
  const x0 = x + (connected(-1, 0) ? 0 : inset);
  const x1 = x + s - (connected(1, 0) ? 0 : inset);
  const y0 = y + (connected(0, -1) ? 0 : inset);
  const y1 = y + s - (connected(0, 1) ? 0 : inset);

  ctx.fillStyle = '#67655c';
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  const gap = Math.max(1, s * 0.04);
  const stone = (sx: number, sy: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x0 + sx * (x1 - x0) + gap / 2, y0 + sy * (y1 - y0) + gap / 2, w * (x1 - x0) - gap, h * (y1 - y0) - gap);
  };
  stone(0, 0, 0.5, 0.36, '#d3cfbf');
  stone(0.5, 0, 0.5, 0.36, '#c4c0af');
  stone(0, 0.36, 0.3, 0.32, '#a5a293');
  stone(0.3, 0.36, 0.45, 0.32, '#b3afa0');
  stone(0.75, 0.36, 0.25, 0.32, '#a09d8f');
  stone(0, 0.68, 0.55, 0.32, '#98958a');
  stone(0.55, 0.68, 0.45, 0.32, '#8e8b80');

  const moss = (cell.x * 7 + cell.y * 13) % 4;
  ctx.fillStyle = '#6d9a48';
  circle(ctx, x + s * (0.2 + moss * 0.18), y + s * 0.12, s * 0.09);
  circle(ctx, x + s * (0.31 + moss * 0.18), y + s * 0.15, s * 0.07);
  circle(ctx, x + s * (0.8 - moss * 0.15), y + s * 0.88, s * 0.08);
}

/** 石の土台、木の見張り台、赤い屋根の弓塔。 */
function drawArcher(ctx: Context, layout: BoardLayout, cell: Cell): void {
  const s = layout.cellSize;
  const { x, y } = cellCenter(layout, cell);
  const box = (dx: number, dy: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x + dx * s, y + dy * s, w * s, h * s);
  };
  box(-0.38, 0.1, 0.76, 0.36, '#67655c');
  box(-0.35, 0.13, 0.34, 0.13, '#c4c0af');
  box(0.01, 0.13, 0.34, 0.13, '#b3afa0');
  box(-0.35, 0.28, 0.24, 0.15, '#a5a293');
  box(-0.09, 0.28, 0.44, 0.15, '#98958a');
  // 射手。緑の頭巾と顔。
  ctx.fillStyle = '#4f8a3c';
  circle(ctx, x, y - 0.08 * s, 0.15 * s);
  ctx.fillStyle = '#f0c79a';
  circle(ctx, x, y - 0.04 * s, 0.1 * s);
  box(-0.42, 0.02, 0.84, 0.12, '#7a4a25');
  box(-0.34, -0.2, 0.07, 0.24, '#8d5a30');
  box(0.27, -0.2, 0.07, 0.24, '#8d5a30');
  ctx.beginPath();
  ctx.moveTo(x - 0.46 * s, y - 0.16 * s);
  ctx.lineTo(x, y - 0.52 * s);
  ctx.lineTo(x + 0.46 * s, y - 0.16 * s);
  ctx.closePath();
  ctx.fillStyle = '#c4503a';
  ctx.fill();
  ctx.strokeStyle = '#7d2f25';
  ctx.lineWidth = Math.max(1, s * 0.04);
  ctx.stroke();
}

/** 石の台に、上を向いた大砲を載せた塔。 */
function drawCannon(ctx: Context, layout: BoardLayout, cell: Cell): void {
  const s = layout.cellSize;
  const { x, y } = cellCenter(layout, cell);
  ctx.fillStyle = '#6b6358';
  ctx.fillRect(x - 0.44 * s, y - 0.02 * s, 0.88 * s, 0.46 * s);
  ctx.fillStyle = '#b8b0a0';
  ctx.fillRect(x - 0.4 * s, y + 0.06 * s, 0.8 * s, 0.34 * s);
  ctx.fillStyle = '#d6cfc0';
  for (const dx of [-0.44, -0.12, 0.2]) ctx.fillRect(x + dx * s, y - 0.08 * s, 0.24 * s, 0.16 * s);
  // 砲身と、金の輪。
  ctx.save();
  ctx.translate(x, y - 0.06 * s);
  ctx.rotate(-Math.PI / 5);
  ctx.fillStyle = '#24262c';
  ctx.fillRect(-0.26 * s, -0.17 * s, 0.64 * s, 0.34 * s);
  circle(ctx, -0.26 * s, 0, 0.17 * s);
  ctx.fillStyle = '#4d525e';
  ctx.fillRect(-0.24 * s, -0.12 * s, 0.58 * s, 0.1 * s);
  ctx.fillStyle = '#dcae45';
  ctx.fillRect(0.3 * s, -0.2 * s, 0.09 * s, 0.4 * s);
  ctx.fillRect(-0.12 * s, -0.17 * s, 0.07 * s, 0.34 * s);
  ctx.restore();
  ctx.fillStyle = '#7b5130';
  circle(ctx, x - 0.02 * s, y + 0.14 * s, 0.15 * s);
  ctx.fillStyle = '#dcae45';
  circle(ctx, x - 0.02 * s, y + 0.14 * s, 0.06 * s);
}

/** 青い屋根の石塔。上に氷の結晶を載せる。 */
function drawFrost(ctx: Context, layout: BoardLayout, cell: Cell): void {
  const s = layout.cellSize;
  const { x, y } = cellCenter(layout, cell);
  const shape = (color: string, points: readonly (readonly [number, number])[]) => {
    ctx.beginPath();
    for (const [dx, dy] of points) ctx.lineTo(x + dx * s, y + dy * s);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  };
  ctx.fillStyle = '#6b6358';
  ctx.fillRect(x - 0.32 * s, y - 0.06 * s, 0.64 * s, 0.5 * s);
  ctx.fillStyle = '#c4bdae';
  ctx.fillRect(x - 0.28 * s, y - 0.02 * s, 0.56 * s, 0.42 * s);
  // 雪の旗。
  shape('#2f5fb5', [[-0.14, 0.04], [0.14, 0.04], [0.14, 0.3], [0, 0.38], [-0.14, 0.3]]);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(1, 0.035 * s);
  ctx.beginPath();
  for (let n = 0; n < 3; n++) {
    const dx = Math.cos((n * Math.PI) / 3 + Math.PI / 6) * 0.09 * s;
    const dy = Math.sin((n * Math.PI) / 3 + Math.PI / 6) * 0.09 * s;
    ctx.moveTo(x - dx, y + 0.18 * s - dy);
    ctx.lineTo(x + dx, y + 0.18 * s + dy);
  }
  ctx.stroke();
  // 屋根と結晶。
  shape('#25457f', [[-0.42, -0.02], [0, -0.38], [0.42, -0.02]]);
  shape('#4f7fd0', [[-0.32, -0.05], [0, -0.33], [0.32, -0.05]]);
  shape('#2f86c4', [[0, -0.58], [0.14, -0.38], [0, -0.18], [-0.14, -0.38]]);
  shape('#c9f0ff', [[0, -0.52], [0.09, -0.38], [0, -0.24], [-0.09, -0.38]]);
}

/** 四方に棘が突き出た、茨のからむ壁。 */
function drawThorn(ctx: Context, layout: BoardLayout, cell: Cell): void {
  const s = layout.cellSize;
  const { x, y } = cellCenter(layout, cell);
  ctx.fillStyle = '#5d2338';
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    for (const side of [-0.22, 0, 0.22]) {
      const tip = { x: x + (dx * 0.5 + dy * side) * s, y: y + (dy * 0.5 + dx * side) * s };
      const base = { x: x + (dx * 0.28 + dy * side) * s, y: y + (dy * 0.28 + dx * side) * s };
      ctx.beginPath();
      ctx.moveTo(base.x - dy * 0.1 * s, base.y - dx * 0.1 * s);
      ctx.lineTo(tip.x, tip.y);
      ctx.lineTo(base.x + dy * 0.1 * s, base.y + dx * 0.1 * s);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.fillStyle = '#6b6358';
  ctx.fillRect(x - 0.34 * s, y - 0.34 * s, 0.68 * s, 0.68 * s);
  ctx.fillStyle = '#a79d8c';
  ctx.fillRect(x - 0.3 * s, y - 0.3 * s, 0.6 * s, 0.6 * s);
  // 茨のつると花。
  ctx.strokeStyle = '#4f7f41';
  ctx.lineWidth = s * 0.08;
  ctx.beginPath();
  ctx.moveTo(x - 0.3 * s, y + 0.18 * s);
  ctx.quadraticCurveTo(x - 0.05 * s, y - 0.32 * s, x + 0.08 * s, y);
  ctx.quadraticCurveTo(x + 0.18 * s, y + 0.28 * s, x + 0.3 * s, y - 0.16 * s);
  ctx.stroke();
  ctx.fillStyle = '#c23a5c';
  circle(ctx, x - 0.1 * s, y - 0.1 * s, 0.09 * s);
  circle(ctx, x + 0.18 * s, y + 0.12 * s, 0.08 * s);
}

/** 台座から氷柱が立ち上がり、手前に雪の結晶が付いた壁。 */
function drawIce(ctx: Context, layout: BoardLayout, cell: Cell): void {
  const s = layout.cellSize;
  const { x, y } = cellCenter(layout, cell);
  ctx.fillStyle = '#4b86a6';
  ctx.fillRect(x - 0.44 * s, y - 0.08 * s, 0.88 * s, 0.5 * s);
  for (const [dx, top, half] of [[-0.27, -0.34, 0.17], [0.27, -0.3, 0.17], [0, -0.48, 0.2]] as const) {
    ctx.fillStyle = '#4b86a6';
    spike(ctx, x + dx * s, y + top * s, half * s, y + 0.1 * s);
    ctx.fillStyle = '#a9def2';
    spike(ctx, x + dx * s, y + (top + 0.06) * s, (half - 0.04) * s, y + 0.1 * s);
  }
  ctx.fillStyle = '#c9ecf8';
  ctx.fillRect(x - 0.4 * s, y + 0.02 * s, 0.8 * s, 0.36 * s);
  ctx.strokeStyle = '#2f7fa8';
  ctx.lineWidth = s * 0.05;
  ctx.beginPath();
  for (let arm = 0; arm < 3; arm++) {
    const angle = (arm * Math.PI) / 3 + Math.PI / 2;
    const dx = Math.cos(angle) * 0.15 * s;
    const dy = Math.sin(angle) * 0.15 * s;
    ctx.moveTo(x - dx, y + 0.2 * s - dy);
    ctx.lineTo(x + dx, y + 0.2 * s + dy);
  }
  ctx.stroke();
}

function spike(ctx: Context, x: number, top: number, half: number, bottom: number): void {
  ctx.beginPath();
  ctx.moveTo(x - half, bottom);
  ctx.lineTo(x, top);
  ctx.lineTo(x + half, bottom);
  ctx.closePath();
  ctx.fill();
}

/** 石の台座に、紫の魔石をはめた壁。 */
function drawMagic(ctx: Context, layout: BoardLayout, cell: Cell): void {
  const s = layout.cellSize;
  const { x, y } = cellCenter(layout, cell);
  ctx.fillStyle = '#4a3b63';
  ctx.fillRect(x - 0.44 * s, y - 0.4 * s, 0.88 * s, 0.82 * s);
  ctx.fillStyle = '#b3a9c4';
  ctx.fillRect(x - 0.4 * s, y - 0.36 * s, 0.8 * s, 0.74 * s);
  ctx.fillStyle = '#e8c65a';
  for (const [dx, dy] of [[-0.3, -0.26], [0.3, -0.26], [-0.3, 0.28], [0.3, 0.28]] as const) {
    circle(ctx, x + dx * s, y + dy * s, 0.05 * s);
  }
  const glow = ctx.createRadialGradient(x, y, 0, x, y, 0.36 * s);
  glow.addColorStop(0, 'rgba(236, 214, 255, 1)');
  glow.addColorStop(1, 'rgba(236, 214, 255, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x - 0.36 * s, y - 0.36 * s, 0.72 * s, 0.72 * s);
  for (const [color, size] of [['#43246f', 1], ['#8b55cf', 0.78], ['#d3b0f7', 0.36]] as const) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, y - 0.31 * size * s);
    ctx.lineTo(x + 0.21 * size * s, y);
    ctx.lineTo(x, y + 0.31 * size * s);
    ctx.lineTo(x - 0.21 * size * s, y);
    ctx.closePath();
    ctx.fill();
  }
}

const DRAW_ENEMY = { goblin: drawGoblin, wolf: drawWolf, slime: drawSlime, orc: drawOrc, boar: drawBoar } as const;

/** normal：ふだん、chilled：遅くなっている、frozen：止まっている。 */
export const ENEMY_LOOKS = ['normal', 'chilled', 'frozen'] as const;
export type EnemyLook = (typeof ENEMY_LOOKS)[number];

/** s四方の領域に敵を描く。遅い敵は全体を水色にし、止まった敵は足元も凍らせる。 */
export function drawEnemy(ctx: Context, s: number, kind: EnemyKind, look: EnemyLook, charging = false): void {
  DRAW_ENEMY[kind](ctx, s, charging);
  if (look === 'normal') return;
  // 描いた部分だけに色を重ねる。
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = 'rgba(140, 220, 250, 0.62)';
  ctx.fillRect(0, 0, s, s);
  ctx.restore();
  if (look === 'chilled') return;
  // 群れで重なっても種類が分かるように、顔は隠さず足元だけを氷で覆う。
  polygon(ctx, s, '#2a6fb5', [
    [0.04, 0.96], [0, 0.56], [0.2, 0.74], [0.28, 0.58], [0.42, 0.78], [0.56, 0.6], [0.7, 0.76], [0.98, 0.52], [0.96, 0.96],
  ]);
  polygon(ctx, s, '#d8f3ff', [
    [0.08, 0.93], [0.06, 0.66], [0.2, 0.81], [0.28, 0.68], [0.42, 0.85], [0.56, 0.7], [0.7, 0.83], [0.92, 0.63], [0.92, 0.93],
  ]);
}

/** 1マスを1とした座標で多角形を塗る。 */
function polygon(ctx: Context, s: number, color: string, points: readonly (readonly [number, number])[]): void {
  ctx.beginPath();
  for (const [x, y] of points) ctx.lineTo(x * s, y * s);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

/** 鎧と赤いマントのイノシシ。突進中は鎧が外れ、赤くなって目が光る。 */
function drawBoar(ctx: Context, s: number, charging: boolean): void {
  const shape = (color: string, points: readonly (readonly [number, number])[]) => polygon(ctx, s, color, points);
  const dark = charging ? '#6e2a1c' : '#4a3020';
  const fur = charging ? '#b0472e' : '#7d5638';
  ctx.fillStyle = 'rgba(60, 40, 20, 0.35)';
  ctx.fillRect(0.12 * s, 0.86 * s, 0.76 * s, 0.05 * s);
  // マントと脚。
  shape('#b5282c', [[0.34, 0.3], [0.02, 0.2], [0.1, 0.36], [0, 0.5], [0.2, 0.56], [0.4, 0.5]]);
  ctx.fillStyle = dark;
  for (const x of [0.2, 0.34, 0.54, 0.67]) ctx.fillRect(x * s, 0.7 * s, 0.1 * s, 0.18 * s);
  // 胴と、背中のたてがみ。
  shape(dark, [[0.14, 0.48], [0.24, 0.26], [0.34, 0.3], [0.42, 0.2], [0.5, 0.27], [0.6, 0.22], [0.72, 0.36], [0.7, 0.5]]);
  shape(fur, [[0.14, 0.46], [0.3, 0.32], [0.6, 0.3], [0.78, 0.44], [0.76, 0.74], [0.24, 0.76], [0.12, 0.62]]);
  if (!charging) {
    shape('#5f6672', [[0.2, 0.42], [0.32, 0.27], [0.6, 0.25], [0.66, 0.6], [0.22, 0.62]]);
    shape('#a3abb8', [[0.24, 0.42], [0.34, 0.31], [0.57, 0.29], [0.61, 0.55], [0.26, 0.57]]);
    ctx.fillStyle = '#c9a24b';
    for (const [x, y] of [[0.3, 0.5], [0.43, 0.49], [0.56, 0.47]] as const) circle(ctx, x * s, y * s, 0.025 * s);
  }
  // 耳、顔、鼻、牙。
  shape(dark, [[0.6, 0.38], [0.6, 0.18], [0.74, 0.34]]);
  ctx.fillStyle = fur;
  circle(ctx, 0.74 * s, 0.52 * s, 0.18 * s);
  shape('#d99a86', [[0.84, 0.46], [0.98, 0.5], [0.98, 0.66], [0.82, 0.68]]);
  ctx.fillStyle = '#4a1f18';
  for (const y of [0.55, 0.61]) circle(ctx, 0.94 * s, y * s, 0.018 * s);
  shape('#fff6dc', [[0.76, 0.68], [0.9, 0.7], [0.94, 0.48], [0.86, 0.62]]);
  ctx.fillStyle = charging ? '#fff2a0' : '#ffffff';
  circle(ctx, 0.76 * s, 0.46 * s, 0.045 * s);
  ctx.fillStyle = charging ? '#d01818' : '#2a1a10';
  circle(ctx, 0.775 * s, 0.465 * s, 0.025 * s);
}

/** 兜をかぶった大きなオーク。1マスいっぱいに描き、ゴブリンと見分ける。 */
function drawOrc(ctx: Context, s: number): void {
  const shape = (color: string, points: readonly (readonly [number, number])[]) => polygon(ctx, s, color, points);
  ctx.fillStyle = 'rgba(60, 40, 20, 0.35)';
  ctx.fillRect(0.12 * s, 0.92 * s, 0.76 * s, 0.05 * s);
  // 足、体、鉄の胴当て。
  ctx.fillStyle = '#3b2a1e';
  ctx.fillRect(0.26 * s, 0.82 * s, 0.18 * s, 0.13 * s);
  ctx.fillRect(0.56 * s, 0.82 * s, 0.18 * s, 0.13 * s);
  shape('#4d6636', [[0.08, 0.5], [0.92, 0.5], [0.96, 0.74], [0.76, 0.86], [0.24, 0.86], [0.04, 0.74]]);
  shape('#7c828e', [[0.24, 0.52], [0.76, 0.52], [0.72, 0.84], [0.28, 0.84]]);
  ctx.fillStyle = '#c9a24b';
  ctx.fillRect(0.26 * s, 0.7 * s, 0.48 * s, 0.05 * s);
  // 顔、牙、目。
  ctx.fillStyle = '#6f8f4b';
  circle(ctx, 0.5 * s, 0.38 * s, 0.25 * s);
  shape('#fff6dc', [[0.34, 0.54], [0.38, 0.4], [0.43, 0.54]]);
  shape('#fff6dc', [[0.57, 0.54], [0.62, 0.4], [0.66, 0.54]]);
  ctx.fillStyle = '#ffdf5a';
  for (const x of [0.41, 0.6]) circle(ctx, x * s, 0.36 * s, 0.045 * s);
  ctx.fillStyle = '#2a1a10';
  for (const x of [0.42, 0.61]) circle(ctx, x * s, 0.365 * s, 0.022 * s);
  // 角のついた兜。
  shape('#565c68', [[0.24, 0.3], [0.3, 0.12], [0.5, 0.05], [0.7, 0.12], [0.76, 0.3]]);
  shape('#f0e3c0', [[0.27, 0.24], [0.08, 0.02], [0.36, 0.13]]);
  shape('#f0e3c0', [[0.73, 0.24], [0.92, 0.02], [0.64, 0.13]]);
}

/** 紫のスライム。群れで重なるので、ほかの敵より小さくする。 */
function drawSlime(ctx: Context, s: number): void {
  ctx.fillStyle = 'rgba(60, 40, 20, 0.3)';
  ctx.fillRect(0.24 * s, 0.84 * s, 0.52 * s, 0.05 * s);
  const blob = (color: string, inset: number) => {
    ctx.beginPath();
    ctx.moveTo((0.2 + inset) * s, (0.86 - inset) * s);
    ctx.bezierCurveTo((0.16 + inset) * s, 0.5 * s, 0.38 * s, (0.4 + inset) * s, 0.5 * s, (0.4 + inset) * s);
    ctx.bezierCurveTo(0.62 * s, (0.4 + inset) * s, (0.84 - inset) * s, 0.5 * s, (0.8 - inset) * s, (0.86 - inset) * s);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  };
  blob('#5b2f86', 0);
  blob('#a765d6', 0.035);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
  circle(ctx, 0.4 * s, 0.54 * s, 0.05 * s);
  ctx.fillStyle = '#ffffff';
  for (const x of [0.5, 0.67]) circle(ctx, x * s, 0.64 * s, 0.06 * s);
  ctx.fillStyle = '#2a1540';
  for (const x of [0.52, 0.69]) circle(ctx, x * s, 0.65 * s, 0.03 * s);
  ctx.fillRect(0.54 * s, 0.75 * s, 0.1 * s, 0.03 * s);
}

/** 灰色の狼。ゴブリンより低く横に長い。 */
function drawWolf(ctx: Context, s: number): void {
  const shape = (color: string, points: readonly (readonly [number, number])[]) => polygon(ctx, s, color, points);
  ctx.fillStyle = 'rgba(60, 40, 20, 0.3)';
  ctx.fillRect(0.14 * s, 0.84 * s, 0.7 * s, 0.05 * s);
  // 尾、脚、胴。
  shape('#3f4654', [[0.24, 0.5], [0.02, 0.34], [0.08, 0.58], [0.24, 0.64]]);
  ctx.fillStyle = '#3f4654';
  for (const x of [0.2, 0.32, 0.54, 0.66]) ctx.fillRect(x * s, 0.66 * s, 0.08 * s, 0.2 * s);
  shape('#6d7687', [[0.18, 0.48], [0.44, 0.42], [0.76, 0.46], [0.74, 0.7], [0.4, 0.68], [0.18, 0.72]]);
  shape('#c9ced8', [[0.3, 0.68], [0.7, 0.64], [0.72, 0.72], [0.4, 0.73]]);
  // 耳、顔、鼻先。
  shape('#3f4654', [[0.58, 0.32], [0.58, 0.1], [0.7, 0.28]]);
  shape('#3f4654', [[0.74, 0.28], [0.84, 0.1], [0.86, 0.34]]);
  ctx.fillStyle = '#6d7687';
  circle(ctx, 0.72 * s, 0.42 * s, 0.18 * s);
  shape('#c9ced8', [[0.72, 0.42], [0.97, 0.47], [0.95, 0.56], [0.7, 0.58]]);
  ctx.fillStyle = '#1f2229';
  circle(ctx, 0.95 * s, 0.48 * s, 0.035 * s);
  ctx.fillStyle = '#ffd447';
  circle(ctx, 0.72 * s, 0.38 * s, 0.045 * s);
  ctx.fillStyle = '#1f2229';
  circle(ctx, 0.73 * s, 0.38 * s, 0.022 * s);
}

/** 赤い頭巾のゴブリン。 */
function drawGoblin(ctx: Context, s: number): void {
  const shape = (color: string, points: readonly (readonly [number, number])[]) => polygon(ctx, s, color, points);
  ctx.fillStyle = 'rgba(60, 40, 20, 0.3)';
  ctx.fillRect(0.3 * s, 0.84 * s, 0.4 * s, 0.05 * s);
  ctx.fillStyle = '#5b3a22';
  ctx.fillRect(0.37 * s, 0.76 * s, 0.09 * s, 0.1 * s);
  ctx.fillRect(0.54 * s, 0.76 * s, 0.09 * s, 0.1 * s);
  shape('#7b5130', [[0.36, 0.55], [0.64, 0.55], [0.68, 0.8], [0.32, 0.8]]);
  shape('#5e8f34', [[0.36, 0.42], [0.1, 0.32], [0.34, 0.54]]);
  shape('#5e8f34', [[0.64, 0.42], [0.9, 0.32], [0.66, 0.54]]);
  ctx.fillStyle = '#79ad45';
  circle(ctx, 0.5 * s, 0.45 * s, 0.19 * s);
  shape('#b5382c', [[0.28, 0.38], [0.5, 0.12], [0.72, 0.38], [0.5, 0.31]]);
  ctx.fillStyle = '#fff6c8';
  circle(ctx, 0.43 * s, 0.44 * s, 0.045 * s);
  circle(ctx, 0.57 * s, 0.44 * s, 0.045 * s);
  ctx.fillStyle = '#2b1a10';
  circle(ctx, 0.43 * s, 0.45 * s, 0.022 * s);
  circle(ctx, 0.57 * s, 0.45 * s, 0.022 * s);
  ctx.fillRect(0.42 * s, 0.53 * s, 0.16 * s, 0.03 * s);
}

function circle(ctx: Context, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/** 底辺の中央が (x, bottom) にあるアーチ形。 */
function archPath(ctx: Context, x: number, bottom: number, halfWidth: number, height: number): void {
  ctx.beginPath();
  ctx.moveTo(x - halfWidth, bottom);
  ctx.lineTo(x - halfWidth, bottom - height + halfWidth);
  ctx.arc(x, bottom - height + halfWidth, halfWidth, Math.PI, 0);
  ctx.lineTo(x + halfWidth, bottom);
  ctx.closePath();
}
