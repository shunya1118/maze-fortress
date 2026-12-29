import type { EnemyKind, SpellKind } from '../core/battle';
import type { FacilityKind } from '../core/facility';
import { cellAt } from '../core/grid';
import type { Stage } from '../core/stages';
import { drawEnemyIcon } from '../game/enemyArt';
import { drawFacility } from '../game/facilityArt';
import { drawSpellIcon } from '../game/spellArt';
import { STAGE_THEME } from '../game/stageTheme';

/** 盤面と同じ絵を、ボタンや説明に出す。size は画面上の大きさ。 */
function icon(size: number, draw: (ctx: CanvasRenderingContext2D, pixels: number) => void): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const pixels = Math.round(size * (window.devicePixelRatio || 1));
  canvas.width = pixels;
  canvas.height = pixels;
  canvas.style.width = `${size}px`;
  canvas.style.height = `${size}px`;
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx, pixels);
  return canvas;
}

export const facilityIcon = (kind: FacilityKind, size: number) =>
  icon(size, (ctx, pixels) => drawFacility(ctx, pixels, kind));

/** 生け垣に赤い斜線を重ねた、撤去の印。 */
export const removeIcon = (size: number) => icon(size, (ctx, s) => {
  drawFacility(ctx, s, 'wall');
  ctx.lineCap = 'round';
  for (const [color, width] of [['#fff6dc', 0.24], ['#c4302a', 0.14]] as const) {
    ctx.strokeStyle = color;
    ctx.lineWidth = s * width;
    ctx.beginPath();
    ctx.moveTo(s * 0.16, s * 0.84);
    ctx.lineTo(s * 0.84, s * 0.16);
    ctx.stroke();
  }
});

/** 塔の強化を表す、上向きの矢印。 */
export const upgradeIcon = (size: number) => icon(size, (ctx, s) => {
  ctx.lineJoin = 'round';
  const shape = new Path2D();
  for (const [i, [x, y]] of ([[0.5, 0.08], [0.9, 0.5], [0.66, 0.5], [0.66, 0.92], [0.34, 0.92], [0.34, 0.5], [0.1, 0.5]] as const).entries()) {
    if (i === 0) shape.moveTo(s * x, s * y);
    else shape.lineTo(s * x, s * y);
  }
  shape.closePath();
  ctx.strokeStyle = '#fff6dc';
  ctx.lineWidth = s * 0.14;
  ctx.stroke(shape);
  ctx.fillStyle = '#e59a2e';
  ctx.fill(shape);
});

export const enemyIcon = (kind: EnemyKind, size: number) =>
  icon(size, (ctx, pixels) => drawEnemyIcon(ctx, pixels, kind));

export const spellIcon = (kind: SpellKind, size: number) =>
  icon(size, (ctx, pixels) => drawSpellIcon(ctx, pixels, kind));

/** 庭の広さと地形を縮めた、マップの絵。開いていない庭は、灰色にして鍵を重ねる。 */
export const stageIcon = ({ id, field }: Stage, open: boolean) => icon(52, (ctx, s) => {
  const theme = STAGE_THEME[id];
  // 広さの違いも分かるように、どの庭も同じ縮尺で描く。
  const cell = s / 17;
  const [left, top] = [(s - field.cols * cell) / 2, (s - field.rows * cell) / 2];
  const fill = (color: string, x: number, y: number, w = 1, h = 1) => {
    ctx.fillStyle = color;
    ctx.fillRect(left + x * cell, top + y * cell, w * cell + 0.5, h * cell + 0.5);
  };
  fill('#fffaf0', -0.5, -0.5, field.cols + 1, field.rows + 1);
  fill(open ? theme.sheets[1] : '#b9c2bd', 0, 0, field.cols, field.rows);
  for (const [cells, color] of [[field.rocks, '#7a7f86'], [field.beds, theme.flowers[0]]] as const) {
    for (const index of cells) {
      const { x, y } = cellAt(index);
      fill(open ? color : '#9aa59f', x, y);
    }
  }
  if (open) {
    fill('#2d5a4c', field.entrance.x - 0.5, field.entrance.y - 0.3, 2, 1.6);
    fill('#d9534f', field.castle.x - 0.5, field.castle.y - 0.3, 2, 1.6);
    return;
  }
  const c = s / 2;
  ctx.strokeStyle = '#4a5a54';
  ctx.lineWidth = s * 0.05;
  ctx.beginPath();
  ctx.arc(c, c - s * 0.05, s * 0.09, Math.PI, 0);
  ctx.stroke();
  ctx.fillStyle = '#4a5a54';
  ctx.fillRect(c - s * 0.14, c - s * 0.05, s * 0.28, s * 0.22);
});
