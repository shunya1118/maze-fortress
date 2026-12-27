import { cellAt, type Cell } from './grid';
import { stepCount } from './path';
import type { Facilities } from './facility';

/**
 * 戦闘は1秒60回の固定刻みで進める。時間・距離・HPはすべて整数で持ち、
 * 描画の間隔や端末によって結果が変わらないようにする。
 */
export const TICKS_PER_SECOND = 60;
/** 経路上の位置の単位。1マスを1200に分ける。 */
export const UNITS_PER_CELL = 1200;

export const CASTLE_MAX_HP = 20;

export const GOBLIN = {
  maxHp: 50,
  /** 1刻みで進む距離。20なら毎秒1マス。 */
  speed: 20,
  /** 城に着いたときに与えるダメージ。 */
  damage: 2,
} as const;

export const ARCHER = {
  /** 塔の中心から敵の中心までの距離。単位はマス。 */
  range: 2.5,
  damage: 10,
  /** 次に撃てるまでの刻み数。48なら0.8秒。 */
  interval: 48,
} as const;

export const WAVE = {
  count: 12,
  /** 次の敵が出るまでの刻み数。24なら0.4秒。 */
  spawnInterval: 24,
} as const;

export interface Enemy {
  readonly id: number;
  readonly hp: number;
  /** 入口からの道のり。単位は UNITS_PER_CELL。 */
  readonly progress: number;
}

export interface Tower {
  readonly cell: Cell;
  readonly cooldown: number;
}

export interface Shot {
  readonly from: Cell;
  readonly to: Cell;
}

export type BattleOutcome = 'fighting' | 'victory' | 'defeat';

export interface BattleState {
  readonly path: readonly Cell[];
  readonly towers: readonly Tower[];
  readonly enemies: readonly Enemy[];
  readonly tick: number;
  readonly spawned: number;
  readonly kills: number;
  readonly leaks: number;
  readonly castleHp: number;
  readonly outcome: BattleOutcome;
  /** この刻みで放たれた矢。表示にだけ使う。 */
  readonly shots: readonly Shot[];
}

export function createBattle(
  facilities: Facilities,
  path: readonly Cell[],
  castleHp: number = CASTLE_MAX_HP,
): BattleState {
  const towers = [...facilities]
    .filter(([, kind]) => kind === 'archer')
    // 置いた順番で結果が変わらないように、マスの順に並べる。
    .sort(([a], [b]) => a - b)
    .map(([index]) => ({ cell: cellAt(index), cooldown: 0 }));
  return {
    path,
    towers,
    enemies: [],
    tick: 0,
    spawned: 0,
    kills: 0,
    leaks: 0,
    castleHp,
    outcome: 'fighting',
    shots: [],
  };
}

/**
 * 戦闘を1刻み進める純粋関数。順番は、出現 → 移動 → 城への到達 → 塔の攻撃 → 勝敗。
 * 到達した敵は攻撃の前に取り除くので、撃破と到達の両方に数えられることはない。
 */
export function stepBattle(state: BattleState): BattleState {
  if (state.outcome !== 'fighting') return state;

  const goal = stepCount(state.path) * UNITS_PER_CELL;
  const spawns = state.spawned < WAVE.count && state.tick === state.spawned * WAVE.spawnInterval;
  const present: readonly Enemy[] = spawns
    ? [...state.enemies, { id: state.spawned, hp: GOBLIN.maxHp, progress: 0 }]
    : state.enemies;
  const spawned = state.spawned + (spawns ? 1 : 0);
  // 出現した敵も、その刻みから進む。
  const moved = present.map((enemy) => ({ ...enemy, progress: enemy.progress + GOBLIN.speed }));

  const marching = moved.filter((enemy) => enemy.progress < goal);
  const arrived = moved.length - marching.length;
  const castleHp = Math.max(0, state.castleHp - arrived * GOBLIN.damage);

  const { towers, enemies, shots } = fire(state, marching);
  const kills = state.kills + marching.length - enemies.length;

  return {
    path: state.path,
    towers,
    enemies,
    tick: state.tick + 1,
    spawned,
    kills,
    leaks: state.leaks + arrived,
    castleHp,
    outcome: judge(castleHp, spawned, enemies.length),
    shots,
  };
}

/** 塔は1基ずつ順に撃ち、倒れた敵は次の塔の標的にならない。 */
function fire(state: BattleState, marching: readonly Enemy[]) {
  let enemies = marching;
  const shots: Shot[] = [];
  const towers = state.towers.map((tower) => {
    const cooldown = Math.max(0, tower.cooldown - 1);
    const target = cooldown === 0 ? findTarget(tower.cell, enemies, state.path) : null;
    if (!target) return { ...tower, cooldown };

    shots.push({ from: tower.cell, to: positionOnPath(state.path, target.progress) });
    enemies = enemies.flatMap((enemy) => {
      if (enemy.id !== target.id) return [enemy];
      const hp = enemy.hp - ARCHER.damage;
      return hp > 0 ? [{ ...enemy, hp }] : [];
    });
    return { ...tower, cooldown: ARCHER.interval };
  });
  return { towers, enemies, shots };
}

/** 射程内で最も城に近い敵を狙う。並んでいるときは先に出現した敵を選ぶ。 */
function findTarget(from: Cell, enemies: readonly Enemy[], path: readonly Cell[]): Enemy | null {
  let best: Enemy | null = null;
  for (const enemy of enemies) {
    const { x, y } = positionOnPath(path, enemy.progress);
    if ((x - from.x) ** 2 + (y - from.y) ** 2 > ARCHER.range ** 2) continue;
    if (!best || enemy.progress > best.progress) best = enemy;
  }
  return best;
}

function judge(castleHp: number, spawned: number, remaining: number): BattleOutcome {
  // 最後の敵の処理と同時にHPが0になった場合は、敗北を優先する。
  if (castleHp === 0) return 'defeat';
  return spawned === WAVE.count && remaining === 0 ? 'victory' : 'fighting';
}

/** 経路上の位置をマス座標（小数を含む）に直す。両端を超えた分は端に寄せる。 */
export function positionOnPath(path: readonly Cell[], progress: number): Cell {
  const last = path.length - 1;
  const distance = Math.min(Math.max(progress / UNITS_PER_CELL, 0), last);
  const index = Math.min(Math.floor(distance), last - 1);
  const from = path[index]!;
  const to = path[index + 1]!;
  const ratio = distance - index;
  return { x: from.x + (to.x - from.x) * ratio, y: from.y + (to.y - from.y) * ratio };
}
