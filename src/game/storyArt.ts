import { drawGreenhouse, drawScrap } from './boardArt';
import { PAPER, Pen, UNIT, castShadow, cutOut, fixedRandom, type Context } from './paper';
import type { StageTheme } from './stageTheme';

/** お話の背景。庭と同じ色の紙を重ねた丘と、遠くの温室。大きさは画面上の長さ。 */
export interface StoryView {
  readonly width: number;
  readonly height: number;
  readonly ratio: number;
  readonly theme: StageTheme;
  /** 温室の前まで来た、結びの場面か。 */
  readonly near: boolean;
}

/** 奥から順に、丘の上の縁の高さ（画面の高さに対する割合）、波の大きさ、波のずれ。 */
const HILLS = [[0.15, 8, 0], [0.25, 10, 2], [0.72, 9, 4]] as const;
const SCRAPS = 34;

export function drawStory(canvas: HTMLCanvasElement, { width, height, ratio, theme, near }: StoryView): void {
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(ratio, ratio);
  ctx.fillStyle = theme.outside;
  ctx.fillRect(0, 0, width, height);
  const house = near ? Math.min(width * 0.62, height * 0.36) : 96;
  HILLS.forEach(([top, wave, phase], i) => {
    // 温室は、いちばん奥の丘のふもとに置き、手前の丘で足元を隠す。
    if (i === (near ? 2 : 1)) {
      const image = cutOut(Math.round(house * ratio), { x: 0, y: -30, size: 230 }, drawGreenhouse);
      const [x, bottom] = near ? [(width - house) / 2, height * 0.5] : [width * 0.42, height * 0.25];
      ctx.drawImage(image, x, bottom - house, house, house);
    }
    drawHill(ctx, width, height, height * top, wave, phase, theme.sheets[i]!);
  });
  const random = fixedRandom(11);
  const pen = new Pen(ctx);
  for (let n = 0; n < SCRAPS; n++) {
    const [x, y, turn] = [random() * width, random() * height, random() * Math.PI * 2];
    ctx.save();
    ctx.globalAlpha = 0.75;
    ctx.translate(x, y);
    // 雨や葦のように向きのある飾りもあるので、少しだけ傾ける。
    ctx.rotate((turn - Math.PI) * 0.12);
    ctx.scale(0.5, 0.5);
    drawScrap(pen, theme.scrap.shape, theme.scrap.color);
    ctx.restore();
  }
}

function drawHill(ctx: Context, width: number, height: number, top: number, wave: number, phase: number, color: string): void {
  const outline = (drop: number) => {
    ctx.beginPath();
    ctx.moveTo(-10, height + 10);
    for (let x = -10; x <= width + 10; x += 5) ctx.lineTo(x, top + drop + Math.sin(x / 58 + phase) * wave);
    ctx.lineTo(width + 10, height + 10);
    ctx.closePath();
  };
  ctx.save();
  castShadow(ctx, 60 / UNIT);
  ctx.fillStyle = PAPER;
  outline(0);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = color;
  outline(3.5);
  ctx.fill();
}
