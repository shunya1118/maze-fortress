import type { Facilities, FacilityKind, Levels } from '../core/facility';
import { cellAt, cellIndex, isInside, type Cell, type Field } from '../core/grid';
import { cellCenter, sameLayout, type BoardLayout } from './boardLayout';
import { FACILITY_BOX, facilityImage, imageSize, type Joined } from './facilityArt';
import { PAPER, Pen, UNIT, castShadow, cutOut, fixedRandom, paperGrain, type Art, type Box, type Context } from './paper';
import type { Scrap, StageTheme } from './stageTheme';

const TALL_BOX: Box = { x: 0, y: -30, size: 230 };

/** 見た目がつながる施設の組。塔は石壁と同じ生け垣の上に立つ。 */
const hedgeOf = (kind: FacilityKind): string => (kind === 'archer' || kind === 'cannon' || kind === 'frost' ? 'wall' : kind);

/**
 * 庭、道、施設を1枚に描く。画像ファイルは使わない。
 * 縁と影の計算は重いので、部品ごとの絵を一度だけ作り、配置が変わったときは並べ直すだけにする。
 * 部品はマスの大きさが変わったとき、地面は大きさか庭が変わったときだけ作り直す。
 */
export class BoardPainter {
  #layout!: BoardLayout;
  #theme!: StageTheme;
  #grain: CanvasPattern | null = null;
  readonly #images = new Map<string, HTMLCanvasElement>();
  readonly #ground = document.createElement('canvas');
  /** 地面を描き直した回数。 */
  #repaints = 0;

  get repaints(): number {
    return this.#repaints;
  }

  /** draw より先に呼ぶ。何も変わっていなければ何もしない。 */
  relayout(layout: BoardLayout, theme: StageTheme): void {
    const last = this.#layout as BoardLayout | undefined;
    if (last && theme === this.#theme && sameLayout(last, layout)) return;
    this.#layout = layout;
    this.#theme = theme;
    this.#ground.width = layout.width;
    this.#ground.height = layout.height;
    const ctx = this.#ground.getContext('2d')!;
    if (last?.cellSize !== layout.cellSize) {
      this.#images.clear();
      this.#grain = paperGrain(ctx, layout.cellSize / UNIT);
    }
    this.#drawGround(ctx);
    this.#repaints++;
  }

  /** 建設中だけ、マス目を出す。 */
  draw(ctx: Context, facilities: Facilities, levels: Levels, path: readonly Cell[], building: boolean): void {
    const { width, height, field, cellSize } = this.#layout;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(this.#ground, 0, 0);
    this.#drawRoad(ctx, path, !building);
    if (building) this.#drawGrid(ctx);
    this.#place(ctx, 'gate', field.entrance, TALL_BOX, drawGate);
    this.#place(ctx, 'greenhouse', field.castle, TALL_BOX, drawGreenhouse);
    // 上の行から描き、下のものが手前に重なるようにする。
    for (const index of [...facilities.keys(), ...field.rocks].sort((a, b) => a - b)) {
      const cell = cellAt(index);
      const kind = facilities.get(index);
      // 池は地面と一緒に描いてある。
      if (field.ponds?.has(index)) continue;
      if (!kind) {
        const variant = (cell.x + cell.y * 2) % 3;
        this.#place(ctx, `rock-${variant}`, cell, FACILITY_BOX, (pen) => drawRock(pen, variant));
        continue;
      }
      const joined = joinedHedge(field, facilities, cell, kind);
      const variant = (cell.x * 7 + cell.y * 5) % 4;
      const level = levels.get(index) ?? 1;
      this.#blit(ctx, cell, FACILITY_BOX, `${kind}-${joined.left}-${joined.right}-${joined.down}-${variant}-${level}`,
        () => facilityImage(cellSize, kind, joined, variant, level));
    }
  }

  #place(ctx: Context, key: string, cell: Cell, box: Box, art: Art): void {
    this.#blit(ctx, cell, box, key, (pixels) => cutOut(pixels, box, art));
  }

  /** 絵の中心をマスの中心に合わせて置く。同じ絵は使い回す。 */
  #blit(ctx: Context, cell: Cell, box: Box, key: string, make: (pixels: number) => HTMLCanvasElement): void {
    const { left, top, cellSize } = this.#layout;
    const { margin, pixels } = imageSize(box, cellSize);
    let image = this.#images.get(key);
    if (!image) {
      image = make(pixels);
      this.#images.set(key, image);
    }
    // 位置を画素にそろえ、つないだ絵の境目に隙間が出ないようにする。
    ctx.drawImage(image, left + cell.x * cellSize - margin, top + cell.y * cellSize - margin + Math.round((box.y / UNIT) * cellSize));
  }

  /** 配置で変わらない、庭の紙、花壇、外の飾り。 */
  #drawGround(ctx: Context): void {
    const { width, height, left, top, cellSize, field } = this.#layout;
    const unit = cellSize / UNIT;
    const [w, h] = [field.cols * UNIT, field.rows * UNIT];
    const theme = this.#theme;
    ctx.fillStyle = theme.outside;
    ctx.fillRect(0, 0, width, height);
    this.#drawOutside(ctx, unit);

    ctx.save();
    ctx.translate(left, top);
    ctx.scale(unit, unit);
    const pen = new Pen(ctx);
    // 白い縁の付いた1枚の紙を庭にして、建てられる範囲をはっきりさせる。
    ctx.save();
    castShadow(ctx, unit);
    pen.rect(-7, -7, w + 14, h + 14, 14, PAPER);
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    pen.path(`M0 0 H${w} V${h} H0Z`, theme.sheets[0]);
    ctx.save();
    castShadow(ctx, unit, 0.7);
    pen.path(wave(w, h, h * 0.3, 70), theme.sheets[1]);
    pen.path(wave(w, h, h * 0.68, -80), theme.sheets[2]);
    ctx.restore();
    const random = fixedRandom(23);
    for (let i = 0; i < field.cols * field.rows * 0.7; i++) {
      pen.at(random() * w, random() * h, () => drawScrap(pen, theme.scrap.shape, theme.scrap.color), {
        turn: random() * Math.PI * 2, scale: 0.6 + random() * 0.6,
      });
    }
    this.#drawBeds(pen, unit);
    this.#drawPonds(pen, unit);
    ctx.restore();
    ctx.restore();
    if (!this.#grain) return;
    ctx.fillStyle = this.#grain;
    ctx.fillRect(0, 0, width, height);
  }

  #drawOutside(ctx: Context, unit: number): void {
    const { width, height, left } = this.#layout;
    const [w, h] = [width / unit, height / unit];
    const margin = Math.max(left / unit, 20);
    const theme = this.#theme;
    const random = fixedRandom(11);
    ctx.save();
    ctx.scale(unit, unit);
    castShadow(ctx, unit, 0.6);
    const pen = new Pen(ctx);
    for (let i = 0; i < 80; i++) {
      const near = random() * margin;
      const [x, y, r] = [random() < 0.5 ? near : w - near, random() * h, 20 + random() * 22];
      pen.ellipse(x, y, r, r * 0.86, theme.bushes[i % 2]!);
      if (i % 2 === 0) pen.flower(x, y, 6 + random() * 4, theme.flowers[(i / 2) % 3]!, '#e5785f');
    }
    ctx.restore();
  }

  /** 花壇。敵は踏んで通れるので、道より先に描く。 */
  #drawBeds(pen: Pen, unit: number): void {
    const { ctx } = pen;
    const cells = [...this.#layout.field.beds].map(cellAt);
    // 縁の紙を先に全部敷き、隣り合う花壇の間に線が出ないようにする。
    ctx.save();
    castShadow(ctx, unit, 0.7);
    for (const { x, y } of cells) pen.rect(x * UNIT - 5, y * UNIT - 5, UNIT + 10, UNIT + 10, 8, PAPER);
    ctx.restore();
    for (const { x, y } of cells) pen.path(`M${x * UNIT} ${y * UNIT} h${UNIT} v${UNIT} h${-UNIT}Z`, (x + y) % 2 ? '#a97b5d' : '#b48768');
    ctx.save();
    castShadow(ctx, unit, 0.4);
    for (const { x, y } of cells) {
      for (const [i, [dx, dy]] of ([[26, 28], [74, 28], [26, 76], [74, 76]] as const).entries()) {
        const [cx, cy] = [x * UNIT + dx, y * UNIT + dy];
        pen.path(`M${cx} ${cy + 16} q-20 -2 -19 -15 q14 0 19 10 q5 -10 19 -10 q1 13 -19 15Z`, '#5f9f66');
        pen.path(`M${cx - 11} ${cy - 15} l6 6 l5 -9 l5 9 l6 -6 v11 q0 11 -11 11 q-11 0 -11 -11Z`,
          ['#f2788f', '#fff6e0', '#f6c04b', '#b98ae0'][(i + x + y * 3) % 4]!);
      }
    }
    ctx.restore();
  }

  /** 池。隣り合うマスをつなげて、1つの水面にする。 */
  #drawPonds(pen: Pen, unit: number): void {
    const { ctx } = pen;
    const { field } = this.#layout;
    const cells = [...(field.ponds ?? [])].map(cellAt);
    if (cells.length === 0) return;
    // 1マスずつと、つながる2マスと4マスを重ねて塗る。境目が埋まり、外側の角だけが丸くなる。
    const blocks = cells.flatMap(({ x, y }) => ([[0, 0], [1, 0], [0, 1], [1, 1]] as const)
      .filter(([dx, dy]) => ([[dx, 0], [0, dy], [dx, dy]] as const).every(([ax, ay]) => field.ponds!.has(cellIndex({ x: x + ax, y: y + ay }))))
      .map(([dx, dy]) => ({ left: x * UNIT, top: y * UNIT, width: (dx + 1) * UNIT, height: (dy + 1) * UNIT })));
    const water = (inset: number, color: string) => {
      for (const { left, top, width, height } of blocks) pen.rect(left + inset, top + inset, width - 2 * inset, height - 2 * inset, 30 - inset, color);
    };
    ctx.save();
    castShadow(ctx, unit, 0.7);
    // 影が重なって縁に筋が出ないように、全体を1つの形にして落とす。
    pen.path(blocks.map(({ left, top, width, height }) => `M${left + 10} ${top + 10} h${width - 20} v${height - 20} h${20 - width}Z`).join(''), PAPER);
    ctx.restore();
    water(1, PAPER);
    water(8, '#4f9cc4');
    water(14, '#6db4d6');
    for (const [i, { x, y }] of cells.entries()) {
      const [cx, cy] = [x * UNIT + UNIT / 2, y * UNIT + UNIT / 2];
      if (i % 3 === 0) pen.line(`M${cx - 26} ${cy} q13 -9 26 0 t26 0`, '#a9d8ea', 4);
      // 蓮の葉と花。敵が通れる花壇と間違えないように、まばらに置く。
      if (i % 7 === 2) {
        pen.ellipse(cx - 6, cy + 10, 27, 17, '#5f9f66');
        pen.path(`M${cx - 6} ${cy + 10} l30 -9 v15Z`, '#6db4d6');
        if (i % 2 === 0) pen.flower(cx - 14, cy + 4, 8, '#f7a8c4', '#ffd86b');
      }
    }
  }

  #drawRoad(ctx: Context, path: readonly Cell[], stitched: boolean): void {
    const s = this.#layout.cellSize;
    const line = new Path2D();
    for (const cell of path) {
      const { x, y } = cellCenter(this.#layout, cell);
      line.lineTo(x, y);
    }
    const stroke = (style: string | CanvasPattern, width: number) => {
      ctx.strokeStyle = style;
      ctx.lineWidth = s * width;
      ctx.stroke(line);
    };
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.save();
    castShadow(ctx, s / UNIT, 0.6);
    stroke(PAPER, 0.82);
    ctx.restore();
    stroke('#f3ddb3', 0.7);
    if (this.#grain) stroke(this.#grain, 0.7);
    if (stitched) {
      // 建設中は同じ場所に進む向きの矢印を出すので、縫い目は防衛中だけにする。
      ctx.setLineDash([s * 0.14, s * 0.14]);
      stroke('#dcbf8c', 0.035);
    }
    ctx.restore();
  }

  #drawGrid(ctx: Context): void {
    const { left, top, cellSize: s, field: { cols, rows } } = this.#layout;
    ctx.beginPath();
    for (let x = 1; x < cols; x++) {
      ctx.moveTo(left + x * s, top);
      ctx.lineTo(left + x * s, top + rows * s);
    }
    for (let y = 1; y < rows; y++) {
      ctx.moveTo(left, top + y * s);
      ctx.lineTo(left + cols * s, top + y * s);
    }
    ctx.strokeStyle = this.#theme.grid;
    ctx.lineWidth = Math.max(1, s * 0.022);
    ctx.stroke();
  }
}

function joinedHedge(field: Field, facilities: Facilities, { x, y }: Cell, kind: FacilityKind): Joined {
  const joins = (dx: number, dy: number) => {
    const next = { x: x + dx, y: y + dy };
    const other = isInside(field, next) ? facilities.get(cellIndex(next)) : undefined;
    return other !== undefined && hedgeOf(other) === hedgeOf(kind);
  };
  return { left: joins(-1, 0), right: joins(1, 0), down: joins(0, 1) };
}

/** 上の端が波打つ、下まで続く紙。 */
const wave = (w: number, h: number, y: number, depth: number) =>
  `M0 ${h} V${y} C${w * 0.2} ${y - depth} ${w * 0.35} ${y + depth} ${w * 0.55} ${y} S${w * 0.85} ${y - depth} ${w} ${y + depth * 0.3} V${h}Z`;

export function drawScrap(pen: Pen, shape: Scrap, color: string): void {
  switch (shape) {
    case 'petal':
      return pen.path('M0 -9 C9 -6 8 6 0 10 C-8 6 -9 -6 0 -9Z', color);
    case 'leaf':
      return pen.path('M-13 0 Q0 -12 13 0 Q0 12 -13 0Z', color);
    case 'maple':
      return pen.path('M0 -14 L4 -5 L12 -8 L8 1 L13 6 L3 7 L0 14 L-3 7 L-13 6 L-8 1 L-12 -8 L-4 -5Z', color);
    case 'star':
      return pen.path('M0 -11 L2.5 -2.5 L11 0 L2.5 2.5 L0 11 L-2.5 2.5 L-11 0 L-2.5 -2.5Z', color);
    case 'drop':
      return pen.path('M0 -13 C4 -5 8 0 8 5 C8 14 -8 14 -8 5 C-8 0 -4 -5 0 -13Z', color);
    case 'heart':
      return pen.path('M0 11 C-14 1 -11 -10 -5 -10 C-2 -10 0 -8 0 -5 C0 -8 2 -10 5 -10 C11 -10 14 1 0 11Z', color);
    case 'snow':
      return pen.line('M0 -11 V11 M-9.5 -5.5 L9.5 5.5 M-9.5 5.5 L9.5 -5.5', color, 3);
    case 'reed':
      return pen.path('M-1.5 13 C-2 2 -5 -6 -10 -11 C-3 -8 0 -2 0 4 C0 -4 2 -10 7 -14 C4 -6 2 2 1.5 13Z', color);
    case 'daisy':
      return pen.flower(0, 0, 5.5, color, '#f0b890');
    case 'sprout':
      return pen.path('M-1.5 11 V1 C-12 2 -13 -8 -12 -10 C-4 -10 0 -6 0 -2 C0 -6 4 -10 12 -10 C13 -8 12 2 1.5 1 V11Z', color);
  }
}

/** 最初からある岩。生け垣と見分けられるように、丸く灰色にする。 */
function drawRock(pen: Pen, variant: number): void {
  pen.at(0, 0, () => {
    pen.path('M-44 38 C-50 16 -42 -20 -18 -34 C4 -46 30 -34 40 -10 C48 8 48 28 43 38Z', '#8b8796');
    pen.path('M-34 -6 C-30 -26 -12 -36 6 -34 C22 -32 28 -20 20 -10 C6 0 -20 6 -34 -6Z', '#b9b5c2');
    pen.path('M12 38 C12 20 24 2 41 -4 C48 10 48 28 43 38Z', '#716d7e');
    pen.line('M-22 14 L-10 20 L-14 30', '#716d7e', 3.5);
    if (variant === 0) pen.path('M-44 38 C-44 22 -30 22 -26 30 C-18 22 -8 28 -8 38Z', '#6fa862');
    if (variant === 1) pen.flower(30, 28, 6, '#ffffff', '#f2b63a');
  }, { scale: variant === 2 ? 0.94 : 1 });
}

/** 敵が入ってくる、バラの付いた庭の門。 */
function drawGate(pen: Pen): void {
  pen.path('M-74 -4 V-62 Q-60 -86 -46 -66 Q-34 -96 -12 -84 Q0 -100 12 -84 Q34 -96 46 -66 Q60 -86 74 -62 V-4 H36 V-34 Q36 -62 0 -62 Q-36 -62 -36 -34 V-4Z', '#3f7f5c');
  pen.path('M-74 -4 V-34 Q-64 -50 -54 -34 V-4Z M54 -4 V-34 Q64 -50 74 -34 V-4Z', '#73b478');
  pen.path('M-36 -4 V-34 Q-36 -62 0 -62 Q36 -62 36 -34 V-4Z', '#2f4a48');
  pen.line('M-42 -2 V-34 Q-42 -70 0 -70 Q42 -70 42 -34 V-2', '#fffaf0', 9);
  pen.line('M-42 -20 V-34 Q-42 -70 0 -70 Q42 -70 42 -34 V-20', '#c98a55', 4, { dash: [2, 12] });
  for (const [x, y, color] of [
    [-42, -46, '#f2788f'], [-24, -68, '#ffffff'], [2, -76, '#f2788f'], [27, -66, '#f6cf6a'], [43, -44, '#f2788f'], [-62, -20, '#ffffff'], [63, -18, '#f6cf6a'],
  ] as const) pen.flower(x, y, 6.5, color, '#e5785f');
}

/** 守る場所の、野菜が実る温室。 */
export function drawGreenhouse(pen: Pen): void {
  pen.at(0, 8, () => {
    pen.rect(-64, 26, 128, 22, 4, '#b8785a');
    pen.line('M-63 37 H63 M-40 27 V36 M-8 27 V36 M26 27 V36 M-24 38 V47 M10 38 V47 M44 38 V47', '#94593f', 3);
    pen.path('M-60 28 V-22 L0 -68 L60 -22 V28Z', '#cdeae6');
    pen.ellipse(-40, 14, 14, 13, '#e8503f');
    pen.ellipse(-40, 2, 5, 4, '#4f8a3c');
    pen.ellipse(42, 13, 15, 14, '#f0963a');
    pen.ellipse(42, -1, 5, 4, '#4f8a3c');
    pen.path('M-58 -6 L-20 -40 L-8 -40 L-58 8Z', '#fff', 0.6);
    pen.line('M-60 -22 L60 -22 M-30 -44 V28 M30 -44 V28', '#fffaf0', 5);
    pen.line('M-60 28 V-22 L0 -68 L60 -22 V28Z', '#fffaf0', 7);
    pen.rect(-19, -14, 38, 60, 5, '#d8583f');
    pen.rect(-13, -8, 26, 22, 3, '#fff0d8');
    pen.ellipse(12, 24, 3, 3, '#ffd86b');
  }, { scale: 0.88 });
}
