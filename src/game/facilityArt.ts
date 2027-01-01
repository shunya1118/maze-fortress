import type { FacilityKind, TowerLevel } from '../core/facility';
import { UNIT, cutOut, type Art, type Box, type Context, type Pen } from './paper';

/** 隣とつながっている向き。つながる側は、縁を付けずに続けて描く。 */
export interface Joined {
  readonly left: boolean;
  readonly right: boolean;
  readonly down: boolean;
}

/** 生け垣の色と、上の縁の形。種類は色だけでなく、縁の形と花でも見分けられるようにする。 */
interface HedgeStyle {
  readonly back: string;
  readonly front: string;
  readonly spiky: boolean;
  readonly decorate: (pen: Pen, variant: number) => void;
}

const LEAF: HedgeStyle = {
  back: '#3f7f5c', front: '#73b478', spiky: false,
  decorate: (pen, variant) => {
    const petal = ['#f7a8a0', '#ffffff', '#f6cf6a'][variant];
    // 並べても模様に見えないように、花のないマスも作る。
    if (petal) pen.flower([-20, 14, 24][variant]!, [20, 26, 16][variant]!, 6.5, petal, '#e5785f');
  },
};
const HEDGE: Readonly<Record<FacilityKind, HedgeStyle>> = {
  wall: LEAF, archer: LEAF, cannon: LEAF, frost: LEAF,
  // 黄緑の葉に、豆の見える大きなさやと、巻いたつる。
  pea: {
    back: '#6f8f2a', front: '#b9d45c', spiky: false,
    decorate: (pen) => {
      pen.line('M30 -30 C44 -34 44 -16 34 -18 C28 -20 32 -28 37 -25', '#4f7023', 4);
      pen.at(0, 12, () => {
        pen.path('M-42 0 C-26 -23 26 -23 42 0 C26 21 -26 21 -42 0Z', '#4f7023');
        pen.path('M-35 0 C-22 -15 22 -15 35 0 C22 13 -22 13 -35 0Z', '#2f4a16');
        for (const x of [-20, 0, 20]) {
          pen.ellipse(x, -1, 10.5, 11, '#a6d63f');
          pen.ellipse(x - 3, -5, 3.4, 3, '#eef9c4');
        }
        pen.line('M-42 0 L-50 -7', '#4f7023', 5);
      }, { turn: -0.16 });
    },
  },
  // 棘が突き出し、バラが咲く。
  thorn: {
    back: '#6e2440', front: '#3c6b4a', spiky: true,
    decorate: (pen) => {
      for (const [x, y, r] of [[-24, 14, 13], [22, 8, 12], [2, 30, 11]] as const) {
        pen.ellipse(x, y, r, r * 0.95, '#d43f5c');
        pen.ellipse(x + 1, y - 1, r * 0.66, r * 0.6, '#ef7088');
        pen.line(`M${x - 3} ${y} q4 -6 6 0 q-1 5 -6 4`, '#a62843', 2.4);
      }
    },
  },
  // 水色のとがった葉と、霜の印。
  ice: {
    back: '#3c93b0', front: '#a5e2e6', spiky: true,
    decorate: (pen) => {
      for (const x of [-28, 28]) {
        pen.path(`M${x} -2 q13 14 0 32 q-13 -18 0 -32Z`, '#3fa38f');
        pen.line(`M${x} 4 V25`, '#d9fbef', 2.4);
      }
      pen.line('M0 0 V30 M-13 7.5 L13 22.5 M-13 22.5 L13 7.5', '#ffffff', 6);
      pen.line('M0 0 V30 M-13 7.5 L13 22.5 M-13 22.5 L13 7.5', '#2f7fa8', 3);
    },
  },
  // 夜の色の葉に、光る大きな花と月。
  magic: {
    back: '#4b3a80', front: '#8a76bd', spiky: false,
    decorate: (pen) => {
      pen.ellipse(-8, 14, 25, 24, '#fff3b0', 0.35);
      pen.flower(-8, 14, 12, '#ffe768', '#e59a2e', 4);
      pen.path('M34 -8 A14 14 0 1 0 38 18 A11 11 0 1 1 34 -8Z', '#fff6cf');
    },
  },
};

function drawHedge(pen: Pen, kind: FacilityKind, { left, right, down }: Joined, variant: number): void {
  const { back, front, spiky, decorate } = HEDGE[kind];
  const [x0, x1] = [left ? -75 : -47, right ? 75 : 47];
  // 下に続くときは、手前の生け垣の後ろまで伸ばして隙間をなくす。
  const bottom = down ? 66 : 43;
  /** 上の縁が波か、とがった形の紙。隣とつながるように、マスの境目を区切りにする。 */
  const strip = (top: number, step: number, depth: number, fill: string) => {
    let d = `M${x0} ${bottom} V${top}`;
    let from = x0;
    const cuts = Array.from({ length: 200 / step }, (_, i) => i * step - 100).filter((x) => x > x0 && x < x1);
    for (const to of [...cuts, x1]) {
      const middle = (from + to) / 2;
      d += spiky ? ` L${middle} ${top - depth * 0.62} L${to} ${top}` : ` Q${middle} ${top - depth} ${to} ${top}`;
      from = to;
    }
    pen.path(`${d} V${bottom}Z`, fill);
  };
  strip(-28, 50, 34, back);
  // 手前の紙との間に、細い白い縁を入れる。
  pen.ctx.save();
  pen.ctx.translate(0, -3.5);
  strip(-2, 25, 20, '#fffaf0');
  pen.ctx.restore();
  strip(-2, 25, 20, front);
  if (right) pen.line('M50 6 V40', back, 2.5, { dash: [5, 7], alpha: 0.7 });
  if (left) pen.line('M-50 6 V40', back, 2.5, { dash: [5, 7], alpha: 0.7 });
  decorate(pen, variant);
}

/** 枝のパチンコでどんぐりを飛ばす、リスの小屋。 */
function drawSquirrelHouse(pen: Pen): void {
  pen.rect(-32, 14, 64, 31, 6, '#8a5b38');
  pen.line('M-22 20 V40 M-4 20 V40 M14 20 V40', '#6b4329', 4);
  pen.rect(-29, -34, 58, 54, 5, '#d79a5b');
  pen.line('M-28 -16 H28 M-28 2 H28', '#b57a40', 3);
  pen.path('M-42 -30 L0 -68 L42 -30 L34 -22 L0 -51 L-34 -22Z', '#d8583f');
  pen.path('M-34 -31 L0 -61 L4 -57 L-28 -27Z', '#f08a6b');
  pen.ellipse(0, -8, 20, 20, '#4a2c1c');
  pen.ellipse(-13, -21, 6, 7, '#b0602f');
  pen.ellipse(13, -21, 6, 7, '#b0602f');
  pen.ellipse(0, -6, 17, 15, '#cf7a40');
  pen.ellipse(0, 0, 11, 8, '#fbe6c8');
  for (const x of [-7, 7]) {
    pen.ellipse(x, -8, 3.6, 4.5, '#2a1d18');
    pen.ellipse(x + 1.3, -10, 1.3, 1.3, '#fff');
  }
  pen.ellipse(0, -3, 2.6, 2, '#6b2f20');
  pen.line('M30 20 L30 0 M30 2 C18 -8 20 -18 20 -24 M30 2 C42 -8 40 -18 40 -24', '#6b4329', 7);
  pen.line('M20 -23 Q30 -6 40 -23', '#d8483c', 3.4);
}

/** 筒を付けた、笑うかぼちゃ。 */
function drawPumpkin(pen: Pen): void {
  pen.rect(-38, 16, 76, 29, 5, '#b57a40');
  pen.line('M-37 30 H37 M-14 17 V29 M12 31 V44', '#8a5b38', 3.4);
  pen.at(-8, -18, () => {
    pen.rect(-40, -13, 44, 24, 5, '#5f8a45');
    pen.rect(-46, -17, 11, 31, 4, '#a7c97a');
  }, { turn: 0.24 });
  pen.line('M4 -44 C4 -58 14 -60 20 -56', '#4f7a35', 8);
  pen.ellipse(-18, -8, 20, 27, '#e07a26');
  pen.ellipse(22, -8, 20, 27, '#e07a26');
  pen.ellipse(2, -9, 22, 31, '#f59638');
  pen.ellipse(-5, -24, 6, 9, '#ffc276');
  pen.path('M-16 -4 L-8 -12 L-3 -3Z M8 -3 L13 -12 L21 -4Z M-14 5 L-6 9 L-1 5 L4 9 L9 5 L18 5 C10 20 -8 20 -14 5Z', '#5a2a16');
}

/** 冷たい霧を出す、大きな霧吹き。 */
function drawSprayer(pen: Pen): void {
  pen.rect(-30, 30, 60, 15, 5, '#5b6f93');
  pen.path('M-26 34 V2 C-26 -14 -12 -14 -10 -26 H10 C12 -14 26 -14 26 2 V34Z', '#cfeaf5');
  pen.path('M-21 31 V8 Q-10 2 0 8 T21 8 V31Z', '#4fa9de');
  pen.path('M-20 2 C-20 -8 -12 -10 -9 -16 L-4 -16 C-7 -6 -13 -2 -13 6Z', '#ffffff', 0.85);
  pen.line('M0 11 V29 M-8 15.5 L8 24.5 M-8 24.5 L8 15.5', '#ffffff', 3.4);
  pen.rect(-14, -38, 28, 14, 4, '#3c6bb0');
  pen.path('M-32 -58 H14 C24 -58 26 -50 26 -40 H-12 V-46 H-32Z', '#4f86d2');
  pen.path('M14 -42 C14 -28 20 -24 27 -18 L32 -23 C27 -28 25 -32 26 -42Z', '#2c4f88');
  pen.rect(-40, -61, 10, 18, 3, '#ffd05e');
  for (const [x, y, r] of [[-50, -60, 4], [-52, -48, 5], [-48, -37, 3.6]] as const) pen.ellipse(x, y, r, r, '#8fd3f4');
}

interface Tower {
  readonly art: Art;
  /** 絵の上端。盤面に置く大きさを決めるのに使う。 */
  readonly top: number;
}
const TOWER: Partial<Record<FacilityKind, Tower>> = {
  archer: { art: drawSquirrelHouse, top: -68 }, cannon: { art: drawPumpkin, top: -62 }, frost: { art: drawSprayer, top: -64 },
};
/** 塔の絵の下端と、盤面に置いたときの上下の端。隣のマスを押したと間違えないように、1マスに収める。 */
const TOWER_BOTTOM = 45;
const PLACED = { top: -49, bottom: 44 };

/** 盤面に置く塔。塔のない施設では何も描かない。 */
export function drawTower(pen: Pen, kind: FacilityKind): void {
  const tower = TOWER[kind];
  if (!tower) return;
  const scale = (PLACED.bottom - PLACED.top) / (TOWER_BOTTOM - tower.top);
  pen.at(0, PLACED.bottom - TOWER_BOTTOM * scale, () => tower.art(pen), { scale });
}

/** 強化した塔の札。色が見分けられなくても、星の数で段階が分かるようにする。 */
export function drawLevel(pen: Pen, level: TowerLevel): void {
  const half = level * 14 + 3;
  pen.rect(-half, 17, half * 2, 30, 8, level === 3 ? '#a8323a' : '#2f5f8f');
  for (let i = 0; i < level; i++) {
    const points = Array.from({ length: 10 }, (_, n) => {
      const [angle, r] = [(n * Math.PI) / 5 - Math.PI / 2, n % 2 ? 6.5 : 14];
      return `${((i - (level - 1) / 2) * 28 + Math.cos(angle) * r).toFixed(2)} ${(33 + Math.sin(angle) * r).toFixed(2)}`;
    });
    pen.path(`M${points.join(' L')}Z`, '#ffe04d');
  }
}

/** 盤面の絵の範囲。屋根と影がはみ出す分を含める。 */
export const FACILITY_BOX: Box = { x: 0, y: -10, size: 172 };

/** 絵の左右の余白を整数にし、マスの境目が画素の途中に来ないようにする。 */
export function imageSize(box: Box, cellSize: number): { readonly margin: number; readonly pixels: number } {
  const margin = Math.round(((box.size - UNIT) / 2 / UNIT) * cellSize);
  return { margin, pixels: cellSize + margin * 2 };
}

/** 盤面に置いた施設。塔も道をふさぐので、足元に生け垣を続けて描く。 */
export function facilityImage(cellSize: number, kind: FacilityKind, joined: Joined, variant: number, level: TowerLevel = 1): HTMLCanvasElement {
  const { margin, pixels } = imageSize(FACILITY_BOX, cellSize);
  const hedge = cutOut(pixels, FACILITY_BOX, (pen) => drawHedge(pen, kind, joined, TOWER[kind] ? 3 : variant));
  const canvas = document.createElement('canvas');
  canvas.width = pixels;
  canvas.height = pixels;
  const ctx = canvas.getContext('2d')!;
  // つながる側は、隣の絵と重ならないようにマスの境目で切る。
  const from = joined.left ? margin : 0;
  const to = joined.right ? margin + cellSize : pixels;
  ctx.drawImage(hedge, from, 0, to - from, pixels, from, 0, to - from, pixels);
  if (TOWER[kind]) ctx.drawImage(cutOut(pixels, FACILITY_BOX, (pen) => drawTower(pen, kind)), 0, 0);
  if (level > 1) ctx.drawImage(cutOut(pixels, FACILITY_BOX, (pen) => drawLevel(pen, level)), 0, 0);
  return canvas;
}

/** ボタンの絵。小さくても見分けられるように、塔は生け垣を付けずに大きく描く。 */
export function drawFacility(ctx: Context, s: number, kind: FacilityKind): void {
  const tower = TOWER[kind];
  const art: Art = tower?.art ?? ((pen) => drawHedge(pen, kind, { left: false, right: false, down: false }, 1));
  ctx.drawImage(cutOut(s, tower ? { x: 0, y: -10, size: 122 } : { x: 0, y: -3, size: 104 }, art, { edge: 3.5, shadow: false }), 0, 0);
}
