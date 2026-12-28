import './style.css';
import { createGame } from './core/game';
import { SEED_LIMIT } from './core/random';
import { GameSession } from './core/session';
import { createBoard } from './game/createBoard';
import { BoardCover } from './ui/boardCover';
import { RUN_UNREADABLE, RUN_UNSAVED, resumeMessage, stageMessage } from './ui/messages';
import { mountPanel } from './ui/panel';
import { RunDatabase } from './ui/runDatabase';
import { SavedRecords } from './ui/savedRecords';
import { SavedRuns } from './ui/savedRuns';
import { tabTurn } from './ui/saveTurn';
import { SavedStage } from './ui/savedStage';
import { stageProgress } from './ui/stageProgress';
import { readStartOptions } from './ui/startOptions';

async function start(): Promise<void> {
  const container = document.getElementById('board');
  if (!container) throw new Error('盤面の表示先が見つかりません');

  const options = readStartOptions(location.search);
  const saved = new SavedStage(() => window.localStorage);
  const records = new SavedRecords(() => window.localStorage);

  const runs = options.keepsRun ? new SavedRuns(new RunDatabase(), tabTurn()) : null;
  const loaded = await runs?.load();
  const resumed = loaded?.ok ? loaded.saved : null;
  const stage = options.stage ?? saved.load();
  if (resumed) saved.resume({ lap: resumed.lap, stage: resumed.run.stage });
  const session = resumed
    ? GameSession.resume(resumed.run)
    : new GameSession(createGame(stage.gold, stage.field), options.seed ?? Math.floor(Math.random() * SEED_LIMIT), stage);

  const cover = new BoardCover(container);
  if (options.keepsProgress) {
    saved.follow(session);
    // 決着の画面に結果を出すため、パネルより先に記録する。
    records.follow(session);
  }
  const unreadable = loaded?.ok === false;
  const opening = unreadable ? RUN_UNREADABLE : resumed ? resumeMessage(session) : stageMessage(session);
  const progress = () => stageProgress(saved.reached, (id) => records.best(id), session);
  const { show, map } = mountPanel(session, cover, records, progress, { text: opening, rejected: unreadable });
  if (loaded?.ok) runs?.follow(session, () => saved.lap, () => show({ text: RUN_UNSAVED, rejected: true }));
  createBoard(container, session, cover);
  // 続きがなければ、遊ぶ庭を選ぶところから始める。URLで指定したときは、すぐに始める。
  if (options.keepsRun && !resumed) map.openAtStart(unreadable ? RUN_UNREADABLE : undefined);
}

void start();

// 開発中は、変更前のファイルが出続けないように使わない。
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  // 使えない端末でも、オンラインならそのまま遊べる。
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
