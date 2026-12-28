import { INITIAL_MANA, MAX_MANA, SPELLS, isBurrowed, isWithin, positionOnPath, type BattleState } from './battle';
import { isTower } from './facility';
import { applyAction, createGame, type Action, type GameState } from './game';
import type { Cell } from './grid';
import { stepCount } from './path';
import type { GameSession } from './session';
import { STAGES, type Stage } from './stages';

/** 案内で遊ぶ庭。専用の庭は作らず、最初の庭の Wave 1 をそのまま使う。 */
export const TUTORIAL_STAGE: Stage = STAGES[0]!;

/** 案内の段階。watch は、守り切るまで見守る間。 */
export type GuideStep = 'wall' | 'line' | 'back' | 'tower' | 'start' | 'spell' | 'aim' | 'watch' | 'paused' | 'reward';
/** 押す場所として示すボタン。 */
export type GuideButton = 'wall' | 'archer' | 'start' | 'meteor' | 'pause';

export interface Guide {
  readonly step: GuideStep;
  /** 次に押すボタン。盤面を押すときや、待つだけのときは null。 */
  readonly button: GuideButton | null;
  /** 盤面で示すマス。step が line と back のときは、この順になぞる。 */
  readonly cells: readonly Cell[];
}

const line = (y: number, from: number, to: number): readonly Cell[] =>
  Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => ({ x: from + Math.sign(to - from) * i, y }));

/** 道の真ん中に置く、最初の1個。 */
const FIRST_WALL: Cell = { x: 3, y: 4 };
/** 右だけ、左だけが開いた2列。間の通路で、同じ塔の前を行って戻る。 */
const LINES = [['line', line(4, 0, 6)], ['back', line(7, 7, 1)]] as const;
const TOWERS: readonly Cell[] = [{ x: 2, y: 5 }, { x: 5, y: 5 }];
/** 案内と違う置き方でも、これだけ道が延びていれば次へ進む。 */
const LONG_ENOUGH = 12;
const INITIAL_STEPS = stepCount(createGame(TUTORIAL_STAGE.gold, TUTORIAL_STAGE.field).path);

/** 案内できる場面か。最初の庭の Wave 1 だけ。 */
export function canGuide(session: GameSession): boolean {
  return session.stage === TUTORIAL_STAGE && session.waveNumber === 1 && session.phase !== 'result';
}

/**
 * 今の場面で、次にすること。段階を別に覚えず、いつも盤面と戦闘の状態から決める。
 * 案内と違う操作、「戻す」、閉じて開き直した後でも、できないことを求めて止まらないようにするため。
 */
export function nextGuide(session: GameSession): Guide {
  if (session.phase === 'reward') return { step: 'reward', button: null, cells: [] };
  return session.battle ? battleGuide(session, session.battle) : buildGuide(session);
}

function buildGuide({ state, tool }: GameSession): Guide {
  const place = (step: GuideStep, facility: 'wall' | 'archer', cells: readonly Cell[]): Guide => (
    tool === facility ? { step, button: null, cells } : { step, button: facility, cells: [] });

  const extra = stepCount(state.path) - INITIAL_STEPS;
  if (extra <= 0 && lengthens(state, { type: 'build', facility: 'wall', cell: FIRST_WALL })) {
    return place('wall', 'wall', [FIRST_WALL]);
  }
  if (extra < LONG_ENOUGH) {
    for (const [step, cells] of LINES) {
      if (lengthens(state, { type: 'build-line', facility: 'wall', cells })) return place(step, 'wall', cells);
    }
  }
  const built = [...state.facilities.values()].filter(isTower).length;
  // 資金が足りるかはマスで変わる（生け垣の建て替えなら、その分が返る）ので、示すマスごとに確かめる。
  const open = TOWERS.filter((cell) => applyAction(state, { type: 'build', facility: 'archer', cell }).ok);
  if (built < TOWERS.length && open.length > 0) return place('tower', 'archer', open);
  return { step: 'start', button: 'start', cells: [] };
}

function lengthens(state: GameState, action: Action): boolean {
  const result = applyAction(state, action);
  return result.ok && (result.state.stepDelta ?? 0) > 0;
}

function battleGuide(session: GameSession, battle: BattleState): Guide {
  const resume: Guide = { step: 'paused', button: 'pause', cells: [] };
  // 停止中は新しい敵が出てこないので、狙う相手がいなければ先に再開してもらう。
  if (session.paused && battle.enemies.length === 0) return resume;
  if (session.aiming) return { step: 'aim', button: null, cells: crowdedCells(battle, SPELLS[session.aiming].radius) };
  // Wave 1は決まったMPで始まるので、回復した分より少なければ、もう魔法を使っている。
  const used = battle.mana < Math.min(MAX_MANA, INITIAL_MANA + battle.manaRegen * battle.tick);
  if (!used && session.canCast('meteor')) return { step: 'spell', button: 'meteor', cells: [] };
  return session.paused ? resume : { step: 'watch', button: null, cells: [] };
}

/** 魔法がいちばん多くの敵に当たる、敵のいるマス。敵がいなければ空。 */
export function crowdedCells(battle: BattleState, radius: number): readonly Cell[] {
  const positions = battle.enemies.filter((enemy) => !isBurrowed(battle, enemy)).map(({ progress }) => positionOnPath(battle.path, progress));
  let best: Cell | null = null;
  let most = 0;
  for (const { x, y } of positions) {
    const cell = { x: Math.round(x), y: Math.round(y) };
    const hits = positions.filter((position) => isWithin(position, cell, radius)).length;
    if (hits > most) [best, most] = [cell, hits];
  }
  return best ? [best] : [];
}
