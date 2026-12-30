import type { TitleId } from '../core/titles';
import { cutOut, type Art, type Pen } from './paper';

/** 鉢植えの育ち方。まだの称号は種からつぼみまで、もらうと花になる。 */
export type Growth = 'seed' | 'sprout' | 'bud' | 'flower';

const LEAF = '#5c8d4e';
const DARK = '#3c6b46';
const OLIVE = '#7d9a55';
const FRESH = '#7fae62';
const SOIL = '#5a3d2b';

const stem = (pen: Pen, d: string, color = '#4d7a45') => pen.line(d, color, 5);

function leaf(pen: Pen, x: number, y: number, turn: number, scale: number, color: string): void {
  pen.at(x, y, () => {
    pen.path('M0 0 C10 -16 34 -18 46 0 C34 14 12 14 0 0Z', color);
    pen.line('M4 0 Q24 -4 40 0', '#ffffff', 1.6, { alpha: 0.33 });
  }, { turn, scale });
}

function daisy(pen: Pen, x: number, y: number, scale: number, petal: string, heart: string, petals: number): void {
  for (let i = 0; i < petals; i++) {
    pen.at(x, y, () => pen.ellipse(0, -17, 5.4, 13, petal), { turn: (i * Math.PI * 2) / petals, scale });
  }
  pen.ellipse(x, y, 9 * scale, 9 * scale, heart);
}

function bell(pen: Pen, x: number, y: number, scale: number, color: string, turn = 0): void {
  pen.at(x, y, () => pen.path('M-5 0 C-15 6 -14 24 -19 32 L-8 28 L0 35 L8 28 L19 32 C14 24 15 6 5 0Z', color), { scale, turn });
}

/** 称号ごとの花。y=60 が根元。 */
const FLOWER: Readonly<Record<TitleId, Art>> = {
  // 白いひなぎく。
  'kills-100': (pen) => {
    stem(pen, 'M0 60 Q-4 20 2 -26');
    leaf(pen, 0, 34, -0.5, 0.8, LEAF);
    leaf(pen, 0, 44, 3.6, 0.8, LEAF);
    daisy(pen, 2, -34, 1.25, '#fdfaf0', '#e8a92f', 11);
  },
  // ひまわり。
  'kills-500': (pen) => {
    stem(pen, 'M0 60 Q6 10 0 -20');
    leaf(pen, 2, 30, -0.4, 1, DARK);
    leaf(pen, 2, 16, 3.5, 1, DARK);
    daisy(pen, 0, -34, 1.6, '#eeb02c', '#6b4327', 15);
  },
  // 迷路のように巻くつると、朝顔。
  'kills-2000': (pen) => {
    stem(pen, 'M0 60 C-30 30 30 10 -6 -44', DARK);
    for (const [x, y, turn] of [[-8, 40, 3.3], [4, 22, -0.3], [6, 4, 3.6], [-2, -16, -0.5]] as const) leaf(pen, x, y, turn, 0.8, LEAF);
    pen.ellipse(-6, -46, 23, 21, '#5b6fc0');
    pen.flower(-6, -46, 9, '#8b9be0', '#fdfaf0');
  },
  // チューリップ。
  'kills-5000': (pen) => {
    stem(pen, 'M0 60 V-4');
    pen.path('M-24 -48 L-12 -30 L0 -56 L12 -30 L24 -48 C30 -12 18 2 0 2 C-18 2 -30 -12 -24 -48Z', '#c8473d');
    pen.path('M-9 -36 L0 -56 L9 -36 C10 -14 6 0 0 2 C-6 0 -10 -14 -9 -36Z', '#df6a58');
    leaf(pen, 0, 56, -1.1, 1.15, LEAF);
    leaf(pen, 0, 56, 4.2, 1.15, DARK);
  },
  // 八重のばら。
  'kills-10000': (pen) => {
    stem(pen, 'M0 60 Q-6 20 0 -10');
    leaf(pen, -2, 38, -0.4, 1, DARK);
    leaf(pen, -2, 28, 3.6, 0.9, DARK);
    for (const [reach, color] of [[34, '#8f3551'], [26, '#b04868'], [18, '#cc6d86'], [9, '#e7a3ae']] as const) {
      for (let i = 0; i < 6; i++) {
        const angle = (i * Math.PI) / 3 + reach;
        pen.ellipse(Math.cos(angle) * reach * 0.42, -28 + Math.sin(angle) * reach * 0.42, reach * 0.62, reach * 0.58, color);
      }
    }
  },
  // あざみ。
  'bosses-10': (pen) => {
    stem(pen, 'M0 60 Q4 20 -2 -6');
    leaf(pen, 0, 40, -0.7, 0.9, OLIVE);
    leaf(pen, 0, 34, 3.8, 0.9, OLIVE);
    for (let i = -4; i < 5; i++) pen.line(`M${i * 2.4} -14 L${i * 6} -${52 - Math.abs(i) * 3}`, '#8c5aa5', 5);
    pen.path('M-14 -4 C-22 -20 14 -24 14 -4 C14 10 -14 10 -14 -4Z', LEAF);
  },
  // 青いつりがね草。
  'bosses-30': (pen) => {
    stem(pen, 'M0 60 C4 30 -20 0 8 -50', DARK);
    for (const [x, y, scale] of [[-7, 14, 0.95], [-8, -6, 0.85], [-3, -26, 0.7], [5, -44, 0.5]] as const) {
      bell(pen, x + 15, y - 8, scale, '#7c86c9', -0.5);
      bell(pen, x - 13, y - 2, scale, '#6570b8', 0.5);
    }
    leaf(pen, 0, 58, -0.7, 1, LEAF);
  },
  // 桜草。
  gardens: (pen) => {
    stem(pen, 'M0 60 Q-4 30 0 0');
    stem(pen, 'M0 34 Q14 14 26 0');
    stem(pen, 'M-1 34 Q-16 16 -26 4');
    for (const [x, y, color] of [[0, -20, '#ea8fa4'], [27, -8, '#f3b7c3'], [-28, -4, '#f3b7c3']] as const) pen.flower(x, y, 13, color, '#fff0b8');
    leaf(pen, 0, 54, -0.4, 0.8, LEAF);
  },
  // あじさい。
  stars: (pen) => {
    stem(pen, 'M0 60 Q-4 30 0 0');
    leaf(pen, 0, 46, -0.3, 1, LEAF);
    leaf(pen, 0, 46, 3.4, 1, LEAF);
    for (let i = 0; i < 22; i++) {
      const [angle, reach] = [i * 2.4, Math.sqrt(i) * 7];
      pen.flower(Math.cos(angle) * reach, -20 + Math.sin(angle) * reach * 0.8, 5, ['#6f9fcb', '#8fb8d8', '#a493cc'][i % 3]!, '#fff7d8', 4);
    }
  },
  // 三日月の花。
  'long-10': (pen) => {
    stem(pen, 'M0 60 Q-10 10 14 -34', OLIVE);
    leaf(pen, -3, 40, 3.5, 0.9, OLIVE);
    pen.path('M16 -62 A28 28 0 1 0 34 -20 A24 24 0 1 1 16 -62Z', '#e9c75a');
    pen.ellipse(30, -40, 4, 4, '#e9c75a');
  },
  // 灯りのようなほおずき。
  'long-20': (pen) => {
    stem(pen, 'M0 60 Q0 10 0 -40');
    leaf(pen, 0, 44, -0.6, 1, DARK);
    leaf(pen, 0, 44, 3.7, 1, DARK);
    bell(pen, 0, -52, 1.5, '#e58a3a');
    bell(pen, 0, -50, 0.9, '#f4b45e');
  },
  // 朝日の形の花。
  'long-30': (pen) => {
    stem(pen, 'M0 60 V-10');
    for (let i = 0; i < 9; i++) {
      pen.at(0, -14, () => pen.path('M-6 0 L0 -46 L6 0Z', i % 2 ? '#e2703d' : '#eda23b'), { turn: -1.5 + i * 0.375 });
    }
    pen.ellipse(0, -13, 13, 10, '#a94a2c');
    leaf(pen, 0, 50, -0.4, 1.1, LEAF);
    leaf(pen, 0, 50, 3.5, 1.1, LEAF);
  },
  // ラベンダー。
  'no-spell': (pen) => {
    for (const [x, height, turn] of [[-6, 40, -0.3], [0, 60, 0], [6, 44, 0.3]] as const) {
      pen.at(x, 58, () => {
        pen.line(`M0 0 V-${height + 30}`, '#7d9a75', 4);
        for (let i = 0; i < 6; i++) pen.ellipse(i % 2 ? 5 : -5, -height - 30 + i * 9, 7, 6, '#8d78bd');
      }, { turn });
    }
  },
  // 四つ葉。
  'no-upgrade': (pen) => {
    stem(pen, 'M0 60 Q4 20 0 -4');
    leaf(pen, 1, 40, -0.3, 0.8, DARK);
    for (let i = 0; i < 4; i++) {
      pen.at(0, -22, () => {
        pen.path('M0 0 C-24 -8 -20 -34 0 -28 C20 -34 24 -8 0 0Z', '#6fa35e');
        pen.line('M0 -4 V-22', '#b9d79c', 2.5);
      }, { turn: Math.PI / 4 + (i * Math.PI) / 2 });
    }
  },
  // 綿毛。
  'no-leak': (pen) => {
    stem(pen, 'M0 60 Q-8 30 0 0');
    pen.ellipse(0, -24, 27, 27, '#efece0');
    for (let i = 0; i < 24; i++) {
      const [x, y] = [Math.cos((i * Math.PI) / 12), Math.sin((i * Math.PI) / 12)];
      pen.line(`M${(x * 6).toFixed(1)} ${(y * 6 - 24).toFixed(1)} L${(x * 30).toFixed(1)} ${(y * 30 - 24).toFixed(1)}`, '#b7b19c', 1.8);
      pen.ellipse(x * 31, y * 31 - 24, 2.8, 2.8, '#fffdf4');
    }
    pen.ellipse(0, -24, 5, 5, '#8a7a5a');
    leaf(pen, 0, 58, -0.3, 1, LEAF);
    leaf(pen, 0, 58, 3.4, 1, LEAF);
  },
};

const POT_COLOR = ['#bf6a45', '#7f93a0', '#c98a55', '#a9573d', '#b8a077'] as const;

/** 絵の下の端が鉢の底になる、正方形の範囲。 */
const POT_BOX = { x: 0, y: -11, size: 162 };

/** 称号の鉢植え。 */
export function drawPot(ctx: CanvasRenderingContext2D, pixels: number, id: TitleId, growth: Growth): void {
  const clay = POT_COLOR[Object.keys(FLOWER).indexOf(id) % POT_COLOR.length]!;
  const art: Art = (pen) => {
    if (growth === 'flower') pen.at(0, -22, () => FLOWER[id](pen), { scale: 0.82 });
    if (growth === 'bud') {
      stem(pen, 'M0 34 Q-4 10 2 -16');
      leaf(pen, 0, 16, -0.5, 0.7, LEAF);
      leaf(pen, 0, 10, 3.6, 0.7, LEAF);
      pen.path('M-9 -12 C-12 -30 0 -38 2 -40 C6 -36 14 -26 11 -12Z', FRESH);
    }
    if (growth === 'sprout') {
      stem(pen, 'M0 36 Q-2 24 0 12');
      leaf(pen, 0, 14, -0.6, 0.55, FRESH);
      leaf(pen, 0, 14, 3.7, 0.55, FRESH);
    }
    pen.path('M-25 32 H25 L18 68 H-18Z', clay);
    pen.path('M10 32 H25 L18 68 H8Z', 'rgba(0, 0, 0, 0.11)');
    pen.rect(-30, 24, 60, 13, 3, clay);
    pen.path('M-30 34 H30 V37 H-30Z', 'rgba(0, 0, 0, 0.13)');
    pen.ellipse(0, 25, 25, 4, SOIL);
    if (growth === 'seed') pen.ellipse(4, 23, 4, 3, '#d9b77c');
  };
  ctx.drawImage(cutOut(pixels, POT_BOX, art, { edge: 0 }), 0, 0);
}
