import type { StageId } from '../core/stages';

/** 庭に散らす、切り抜いた紙の形。 */
export type Scrap = 'petal' | 'leaf' | 'maple' | 'star';

/** 背景の色と飾り。道、壁、敵の見分けやすさを保つため、変えるのは地面と飾りだけにする。 */
export interface StageTheme {
  /** 庭の外の紙。 */
  readonly outside: string;
  /** 庭の紙。上から順に重ねる3枚。 */
  readonly sheets: readonly [string, string, string];
  /** 庭の中に散らす、地面に近い色の飾り。花壇と間違えないように目立たせない。 */
  readonly scrap: { readonly shape: Scrap; readonly color: string };
  /** 庭の外の茂み。 */
  readonly bushes: readonly [string, string];
  /** 庭の外の花。 */
  readonly flowers: readonly [string, string, string];
  /** マス目の線。 */
  readonly grid: string;
}

export const STAGE_THEME: Readonly<Record<StageId, StageTheme>> = {
  // 春の草地に、桜の花びら。
  small: {
    outside: '#a5cd8a', sheets: ['#dcedc4', '#cde4b1', '#bddaa0'], scrap: { shape: 'petal', color: '#f3cdd0' },
    bushes: ['#7db872', '#5f9f66'], flowers: ['#f7a8b4', '#ffffff', '#f6cf6a'], grid: 'rgba(74, 110, 60, 0.3)',
  },
  // 夏の、青みのある深い緑。
  open: {
    outside: '#5fae95', sheets: ['#b9e2cd', '#a5d6c0', '#91c9b2'], scrap: { shape: 'leaf', color: '#83bfa6' },
    bushes: ['#3f8f7b', '#2f7767'], flowers: ['#ffd447', '#ffffff', '#ff9f6b'], grid: 'rgba(30, 95, 85, 0.3)',
  },
  // 秋の枯れ草と紅葉。
  rocks: {
    outside: '#d18f4f', sheets: ['#e8c680', '#dcb369', '#cea056'], scrap: { shape: 'maple', color: '#c97a3e' },
    bushes: ['#c9562f', '#a63f2c'], flowers: ['#f2b63a', '#e8703a', '#fff3da'], grid: 'rgba(130, 80, 30, 0.3)',
  },
  // 夕暮れの、うす紫の庭に星。
  beds: {
    outside: '#7d74ae', sheets: ['#d2caea', '#c1b7e0', '#afa4d4'], scrap: { shape: 'star', color: '#e9e0f8' },
    bushes: ['#625a98', '#4d4682'], flowers: ['#ffe58a', '#ffffff', '#f4a9cf'], grid: 'rgba(70, 55, 125, 0.3)',
  },
};
