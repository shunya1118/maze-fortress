import './style.css';
import { createGame } from './core/game';
import { SEED_LIMIT } from './core/random';
import { GameSession } from './core/session';
import { STAGES } from './core/stages';
import { createBoard } from './game/createBoard';
import { BoardCover } from './ui/boardCover';
import { mountPanel } from './ui/panel';
import { SavedRecords } from './ui/savedRecords';
import { SavedStage } from './ui/savedStage';

const container = document.getElementById('board');
if (!container) throw new Error('盤面の表示先が見つかりません');

/** URLに ?seed=番号 を付けると、同じ並びの報酬で始められる。 */
function initialSeed(): number {
  const value = new URLSearchParams(location.search).get('seed');
  return value !== null && /^\d{1,6}$/.test(value) ? Number(value) : Math.floor(Math.random() * SEED_LIMIT);
}

/** URLに ?stage=名前 を付けると、そのステージから始める。確認用なので、進んだステージも、庭ごとの記録も変えない。 */
const requested = STAGES.find(({ id }) => id === new URLSearchParams(location.search).get('stage'));
const saved = new SavedStage(() => window.localStorage);
const stage = requested ?? saved.load();
const session = new GameSession(createGame(stage.gold, stage.field), initialSeed(), stage);
const cover = new BoardCover(container);
const records = new SavedRecords(() => window.localStorage);
if (!requested) {
  saved.follow(session);
  // 決着の画面に結果を出すため、パネルより先に記録する。
  records.follow(session);
}
mountPanel(session, cover, records);
createBoard(container, session, cover);
