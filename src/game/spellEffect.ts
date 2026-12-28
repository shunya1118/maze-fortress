import { SPELLS, TORNADO, UNITS_PER_CELL, positionOnPath, type SpellKind } from '../core/battle';
import type { Cell } from '../core/grid';
import { PUSH_BACK_MS } from './enemyView';
import type { SpellPiece } from './spellArt';

/** スイカが落ちてくる時間。効果は落ち始めるときに出ているので、遅れて見えないように短くする。 */
export const FALL_MS = 130;
/** 落ち始める高さ。単位はマス。 */
const FALL_FROM = 4.5;
/** 画面の上端より下に、落ち始めのスイカの中心を置く余裕。 */
const FALL_INSIDE = 0.35;
const RING_MS = 420;
const SCATTER_MS = 520;
const SHAKE_MS = 180;
/** 演出が終わるまでの時間。 */
export const SPELL_MS: Readonly<Record<SpellKind, number>> = { meteor: 2400, blizzard: 900, tornado: 650 };

/** スイカが着くまでの時間。動きを減らす設定では、落とさずにすぐ割る。 */
export const fallMs = (moving: boolean): number => (moving ? FALL_MS : 0);

/** 紙の部品1枚の置き方。位置と大きさは、狙ったマスの中心から測ったマス数。 */
export interface Stamp {
  readonly piece: SpellPiece;
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  readonly turn: number;
  readonly alpha: number;
  /** 敵の下に敷くか。 */
  readonly under?: boolean;
}

export interface SpellFrame {
  readonly stamps: readonly Stamp[];
  /** 効果の範囲を示す円。 */
  readonly ring: { readonly radius: number; readonly alpha: number } | null;
  /** 落ちてくるスイカの影。 */
  readonly shade: number;
  /** 盤面の揺れ。単位はマス。 */
  readonly shake: { readonly x: number; readonly y: number };
}

const STILL = { x: 0, y: 0 };
const around = (n: number, count: number, offset = 0) => (n / count) * Math.PI * 2 + offset;
/** 終わりの、fade の割合の間に薄くする。 */
const fadeOut = (t: number, fade: number) => Math.max(0, Math.min(1, (1 - t) / fade));

/**
 * 魔法が効いてから age ミリ秒後の見た目。経過時間だけで決まるので、停止すれば止まり、倍速なら速くなる。
 * moving が false（動きを減らす設定）なら、落下、揺れ、回転をなくし、その場で薄くなって消えるだけにする。
 * windAt は、つむじ風がいる場所。狙ったマスの中心から測る。
 * headroom は、狙ったマスの中心から画面の上端までのマス数。上端の近くでも、落ちてくるスイカが見えるようにする。
 */
export function spellFrame(
  kind: SpellKind, age: number, moving: boolean, windAt: (age: number) => Cell = () => STILL, headroom = Infinity,
): SpellFrame {
  const fall = kind === 'meteor' ? fallMs(moving) : 0;
  const since = age - fall;
  if (since < 0) {
    const t = (age / fall) ** 2;
    const from = Math.min(FALL_FROM, Math.max(0.5, headroom - FALL_INSIDE));
    return {
      stamps: [{ piece: 'melon', x: 0, y: -from * (1 - t), scale: 1.15, turn: t * 1.2 - 1.2, alpha: 1 }],
      ring: null, shade: 0.2 + 0.3 * t, shake: STILL,
    };
  }
  const spread = since / RING_MS;
  const ring = spread < 1
    ? { radius: SPELLS[kind].radius * (moving ? Math.min(1, 0.5 + spread * 1.5) : 1), alpha: 1 - spread } : null;
  const still = { ring, shade: 0, shake: STILL };
  if (kind === 'meteor') {
    const t = Math.min(1, since / SCATTER_MS);
    const out = moving ? 1 - (1 - t) ** 2 : 0.6;
    const slices = t < 1 ? Array.from({ length: 8 }, (_, n): Stamp => {
      const angle = around(n, 8, 0.3);
      const reach = (n % 2 ? 1.35 : 0.95) * out;
      return {
        piece: 'slice', x: Math.cos(angle) * reach, y: Math.sin(angle) * reach - (moving ? Math.sin(Math.PI * t) * 0.5 : 0),
        scale: n % 2 ? 0.8 : 1, turn: angle + (moving ? t * 5 * (n % 2 ? 1 : -1) : 0), alpha: fadeOut(t, 0.4),
      };
    }) : [];
    const power = moving ? Math.max(0, 1 - since / SHAKE_MS) : 0;
    const juice: Stamp = { piece: 'juice', x: 0, y: 0, scale: 1, turn: 0, alpha: 0.7 * fadeOut(since / (SPELL_MS.meteor - fall), 0.4), under: true };
    return {
      ...still, stamps: [juice, ...slices],
      shake: power > 0 ? { x: power * 0.05 * Math.sin(since / 11), y: power * 0.07 * Math.cos(since / 14) } : STILL,
    };
  }
  const t = Math.min(1, age / SPELL_MS[kind]);
  const alpha = fadeOut(t, 0.5);
  if (kind === 'blizzard') {
    const swirl = moving ? t : 0;
    const outer = Array.from({ length: 8 }, (_, n): Stamp => {
      const angle = around(n, 8, swirl * 2.4);
      const reach = 1.25 - swirl * 0.5;
      return { piece: 'flake', x: Math.cos(angle) * reach, y: Math.sin(angle) * reach, scale: n % 2 ? 0.45 : 0.65, turn: angle, alpha };
    });
    return { ...still, stamps: [{ piece: 'flake', x: 0, y: 0, scale: 1.3, turn: swirl * 1.2, alpha }, ...outer] };
  }
  const { x, y } = moving ? windAt(age) : STILL;
  const spin = moving ? (age / 1000) * Math.PI * 5 : 0;
  const leaves = Array.from({ length: 6 }, (_, n): Stamp => {
    const angle = around(n, 6, spin);
    return { piece: 'leaf', x: x + Math.cos(angle) * 0.85, y: y + 0.45 - n * 0.2 + Math.sin(angle) * 0.25, scale: 0.7, turn: angle * 2, alpha };
  });
  return { ...still, stamps: [{ piece: 'whirl', x, y: y - 0.2, scale: 1.1, turn: Math.sin(spin) * 0.12, alpha: alpha * 0.9 }, ...leaves] };
}

/**
 * つむじ風が通る道。狙ったマスにいちばん近い道から、敵が滑るのと同じ速さで入口側へ戻る。
 * 範囲に道がなければ、その場で回る。返す位置は、狙ったマスから測ったマス数。
 */
export function windTrail(path: readonly Cell[], cell: Cell): (age: number) => Cell {
  const distances = path.map(({ x, y }) => Math.hypot(x - cell.x, y - cell.y));
  const nearest = Math.min(...distances);
  if (nearest > TORNADO.radius) return () => STILL;
  const start = distances.indexOf(nearest);
  const steps = Math.min(start, TORNADO.steps[0]);
  return (age) => {
    const progress = (start - steps * Math.min(1, age / PUSH_BACK_MS)) * UNITS_PER_CELL;
    const { x, y } = positionOnPath(path, progress);
    return { x: x - cell.x, y: y - cell.y };
  };
}
