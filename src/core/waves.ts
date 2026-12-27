import type { Wave } from './battle';

/** 短編で戦う3Wave。数値は仮の値。 */
export const WAVES: readonly Wave[] = [
  { count: 12, spawnInterval: 24, hp: 50 },
  { count: 16, spawnInterval: 20, hp: 100 },
  { count: 20, spawnInterval: 18, hp: 180 },
];

/** 敵を1体倒すと得られる資金。 */
export const KILL_GOLD = 5;
/** Waveをしのぐと得られる資金。 */
export const CLEAR_GOLD = 60;
