import type { EnemyKind, Spawn, Wave } from './battle';

const group = (kind: EnemyKind, count: number, hp: number): readonly Spawn[] =>
  Array.from({ length: count }, () => ({ kind, hp }));

/** 短編で戦う3Wave。数値は仮の値。ウルフは後から出て、ゴブリンを追い抜く。 */
export const WAVES: readonly Wave[] = [
  { spawnInterval: 24, spawns: group('goblin', 12, 50) },
  { spawnInterval: 20, spawns: [...group('goblin', 12, 100), ...group('wolf', 6, 80)] },
  { spawnInterval: 18, spawns: [...group('goblin', 14, 180), ...group('wolf', 8, 140)] },
];

/** 敵を1体倒すと得られる資金。 */
export const KILL_GOLD = 5;
/** Waveをしのぐと得られる資金。 */
export const CLEAR_GOLD = 60;
