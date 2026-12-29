export type Stars = 1 | 2 | 3;

/**
 * 星2と星3になる、クリアしたときの温室の残りHP。仮の値。
 * 星3はウサギ1体（2ダメージ）、星2はボス1体（10ダメージ）が温室に着いても届く。
 */
export const STAR_HP = { 2: 10, 3: 18 } as const;

/** クリアしたときの温室の残りHPから決まる星。記録には残りHPだけを残し、星は出すたびに決める。 */
export function starsOf(hp: number): Stars {
  if (hp >= STAR_HP[3]) return 3;
  return hp >= STAR_HP[2] ? 2 : 1;
}
