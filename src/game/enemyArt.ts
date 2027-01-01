import type { EnemyKind } from '../core/battle';
import { PAPER, cutOut, type Art, type Box, type Context, type Pen } from './paper';

/** normal：ふだん、chilled：遅くなっている、frozen：止まっている。 */
export const ENEMY_LOOKS = ['normal', 'chilled', 'frozen'] as const;
export type EnemyLook = (typeof ENEMY_LOOKS)[number];

/** 盤面に出す大きさ。1なら、絵の1マス分が盤面の1マスになる。 */
export const ENEMY_SCALE: Readonly<Record<EnemyKind, number>> = { goblin: 0.85, wolf: 0.85, slime: 0.8, orc: 1.08, shaman: 0.95, duck: 0.95, duckling: 0.62, snail: 0.95, penguin: 0.9, bee: 0.85, weasel: 0.88, cygnet: 0.66, boar: 1.4, mole: 1.4, swan: 1.25 };
/** 盤面に出す絵の範囲。中心をマスの中心に合わせるので、どの敵も同じにする。 */
const BOARD_BOX: Box = { x: 0, y: 0, size: 164 };
/** 盤面の絵の一辺。単位はマス。 */
export const enemySize = (kind: EnemyKind): number => (BOARD_BOX.size / 100) * ENEMY_SCALE[kind];

/** ボタンや説明に出すとき、絵がちょうど収まる範囲。 */
const ICON_BOX: Readonly<Record<EnemyKind, Box>> = {
  goblin: { x: 3, y: -15, size: 132 },
  wolf: { x: 2, y: -5, size: 134 },
  slime: { x: 3, y: 6, size: 104 },
  orc: { x: 2, y: -6, size: 122 },
  shaman: { x: 1, y: -2, size: 116 },
  duck: { x: 0, y: -6, size: 128 },
  duckling: { x: 3, y: 2, size: 104 },
  snail: { x: 2, y: -4, size: 120 },
  penguin: { x: 2, y: -6, size: 116 },
  bee: { x: 0, y: -6, size: 116 },
  weasel: { x: 2, y: -10, size: 126 },
  boar: { x: 4, y: -2, size: 146 },
  mole: { x: 2, y: -4, size: 124 },
  cygnet: { x: 3, y: 0, size: 108 },
  swan: { x: 2, y: -14, size: 142 },
};

const ART: Readonly<Record<EnemyKind, (pen: Pen, changed: boolean) => void>> = {
  goblin: drawRabbit, wolf: drawFox, slime: drawHedgehog, orc: drawBear, shaman: drawFrog, duck: drawDuck, duckling: drawDuckling,
  snail: drawSnail, penguin: drawPenguin, bee: drawBee, weasel: drawWeasel, cygnet: drawCygnet, boar: drawBoar, mole: drawMole, swan: drawSwan,
};

/** 遅い敵は水色にし、止まった敵は足元も凍らせる。changed は、突進中や潜っている間のボス、滑るペンギン、葉っぱを落としたイタチ、子を呼ぶハクチョウの姿。 */
function enemyArt(kind: EnemyKind, look: EnemyLook, changed: boolean): Art {
  return (pen) => {
    ART[kind](pen, changed);
    if (look === 'normal') return;
    // 描いた部分だけに色を重ねる。ボスの変わった姿は、遅くなっていても分かるように残す。
    // 止まった敵は足元の氷でも分かるので、重なっても種類が分かるように元の色を多く残す。
    pen.ctx.save();
    pen.ctx.globalCompositeOperation = 'source-atop';
    pen.path('M-100 -100 H100 V100 H-100Z', '#8cdcfa', changed || look === 'frozen' ? 0.28 : 0.5);
    pen.ctx.restore();
    if (look === 'chilled') return;
    // 群れで重なっても種類が分かるように、顔は隠さず足元だけを氷で覆う。
    pen.path('M-46 46 L-50 8 L-30 24 L-22 6 L-8 28 L6 10 L20 26 L48 4 L46 46Z', '#4f9fd8');
    pen.path('M-41 42 L-43 18 L-30 31 L-22 16 L-8 35 L6 20 L20 33 L42 15 L41 42Z', '#d8f3ff');
  };
}

/** 盤面に出す敵の絵を、s四方の領域に描く。 */
export function drawEnemy(ctx: Context, s: number, kind: EnemyKind, look: EnemyLook, changed = false): void {
  const color = look === 'normal' ? PAPER : '#e3f6ff';
  ctx.drawImage(cutOut(s, BOARD_BOX, enemyArt(kind, look, changed), { color }), 0, 0);
}

export function drawEnemyIcon(ctx: Context, s: number, kind: EnemyKind): void {
  ctx.drawImage(cutOut(s, ICON_BOX[kind], enemyArt(kind, 'normal', false), { edge: 4, shadow: false }), 0, 0);
}

const DARK = '#2a1d18';

function eye(pen: Pen, x: number, y: number, r = 4.6): void {
  pen.ellipse(x, y, r, r * 1.25, DARK);
  pen.ellipse(x + r * 0.35, y - r * 0.5, r * 0.36, r * 0.36, '#fff');
}

const brow = (pen: Pen, x: number, y: number) => pen.line(`M${x - 6} ${y - 3} L${x + 6} ${y + 2}`, '#3a261c', 3.4);

/** 赤いスカーフのウサギ。砂色の道に埋もれないように、青みのある灰色にする。 */
function drawRabbit(pen: Pen): void {
  pen.ellipse(-27, 19, 9, 9, '#ffffff');
  pen.ellipse(12, 37, 13, 6.5, '#7c86a6');
  pen.path('M4 -24 C-14 -52 -12 -72 -2 -70 C8 -68 14 -44 16 -26Z', '#7c86a6');
  pen.ellipse(-4, 19, 24, 20, '#98a2c0');
  pen.ellipse(-1, 25, 13, 12, '#e9ecf6');
  pen.ellipse(-13, 37, 15, 7, '#b3bbd4');
  pen.path('M12 -24 C4 -56 12 -76 22 -72 C33 -66 30 -42 25 -22Z', '#aab3cf');
  pen.path('M17 -30 C13 -52 17 -64 21 -62 C26 -58 25 -42 22 -29Z', '#f0a9ae');
  pen.ellipse(12, -8, 27, 22, '#aab3cf');
  pen.ellipse(27, 0, 12, 9, '#f1f3fa');
  pen.ellipse(3, 2, 6, 4, '#ee9da0', 0.75);
  eye(pen, 17, -9, 5);
  brow(pen, 16, -20);
  pen.ellipse(36, -5, 4, 3, '#d3606b');
  pen.rect(27, 4, 7, 7, 1.5, '#fff');
  pen.path('M-10 11 C4 20 20 18 30 9 L27 18 C16 25 0 25 -11 17Z', '#d8483c');
  pen.path('M-9 13 L-26 8 L-22 21Z', '#b93a30');
}

/** 低く横に長いキツネ。 */
function drawFox(pen: Pen): void {
  pen.path('M-22 14 C-50 16 -62 -8 -52 -26 C-46 -10 -34 -8 -18 0Z', '#e07b34');
  pen.path('M-52 -26 C-58 -16 -58 -4 -50 3 C-46 -6 -46 -14 -52 -26Z', '#fff3df');
  pen.line('M-14 22 L-26 37 M16 22 L32 34', '#8e431c', 9);
  pen.ellipse(0, 12, 29, 16, '#ee8b3f');
  pen.ellipse(4, 19, 20, 8, '#ffe9cc');
  pen.line('M-8 22 L-12 38 M12 22 L10 38', '#5b2f1c', 8);
  pen.path('M12 -20 L10 -46 L28 -28Z', '#c8662a');
  pen.path('M24 -24 L32 -50 L42 -22Z', '#ee8b3f');
  pen.path('M29 -28 L33 -42 L37 -26Z', '#4b2a20');
  pen.path('M6 -12 C8 -30 38 -34 44 -14 L60 0 C52 10 26 14 14 8 C8 4 5 -4 6 -12Z', '#ee8b3f');
  pen.path('M22 8 C28 -6 42 -8 60 0 C52 10 32 13 22 8Z', '#fff3df');
  pen.ellipse(59, 0, 4.5, 3.6, DARK);
  eye(pen, 33, -12, 4.4);
  brow(pen, 32, -22);
  pen.path('M4 4 C12 14 22 16 30 13 L26 21 C16 23 6 18 0 11Z', '#3f8f79');
}

/** 群れで重なるので、ほかの敵より小さいハリネズミ。 */
function drawHedgehog(pen: Pen): void {
  pen.ellipse(-10, 34, 8, 5, '#a9774b');
  pen.ellipse(14, 34, 8, 5, '#a9774b');
  pen.path('M-36 28 L-42 14 L-32 12 L-36 -4 L-23 -4 L-22 -20 L-9 -13 L0 -27 L8 -13 L21 -16 L20 -2 L28 6 L24 32Z', '#7a5237');
  pen.path('M-28 24 L-32 14 L-24 12 L-26 2 L-16 2 L-14 -9 L-5 -3 L1 -14 L7 -2 L15 -4 L16 10 L18 26Z', '#9a6b48');
  pen.path('M8 6 C16 -4 32 0 34 12 L44 20 C42 32 20 36 8 32 C0 26 2 12 8 6Z', '#f3d3a6');
  pen.ellipse(44, 20, 5, 4.4, DARK);
  eye(pen, 23, 13, 4.4);
  pen.ellipse(16, 23, 5, 3.4, '#ee9d8f', 0.75);
}

/** 胸に三日月のある、大きな黒いクマ。1マスいっぱいに描く。 */
function drawBear(pen: Pen): void {
  pen.ellipse(-20, 39, 13, 7, '#352f40');
  pen.ellipse(20, 39, 13, 7, '#352f40');
  pen.ellipse(-32, 14, 11, 17, '#3f394c');
  pen.ellipse(0, 15, 35, 28, '#4c465b');
  pen.path('M-22 6 C-14 22 16 22 24 6 C22 32 -20 32 -22 6Z', '#f7e6b0');
  pen.ellipse(33, 14, 11, 17, '#5a536b');
  pen.path('M27 27 L30 34 L33 28 L36 34 L39 26Z', '#efe9dc');
  pen.ellipse(-17, -41, 11, 11, '#3f394c');
  pen.ellipse(25, -41, 11, 11, '#4c465b');
  pen.ellipse(-17, -40, 5.5, 5.5, '#c98f86');
  pen.ellipse(25, -40, 5.5, 5.5, '#c98f86');
  pen.ellipse(4, -20, 32, 26, '#5a536b');
  pen.ellipse(13, -10, 17, 13, '#e3cfae');
  pen.ellipse(16, -17, 6.5, 4.6, DARK);
  pen.line('M16 -12 V-7 M7 -5 Q16 1 25 -5', '#3a261c', 3);
  eye(pen, -4, -25, 4.8);
  eye(pen, 25, -25, 4.8);
  pen.line('M-13 -37 L1 -33 M33 -37 L22 -33', '#241f2c', 4);
}

/** ハートの付いた白い薬箱を提げたカエル。頭の上に飛び出した目と、横に長い口で見分ける。 */
function drawFrog(pen: Pen): void {
  pen.ellipse(-30, 24, 17, 15, '#3f8a34');
  pen.ellipse(-29, 39, 18, 6, '#2f6d2a');
  pen.ellipse(28, 39, 17, 6, '#3f8a34');
  pen.ellipse(-3, 17, 32, 23, '#58ab3f');
  pen.ellipse(6, 23, 21, 16, '#e6f2b4');
  pen.ellipse(-12, -29, 14, 14, '#58ab3f');
  pen.ellipse(27, -29, 14, 14, '#6dc04c');
  pen.ellipse(8, -9, 39, 21, '#6dc04c');
  pen.path('M-24 -4 C-8 12 26 12 42 -4 C38 14 -18 16 -24 -4Z', '#e6f2b4');
  pen.line('M-22 -5 C-6 9 24 9 40 -5', '#2f5a24', 3.6);
  for (const x of [-11, 29]) {
    pen.ellipse(x, -30, 9.5, 9.5, '#fffdf0');
    pen.ellipse(x + 2, -29, 5, 6, DARK);
    pen.ellipse(x + 4, -32, 1.8, 1.8, '#fff');
  }
  pen.ellipse(-19, -5, 5, 3.4, '#ee8f8a', 0.8);
  pen.ellipse(38, -7, 4, 3.2, '#ee8f8a', 0.8);
  // 薬箱。
  pen.path('M-26 8 C-12 18 2 20 14 18', '#58ab3f');
  pen.line('M-27 7 C-14 15 0 18 12 18', '#8a4a2a', 4);
  pen.rect(-3, 15, 35, 26, 4, '#b8455c');
  pen.rect(0, 18, 29, 20, 3, '#fffaf0');
  pen.path('M14.5 35 C2 27 5 19 10 20 C13 20.5 14.5 23 14.5 24 C14.5 23 16 20.5 19 20 C24 19 27 27 14.5 35Z', '#e2476a');
}

/** 背中に子を乗せたカモ。紺色の頭と黄色いくちばしで、ほかの敵と見分ける。 */
function drawDuck(pen: Pen): void {
  pen.ellipse(-8, 39, 13, 5.5, '#d9762b');
  pen.ellipse(16, 39, 13, 5.5, '#ef8f35');
  // 背中の子。倒すと分かれることを、絵でも伝える。
  for (const x of [-31, -10]) {
    pen.ellipse(x, -13, 12, 12, '#ffd83d');
    pen.path(`M${x + 9} -14 L${x + 19} -10 L${x + 9} -7Z`, '#ef8f35');
    eye(pen, x + 4, -15, 2.8);
  }
  pen.path('M-52 -8 C-44 -4 -34 -6 -22 -6 C0 -8 26 -8 34 6 C40 26 22 36 -4 36 C-34 36 -50 18 -52 -8Z', '#e9dcc3');
  pen.path('M-52 -8 C-46 -4 -40 -4 -34 -4 C-36 6 -42 10 -46 10 C-50 4 -52 -2 -52 -8Z', '#3b3444');
  pen.path('M-32 8 C-16 -4 8 0 16 12 C6 28 -20 30 -32 8Z', '#a78a6c');
  pen.path('M-20 18 C-8 24 4 22 12 16 C6 28 -10 28 -20 18Z', '#2f7fd0');
  pen.path('M14 12 C14 -4 14 -16 18 -26 L42 -22 C40 -8 40 4 36 16Z', '#25407c');
  pen.path('M14 4 C20 10 32 10 38 5 L37 13 C30 18 18 17 13 12Z', '#fffdf4');
  pen.ellipse(27, -30, 20, 18, '#2f529c');
  pen.path('M42 -36 C52 -34 62 -30 66 -25 C60 -19 48 -18 41 -21Z', '#ffc62e');
  pen.line('M44 -26 L60 -25', '#b87413', 2.6);
  pen.ellipse(33, -34, 7.6, 8.8, '#fffdf4');
  eye(pen, 34, -34, 4.8);
}

/** 群れで走る、黄色い子ガモ。小さく描くので、丸い頭と大きな目だけにする。 */
function drawDuckling(pen: Pen): void {
  pen.ellipse(-8, 38, 11, 5.5, '#ef8f35');
  pen.ellipse(14, 38, 11, 5.5, '#ef8f35');
  pen.path('M-42 4 C-34 8 -28 4 -18 4 C4 2 30 6 28 22 C24 38 -24 40 -34 24 C-38 18 -42 12 -42 4Z', '#f5bf1f');
  pen.path('M-22 16 C-10 8 4 12 8 20 C-2 30 -16 28 -22 16Z', '#ffe27a');
  pen.path('M8 -34 L4 -46 L14 -39 L18 -48 L20 -34Z', '#f5bf1f');
  pen.ellipse(13, -11, 27, 25, '#ffd83d');
  pen.path('M34 -14 C44 -14 52 -9 54 -5 C48 1 40 2 34 0Z', '#ef7f2a');
  eye(pen, 21, -14, 6.4);
  pen.ellipse(8, -2, 6, 4, '#f49a6a', 0.8);
}

/** 渦巻きの大きな殻を背負ったカタツムリ。 */
function drawSnail(pen: Pen): void {
  pen.path('M-50 40 C-44 26 -20 28 4 28 C18 28 20 8 32 2 C46 -4 56 8 52 22 C48 38 34 42 16 42 L-44 43Z', '#e8c48f');
  pen.path('M-44 42 C-20 34 20 38 46 30 C40 40 30 43 16 43Z', '#c99a62');
  pen.line('M34 4 L28 -22 M44 4 L50 -20', '#e8c48f', 6);
  pen.ellipse(-10, 2, 37, 35, '#7a4a8c');
  pen.ellipse(-10, 2, 30, 28, '#a56bb5');
  pen.line('M-34 10 C-36 -18 -4 -28 10 -8 C20 10 -2 26 -14 14 C-22 4 -10 -8 -2 0', '#5d3470', 6.5);
  pen.path('M-34 -12 C-28 -24 -18 -27 -10 -27 C-18 -22 -24 -16 -28 -8Z', '#e0b8ea', 0.8);
  eye(pen, 27, -25, 6.5);
  eye(pen, 50, -23, 6.5);
  pen.line('M40 22 Q46 26 50 20', '#6b4526', 3);
  pen.ellipse(34, 17, 5, 3.4, '#ee9d8f', 0.8);
}

/** 赤い帽子のペンギン。滑っている間は、腹ばいになる。 */
function drawPenguin(pen: Pen, sliding: boolean): void {
  if (sliding) {
    pen.path('M-50 18 L-64 8 L-60 26Z M-48 28 L-62 38 L-44 36Z', '#ef8f35');
    pen.path('M-54 24 C-46 -4 0 -14 32 -8 C52 0 54 30 34 38 C0 46 -44 42 -54 24Z', '#2b2f45');
    pen.path('M-38 34 C-12 24 20 26 44 24 C42 36 30 40 12 41 C-10 43 -32 40 -38 34Z', '#fffdf4');
    pen.path('M-12 8 C-24 -8 -40 -14 -50 -12 C-42 4 -26 16 -8 18Z', '#454b6b');
    pen.ellipse(38, 4, 14, 13, '#fffdf4');
    eye(pen, 39, 1, 4.8);
    pen.path('M48 6 L68 11 L49 17Z', '#ef8f35');
    pen.path('M14 -8 C16 -30 40 -30 46 -8Z', '#d8483c');
    pen.rect(11, -12, 38, 8, 4, '#fff3df');
    pen.ellipse(14, -25, 7, 7, '#fff3df');
    pen.line('M-34 -24 H-60 M-20 -36 H-46', '#8fc4e0', 4.5);
    return;
  }
  pen.ellipse(-12, 40, 14, 6, '#ef8f35');
  pen.ellipse(17, 40, 14, 6, '#ef8f35');
  pen.path('M-32 10 C-46 18 -48 30 -44 36 C-34 32 -28 24 -26 16Z', '#454b6b');
  pen.path('M-32 20 C-34 -24 -18 -44 6 -44 C32 -44 42 -20 38 18 C36 42 -28 44 -32 20Z', '#2b2f45');
  pen.path('M-12 22 C-14 2 -2 -6 14 -6 C32 -6 36 8 34 22 C32 40 -10 42 -12 22Z', '#fffdf4');
  pen.ellipse(18, -18, 18, 15, '#fffdf4');
  pen.ellipse(6, -12, 5, 3.4, '#ee9d8f', 0.85);
  eye(pen, 17, -19, 5);
  pen.path('M28 -18 L48 -11 L28 -6Z', '#ef8f35');
  pen.path('M-4 4 C-16 8 -24 20 -22 30 C-10 28 0 18 4 8Z', '#454b6b');
  pen.path('M-18 -34 C-16 -62 26 -62 30 -34Z', '#d8483c');
  pen.rect(-22, -38, 56, 9, 4.5, '#fff3df');
  pen.ellipse(-4, -58, 8, 8, '#fff3df');
}

/** 太い黒しまのミツバチ。体は宙に浮かせ、白い羽を大きくする。 */
function drawBee(pen: Pen): void {
  pen.path('M-40 10 L-58 16 L-40 20Z', DARK);
  pen.path('M-8 -12 C-44 -24 -44 -62 -22 -60 C-4 -58 4 -32 2 -12Z', '#d5ecf5');
  pen.path('M0 -12 C-8 -44 6 -66 22 -60 C36 -52 24 -24 10 -10Z', '#f4fcff');
  pen.ellipse(-6, 12, 38, 26, '#f6b81f');
  pen.path('M-30 -7 C-24 -12 -20 -13 -16 -13 C-22 4 -22 22 -16 37 C-22 36 -26 34 -30 31 C-36 18 -36 4 -30 -7Z', DARK);
  pen.path('M-7 -14 H5 C0 4 0 22 5 38 H-7 C-12 22 -12 4 -7 -14Z', DARK);
  pen.line('M22 -18 C22 -32 28 -38 36 -38 M34 -16 C38 -28 44 -32 50 -30', DARK, 4);
  pen.ellipse(37, -38, 4.5, 4.5, DARK);
  pen.ellipse(51, -30, 4.5, 4.5, DARK);
  pen.ellipse(28, 6, 24, 23, '#ffd24a');
  eye(pen, 34, 2, 6);
  pen.ellipse(24, 14, 5.5, 3.6, '#ee8f6a', 0.85);
  pen.line('M37 16 Q42 19 46 14', '#5b2f1c', 3);
}

/** 胴の長いイタチ。攻撃をかわすまでは、頭に緑の葉っぱをのせている。 */
function drawWeasel(pen: Pen, dropped: boolean): void {
  pen.path('M-24 24 C-48 30 -66 14 -62 -6 C-52 -4 -48 10 -28 8Z', '#6d3b25');
  pen.path('M-62 -6 C-64 4 -62 10 -58 14 C-52 8 -54 -2 -62 -6Z', '#33201a');
  pen.line('M-20 28 L-26 39 M14 28 L20 39', '#55301f', 9);
  pen.path('M-38 20 C-36 2 -12 6 4 0 C14 -6 14 -20 22 -26 L42 -12 C40 8 36 30 16 33 C-8 37 -38 38 -38 20Z', '#8a4f33');
  pen.path('M30 -6 C34 10 26 28 10 30 C20 20 18 6 20 -4Z', '#fff0d6');
  pen.line('M-12 30 L-14 40 M24 28 L28 39', '#6d3b25', 9);
  pen.ellipse(15, -34, 7.5, 7.5, '#6d3b25');
  pen.ellipse(36, -37, 7.5, 7.5, '#8a4f33');
  pen.path('M8 -20 C8 -38 38 -42 48 -24 C56 -20 62 -14 60 -10 C50 -2 26 0 14 -6 C10 -10 8 -14 8 -20Z', '#8a4f33');
  pen.path('M30 -10 C38 -18 52 -18 60 -11 C50 -2 34 -2 30 -10Z', '#fff0d6');
  pen.ellipse(60, -12, 4.4, 3.8, DARK);
  eye(pen, 37, -22, 4.8);
  brow(pen, 36, -31);
  if (dropped) return;
  pen.path('M24 -38 C0 -46 2 -66 -4 -72 C22 -76 42 -62 24 -38Z', '#3f9a3c');
  pen.line('M24 -38 C18 -52 10 -62 2 -68', '#d8f0a8', 3);
}

/** 鍋をかぶり、赤いマントを着けたイノシシ。突進中は鍋が脱げ、赤くなって鼻息を出す。 */
function drawBoar(pen: Pen, charging: boolean): void {
  const [dark, back, body, belly, face] = charging
    ? ['#5e1f18', '#7a271d', '#b8402c', '#dd7a55', '#cc5238']
    : ['#54362a', '#5f3d2c', '#93613f', '#b98359', '#a56f4a'];
  pen.path('M-26 -12 C-48 -20 -58 -4 -62 12 C-48 8 -36 12 -22 14Z', '#d8483c');
  pen.line('M-30 -9 L-38 10 M-44 -10 L-52 9', '#fff3df', 4);
  pen.rect(-26, 24, 11, 16, 3, dark);
  pen.rect(16, 24, 11, 16, 3, dark);
  pen.path('M-38 6 C-38 -24 -10 -32 16 -28 C38 -26 44 -8 40 12 C36 32 -30 36 -38 6Z', body);
  pen.path('M-28 -14 L-24 -28 L-14 -21 L-8 -34 L2 -25 L10 -36 L16 -24Z', back);
  pen.ellipse(-6, 18, 26, 9, belly);
  pen.rect(-36, 24, 12, 17, 3, back);
  pen.rect(4, 25, 12, 17, 3, back);
  pen.ellipse(32, 2, 24, 21, face);
  pen.path('M14 -4 L10 -16 L24 -12Z', back);
  pen.ellipse(54, 9, 12, 11, '#e6a48c');
  pen.ellipse(52, 7, 2.6, 4, '#7a3f34');
  pen.ellipse(59, 7, 2.6, 4, '#7a3f34');
  pen.path('M38 18 C40 6 48 4 50 -2 C54 10 50 20 42 22Z', '#fffaf0');
  if (charging) {
    pen.path('M20 -14 L16 -36 L34 -20Z', back);
    pen.ellipse(36, -4, 7, 6.5, '#fff2a0');
    pen.ellipse(38, -3, 3.2, 4, '#d01818');
    pen.line('M26 -17 L44 -9', '#3a120c', 5);
    pen.path('M58 22 C64 16 70 20 68 26 C74 28 70 36 64 33 C58 36 54 28 58 22Z', '#fff');
    return;
  }
  eye(pen, 36, -2);
  brow(pen, 35, -10);
  pen.path('M10 -14 C12 -44 54 -44 56 -14Z', '#8d97a3');
  pen.path('M18 -20 C22 -36 32 -38 38 -38 C30 -32 26 -26 25 -19Z', '#d3dbe2');
  pen.rect(6, -17, 54, 8, 4, '#6f7985');
  pen.rect(56, -17, 20, 7, 3, '#3f4650');
}

/** 黄色いヘルメットのモグラ。潜っている間は、土の山からヘルメットの先だけを出す。 */
function drawMole(pen: Pen, burrowed: boolean): void {
  if (burrowed) {
    helmet(pen, 2, 14);
    pen.path('M-54 42 C-50 24 -36 22 -28 12 C-18 2 -8 12 2 8 C14 2 24 8 32 16 C42 20 52 28 56 42Z', '#8a5a3c');
    pen.path('M-40 34 C-32 24 -24 24 -18 18 C-10 22 0 16 10 20 C2 30 -20 36 -40 34Z', '#ab7850');
    pen.ellipse(-46, 40, 9, 6, '#6e452d');
    pen.ellipse(30, 32, 7, 5, '#6e452d');
    pen.ellipse(50, 41, 9, 6, '#ab7850');
    pen.ellipse(8, 36, 6, 4, '#6e452d');
    return;
  }
  pen.ellipse(-14, 39, 14, 6.5, '#e79a94');
  pen.ellipse(20, 39, 14, 6.5, '#e79a94');
  pen.path('M-38 36 C-46 -2 -28 -36 6 -36 C38 -36 48 -4 42 36 C22 44 -20 44 -38 36Z', '#6b5668');
  pen.path('M-18 36 C-20 14 -6 6 8 6 C24 6 32 18 30 36 C14 42 -4 42 -18 36Z', '#a48ea0');
  // 掘るための大きな手。
  for (const [x, side] of [[-37, -1], [44, 1]] as const) {
    pen.path(`M${x + side * 2} 8 l${side * 12} 6 l${side * -3} 5 l${side * 5} 5 l${side * -6} 3 l${side * 1} 7 l${side * -10} -4Z`, '#fff3df');
    pen.ellipse(x, 17, 11, 13, '#ee9f98');
  }
  pen.ellipse(28, -6, 17, 11, '#8a7285');
  pen.ellipse(43, -8, 7, 6.5, '#f0788a');
  pen.ellipse(41, -10, 2, 2, '#fff', 0.8);
  pen.line('M24 1 Q30 5 36 1', '#3a261c', 2.6);
  eye(pen, 19, -14, 3.8);
  brow(pen, 18, -21);
  helmet(pen, 2, -26);
}

/** 王冠をかぶった、首の長いハクチョウ。子を呼ぶときは、両方の翼を高く広げる。 */
function drawSwan(pen: Pen, calling: boolean): void {
  pen.ellipse(-10, 40, 14, 5.5, '#4a4650');
  pen.ellipse(14, 40, 14, 5.5, '#5d5864');
  if (calling) pen.path('M-4 6 C-10 -24 -4 -50 10 -66 C12 -54 20 -50 18 -38 C26 -32 22 -12 14 4Z', '#c5d6e8');
  pen.path('M-58 -4 C-44 2 -30 -8 -8 -8 C14 -8 36 2 34 20 C32 38 -4 42 -24 38 C-46 34 -58 14 -58 -4Z', '#f7f9fc');
  pen.path('M-50 16 C-34 34 4 38 32 26 C26 40 -6 42 -24 38 C-38 35 -46 26 -50 16Z', '#cbd9e8');
  // 首は、頭から胸まで1本の太い曲線にする。
  pen.line('M20 16 C40 2 10 -14 18 -34 C22 -46 34 -48 40 -42', '#f7f9fc', 15);
  pen.line('M27 14 C42 2 18 -12 24 -28', '#cbd9e8', 3.5);
  pen.ellipse(38, -41, 14, 12, '#f7f9fc');
  pen.path('M48 -46 C60 -44 70 -38 72 -32 C62 -28 52 -30 46 -34Z', '#f08a2c');
  pen.path('M44 -47 C52 -47 54 -42 50 -35 C45 -35 42 -41 44 -47Z', DARK);
  eye(pen, 38, -43, 4.6);
  brow(pen, 36, -51);
  pen.path('M24 -52 L20 -70 L30 -62 L36 -74 L42 -62 L52 -68 L48 -51Z', '#f6c243');
  pen.ellipse(36, -56, 3.6, 3.6, '#d8483c');
  if (calling) {
    pen.path('M6 12 C-20 10 -40 -8 -50 -34 C-54 -48 -52 -62 -46 -70 C-42 -58 -34 -56 -32 -46 C-26 -56 -20 -52 -18 -40 C-10 -42 -4 -28 0 -14Z', '#ffffff');
    pen.line('M-42 -50 C-36 -26 -22 -8 -4 2 M-26 -40 C-22 -24 -14 -12 -4 -6', '#b9cbe0', 3.5);
    return;
  }
  pen.path('M-52 -10 C-40 -24 -10 -18 10 2 C4 22 -22 26 -36 14 C-46 6 -52 -2 -52 -10Z', '#ffffff');
  pen.path('M-44 -4 C-28 6 -10 10 8 4 C2 20 -22 24 -34 14 C-40 8 -44 2 -44 -4Z', '#dfe8f2');
  pen.line('M-36 2 C-26 10 -12 13 2 10', '#b9cbe0', 3);
}

/** 灰色の子ハクチョウ。黄色い子ガモと、色と細い首で見分ける。 */
function drawCygnet(pen: Pen): void {
  pen.ellipse(-8, 39, 11, 5.5, '#4a4650');
  pen.ellipse(14, 39, 11, 5.5, '#5d5864');
  pen.path('M-46 6 C-36 10 -28 4 -14 4 C8 2 30 8 28 23 C24 39 -24 41 -36 25 C-42 18 -46 13 -46 6Z', '#97a1b5');
  pen.path('M-26 17 C-12 7 4 12 8 21 C-2 32 -20 30 -26 17Z', '#c6cedd');
  pen.line('M16 14 C26 4 12 -6 16 -20', '#aab4c8', 15);
  pen.ellipse(21, -24, 20, 18, '#aab4c8');
  pen.path('M8 -38 L6 -50 L15 -43 L21 -50 L23 -38Z', '#97a1b5');
  pen.ellipse(28, -18, 12, 9, '#eef2f8');
  pen.path('M36 -26 C46 -26 54 -21 56 -16 C50 -11 42 -11 36 -14Z', DARK);
  eye(pen, 26, -28, 5.6);
}

/** 前にライトの付いたヘルメット。x と y は、つばの中央。 */
function helmet(pen: Pen, x: number, y: number): void {
  pen.path(`M${x - 34} ${y} C${x - 34} ${y - 38} ${x + 32} ${y - 38} ${x + 32} ${y}Z`, '#f6c243');
  pen.path(`M${x - 24} ${y - 8} C${x - 20} ${y - 24} ${x - 8} ${y - 28} ${x} ${y - 28} C${x - 10} ${y - 20} ${x - 14} ${y - 14} ${x - 14} ${y - 8}Z`, '#ffe49a');
  pen.rect(x - 38, y - 4, 78, 8, 4, '#d99a22');
  pen.ellipse(x + 26, y - 13, 9, 9, '#6f7985');
  pen.ellipse(x + 28, y - 13, 6, 6, '#fffbe0');
}
