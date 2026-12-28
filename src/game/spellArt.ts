import type { SpellKind } from '../core/battle';
import { cutOut, type Art, type Box, type Context, type Pen } from './paper';

/** 魔法の演出に使う、紙の部品。 */
export type SpellPiece = 'melon' | 'slice' | 'juice' | 'flake' | 'whirl' | 'leaf';

function drawMelon(pen: Pen): void {
  pen.ellipse(0, 0, 44, 42, '#4f9f57');
  pen.path('M-6 -42 C-16 -20 4 0 -8 42 L8 42 C18 10 -2 -14 8 -42Z', '#24603f');
  pen.path('M-30 -31 C-40 -10 -24 6 -32 29 L-22 36 C-14 8 -30 -8 -20 -37Z', '#24603f');
  pen.path('M30 -31 C40 -10 24 6 32 29 L22 36 C14 8 30 -8 20 -37Z', '#24603f');
  pen.ellipse(-17, -20, 7, 10, '#a9dc9c', 0.8);
  pen.line('M0 -41 C0 -52 8 -54 14 -50', '#6b4329', 5);
}

function drawSlice(pen: Pen): void {
  pen.path('M-24 -10 L24 -10 C22 16 -22 16 -24 -10Z', '#3f8f4f');
  pen.path('M-20 -10 L20 -10 C18 11 -18 11 -20 -10Z', '#f7f3d4');
  pen.path('M-17 -10 L17 -10 C15 7 -15 7 -17 -10Z', '#ef4f61');
  for (const [x, y] of [[-8, -5], [0, -2], [8, -5]] as const) pen.ellipse(x, y, 1.8, 2.6, '#3a1d1a');
}

function drawJuice(pen: Pen): void {
  pen.path('M-78 8 C-92 -22 -62 -30 -52 -44 C-40 -76 -14 -54 4 -66 C34 -84 44 -52 62 -40 C96 -30 72 -4 82 14 '
    + 'C86 44 50 36 38 54 C20 82 -4 56 -22 62 C-54 74 -56 40 -78 8Z', '#f0808c');
  pen.path('M-46 4 C-52 -20 -22 -24 -8 -34 C16 -44 30 -24 44 -12 C58 10 32 20 18 30 C-8 42 -36 30 -46 4Z', '#e65b6d');
  for (const [x, y, r] of [[-86, -44, 7], [84, -50, 6], [72, 58, 8], [-70, 60, 6]] as const) pen.ellipse(x, y, r, r, '#f0808c');
  for (const [x, y] of [[-24, 2], [8, -14], [22, 10], [-4, 18]] as const) pen.ellipse(x, y, 3, 4.4, '#3a1d1a');
}

function drawFlake(pen: Pen): void {
  for (let n = 0; n < 6; n++) {
    pen.at(0, 0, () => {
      pen.line('M0 0 V-34 M0 -17 L-10 -27 M0 -17 L10 -27', '#5fb4e6', 6);
      pen.line('M0 0 V-34 M0 -17 L-10 -27 M0 -17 L10 -27', '#d9f2ff', 2.4);
    }, { turn: (n * Math.PI) / 3 });
  }
}

/** 下がすぼまった、帯を重ねた風の柱。 */
function drawWhirl(pen: Pen): void {
  const bands = [[-62, 60, 17, '#8fd3b2'], [-34, 46, 14, '#b8e8cf'], [-9, 34, 11, '#7cc7a5'], [13, 23, 9, '#b8e8cf'], [31, 14, 7, '#7cc7a5'], [46, 7, 5, '#5fae8c']] as const;
  for (const [y, rx, ry, color] of [...bands].reverse()) {
    pen.ellipse((y % 3) * 3, y, rx, ry, color);
    pen.ellipse((y % 3) * 3, y - ry * 0.25, rx * 0.72, ry * 0.5, '#eafaf0');
  }
}

function drawLeaf(pen: Pen): void {
  pen.path('M-20 0 C-10 -14 10 -14 20 0 C10 14 -10 14 -20 0Z', '#5f9f66');
  pen.line('M-17 0 H15', '#3f7a4a', 2.5);
}

/** 部品の絵と、絵を置く範囲。size が100なら1マス分。 */
export const SPELL_PIECES: Readonly<Record<SpellPiece, { readonly art: Art; readonly box: Box }>> = {
  melon: { art: drawMelon, box: { x: 0, y: -3, size: 124 } },
  slice: { art: drawSlice, box: { x: 0, y: 0, size: 72 } },
  juice: { art: drawJuice, box: { x: 0, y: 0, size: 220 } },
  flake: { art: drawFlake, box: { x: 0, y: 0, size: 92 } },
  whirl: { art: drawWhirl, box: { x: 0, y: -10, size: 160 } },
  leaf: { art: drawLeaf, box: { x: 0, y: 0, size: 60 } },
};

export function drawSpellPiece(ctx: Context, pixels: number, piece: SpellPiece): void {
  const { art, box } = SPELL_PIECES[piece];
  // 果汁は地面に染みた跡なので、紙の縁と影を付けない。
  ctx.drawImage(cutOut(pixels, box, art, piece === 'juice' ? { edge: 0, shadow: false } : {}), 0, 0);
}

const ICON: Readonly<Record<SpellKind, SpellPiece>> = { meteor: 'melon', blizzard: 'flake', tornado: 'whirl' };

/** ボタンの絵。 */
export function drawSpellIcon(ctx: Context, pixels: number, kind: SpellKind): void {
  const { art, box } = SPELL_PIECES[ICON[kind]];
  ctx.drawImage(cutOut(pixels, box, art, { edge: 4, shadow: false }), 0, 0);
}
