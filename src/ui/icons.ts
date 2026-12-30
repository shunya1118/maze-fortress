import type { EnemyKind, SpellKind } from '../core/battle';
import type { FacilityKind } from '../core/facility';
import { REWARDS, type RewardId } from '../core/rewards';
import type { TitleId } from '../core/titles';
import { drawGreenhouse } from '../game/boardArt';
import { drawEnemyIcon } from '../game/enemyArt';
import { drawFacility } from '../game/facilityArt';
import { cutOut } from '../game/paper';
import { drawPot, type Growth } from '../game/plantArt';
import { drawSpellIcon } from '../game/spellArt';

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

export const potIcon = (id: TitleId, growth: Growth, size: number) =>
  icon(size, (ctx, pixels) => drawPot(ctx, pixels, id, growth));

export const greenhouseIcon = (size: number) => icon(size, (ctx, pixels) =>
  ctx.drawImage(cutOut(pixels, { x: 0, y: -5, size: 148 }, drawGreenhouse, { edge: 4, shadow: false }), 0, 0));

/** 報酬の棚に置く絵。強化は、強くなるものの絵にする。 */
export function rewardIcon(id: RewardId, size = 88): HTMLCanvasElement {
  const reward = REWARDS[id];
  if (reward.type === 'repair') return greenhouseIcon(size);
  if (reward.type === 'supply') return facilityIcon(reward.facility, size);
  return reward.tower ? facilityIcon(reward.tower, size) : spellIcon('meteor', size);
}
