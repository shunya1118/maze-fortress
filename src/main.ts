import './style.css';
import { createGame } from './core/game';
import { SEED_LIMIT } from './core/random';
import { GameSession } from './core/session';
import { createBoard } from './game/createBoard';
import { mountPanel } from './ui/panel';

const container = document.getElementById('board');
if (!container) throw new Error('盤面の表示先が見つかりません');

/** URLに ?seed=番号 を付けると、同じ並びの報酬で始められる。 */
function initialSeed(): number {
  const value = new URLSearchParams(location.search).get('seed');
  return value !== null && /^\d{1,6}$/.test(value) ? Number(value) : Math.floor(Math.random() * SEED_LIMIT);
}

const session = new GameSession(createGame(), initialSeed());
mountPanel(session);
createBoard(container, session);
