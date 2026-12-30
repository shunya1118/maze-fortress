import type { StageId } from '../core/stages';
import { PAPER, type Art, type Pen } from './paper';

/** 目印を描く範囲の一辺。中心を (0, 0)、地面を y=50 あたりとする。 */
export const LANDMARK_SIZE = 200;

function drawTree(pen: Pen, x: number, y: number, color: string, light: string, scale: number): void {
  pen.at(x, y, () => {
    pen.path('M-6 0 L-4 -34 H4 L6 0Z', '#8a5a3c');
    pen.ellipse(0, -52, 30, 27, color);
    pen.ellipse(-16, -40, 19, 17, color);
    pen.ellipse(17, -40, 19, 17, color);
    pen.ellipse(-7, -60, 15, 12, light);
  }, { scale });
}

function drawSnowyFir(pen: Pen, x: number, y: number, scale: number): void {
  pen.at(x, y, () => {
    pen.path('M-5 0 V-14 H5 V0Z', '#8a5a3c');
    for (const [top, width] of [[-12, 30], [-34, 24], [-54, 17]] as const) {
      pen.path(`M0 ${top - 34} L${width} ${top} Q0 ${top + 8} ${-width} ${top}Z`, '#5e8f86');
      pen.path(`M0 ${top - 34} L${width * 0.55} ${top - 15} Q0 ${top - 8} ${-width * 0.55} ${top - 15}Z`, '#ffffff');
    }
  }, { scale });
}

const ground = (pen: Pen, color: string) => pen.ellipse(0, 46, 72, 17, color);

/** 庭ごとの目印。色は、その庭の盤面の背景（STAGE_THEME）と同じ季節にそろえる。 */
export const LANDMARK: Readonly<Record<StageId, Art>> = {
  // 桜と小さな家。
  small: (pen) => {
    ground(pen, '#a9d191');
    drawTree(pen, -32, 48, '#f7b3c2', '#fbd3da', 1.15);
    pen.at(26, 52, () => {
      pen.rect(-26, -34, 52, 34, 3, '#fff3da');
      pen.path('M-36 -30 L0 -64 L36 -30Z', '#d8654f');
      pen.rect(-8, -22, 16, 22, 3, '#8a5a3c');
      pen.rect(12, -26, 9, 10, 2, '#fff3c4');
    }, { scale: 1.05 });
  },
  // 風車。
  open: (pen) => {
    ground(pen, '#6dbb9b');
    pen.path('M-20 52 L-13 -22 H13 L20 52Z', '#fff3da');
    pen.path('M-18 -18 L0 -46 L18 -18Z', '#3f8f7b');
    pen.rect(-7, 28, 14, 24, 3, '#8a5a3c');
    for (let i = 0; i < 4; i++) {
      pen.at(0, -18, () => {
        pen.rect(-3, -52, 6, 52, 2, '#8a5a3c');
        pen.rect(2, -52, 15, 38, 2, '#ffd447');
      }, { turn: 0.4 + (i * Math.PI) / 2 });
    }
    drawTree(pen, 50, 54, '#3f8f7b', '#5fae95', 0.6);
  },
  // 岩山と紅葉。
  rocks: (pen) => {
    ground(pen, '#dcb369');
    pen.path('M-66 50 L-30 -26 L-14 -6 L10 -56 L62 50Z', '#8b8796');
    pen.path('M10 -56 L62 50 H26 L8 4Z', '#716d7e');
    pen.path('M10 -56 L-6 -23 L4 -28 L12 -16 L20 -30 L25 -25Z', '#ffffff');
    drawTree(pen, -40, 56, '#d9682f', '#f2a03a', 0.62);
    drawTree(pen, 48, 58, '#c9462f', '#e8703a', 0.56);
  },
  // 月と花壇。
  beds: (pen) => {
    ground(pen, '#a698d6');
    pen.path('M34 -58 A26 26 0 1 0 52 -18 A22 22 0 1 1 34 -58Z', '#ffe58a');
    for (const [row, y] of [16, 36, 56].entries()) {
      const left = -46 - row * 7;
      pen.path(`M${left} ${y} h${-left * 2} v8 h${left * 2}Z`, '#a97b5d');
      for (let i = 0; i < 6 + row; i++) {
        const x = left + 4 + i * 16.5;
        pen.path(`M${x - 1.5} ${y} v-9 h3 v9Z`, '#5f9f66');
        pen.path(`M${x - 7} ${y - 21} l4 4 l3 -6 l3 6 l4 -4 v8 q0 7 -7 7 q-7 0 -7 -7Z`, ['#f2788f', '#fff6e0', '#f6c04b'][(i + row) % 3]!);
      }
    }
  },
  // 雨の池に架かる橋。
  uturn: (pen) => {
    ground(pen, '#7fb3d4');
    pen.ellipse(0, 40, 56, 15, '#5f9ccb');
    pen.path('M-46 30 Q0 -14 46 30 L46 40 Q0 0 -46 40Z', '#b8785a');
    pen.line('M-42 24 V8 M-22 10 V-8 M0 4 V-14 M22 10 V-8 M42 24 V8 M-42 8 Q0 -36 42 8', '#8a5a3c', 4);
    pen.path('M-34 -34 q-12 0 -12 -11 q0 -11 13 -11 q5 -14 20 -12 q14 -2 18 12 q13 0 13 11 q0 11 -12 11Z', '#e7f0f5');
    for (const x of [-28, -12, 4]) pen.path(`M${x} -28 q5 8 0 11 q-5 -3 0 -11Z`, '#5f93bd');
    pen.ellipse(-24, 45, 10, 4, '#6fa862');
    pen.flower(25, 43, 4, '#f7a8b4', '#ffd447');
  },
  // バラに囲まれた温室。
  center: (pen) => {
    ground(pen, '#e0a3b0');
    pen.rect(-46, 34, 92, 16, 3, '#b8785a');
    pen.path('M-44 36 V-8 L0 -46 L44 -8 V36Z', '#cdeae6');
    pen.path('M-42 6 L-12 -26 L-2 -26 L-42 18Z', '#ffffff', 0.6);
    pen.line('M-44 -8 H44 M-20 -28 V36 M20 -28 V36 M-44 36 V-8 L0 -46 L44 -8 V36Z', '#fffaf0', 5);
    pen.rect(-11, 4, 22, 46, 3, '#d8583f');
    for (const [x, y] of [[-56, 44], [-44, 52], [46, 52], [57, 43]] as const) {
      pen.ellipse(x, y, 12, 10, '#5f9f66');
      pen.flower(x, y - 3, 4.5, '#e2466a', '#ffd8df');
    }
  },
  // 雪の森と雪だるま。
  lane: (pen) => {
    ground(pen, '#eef2f2');
    drawSnowyFir(pen, -40, 48, 0.92);
    drawSnowyFir(pen, 42, 50, 1);
    drawSnowyFir(pen, 4, 30, 0.8);
    pen.ellipse(4, 46, 13, 12, '#ffffff');
    pen.ellipse(4, 28, 9, 9, '#ffffff');
    pen.ellipse(1, 26, 1.4, 1.6, '#4a3423');
    pen.ellipse(7, 26, 1.4, 1.6, '#4a3423');
    pen.path('M4 29 l9 2 l-9 2Z', '#f0963a');
    pen.path('M-5 35 q9 5 18 0 v4 q-9 5 -18 0Z', '#d9534f');
  },
  // 大きな芽。
  sprout: (pen) => {
    ground(pen, '#c9c04f');
    pen.ellipse(0, 46, 34, 12, '#a97b5d');
    pen.path('M-4 46 Q-6 10 -2 -14 H3 Q3 14 5 46Z', '#7da23a');
    pen.path('M0 -10 C-50 -4 -60 -42 -54 -52 C-22 -54 -2 -34 0 -10Z', '#9cc04a');
    pen.path('M0 -10 C50 -4 60 -42 54 -52 C22 -54 2 -34 0 -10Z', '#86ad3c');
    pen.line('M-44 -44 Q-18 -34 -2 -12 M44 -44 Q18 -34 2 -12', '#d6e59a', 3);
    pen.ellipse(-48, 44, 9, 7, '#ffffff');
    pen.ellipse(50, 46, 8, 6, '#ff9f6b');
  },
  // 葦の茂る池と、水鳥。
  pond: (pen) => {
    ground(pen, '#a3b274');
    pen.ellipse(2, 40, 62, 19, PAPER);
    pen.ellipse(2, 40, 57, 15, '#5fa9cf');
    pen.line('M-34 44 q8 -5 16 0 t16 0 M14 49 q7 -4 14 0 t14 0', '#b5dfee', 2.5);
    pen.line('M-54 44 Q-56 6 -62 -22 M-46 46 Q-46 0 -44 -38 M-38 44 Q-34 12 -26 -10', '#5f7a48', 4);
    pen.line('M-62 -24 L-65 -42 M-44 -38 V-58 M-26 -10 L-20 -28', '#9a6038', 9);
    pen.path('M-24 18 C-16 24 -8 22 0 20 C8 16 24 18 30 26 C30 42 -14 44 -24 18Z', '#fff6e6');
    pen.path('M-10 24 C0 20 12 24 16 30 C6 38 -6 36 -10 24Z', '#d9c4a3');
    pen.path('M14 24 C16 8 14 0 18 -8 L34 -6 C32 6 34 16 32 28Z', '#2f529c');
    pen.ellipse(27, -10, 14, 13, '#2f529c');
    pen.path('M38 -14 q12 1 17 6 q-8 5 -18 3Z', '#ffc62e');
    pen.ellipse(31, -13, 2.6, 3.2, '#2a1d18');
    pen.ellipse(48, 44, 10, 4.5, '#6fa862');
    pen.flower(48, 40, 4.5, '#f7a8c4', '#ffd86b');
  },
  // 大きなひまわりの咲く花畑。
  meadow: (pen) => {
    ground(pen, '#e59a72');
    for (const [x, y, height, size] of [[-40, 48, 52, 0.72], [42, 48, 58, 0.78], [0, 52, 78, 1]] as const) {
      pen.line(`M${x} ${y} V${y - height}`, '#5f8f46', 5);
      pen.path(`M${x} ${y - 14} q-20 -2 -22 -17 q18 0 22 17Z M${x} ${y - 20} q18 -2 21 -16 q-18 0 -21 16Z`, '#6fa862');
      pen.at(x, y - height, () => {
        for (let i = 0; i < 12; i++) pen.at(0, 0, () => pen.path('M-6 -12 Q-8 -28 0 -34 Q8 -28 6 -12Z', i % 2 ? '#ffcb35' : '#f7b21f'), { turn: (i * Math.PI) / 6 });
        pen.ellipse(0, 0, 15, 15, '#8a5230');
        pen.ellipse(-3, -3, 8, 8, '#a96b40');
      }, { scale: size });
    }
    for (const [x, color] of [[-60, '#e2466a'], [-20, '#ffffff'], [22, '#e2466a'], [62, '#ffffff']] as const) pen.flower(x, 48, 6, color, '#ffd447');
  },
  // 夜通し見張る灯台。
  long: (pen) => {
    ground(pen, '#6f8fae');
    pen.path('M-24 50 L-17 -28 H17 L24 50Z', '#fff3da');
    pen.path('M-21.5 22 L-19.5 0 H19.5 L21.5 22Z M-17.6 -20 L-17 -28 H17 L17.6 -20Z', '#d8583f');
    pen.rect(-20, -44, 40, 17, 3, '#ffe58a');
    pen.path('M-24 -42 L0 -66 L24 -42Z', '#33506e');
    pen.path('M-22 -40 L-74 -56 V-24 L-22 -31Z M22 -40 L74 -56 V-24 L22 -31Z', '#ffe58a', 0.75);
    pen.rect(-6, 32, 12, 18, 3, '#8a5a3c');
  },
};

export const drawCloud: Art = (pen) =>
  pen.path('M-52 24 q-24 0 -24 -19 q0 -18 21 -20 q4 -25 30 -25 q18 0 26 13 q10 -8 24 -5 q17 3 19 20 q28 0 30 18 q0 18 -26 18Z', '#f4f7f5');

export const drawLock: Art = (pen) => {
  pen.path('M-13 -4 V-14 A13 13 0 0 1 13 -14 V-4 H6 V-14 A6 6 0 0 0 -6 -14 V-4Z', '#5b655f');
  pen.rect(-19, -6, 38, 30, 5, '#5b655f');
  pen.ellipse(0, 7, 4, 4, '#fffaf0');
  pen.rect(-1.7, 7, 3.4, 9, 1, '#fffaf0');
};
