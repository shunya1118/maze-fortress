import {
  ENEMIES, TICKS_PER_SECOND, UNITS_PER_CELL, broodHp, enemySpeed, enemyStatuses, spawnOf, type BattleState, type Enemy, type EnemyKind, type EnemyStatus, type Wave,
} from '../core/battle';

export const ENEMY_NAME: Readonly<Record<EnemyKind, string>> = {
  boar: '鍋イノシシ', mole: 'モグラ', goblin: 'ウサギ', wolf: 'キツネ', slime: 'ハリネズミ', orc: 'クマ', shaman: 'カエル', duck: 'カモ', duckling: '子ガモ',
};

/** 並べる順。ボスを先頭にする。 */
export const ENEMY_ORDER = Object.keys(ENEMY_NAME) as readonly EnemyKind[];

const NOTES: Readonly<Record<EnemyKind, { feature: string; tip: string }>> = {
  boar: { feature: 'HPが半分になると突進し、最後まで速いまま', tip: '突進したら、霜おろしで止めて攻撃を当てる' },
  mole: { feature: '3秒歩いて2秒潜る。潜っている間は何も当たらない', tip: '塔を道に沿って散らす。霜おろしで止めた間は潜れない' },
  goblin: { feature: '基準になる、ふつうの敵', tip: '道を折り返し、塔の前を何度も通らせる' },
  wolf: { feature: '前の敵を追い抜いて、先に温室へ向かう', tip: '霧吹きの塔やミントの垣で遅くする' },
  slime: { feature: 'HPは低いが、短い間隔でまとまって来る', tip: 'かぼちゃ砲やスイカ落としで、まとめて攻撃する' },
  orc: { feature: 'HPが高く、温室へのダメージも大きい', tip: '道を長くして、塔の攻撃を長く当てる' },
  shaman: {
    feature: '3秒ごとに、周り1.5マスの敵のHPを10回復する。カエルとボスは回復しない',
    tip: '塔を1か所に集め、回復が追いつく前に倒す。霜おろしで止めた間は回復しない',
  },
  duck: { feature: '倒すと、その場で足の速い子ガモ3羽に分かれる', tip: '温室の手前にも塔を残し、分かれた子ガモを受け止める' },
  duckling: { feature: 'カモを倒すと出てくる。HPは低いが、足が速い', tip: 'かぼちゃ砲やバラの垣で、まとめて攻撃する' },
};

export interface EnemyInfo {
  readonly kind: EnemyKind;
  readonly name: string;
  readonly boss: boolean;
  readonly count: number;
  readonly hp: number;
  /** ウサギと比べた速さ。色や数字だけに頼らず伝える。 */
  readonly pace: '遅い' | '普通' | '速い';
  /** 1秒に進むマス。 */
  readonly speed: number;
  /** 突進するボスだけが持つ、突進中の速さ。 */
  readonly chargeSpeed?: number;
  readonly damage: number;
  readonly feature: string;
  readonly tip: string;
  /** 倒すと分かれる子。count は1体から出る数。 */
  readonly brood?: EnemyInfo;
}

const cellsPerSecond = (speed: number) => (speed * TICKS_PER_SECOND) / UNITS_PER_CELL;

/** Waveに出る敵を、種類ごとにまとめる。倒すと分かれる子は、親の brood に入れる。数値は戦闘の計算に使う値から求める。 */
export function describeEnemies({ spawns }: Wave): readonly EnemyInfo[] {
  return ENEMY_ORDER.flatMap((kind) => {
    const group = spawns.filter((spawn) => spawn.kind === kind);
    if (group.length === 0) return [];
    return [describeEnemy(kind, group.length, Math.max(...group.map(({ hp }) => hp)))];
  });
}

function describeEnemy(kind: EnemyKind, count: number, hp: number): EnemyInfo {
  const { speed, damage, boss, brood } = ENEMIES[kind];
  const base = ENEMIES.goblin.speed;
  return {
    kind, name: ENEMY_NAME[kind], boss: boss !== undefined, count, hp,
    pace: speed < base ? '遅い' : speed > base ? '速い' : '普通',
    speed: cellsPerSecond(speed),
    ...(boss?.chargeSpeed && { chargeSpeed: cellsPerSecond(boss.chargeSpeed) }),
    damage, ...NOTES[kind],
    ...(brood && { brood: describeEnemy(brood.kind, brood.count, broodHp({ kind, hp })) }),
  };
}

/** 速さの文。例：速い（毎秒1.6マス）。 */
export const describePace = ({ pace, speed, chargeSpeed }: EnemyInfo): string =>
  `${pace}（毎秒${speed}マス${chargeSpeed === undefined ? '' : `、突進中は${chargeSpeed}`}）`;

const STATUS_NAME: Readonly<Record<EnemyStatus, string>> = { frozen: '凍結中', chilled: '減速中', charging: '突進中', burrowed: '潜行中' };

/** 防衛中に選んだ敵の、今の様子。 */
export interface WatchedEnemy {
  readonly kind: EnemyKind;
  readonly name: string;
  readonly hp: number;
  readonly maxHp: number;
  /** 1秒に進むマス。凍結、減速、突進を含めた今の速さ。 */
  readonly speed: number;
  readonly damage: number;
  readonly statuses: readonly string[];
  /** 建設中の「次の敵」と同じ文。 */
  readonly feature: string;
}

export function describeWatched(battle: BattleState, enemy: Enemy): WatchedEnemy {
  const { kind, hp: maxHp } = spawnOf(battle.wave, enemy.id);
  return {
    kind, name: ENEMY_NAME[kind], hp: enemy.hp, maxHp, speed: cellsPerSecond(enemySpeed(battle, enemy)), damage: ENEMIES[kind].damage,
    statuses: enemyStatuses(battle, enemy).map((status) => STATUS_NAME[status]), feature: NOTES[kind].feature,
  };
}
