import { CASTLE_MAX_HP, ENEMIES, MAX_MANA, type BattleStats, type EnemyKind } from './battle';
import {
  MAX_LEVEL, NO_FACILITIES, addCount, facilityCost, isTower, upgradeSpent, type FacilityCounts, type FacilityKind, type TowerLevel,
} from './facility';
import { canPlace, type GameState, type Snapshot } from './game';
import { cellAt, type Field } from './grid';
import { findPath } from './path';
import type { Perk } from './perk';
import { SEED_LIMIT } from './random';
import { BASE_STATS, REWARDS, baseStats, upgradeLimit } from './rewards';
import { findStage, type Stage } from './stages';
import { WAVES } from './waves';

/**
 * 記録の版。知らない版の記録は使わず、ステージの最初から始める。
 * 特徴のある庭は2にする。特徴を知らないv0.24.0までの版が読んで書き直すと、次に開いたときに特徴の分が重なるため。
 * 特徴のない庭は、どの版でも続けられるように1のままにする。
 */
const versionOf = ({ perk }: Field): number => (perk ? 2 : 1);

/** 経路は施設から決まるので残さない。 */
interface SavedSnapshot {
  readonly facilities: readonly (readonly [number, FacilityKind])[];
  /** 強化した塔だけの段階。v0.9.0までの記録にはない。 */
  readonly levels?: readonly (readonly [number, TowerLevel])[];
  readonly gold: number;
  readonly stock: FacilityCounts;
  readonly bought: FacilityCounts;
}

/** 守り切って、報酬を選ぶ前の戦闘の結果。 */
export interface WonBattle {
  readonly castleHp: number;
  readonly mana: number;
  readonly kills: number;
  readonly leaks: number;
  readonly bounty: number;
  /** 魔法を使ったか。v0.16.0までの記録にはない。 */
  readonly cast?: boolean;
}

/** 今の挑戦での戦い方。決着したWaveの分だけを含む。 */
export interface Deeds {
  /** 魔法を使ったか。 */
  readonly cast: boolean;
  /** 強化した塔で戦ったか。 */
  readonly upgraded: boolean;
  /** 敵が温室に着いたか。 */
  readonly leaked: boolean;
}

/** Waveの間で持ち越すもの。 */
export interface Progress {
  readonly waveIndex: number;
  readonly castleHp: number;
  readonly mana: number;
  /** 報酬で伸ばした能力。 */
  readonly stats: BattleStats;
  /** v0.16.0までの記録にはない。 */
  readonly deeds?: Deeds;
}

/** 遊んでいる途中の状態。盤面と進行だけで、選んだ操作や倍速は含めない。 */
export interface Run {
  readonly stage: Stage;
  readonly seed: number;
  readonly progress: Progress;
  readonly state: GameState;
  /** Wave 1に出撃したときの盤面。まだ出撃していなければ null。 */
  readonly firstSortie: GameState | null;
  /** 報酬選びの間だけ入る。建設中は null。 */
  readonly won: WonBattle | null;
}

/** 端末に残す形。そのまま複製できる値だけで作る。「戻す」の履歴は残さない。 */
export interface SavedRun {
  readonly version: number;
  readonly stage: string;
  readonly seed: number;
  readonly progress: Progress;
  readonly board: SavedSnapshot;
  readonly start: SavedSnapshot;
  readonly first: { readonly board: SavedSnapshot; readonly start: SavedSnapshot } | null;
  readonly won: WonBattle | null;
}

const pack = ({ facilities, levels, gold, stock, bought }: Snapshot): SavedSnapshot => (
  { facilities: [...facilities], levels: [...levels], gold, stock, bought });

export function saveRun({ stage, seed, progress, state, firstSortie, won }: Run): SavedRun {
  return {
    version: versionOf(state.field), stage: stage.id, seed, progress, won,
    board: pack(state), start: pack(state.start),
    first: firstSortie && { board: pack(firstSortie), start: pack(firstSortie.start) },
  };
}

/** 残した値から元に戻す。形が違う、今の地形では置けないなど、続きを遊べないときは null。 */
export function restoreRun(value: unknown): Run | null {
  try {
    const saved = value as SavedRun;
    const stage = findStage(saved.stage);
    if (!stage || (saved.version !== 1 && saved.version !== versionOf(stage.field))) return null;
    // v0.24.0までの、特徴がなかった頃の記録か。
    const old = saved.version < versionOf(stage.field);
    const { waveIndex, castleHp, mana, stats, deeds } = saved.progress;
    check(isCount(saved.seed, SEED_LIMIT - 1));
    check(isCount(waveIndex, stage.waves.length - 1));
    checkHealth(castleHp, mana);
    const won = saved.won && restoreWin(saved.won, waveIndex, stage);
    // 最後のWaveの後に報酬はなく、2つ目のWaveからは必ず出撃した記録がある。
    check(!won || waveIndex < stage.waves.length - 1);
    check(saved.first ? true : saved.first === null && waveIndex === 0 && !won);
    const restore = (board: SavedSnapshot, start: SavedSnapshot) => restoreState(stage.field, board, start, old);
    return {
      stage, seed: saved.seed, won,
      progress: { waveIndex, castleHp, mana, stats: restoreStats(stats, stage.field.perk, old), ...(deeds && { deeds: restoreDeeds(deeds) }) },
      state: restore(saved.board, saved.start),
      firstSortie: saved.first && restore(saved.first.board, saved.first.start),
    };
  } catch {
    return null;
  }
}

function check(valid: boolean): void {
  if (!valid) throw new Error('途中の記録が正しくありません');
}

function isCount(value: unknown, max = Number.MAX_SAFE_INTEGER): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= max;
}

function checkHealth(castleHp: number, mana: number): void {
  check(isCount(castleHp, CASTLE_MAX_HP) && castleHp > 0);
  check(isCount(mana, MAX_MANA));
}

/** 撃破金はそのまま資金に加わるので、そのWaveの敵を倒して得られる額かを確かめる。 */
function restoreWin({ castleHp, mana, kills, leaks, bounty, cast }: WonBattle, waveIndex: number, stage: Stage): WonBattle {
  checkHealth(castleHp, mana);
  check(cast === undefined || typeof cast === 'boolean');
  check([kills, leaks, bounty].every((count) => isCount(count)));
  // 守り切ったなら、出てきた敵はすべて倒したか、温室に着いている。
  // v0.6.0までは回復する敵がいなかった。長い守りはその後に加えたので、当てはまらない。
  // v0.19.0までの長い守りでは、分かれる敵の代わりにウサギが出た。
  // v0.23.0までは、3つ目からの庭のWave 1〜3も、広い庭と同じ敵だった。
  // それらの記録も、更新した後に続けられるようにする。
  const kinds = stage.waves[waveIndex]!.spawns.map(({ kind }) => kind);
  const versions = [kinds];
  if (stage.id === 'long') versions.push(kinds.map((kind) => (kind === 'duck' ? 'goblin' : kind)));
  else if (waveIndex >= 3) versions.push(kinds.filter((kind) => kind !== 'shaman'));
  else if (stage.id !== 'small' && stage.id !== 'open') versions.push(...oldOpenings(stage, waveIndex));
  check(versions.some((version) => isPossible(version, kills, leaks, bounty)));
  return { castleHp, mana, kills, leaks, bounty, ...(cast !== undefined && { cast }) };
}

/** 前の版のWave 1〜3。Wave 3には、今のWave 4と同じように、庭によってカエルを2体加えるか、ウサギ4体をカモに替えていた。 */
function oldOpenings(stage: Stage, waveIndex: number): readonly EnemyKind[][] {
  const kinds = WAVES[waveIndex]!.spawns.map(({ kind }) => kind);
  const guests = stage.waves[3]!.spawns.map(({ kind }) => kind).filter((kind) => kind === 'shaman' || kind === 'duck');
  if (waveIndex < 2 || guests.length === 0) return [kinds];
  // カモの庭は、初めからカモが出ていた。どの敵も5Gなので、どれと替えたかは問わない。
  if (guests.includes('duck')) return [[...kinds.slice(guests.length), ...guests]];
  return [kinds, [...kinds, ...guests]];
}

/** kinds の敵が出るWaveで、倒した数、温室に着いた数、撃破金の組み合わせがありうるか。 */
function isPossible(kinds: readonly EnemyKind[], kills: number, leaks: number, bounty: number): boolean {
  const goldOf = (list: readonly EnemyKind[]) => list.map((kind) => ENEMIES[kind].gold);
  const parents = kinds.filter((kind) => ENEMIES[kind].brood);
  const others = kinds.filter((kind) => !ENEMIES[kind].brood);
  // 分かれる敵は、倒した分だけ子が出て、残りは温室に着いている。今は1種類なので、倒した数だけを変えて試す。
  return Array.from({ length: parents.length + 1 }, (_, split) => split).some((split) => {
    const slain = parents.slice(0, split);
    const young = slain.flatMap((kind) => Array<EnemyKind>(ENEMIES[kind].brood!.count).fill(ENEMIES[kind].brood!.kind));
    const [killed, leaked] = [kills - split, leaks - (parents.length - split)];
    const gold = goldOf([...others, ...young]);
    if (killed < 0 || leaked < 0 || killed + leaked !== gold.length) return false;
    // どの敵を倒したかは残していないので、killed 体の選び方で、その額になるものがあるかを見る。
    const totals: Set<number>[] = Array.from({ length: killed + 1 }, () => new Set());
    totals[0]!.add(0);
    for (const value of gold) {
      for (let n = killed; n > 0; n--) for (const total of totals[n - 1]!) totals[n]!.add(total + value);
    }
    return totals[killed]!.has(bounty - goldOf(slain).reduce((total, value) => total + value, 0));
  });
}

function restoreDeeds({ cast, upgraded, leaked }: Deeds): Deeds {
  check([cast, upgraded, leaked].every((done) => typeof done === 'boolean'));
  return { cast, upgraded, leaked };
}

/** v0.22.0までは、かぼちゃ砲の攻撃力が10から始まり、強化1回で3ずつ増えた。今の値とは重ならないので、値だけで見分けられる。 */
const OLD_CANNON: readonly unknown[] = [10, 13, 16, 19];

/** 前の版の値なら、同じ回数だけ強化した今の値にする。 */
function renewCannon(saved: number): number {
  const upgrades = OLD_CANNON.indexOf(saved);
  const reward = REWARDS['cannon-damage'];
  return upgrades < 0 || reward.type !== 'upgrade' ? saved : BASE_STATS.cannonDamage + reward.amount * upgrades;
}

/** v0.8.0までの記録には、かぼちゃ砲と霧吹きの塔の強化がない。そのときは最初の値にする。 */
function restoreStats({
  archerDamage, archerRange, cannonDamage = BASE_STATS.cannonDamage, frostDuration = BASE_STATS.frostDuration, meteorDamage,
}: BattleStats, perk: Perk | undefined, old: boolean): BattleStats {
  const base = baseStats(perk);
  // 特徴がなかった版の射程には、特徴の分を足す。
  const stats = { archerDamage, archerRange: archerRange + (old ? base.archerRange - BASE_STATS.archerRange : 0), cannonDamage: renewCannon(cannonDamage), frostDuration, meteorDamage };
  check((Object.keys(BASE_STATS) as (keyof BattleStats)[]).every((key) => Number.isFinite(stats[key]) && stats[key] >= base[key]));
  // 前からある強化は、上限がなかった版の値もあるので、上限を確かめない。
  for (const id of ['cannon-damage', 'frost-duration'] as const) {
    const reward = REWARDS[id];
    if (reward.type !== 'upgrade') continue;
    const value = stats[reward.stat];
    check(value <= upgradeLimit(reward) && (value - BASE_STATS[reward.stat]) % reward.amount === 0);
  }
  return stats;
}

function restoreCounts(saved: FacilityCounts): FacilityCounts {
  const kinds = Object.keys(NO_FACILITIES) as FacilityKind[];
  // v0.26.0までの記録には、豆の垣の項目がない。ほかの項目が欠けた記録は、壊れているので使わない。
  const old = !Object.hasOwn(saved, 'pea');
  const countOf = (kind: FacilityKind) => (old && kind === 'pea' ? 0 : saved[kind]);
  check(kinds.every((kind) => isCount(countOf(kind))));
  return Object.fromEntries(kinds.map((kind) => [kind, countOf(kind)])) as FacilityCounts;
}

function restoreSnapshot(field: Field, { facilities, levels = [], gold, stock, bought }: SavedSnapshot): Snapshot {
  check(isCount(gold));
  for (const [index, kind] of facilities) {
    check(isCount(index) && canPlace(field, cellAt(index)) && Object.hasOwn(NO_FACILITIES, kind));
  }
  const placed = new Map(facilities);
  check(placed.size === facilities.length);
  // 段階が付くのは、置いてある塔だけ。建てたままの段階1は残さない。
  for (const [index, level] of levels) check(isTower(placed.get(index) ?? '') && isCount(level, MAX_LEVEL) && level > 1);
  const raised = new Map(levels);
  check(raised.size === levels.length);
  const path = findPath(field, placed);
  if (!path) throw new Error('温室までの道がありません');
  return { facilities: placed, levels: raised, gold, path, stock: restoreCounts(stock), bought: restoreCounts(bought) };
}

/**
 * 特徴がなかった版の盤面を、初めから特徴があったのと同じにする。
 * 買った施設と強化は、今の価格との差を資金に返し、初めから持つ施設を手持ちに加える。
 */
function addPerk(snapshot: Snapshot, perk: Perk): Snapshot {
  const kinds = Object.keys(NO_FACILITIES) as FacilityKind[];
  const saved = worthOf(snapshot) - worthOf(snapshot, perk);
  return {
    ...snapshot,
    gold: snapshot.gold + saved,
    stock: kinds.reduce((stock, kind) => addCount(stock, kind, perk.stock?.[kind] ?? 0), snapshot.stock),
  };
}

function restoreState(field: Field, board: SavedSnapshot, start: SavedSnapshot, old: boolean): GameState {
  const { perk } = field;
  const read = (saved: SavedSnapshot) => {
    const snapshot = restoreSnapshot(field, saved);
    return old && perk ? addPerk(snapshot, perk) : snapshot;
  };
  const now = read(board);
  const before = read(start);
  checkBalance(now, before, perk);
  return { field, ...now, start: before, stepDelta: null, history: [] };
}

/** 資金と、購入と強化に使った額の合計。 */
function worthOf({ facilities, levels, gold, bought }: Snapshot, perk?: Perk): number {
  const upgrades = [...levels].reduce((sum, [index, level]) => {
    const kind = facilities.get(index);
    return sum + (kind && isTower(kind) ? upgradeSpent(kind, level, perk) : 0);
  }, 0);
  return (Object.keys(bought) as FacilityKind[]).reduce((sum, kind) => sum + bought[kind] * (facilityCost(kind, perk) ?? 0), gold + upgrades);
}

/** 建設では、資金と、購入と強化に使った額の合計も、支給された数も変わらない。食い違う記録を使うと、撤去で資金や施設が増える。 */
function checkBalance(now: Snapshot, before: Snapshot, perk?: Perk): void {
  const kinds = Object.keys(NO_FACILITIES) as FacilityKind[];
  const placed = ({ facilities }: Snapshot, kind: FacilityKind) => [...facilities.values()].filter((k) => k === kind).length;
  const supplied = (snapshot: Snapshot, kind: FacilityKind) => snapshot.stock[kind] + placed(snapshot, kind) - snapshot.bought[kind];
  for (const snapshot of [now, before]) {
    check(kinds.every((kind) => snapshot.bought[kind] <= (facilityCost(kind, perk) === null ? 0 : placed(snapshot, kind))));
  }
  check(worthOf(now, perk) === worthOf(before, perk));
  check(kinds.every((kind) => supplied(now, kind) === supplied(before, kind)));
}
