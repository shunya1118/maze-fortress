import type { StageId } from '../core/stages';

/** 庭に散らす、切り抜いた紙の形。 */
export type Scrap = 'petal' | 'leaf' | 'maple' | 'star' | 'drop' | 'heart' | 'snow' | 'sprout' | 'reed' | 'daisy';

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
  // 梅雨の、水色の庭に雨のしずく。
  uturn: {
    outside: '#5f93bd', sheets: ['#cfe3ee', '#bdd6e6', '#abc9dd'], scrap: { shape: 'drop', color: '#8fb9d6' },
    bushes: ['#4c7fa8', '#3c698f'], flowers: ['#b7a2e8', '#ffffff', '#8fc4f2'], grid: 'rgba(40, 80, 120, 0.3)',
  },
  // バラの咲く、桃色の庭。
  center: {
    outside: '#c9768a', sheets: ['#f3d5d8', '#eac3c9', '#e0b1ba'], scrap: { shape: 'heart', color: '#d995a4' },
    bushes: ['#a9546c', '#8c4159'], flowers: ['#fff0c2', '#ffffff', '#f7a3b2'], grid: 'rgba(130, 55, 75, 0.3)',
  },
  // 雪の積もった、灰色がかった白い庭。道の白い縁が見えるように、真っ白にはしない。
  lane: {
    outside: '#8b9aa3', sheets: ['#e3e7e6', '#d5dbdb', '#c6cecf'], scrap: { shape: 'snow', color: '#f8fbfb' },
    bushes: ['#5e7f78', '#486760'], flowers: ['#d9534f', '#ffffff', '#f2c4c4'], grid: 'rgba(60, 75, 85, 0.3)',
  },
  // 夜明け前の、青みがかった灰色の庭に星。30Waveの間見続けるので、色を抑える。
  long: {
    outside: '#3d5a78', sheets: ['#b7c8d6', '#a5b9ca', '#93aabd'], scrap: { shape: 'star', color: '#eef4c8' },
    bushes: ['#33506e', '#263e58'], flowers: ['#ffe58a', '#ffffff', '#b9d4f2'], grid: 'rgba(30, 55, 85, 0.3)',
  },
  // 芽の出始めた、黄緑がかった黄色の庭。
  sprout: {
    outside: '#b5aa45', sheets: ['#eeeaa0', '#e2dd84', '#d4ce69'], scrap: { shape: 'sprout', color: '#9db548' },
    bushes: ['#8a9a35', '#6d7d2a'], flowers: ['#ffffff', '#ff9f6b', '#fff3a8'], grid: 'rgba(100, 95, 25, 0.3)',
  },
  // 葦の茂る、こけ色の水辺。池の青が見分けられるように、青みを入れない。
  pond: {
    outside: '#7d8f5c', sheets: ['#d6dcb6', '#c6cea1', '#b5be8d'], scrap: { shape: 'reed', color: '#9fab74' },
    bushes: ['#5f7a48', '#4b6339'], flowers: ['#f7a8c4', '#ffffff', '#c98a4b'], grid: 'rgba(70, 85, 40, 0.3)',
  },
  // 夕日に染まる、あんず色の花畑。
  meadow: {
    outside: '#d9805f', sheets: ['#fadcc6', '#f4cab0', '#ecb799'], scrap: { shape: 'daisy', color: '#fdeee2' },
    bushes: ['#b85f48', '#984a38'], flowers: ['#ffd447', '#ffffff', '#e2466a'], grid: 'rgba(140, 70, 45, 0.3)',
  },
};
