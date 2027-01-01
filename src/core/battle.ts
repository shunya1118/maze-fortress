import { cellAt, cellIndex, isInside, type Cell, type Field } from './grid';
import { stepCount } from './path';
import { NO_LEVELS, isTower, type Facilities, type FacilityKind, type Levels, type TowerKind, type TowerLevel } from './facility';

/**
 * 戦闘は1秒60回の固定刻みで進める。時間・距離・HPはすべて整数で持ち、
 * 描画の間隔や端末によって結果が変わらないようにする。
 */
export const TICKS_PER_SECOND = 60;
/** 経路上の位置の単位。1マスを1200に分ける。 */
export const UNITS_PER_CELL = 1200;

export const CASTLE_MAX_HP = 20;

export type EnemyKind = 'goblin' | 'wolf' | 'slime' | 'orc' | 'shaman' | 'duck' | 'duckling' | 'snail' | 'penguin' | 'bee' | 'weasel' | 'cygnet' | 'boar' | 'mole' | 'swan';

/** 敵を1体倒すと得られる資金。 */
export const KILL_GOLD = 5;
export const BOSS_GOLD = 50;

/** 敵から出てくる子。 */
export interface Brood {
  readonly kind: EnemyKind;
  /** 1回に出る数。1体の親から出る合計は BROOD_LIMIT まで。 */
  readonly count: number;
  /** 親の最初のHPに対する、子1体のHPの割合（%）。 */
  readonly hpPercent: number;
  /** 縦に並んで出る、子と子の間隔。単位は UNITS_PER_CELL と同じ。 */
  readonly gap: number;
}

export interface EnemyTraits {
  /** 1刻みで進む距離。20なら毎秒1マス。氷で半分にしても整数になる値にする。 */
  readonly speed: number;
  /** 城に着いたときに与えるダメージ。 */
  readonly damage: number;
  /** 倒すと得られる資金。 */
  readonly gold: number;
  /** 決まった刻みごとに、周りの敵のHPを回復する。同じ種類の敵とボスは回復しない。 */
  readonly heal?: {
    /** 自分の中心から、回復する敵の中心までの距離。単位はマス。 */
    readonly radius: number;
    readonly amount: number;
    /** 出てきてから、この刻みごとに回復する。 */
    readonly interval: number;
  };
  /** 倒されると、その場で子に分かれる。城に着いたときは分かれない。 */
  readonly brood?: Brood;
  /** 受けるダメージを、1発ごとにこの値だけ減らす。どんな攻撃でも1は受ける。 */
  readonly armor?: number;
  /** 曲がらずに steps マス歩くと滑り始め、次に曲がるまで speed で進む。 */
  readonly slide?: { readonly steps: number; readonly speed: number };
  /** 花壇の上だけ、この速さで進む。 */
  readonly bedSpeed?: number;
  /** ダメージのある攻撃を、最初の1回だけかわす。 */
  readonly dodges?: true;
  /** ボスだけが持つ。魔法の足止めは効きにくい。 */
  readonly boss?: {
    /** HPが半分以下になると、この速さで突進する。 */
    readonly chargeSpeed?: number;
    /** 出てきてから、歩く刻みと潜る刻みを順に繰り返す。潜っている間は、何も当たらない。 */
    readonly burrow?: { readonly walk: number; readonly dig: number };
    /** HPの割合（%）が at の値以下になるたびに、後ろに子を呼ぶ。 */
    readonly call?: Brood & { readonly at: readonly number[] };
  };
}

export const ENEMIES: Readonly<Record<EnemyKind, EnemyTraits>> = {
  goblin: { speed: 20, damage: 2, gold: KILL_GOLD },
  wolf: { speed: 32, damage: 2, gold: KILL_GOLD },
  slime: { speed: 16, damage: 1, gold: KILL_GOLD },
  orc: { speed: 14, damage: 4, gold: KILL_GOLD },
  // 3秒ごと。
  shaman: { speed: 20, damage: 2, gold: KILL_GOLD, heal: { radius: 1.5, amount: 10, interval: 180 } },
  // 子の分と合わせて、ほかの敵1体と同じ5Gになる。
  duck: { speed: 16, damage: 3, gold: 2, brood: { kind: 'duckling', count: 3, hpPercent: 25, gap: 360 } },
  duckling: { speed: 28, damage: 1, gold: 1 },
  snail: { speed: 12, damage: 3, gold: KILL_GOLD, armor: 6 },
  penguin: { speed: 18, damage: 2, gold: KILL_GOLD, slide: { steps: 3, speed: 44 } },
  bee: { speed: 24, damage: 2, gold: KILL_GOLD, bedSpeed: 48 },
  weasel: { speed: 28, damage: 2, gold: KILL_GOLD, dodges: true },
  // ボスのWaveでしか出ないので、資金にはならない。
  cygnet: { speed: 24, damage: 1, gold: 0 },
  boar: { speed: 10, damage: 10, gold: BOSS_GOLD, boss: { chargeSpeed: 20 } },
  // 3秒歩き、2秒潜る。
  mole: { speed: 12, damage: 10, gold: BOSS_GOLD, boss: { burrow: { walk: 180, dig: 120 } } },
  swan: { speed: 10, damage: 10, gold: BOSS_GOLD, boss: { call: { kind: 'cygnet', count: 3, hpPercent: 3, gap: 480, at: [75, 50, 25] } } },
};

/** 豆の垣。安く、垣の代わりに道へ沿わせて置く。射程が短く、一発が軽い。 */
export const PEA = {
  range: 1.5,
  damage: 3,
  /** 48なら0.8秒。 */
  interval: 48,
} as const;

export const ARCHER = {
  /** 塔の中心から敵の中心までの距離。単位はマス。 */
  range: 2.5,
  damage: 10,
  /** 次に撃てるまでの刻み数。48なら0.8秒。 */
  interval: 48,
} as const;

/** 砲塔。遅いが重い一発で、狙った敵の周りもまとめて傷つける。1体だけなら弓塔のほうが効率がよい。 */
export const CANNON = {
  range: 2.5,
  /** 狙った敵の中心から、巻き込む敵の中心までの距離。単位はマス。 */
  radius: 1,
  damage: 18,
  /** 96なら1.6秒。 */
  interval: 96,
} as const;

/** 氷結塔。ダメージは小さいが、狙った敵の周りをまとめて遅くする。 */
export const FROST = {
  range: 2.5,
  /** 狙った敵の中心から、巻き込む敵の中心までの距離。単位はマス。 */
  radius: 1,
  damage: 3,
  /** 96なら1.6秒。 */
  interval: 96,
  /** 遅くなっている刻み数。120なら2秒。速さは氷の壁と同じで、重ねても半分まで。 */
  duration: 120,
} as const;

/** 1発の強さ。duration は氷結塔が遅くする刻み数で、ほかの塔では0。 */
export interface TowerPower {
  readonly damage: number;
  readonly duration: number;
}

/** 段階1から順に、段階1より増える分。報酬の強化に足す。射程と間隔は変わらない。数値は仮の値。 */
const LEVEL_BONUS: Readonly<Record<TowerKind, readonly [TowerPower, TowerPower, TowerPower]>> = {
  pea: [{ damage: 0, duration: 0 }, { damage: 7, duration: 0 }, { damage: 21, duration: 0 }],
  archer: [{ damage: 0, duration: 0 }, { damage: 8, duration: 0 }, { damage: 22, duration: 0 }],
  cannon: [{ damage: 0, duration: 0 }, { damage: 14, duration: 0 }, { damage: 40, duration: 0 }],
  // 30刻みで0.5秒。
  frost: [{ damage: 0, duration: 0 }, { damage: 3, duration: 30 }, { damage: 8, duration: 60 }],
};

/** 報酬の強化と段階を合わせた、1発の強さ。 */
export function towerPower(kind: TowerKind, level: TowerLevel, stats: BattleStats): TowerPower {
  const bonus = LEVEL_BONUS[kind][level - 1]!;
  const damage = { pea: PEA.damage, archer: stats.archerDamage, cannon: stats.cannonDamage, frost: FROST.damage }[kind];
  return { damage: damage + bonus.damage, duration: kind === 'frost' ? stats.frostDuration + bonus.duration : 0 };
}

export interface Spawn {
  readonly kind: EnemyKind;
  readonly hp: number;
  /** 出てくる刻み。並びの中で必ず増えていく値にする。 */
  readonly tick: number;
}

export interface Wave {
  /** 出てくる順に並べた敵。 */
  readonly spawns: readonly Spawn[];
}

/** 倒れると分かれる子か、生きている間に呼ぶ子。両方を持つ敵はいない。 */
export const broodOf = (kind: EnemyKind): Brood | undefined => ENEMIES[kind].brood ?? ENEMIES[kind].boss?.call;

/** 1体から出る子の数の上限。子の番号を、親の番号から決めるのに使う。 */
const BROOD_LIMIT = 10;

/** 敵の番号から、種類と最初のHPを求める。列で出る敵は spawns の順、分かれた子はその後ろの番号を、親ごとに決まった場所で使う。 */
export function spawnOf({ spawns }: Wave, id: number): Pick<Spawn, 'kind' | 'hp'> {
  if (id < spawns.length) return spawns[id]!;
  const parent = spawns[Math.floor((id - spawns.length) / BROOD_LIMIT)]!;
  return { kind: broodOf(parent.kind)!.kind, hp: broodHp(parent) };
}

/** 子1体のHP。画面に出す数字なので、5の倍数にそろえる。 */
export function broodHp({ kind, hp }: Pick<Spawn, 'kind' | 'hp'>): number {
  return Math.max(5, Math.round((hp * broodOf(kind)!.hpPercent) / 500) * 5);
}

/** 1MPを60単位に分ける。1刻みに1単位の回復で、毎秒1MPになる。 */
export const MANA_UNITS = 60;
/** 1刻みに回復する単位。毎秒2MP。 */
export const MANA_REGEN = 2;
export const MAX_MANA = 100 * MANA_UNITS;
export const INITIAL_MANA = 50 * MANA_UNITS;

export const METEOR = {
  cost: 50 * MANA_UNITS,
  /** 狙ったマスの中心から敵の中心までの距離。単位はマス。 */
  radius: 1.5,
  damage: 30,
  /** 報酬の強化1回で増えるダメージ。 */
  upgrade: 30,
  /** 最大HPに対する追加のダメージ（%）。強化していないときと、2回まで強化したとき。硬い敵にも、終わりのWaveでも効くようにする。 */
  percents: [15, 20, 25],
  bossPercents: [3, 4, 5],
} as const;

/** メテオが最大HPから加えるダメージの割合（%）。上限がなかった版の記録で、強化が多すぎるときも、2回分までにする。 */
export function meteorPercent(power: number, boss = false): number {
  const upgrades = Math.floor((power - METEOR.damage) / METEOR.upgrade);
  return (boss ? METEOR.bossPercents : METEOR.percents)[Math.min(Math.max(upgrades, 0), 2)]!;
}

/** ブリザード。傷つけずに、範囲内の敵をその場で止める。 */
export const BLIZZARD = {
  cost: 30 * MANA_UNITS,
  radius: 1.5,
  /** 止まっている刻み数。180なら3秒。 */
  duration: 180,
  bossDuration: 90,
} as const;

/** トルネード。傷つけずに、範囲内の敵を道に沿って押し戻す。 */
export const TORNADO = {
  cost: 40 * MANA_UNITS,
  radius: 1.5,
  /** 押し戻す歩数。同じ敵に使うたびに次の値になり、使い切ると効かない。入口より手前へは戻らない。 */
  steps: [5, 3, 1],
  bossSteps: [2, 1],
} as const;

export const SPELLS = { meteor: METEOR, blizzard: BLIZZARD, tornado: TORNADO } as const;
export type SpellKind = keyof typeof SPELLS;

/** その庭で、魔法に使うMPの単位。 */
export function spellManaOf(kind: SpellKind, { perk }: Field): number {
  const mana = perk?.spellMana?.[kind];
  return mana === undefined ? SPELLS[kind].cost : mana * MANA_UNITS;
}

/** 唱えた魔法と、狙ったマス。 */
export interface Cast {
  readonly kind: SpellKind;
  readonly cell: Cell;
}

export interface Enemy {
  /** 出てきた順番。種類と最大HPは wave.spawns の同じ番号にある。 */
  readonly id: number;
  readonly hp: number;
  /** 入口からの道のり。単位は UNITS_PER_CELL。 */
  readonly progress: number;
  /** 氷結塔に撃たれた敵だけが持つ。戦闘の刻みがこの値になるまで遅い。 */
  readonly chilledUntil?: number;
  /** ブリザードを受けた敵だけが持つ。戦闘の刻みがこの値になるまで動かない。 */
  readonly frozenUntil?: number;
  /** トルネードで押し戻された回数。押し戻された敵だけが持つ。 */
  readonly pushes?: number;
  /** 攻撃を1回かわした後か。かわす敵だけが持つ。 */
  readonly dodged?: true;
  /** 子を呼んだ回数と、最後に呼んだ刻み。呼んだボスだけが持つ。 */
  readonly calls?: number;
  readonly calledAt?: number;
}

export interface Tower {
  readonly kind: TowerKind;
  readonly level: TowerLevel;
  readonly cell: Cell;
  readonly cooldown: number;
}

export interface Shot {
  readonly kind: TowerKind;
  readonly from: Cell;
  readonly to: Cell;
}

export type BattleOutcome = 'fighting' | 'victory' | 'defeat';

/** 棘の壁。隣の道を通る敵すべてを、決まった刻みごとに傷つける。 */
export const THORN = {
  /** 棘の中心から敵の中心までの距離。単位はマス。 */
  radius: 1.25,
  damage: 3,
  /** 30なら0.5秒ごと。どの棘も同じ刻みに働く。 */
  interval: 30,
} as const;

/** 氷の壁。隣の道を通る敵を遅くする。いくつ重なっても同じ速さ。 */
export const ICE = {
  /** 壁の中心から敵の中心までの距離。単位はマス。 */
  radius: 1.25,
  /** 範囲内の敵の速さを、この数で割る。 */
  slowdown: 2,
} as const;

/** 魔力の壁。置いた数だけMPの回復が速くなる。場所は問わない。 */
export const MAGIC = {
  /** 1つにつき1刻みに増える回復。1なら毎秒1MP。 */
  regen: 1,
  /** 効く数の上限。増やし続けると、魔法だけで敵を止め続けられるため。 */
  limit: 4,
} as const;

/** 報酬で伸びる能力。 */
export interface BattleStats {
  readonly archerDamage: number;
  readonly archerRange: number;
  readonly cannonDamage: number;
  /** 氷結塔で遅くなっている刻み数。 */
  readonly frostDuration: number;
  readonly meteorDamage: number;
}

export interface BattleSetup {
  /** 魔法を使える範囲を決める地形。 */
  readonly field: Field;
  readonly stats: BattleStats;
  readonly wave: Wave;
  readonly castleHp: number;
  readonly mana: number;
}

/** 攻撃や効果が届く、中心からの距離。単位はマス。生け垣と、場所を問わない魔力の壁は null。 */
export function effectRange(kind: FacilityKind, stats: BattleStats): number | null {
  switch (kind) {
    case 'pea':
      return PEA.range;
    case 'archer':
      return stats.archerRange;
    case 'cannon':
      return CANNON.range;
    case 'frost':
      return FROST.range;
    case 'thorn':
      return THORN.radius;
    case 'ice':
      return ICE.radius;
    case 'wall':
    case 'magic':
      return null;
  }
}

/** 倒した敵。表示にだけ使う。 */
export interface Defeat {
  readonly id: number;
  /** 倒れた位置。押し戻された後なら、戻った先になる。 */
  readonly progress: number;
  /** メテオで倒したか。 */
  readonly crushed: boolean;
}

/** 1体の敵による回復。表示にだけ使う。 */
export interface Heal {
  /** 回復した敵の位置。 */
  readonly from: Cell;
  readonly radius: number;
  /** HPが増えた敵の位置。1体以上ある。 */
  readonly to: readonly Cell[];
}

export interface BattleState extends BattleSetup {
  readonly path: readonly Cell[];
  readonly towers: readonly Tower[];
  readonly thorns: readonly Cell[];
  readonly ices: readonly Cell[];
  /** 1刻みに回復するMPの単位。 */
  readonly manaRegen: number;
  readonly enemies: readonly Enemy[];
  readonly tick: number;
  readonly spawned: number;
  readonly kills: number;
  /** 倒した敵から得た資金の合計。 */
  readonly bounty: number;
  readonly leaks: number;
  readonly outcome: BattleOutcome;
  /** この刻みで放たれた矢、砲弾、氷。表示にだけ使う。 */
  readonly shots: readonly Shot[];
  /** 唱えたが、まだ効果が出ていない魔法。次の刻みで処理する。 */
  readonly pendingSpells: readonly Cast[];
  /** この刻みで効果が出た魔法。表示にだけ使う。 */
  readonly blasts: readonly Cast[];
  /** この刻みで倒した敵。城に着いた敵は含めない。 */
  readonly fallen: readonly Defeat[];
  /** この刻みの回復。HPが増えた敵がいなければ含めない。 */
  readonly heals: readonly Heal[];
}

export function createBattle(
  facilities: Facilities,
  path: readonly Cell[],
  { field, stats, wave, castleHp, mana }: BattleSetup,
  levels: Levels = NO_LEVELS,
): BattleState {
  // 置いた順番で結果が変わらないように、マスの順に並べる。
  const placed = [...facilities].sort(([a], [b]) => a - b).map(([index, kind]) => ({ kind, cell: cellAt(index), level: levels.get(index) ?? 1 }));
  const cellsOf = (target: FacilityKind) => placed.filter(({ kind }) => kind === target).map(({ cell }) => cell);
  return {
    field,
    stats,
    wave,
    mana,
    path,
    towers: placed.flatMap(({ kind, cell, level }) => (isTower(kind) ? [{ kind, level, cell, cooldown: 0 }] : [])),
    thorns: cellsOf('thorn'),
    ices: cellsOf('ice'),
    manaRegen: MANA_REGEN * (field.perk?.manaRegen ?? 1) + Math.min(cellsOf('magic').length, MAGIC.limit) * MAGIC.regen,
    enemies: [],
    tick: 0,
    spawned: 0,
    kills: 0,
    bounty: 0,
    leaks: 0,
    castleHp,
    outcome: 'fighting',
    shots: [],
    pendingSpells: [],
    blasts: [],
    fallen: [],
    heals: [],
  };
}

export type CastResult =
  | { readonly ok: true; readonly state: BattleState }
  | { readonly ok: false; readonly reason: 'outside' | 'insufficient-mana' | 'not-fighting' };

/**
 * 魔法を唱える。MPはすぐに減り、効果は次の刻みで出る。
 * 停止中に唱えても、再開するまで戦闘は進まない。
 */
export function castSpell(state: BattleState, kind: SpellKind, cell: Cell): CastResult {
  const cost = spellManaOf(kind, state.field);
  if (state.outcome !== 'fighting') return { ok: false, reason: 'not-fighting' };
  if (!isInside(state.field, cell)) return { ok: false, reason: 'outside' };
  if (state.mana < cost) return { ok: false, reason: 'insufficient-mana' };
  return {
    ok: true,
    state: {
      ...state,
      mana: state.mana - cost,
      pendingSpells: [...state.pendingSpells, { kind, cell }],
    },
  };
}

/**
 * 戦闘を1刻み進める純粋関数。順番は、出現 → 移動 → 城への到達 → 魔法 → 棘 → 塔の攻撃 → 回復 → 子が出る → 勝敗。
 * 到達した敵は攻撃の前に取り除くので、撃破と到達の両方に数えられることはない。
 */
export function stepBattle(state: BattleState): BattleState {
  if (state.outcome !== 'fighting') return state;

  const { wave } = state;
  const goal = stepCount(state.path) * UNITS_PER_CELL;
  const next = wave.spawns[state.spawned];
  const spawn = next?.tick === state.tick ? next : undefined;
  const present: readonly Enemy[] = spawn
    ? [...state.enemies, { id: state.spawned, hp: spawn.hp, progress: 0 }]
    : state.enemies;
  const spawned = state.spawned + (spawn ? 1 : 0);
  // 出現した敵も、その刻みから進む。
  const moved = present.map((enemy) => ({ ...enemy, progress: enemy.progress + enemySpeed(state, enemy) }));

  const marching = moved.filter((enemy) => enemy.progress < goal);
  const arrived = moved.filter((enemy) => enemy.progress >= goal);
  const castleHp = arrived.reduce((hp, enemy) => Math.max(0, hp - traitsOf(wave, enemy).damage), state.castleHp);

  const crushed: Enemy[] = [];
  const survivors = state.pendingSpells.reduce<readonly Enemy[]>(
    (targets, cast) => {
      const left = applySpell(state, targets, cast);
      crushed.push(...missing(targets, left));
      return left;
    },
    marching,
  );
  const pricked = state.tick % THORN.interval !== 0 ? survivors : state.thorns.reduce(
    (targets, cell) => strike(state, targets, cell, THORN.radius, THORN.damage),
    survivors,
  );
  const { towers, enemies: standing, shots, slain } = fire(state, pricked);
  const killed = [...crushed, ...missing(survivors, pricked), ...slain];
  // 攻撃の後なので、この刻みで倒れた敵は回復せず、回復もしない。
  const { enemies: rested, heals } = heal(state, standing);
  // 分かれた子は、次の刻みから進み、攻撃を受ける。
  const enemies = [...rested.flatMap((enemy) => call(state, enemy)), ...killed.flatMap((parent) => hatch(wave, parent))];

  return {
    field: state.field,
    stats: state.stats,
    thorns: state.thorns,
    ices: state.ices,
    manaRegen: state.manaRegen,
    wave,
    mana: Math.min(MAX_MANA, state.mana + state.manaRegen),
    path: state.path,
    towers,
    enemies,
    tick: state.tick + 1,
    spawned,
    kills: state.kills + killed.length,
    bounty: killed.reduce((gold, enemy) => gold + traitsOf(wave, enemy).gold, state.bounty),
    leaks: state.leaks + arrived.length,
    castleHp,
    outcome: judge(castleHp, spawned === wave.spawns.length && enemies.length === 0),
    shots,
    pendingSpells: [],
    blasts: state.pendingSpells,
    fallen: killed.map(({ id, progress }, index) => ({ id, progress, crushed: index < crushed.length })),
    heals,
  };
}

/** 倒れた敵から分かれる子。後ろへ間を空けて並び、凍結、減速、押し戻された回数は親から引き継ぐ。 */
function hatch(wave: Wave, parent: Enemy): readonly Enemy[] {
  const { brood } = traitsOf(wave, parent);
  if (!brood) return [];
  const { count, gap } = brood;
  // 入口の近くでも、重ならないように並べる。
  const front = Math.max(parent.progress, (count - 1) * gap);
  const first = wave.spawns.length + parent.id * BROOD_LIMIT;
  const { hp } = spawnOf(wave, first);
  return Array.from({ length: count }, (_, n) => ({ ...parent, id: first + n, hp, progress: front - n * gap }));
}

/** HPが決まった割合まで減ったボスと、呼ばれた子。一度に2つの割合を下回れば、2回分が出る。 */
function call(state: BattleState, parent: Enemy): readonly Enemy[] {
  const { wave, tick } = state;
  const brood = traitsOf(wave, parent).boss?.call;
  if (!brood) return [parent];
  const { at, count, gap } = brood;
  const { hp: maxHp } = spawnOf(wave, parent.id);
  const calls = at.filter((percent) => parent.hp * 100 <= maxHp * percent).length;
  const before = parent.calls ?? 0;
  if (calls <= before) return [parent];
  const born = (calls - before) * count;
  const first = wave.spawns.length + parent.id * BROOD_LIMIT + before * count;
  const { hp } = spawnOf(wave, first);
  // 入口の近くでも、重ならないように並べる。
  const front = Math.max(parent.progress, (born - 1) * gap);
  return [
    { ...parent, calls, calledAt: tick },
    ...Array.from({ length: born }, (_, n) => ({ id: first + n, hp, progress: front - n * gap })),
  ];
}

/** 子を呼んだことを、絵と案内で伝える刻み数。 */
const CALL_TICKS = 90;

/** 子を呼んだばかりか。 */
export function isCalling({ tick }: BattleState, { calledAt }: Enemy): boolean {
  return calledAt !== undefined && tick <= calledAt + CALL_TICKS;
}

/** 盤面にいる敵と、これから列で出る敵の数。まだ出ていない子は含めない。 */
export function remainingEnemies({ wave, spawned, enemies }: BattleState): number {
  return wave.spawns.length - spawned + enemies.length;
}

/** before にいて、after にいない敵。 */
function missing(before: readonly Enemy[], after: readonly Enemy[]): readonly Enemy[] {
  const alive = new Set(after.map(({ id }) => id));
  return before.filter(({ id }) => !alive.has(id));
}

/** 次の刻みで進む距離。動く前の状態で、止まっているか、遅くなっているかを決める。 */
export function enemySpeed(state: BattleState, enemy: Enemy): number {
  if (isFrozen(state, enemy)) return 0;
  const { speed: walk, boss, slide, bedSpeed } = traitsOf(state.wave, enemy);
  const speed = isCharging(state.wave, enemy) ? boss!.chargeSpeed!
    : isSliding(state, enemy) ? slide!.speed : isOverBed(state, enemy) ? bedSpeed! : walk;
  return isChilled(state, enemy) ? speed / ICE.slowdown : speed;
}

/** ボスが突進しているか。HPは増えないので、一度始まると最後まで続く。 */
export function isCharging(wave: Wave, enemy: Enemy): boolean {
  return traitsOf(wave, enemy).boss?.chargeSpeed !== undefined && enemy.hp * 2 <= spawnOf(wave, enemy.id).hp;
}

/** 潜っているか。塔、棘、魔法のどれも当たらない。凍っている間は潜れず、その間も潜る時刻は変わらない。 */
export function isBurrowed(state: BattleState, enemy: Enemy): boolean {
  return ticksToBurrow(state, enemy) === 0;
}

/** 実際に潜り始めるまでの刻み数。凍っていれば、溶けるまで待つ。潜っていれば0、潜らない敵は null。 */
export function ticksToBurrow({ wave, tick }: BattleState, enemy: Enemy): number | null {
  const burrow = traitsOf(wave, enemy).boss?.burrow;
  if (!burrow) return null;
  const { walk, dig } = burrow;
  const thaw = Math.max(0, (enemy.frozenUntil ?? 0) - tick);
  // 溶けたときが歩く時間なら、そこから次に潜る時刻まで待つ。
  const phase = (tick + thaw - wave.spawns[enemy.id]!.tick) % (walk + dig);
  return thaw + Math.max(0, walk - phase);
}

/** 滑っているか。最後に曲がってから歩いたマスで決まるので、押し戻されると、戻った先の道で決め直す。 */
export function isSliding({ wave, path }: BattleState, enemy: Enemy): boolean {
  const { slide } = traitsOf(wave, enemy);
  if (!slide) return false;
  const step = Math.min(Math.floor(enemy.progress / UNITS_PER_CELL), path.length - 2);
  if (step < slide.steps) return false;
  const turned = (at: number) => path[at + 1]!.x - path[at]!.x !== path[at]!.x - path[at - 1]!.x;
  return Array.from({ length: slide.steps }, (_, n) => step - n).every((at) => !turned(at));
}

/** 花壇で速くなる敵が、花壇の上にいるか。 */
export function isOverBed({ wave, path, field }: BattleState, enemy: Enemy): boolean {
  if (traitsOf(wave, enemy).bedSpeed === undefined) return false;
  return field.beds.has(cellIndex(path[Math.min(Math.round(enemy.progress / UNITS_PER_CELL), path.length - 1)]!));
}

/** 次の1発をかわすか。 */
export function isReadyToDodge(wave: Wave, enemy: Enemy): boolean {
  return traitsOf(wave, enemy).dodges === true && !enemy.dodged;
}

export function isBoss(wave: Wave, enemy: Enemy): boolean {
  return traitsOf(wave, enemy).boss !== undefined;
}

/** ブリザードで止まっているか。 */
export function isFrozen({ tick }: BattleState, { frozenUntil = 0 }: Enemy): boolean {
  return tick < frozenUntil;
}

/** 氷の壁の範囲内にいるか、氷結塔の効果が残っているか。 */
export function isChilled({ ices, path, tick }: BattleState, { progress, chilledUntil = 0 }: Enemy): boolean {
  if (tick < chilledUntil) return true;
  if (ices.length === 0) return false;
  const position = positionOnPath(path, progress);
  return ices.some((cell) => isWithin(position, cell, ICE.radius));
}

/** 敵の今の様子。複数が重なることもある。 */
export type EnemyStatus = 'frozen' | 'chilled' | 'charging' | 'burrowed' | 'sliding' | 'speeding' | 'alert';

export function enemyStatuses(state: BattleState, enemy: Enemy): readonly EnemyStatus[] {
  const active: Readonly<Record<EnemyStatus, boolean>> = {
    frozen: isFrozen(state, enemy), chilled: isChilled(state, enemy), charging: isCharging(state.wave, enemy), burrowed: isBurrowed(state, enemy),
    sliding: isSliding(state, enemy), speeding: isOverBed(state, enemy), alert: isReadyToDodge(state.wave, enemy),
  };
  return (Object.keys(active) as EnemyStatus[]).filter((status) => active[status]);
}

function traitsOf(wave: Wave, { id }: Enemy): EnemyTraits {
  return ENEMIES[spawnOf(wave, id).kind];
}

/** 周りの敵を回復する。止められている間は回復せず、その間も回復する時刻は変わらない。最初のHPより多くはならない。 */
function heal(state: BattleState, standing: readonly Enemy[]): Pick<BattleState, 'enemies' | 'heals'> {
  const { wave, path, tick } = state;
  let enemies = standing;
  const heals: Heal[] = [];
  for (const healer of standing) {
    const power = traitsOf(wave, healer).heal;
    if (!power) continue;
    const age = tick - wave.spawns[healer.id]!.tick;
    // この刻みの霜おろしで止まった敵も、回復しない。
    if (age === 0 || age % power.interval !== 0 || isFrozen(state, healer)) continue;
    const from = positionOnPath(path, healer.progress);
    const to: Cell[] = [];
    enemies = enemies.map((enemy) => {
      const { boss, heal: healing } = traitsOf(wave, enemy);
      const { hp: maxHp } = spawnOf(wave, enemy.id);
      const position = positionOnPath(path, enemy.progress);
      if (boss || healing || enemy.hp >= maxHp || !isWithin(position, from, power.radius)) return enemy;
      to.push(position);
      return { ...enemy, hp: Math.min(maxHp, enemy.hp + power.amount) };
    });
    if (to.length > 0) heals.push({ from, radius: power.radius, to });
  }
  return { enemies, heals };
}

/** 唱えた順に1つずつ処理する。押し戻した敵は、次の魔法には戻った先の位置で当たる。 */
function applySpell(state: BattleState, enemies: readonly Enemy[], { kind, cell }: Cast): readonly Enemy[] {
  const { stats, tick, wave } = state;
  switch (kind) {
    case 'meteor':
      return enemies.flatMap((enemy) => {
        if (!isHit(state, enemy, cell, METEOR.radius)) return [enemy];
        const percent = meteorPercent(stats.meteorDamage, isBoss(wave, enemy));
        return damage(wave, enemy, stats.meteorDamage + Math.round((spawnOf(wave, enemy.id).hp * percent) / 100));
      });
    case 'blizzard':
      return affect(state, enemies, cell, BLIZZARD.radius, (enemy) => (
        { ...enemy, frozenUntil: tick + 1 + (isBoss(wave, enemy) ? BLIZZARD.bossDuration : BLIZZARD.duration) }));
    case 'tornado':
      return affect(state, enemies, cell, TORNADO.radius, (enemy) => {
        const pushes = enemy.pushes ?? 0;
        const steps = (isBoss(wave, enemy) ? TORNADO.bossSteps : TORNADO.steps)[pushes];
        if (steps === undefined) return enemy;
        return { ...enemy, pushes: pushes + 1, progress: Math.max(0, enemy.progress - steps * UNITS_PER_CELL) };
      });
  }
}

/** 範囲内の敵すべてにダメージを与える。 */
function strike(state: BattleState, enemies: readonly Enemy[], target: Cell, radius: number, amount: number): readonly Enemy[] {
  return enemies.flatMap((enemy) => (isHit(state, enemy, target, radius) ? damage(state.wave, enemy, amount) : [enemy]));
}

/** 範囲内の敵すべてに、傷つけない効果を与える。 */
function affect(
  state: BattleState, enemies: readonly Enemy[], target: Cell, radius: number, effect: (enemy: Enemy) => Enemy,
): readonly Enemy[] {
  return enemies.map((enemy) => (isHit(state, enemy, target, radius) ? effect(enemy) : enemy));
}

/** 攻撃や魔法が当たるか。範囲内にいても、潜っている敵には当たらない。 */
function isHit(state: BattleState, enemy: Enemy, target: Cell, radius: number): boolean {
  return isWithin(positionOnPath(state.path, enemy.progress), target, radius) && !isBurrowed(state, enemy);
}

function damage(wave: Wave, enemy: Enemy, amount: number): readonly Enemy[] {
  if (isReadyToDodge(wave, enemy)) return [{ ...enemy, dodged: true }];
  const hp = enemy.hp - Math.max(1, amount - (traitsOf(wave, enemy).armor ?? 0));
  return hp > 0 ? [{ ...enemy, hp }] : [];
}

/**
 * 2点の距離が radius マス以内か。ちょうど境界の敵も含める。
 * マス座標の小数のままでは丸め誤差で境界の敵が漏れるので、位置の単位の整数に戻して比べる。
 */
export function isWithin(a: Cell, b: Cell, radius: number): boolean {
  const units = (distance: number) => Math.round(distance * UNITS_PER_CELL);
  return units(a.x - b.x) ** 2 + units(a.y - b.y) ** 2 <= units(radius) ** 2;
}

/** 塔は1基ずつ順に撃ち、倒れた敵は次の塔の標的にならない。 */
function fire(state: BattleState, marching: readonly Enemy[]) {
  let enemies = marching;
  const shots: Shot[] = [];
  /** 倒れた敵の、倒れる直前の姿。同じ刻みに先に受けた減速も含む。 */
  const slain: Enemy[] = [];
  const settle = (next: readonly Enemy[]) => {
    if (next.length < enemies.length) slain.push(...missing(enemies, next));
    enemies = next;
  };
  const towers = state.towers.map((tower) => {
    const cooldown = Math.max(0, tower.cooldown - 1);
    const { kind, level, cell } = tower;
    const target = cooldown === 0 ? findTarget(state, cell, effectRange(kind, state.stats)!, enemies) : null;
    if (!target) return { ...tower, cooldown };

    const to = positionOnPath(state.path, target.progress);
    shots.push({ kind, from: cell, to });
    const power = towerPower(kind, level, state.stats);
    if (kind === 'cannon') {
      settle(strike(state, enemies, to, CANNON.radius, power.damage));
      return { ...tower, cooldown: CANNON.interval };
    }
    if (kind === 'frost') {
      // 撃ち直すと残りが元に戻る。前の残りには足さず、段階の高い塔の残りの方が長ければ、そちらを保つ。
      const chilledUntil = state.tick + 1 + power.duration;
      // かわした敵は、遅くもならない。
      const dodging = new Set(enemies.filter((enemy) => isReadyToDodge(state.wave, enemy)).map(({ id }) => id));
      settle(strike(state, enemies, to, FROST.radius, power.damage));
      enemies = affect(
        state, enemies, to, FROST.radius, (enemy) => (
          dodging.has(enemy.id) ? enemy : { ...enemy, chilledUntil: Math.max(chilledUntil, enemy.chilledUntil ?? 0) }),
      );
      return { ...tower, cooldown: FROST.interval };
    }
    settle(enemies.flatMap((enemy) => (enemy.id === target.id ? damage(state.wave, enemy, power.damage) : [enemy])));
    return { ...tower, cooldown: kind === 'pea' ? PEA.interval : ARCHER.interval };
  });
  return { towers, enemies, shots, slain };
}

/** 射程内で最も城に近い敵を狙う。並んでいるときは先に出現した敵を選ぶ。 */
function findTarget(state: BattleState, from: Cell, range: number, enemies: readonly Enemy[]): Enemy | null {
  let best: Enemy | null = null;
  for (const enemy of enemies) {
    if (!isHit(state, enemy, from, range)) continue;
    if (!best || enemy.progress > best.progress) best = enemy;
  }
  return best;
}

function judge(castleHp: number, cleared: boolean): BattleOutcome {
  // 最後の敵の処理と同時にHPが0になった場合は、敗北を優先する。
  if (castleHp === 0) return 'defeat';
  return cleared ? 'victory' : 'fighting';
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
