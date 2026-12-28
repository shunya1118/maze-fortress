export type Context = CanvasRenderingContext2D;

/** 1マスの一辺。絵は、マスの中心を (0, 0) としてこの単位で描く。 */
export const UNIT = 100;
export const PAPER = '#fffaf0';
const SHADOW = 'rgba(48, 44, 36, 0.45)';

type LineStyle = { readonly dash?: readonly number[]; readonly alpha?: number };

/** SVGと同じ書き方で図形を描く。 */
export class Pen {
  readonly ctx: Context;

  constructor(ctx: Context) {
    this.ctx = ctx;
  }

  path(d: string, fill: string, alpha = 1): void {
    this.#fill(new Path2D(d), fill, alpha);
  }

  line(d: string, color: string, width: number, { dash = [], alpha = 1 }: LineStyle = {}): void {
    const { ctx } = this;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([...dash]);
    ctx.stroke(new Path2D(d));
    ctx.restore();
  }

  ellipse(x: number, y: number, rx: number, ry: number, fill: string, alpha = 1): void {
    const shape = new Path2D();
    shape.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    this.#fill(shape, fill, alpha);
  }

  rect(x: number, y: number, w: number, h: number, r: number, fill: string): void {
    const shape = new Path2D();
    shape.moveTo(x + r, y);
    shape.arcTo(x + w, y, x + w, y + h, r);
    shape.arcTo(x + w, y + h, x, y + h, r);
    shape.arcTo(x, y + h, x, y, r);
    shape.arcTo(x, y, x + w, y, r);
    shape.closePath();
    this.#fill(shape, fill, 1);
  }

  flower(x: number, y: number, size: number, petal: string, heart: string, petals = 5): void {
    for (let i = 0; i < petals; i++) {
      const angle = (i * Math.PI * 2) / petals - Math.PI / 2;
      this.ellipse(x + Math.cos(angle) * size, y + Math.sin(angle) * size, size * 0.72, size * 0.72, petal);
    }
    this.ellipse(x, y, size * 0.6, size * 0.6, heart);
  }

  /** (x, y) を中心に、回して大きさを変えた中で描く。 */
  at(x: number, y: number, draw: () => void, { turn = 0, scale = 1 } = {}): void {
    this.ctx.save();
    this.ctx.translate(x, y);
    this.ctx.rotate(turn);
    this.ctx.scale(scale, scale);
    draw();
    this.ctx.restore();
  }

  #fill(shape: Path2D, fill: string, alpha: number): void {
    const { ctx } = this;
    const before = ctx.globalAlpha;
    ctx.globalAlpha = before * alpha;
    ctx.fillStyle = fill;
    ctx.fill(shape);
    ctx.globalAlpha = before;
  }
}

export type Art = (pen: Pen) => void;

/** 絵を置く範囲。中心と一辺で、単位は絵と同じ。 */
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

function layer(pixels: number): readonly [HTMLCanvasElement, Context] {
  const canvas = document.createElement('canvas');
  canvas.width = pixels;
  canvas.height = pixels;
  return [canvas, canvas.getContext('2d')!];
}

/** 切り抜いた紙のように、絵のまわりに白い縁と影を付けた画像を作る。縁と影の分の余白は box に含めておく。 */
export function cutOut(pixels: number, box: Box, art: Art, { edge = 3.2, color = PAPER, shadow = true } = {}): HTMLCanvasElement {
  const unit = pixels / box.size;
  const [image, ctx] = layer(pixels);
  ctx.setTransform(unit, 0, 0, unit, (box.size / 2 - box.x) * unit, (box.size / 2 - box.y) * unit);
  art(new Pen(ctx));

  const [mask, maskCtx] = layer(pixels);
  maskCtx.drawImage(image, 0, 0);
  maskCtx.globalCompositeOperation = 'source-in';
  maskCtx.fillStyle = color;
  maskCtx.fillRect(0, 0, pixels, pixels);

  // 縁は、輪郭を少しずつずらして重ねて作る。
  const [edged, edgedCtx] = layer(pixels);
  for (let i = 0; i < 16; i++) {
    const angle = (i * Math.PI) / 8;
    edgedCtx.drawImage(mask, Math.cos(angle) * edge * unit, Math.sin(angle) * edge * unit);
  }
  edgedCtx.drawImage(image, 0, 0);
  if (!shadow) return edged;

  const [out, outCtx] = layer(pixels);
  castShadow(outCtx, unit);
  outCtx.drawImage(edged, 0, 0);
  return out;
}

/** これから描くものに、紙の影を付ける。unit は絵の1単位の画素数。 */
export function castShadow(ctx: Context, unit: number, height = 1): void {
  ctx.shadowColor = SHADOW;
  ctx.shadowOffsetX = 4 * unit * height;
  ctx.shadowOffsetY = 6 * unit * height;
  ctx.shadowBlur = 7 * unit * height;
}

/** 描き直しても飾りの位置が変わらないように、固定の数列から乱数を作る。 */
export function fixedRandom(seed: number): () => number {
  let value = seed;
  return () => (value = (value * 16807) % 2147483647) / 2147483647;
}

/** 紙の繊維のむら。敷き詰めて使う。 */
export function paperGrain(ctx: Context, unit: number): CanvasPattern | null {
  const pixels = Math.max(32, Math.round(260 * unit));
  const [tile, tileCtx] = layer(pixels);
  const random = fixedRandom(5);
  tileCtx.lineCap = 'round';
  for (let i = 0; i < 260; i++) {
    const [x, y, angle, length] = [random() * pixels, random() * pixels, random() * Math.PI, (4 + random() * 14) * unit];
    tileCtx.strokeStyle = random() < 0.5 ? 'rgba(90, 70, 40, 0.035)' : 'rgba(255, 255, 255, 0.09)';
    tileCtx.lineWidth = (2 + random() * 6) * unit;
    tileCtx.beginPath();
    tileCtx.moveTo(x, y);
    tileCtx.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length);
    tileCtx.stroke();
  }
  return ctx.createPattern(tile, 'repeat');
}
