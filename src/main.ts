import './style.css';
import { createGame } from './core/game';
import { GameSession } from './core/session';
import { createBoard } from './game/createBoard';
import { mountPanel } from './ui/panel';

const container = document.getElementById('board');
if (!container) throw new Error('盤面の表示先が見つかりません');

const session = new GameSession(createGame());
mountPanel(session);
createBoard(container, session);
