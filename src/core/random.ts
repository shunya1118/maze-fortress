/** シードから0以上1未満の数列を作る（mulberry32）。同じシードなら必ず同じ列になる。 */
export function seededRandom(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const SEED_LIMIT = 1_000_000;

/** 次の挑戦のシード。前のシードだけから決まるので、続けて遊んでも再現できる。 */
export function nextSeed(seed: number): number {
  const next = Math.floor(seededRandom(seed)() * SEED_LIMIT);
  // まれに同じ値になり、何度やり直しても報酬の並びが変わらなくなるのを防ぐ。
  return next === seed ? (seed + 1) % SEED_LIMIT : next;
}
