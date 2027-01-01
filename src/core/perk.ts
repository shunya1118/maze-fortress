import type { SpellKind } from './battle';
import type { FacilityCounts, FacilityKind } from './facility';

/** 庭ごとの特徴。その庭で遊ぶ間はずっと続く。ない項目は、ほかの庭と同じ。 */
export interface Perk {
  /** マップの札と案内に出す、短い説明。 */
  readonly label: string;
  /** 資金で買う価格。 */
  readonly costs?: Partial<Readonly<Record<FacilityKind, number>>>;
  /** 塔の強化の価格の割合（%）。 */
  readonly upgradePercent?: number;
  /** どんぐり小屋の射程に、初めから加える長さ。単位はマス。 */
  readonly archerRange?: number;
  /** 何もなくても回復するMPの倍率。月見草の垣の分には掛けない。 */
  readonly manaRegen?: number;
  /** 魔法に使うMP。 */
  readonly spellMana?: Partial<Readonly<Record<SpellKind, number>>>;
  /** 初めから持っている施設。 */
  readonly stock?: Partial<FacilityCounts>;
}
