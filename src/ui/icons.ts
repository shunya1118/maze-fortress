import type { EnemyKind } from '../core/battle';
import type { FacilityKind } from '../core/facility';
import { drawEnemy, drawFacility } from '../game/boardArt';

/** 盤面と同じ絵を、ボタンや説明に出す。size と height は画面上の大きさ。 */
export function icon(
  size: number, draw: (ctx: CanvasRenderingContext2D, pixels: number) => void, height = size,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const pixels = Math.round(size * (window.devicePixelRatio || 1));
  canvas.width = pixels;
  canvas.height = Math.round((pixels * height) / size);
  canvas.style.width = `${size}px`;
  canvas.style.height = `${height}px`;
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx, pixels);
  return canvas;
}

export const facilityIcon = (kind: FacilityKind, size: number) =>
  icon(size, (ctx, pixels) => drawFacility(ctx, pixels, kind));

/** 石壁に赤い斜線を重ねた、撤去の印。 */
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

export const enemyIcon = (kind: EnemyKind, size: number) =>
  icon(size, (ctx, pixels) => drawEnemy(ctx, pixels, kind, 'normal'));
