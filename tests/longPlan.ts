import { FACILITY_COST, isTower } from '../src/core/facility';
import { cellIndex, type Cell } from '../src/core/grid';
import type { RewardId } from '../src/core/rewards';
import type { GameSession } from '../src/core/session';
import { row } from './helpers';

/** 折り返しの列を加えていく順。1マスだけ空け、右端と左端を交互に空ける。 */
const ROWS = [14, 12, 10, 8, 6, 4, 2] as const;
const lineOf = (i: number): readonly Cell[] => (i % 2 === 0 ? row(ROWS[i]!, 0, 8) : row(ROWS[i]!, 1, 9));
/** そのWaveまでに作る列の数。 */
const rowsFor = (wave: number) => Math.min(ROWS.length, wave < 3 ? 2 : wave);
/** 真ん中に近く、温室に近いマスから順。 */
const byCenter = (a: Cell, b: Cell) => Math.abs(a.x - 4.5) - Math.abs(b.x - 4.5) || b.y - a.y || a.x - b.x;

/** 撤去と魔法を使わない、素直な建設。列を作り、真ん中からどんぐり小屋に建て替え、upgrades なら残りの資金で強化する。 */
export function buildPlan(session: GameSession, upgrades = true): void {
  const lines = Array.from({ length: rowsFor(session.waveNumber) }, (_, i) => lineOf(i));
  for (const cells of lines) session.dispatch({ type: 'build-line', facility: 'wall', cells });
  const cells = lines.flat().sort(byCenter);
  session.dispatch({ type: 'build-line', facility: 'archer', cells });
  if (!upgrades || session.state.gold < FACILITY_COST.archer!) return;
  const levelOf = (cell: Cell) => session.state.levels.get(cellIndex(cell)) ?? 1;
  const towers = cells.filter((cell) => isTower(session.state.facilities.get(cellIndex(cell)) ?? ''));
  for (const level of [1, 2]) session.dispatch({ type: 'upgrade-line', cells: towers.filter((cell) => levelOf(cell) === level) });
}

const WANTED: readonly RewardId[] = ['archer-damage', 'archer-range', 'castle-repair', 'wall'];

export function takeReward(session: GameSession): void {
  session.chooseReward(WANTED.find((id) => session.offers.includes(id)) ?? session.offers[0]!);
}

export function fight(session: GameSession): void {
  session.startBattle();
  while (session.phase === 'battle') session.tickBattle();
}
