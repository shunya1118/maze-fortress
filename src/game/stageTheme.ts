import type { StageId } from '../core/stages';

/** 背景の色。道、壁、敵の見分けやすさを保つため、変えるのは地面と盤外の飾りだけにする。 */
export interface StageTheme {
  readonly ground: string;
  /** 地面に重ねる色むら。r, g, b の形。 */
  readonly washes: readonly [string, string];
  /** 建設できる範囲に重ねる色。 */
  readonly field: string;
  readonly bushes: readonly [string, string, string];
  readonly flowers: readonly [string, string];
}

export const STAGE_THEME: Readonly<Record<StageId, StageTheme>> = {
  // 春の草地。
  small: {
    ground: '#9cbd62', washes: ['232, 230, 140', '110, 160, 78'], field: 'rgba(250, 247, 196, 0.3)',
    bushes: ['#5f9147', '#74a552', '#4f7f41'], flowers: ['#fffbea', '#f3b3bb'],
  },
  // 夏の、青みのある深い緑。
  open: {
    ground: '#5fa383', washes: ['140, 205, 160', '50, 125, 115'], field: 'rgba(205, 240, 205, 0.26)',
    bushes: ['#2f7563', '#3f8a6d', '#275f55'], flowers: ['#ffd84d', '#fff6d0'],
  },
  // 秋の枯れ草と紅葉。
  rocks: {
    ground: '#b98a4a', washes: ['214, 150, 70', '140, 105, 60'], field: 'rgba(235, 200, 130, 0.2)',
    bushes: ['#b5482c', '#cf7430', '#8f3b2b'], flowers: ['#f2c14a', '#e8894a'],
  },
  // 夕暮れの、うす紫の庭。
  beds: {
    ground: '#8f86b8', washes: ['214, 160, 190', '100, 100, 165'], field: 'rgba(235, 220, 245, 0.24)',
    bushes: ['#57508a', '#6d649f', '#474377'], flowers: ['#fff0f6', '#f4b6d2'],
  },
};
