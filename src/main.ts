import './style.css';
import { GameSounds, connectPlayer } from './audio/gameSounds';
import { SoundPlayer } from './audio/player';
import { createGame } from './core/game';
import { SEED_LIMIT } from './core/random';
import { GameSession } from './core/session';
import { LONG_STAGE, STAGES } from './core/stages';
import { starsOf } from './core/stars';
import { createBoard } from './game/createBoard';
import { BoardCover } from './ui/boardCover';
import { eraseProgress } from './ui/eraseProgress';
import { RUN_UNREADABLE, RUN_UNSAVED, resumeMessage, stageMessage } from './ui/messages';
import { MotionSetting } from './ui/motionSetting';
import { mountPanel } from './ui/panel';
import { RunDatabase } from './ui/runDatabase';
import { RunSlots, slotOf, type KeptRun } from './ui/runSlots';
import { SavedRecords } from './ui/savedRecords';
import { SavedRuns } from './ui/savedRuns';
import { tabTurn } from './ui/saveTurn';
import { SavedStage } from './ui/savedStage';
import { SavedStories } from './ui/savedStories';
import { SavedTitles } from './ui/savedTitles';
import { SavedTutorial } from './ui/savedTutorial';
import { SavedWaves } from './ui/savedWaves';
import { mountSettings } from './ui/settings';
import { SoundSetting } from './ui/soundSetting';
import type { LongMode } from './ui/stageMap';
import { stageProgress } from './ui/stageProgress';
import { readStartOptions } from './ui/startOptions';
import { endingReady, type StoryId } from './ui/stories';
import { mountStory } from './ui/storySheet';
import { GUIDE_SKIPPED, Tutorial, mountTutorial, startsTutorial } from './ui/tutorial';

function openSlots(): RunSlots {
  // 同じ順番待ちを使い、枠が違っても操作した順に書く。最後に遊んだ枠も、その順に決まる。
  const turn = tabTurn();
  const garden = new RunDatabase('garden');
  return new RunSlots(
    { garden: new SavedRuns(garden, turn), long: new SavedRuns(new RunDatabase('long'), turn) }, () => garden.readLast(),
  );
}

async function start(): Promise<void> {
  const container = document.getElementById('board');
  if (!container) throw new Error('盤面の表示先が見つかりません');

  const options = readStartOptions(location.search);
  const saved = new SavedStage(() => window.localStorage);
  const records = new SavedRecords(() => window.localStorage);

  const waves = new SavedWaves(() => window.localStorage);

  const runs = options.keepsRun ? openSlots() : null;
  const loaded = await runs?.open();
  const resumed = loaded?.ok ? loaded.saved : null;
  const stage = options.stage ?? saved.load();
  if (resumed && resumed.run.stage !== LONG_STAGE) saved.resume({ lap: resumed.lap, stage: resumed.run.stage });
  const session = resumed
    ? GameSession.resume(resumed.run)
    : new GameSession(createGame(stage.gold, stage.field), options.seed ?? Math.floor(Math.random() * SEED_LIMIT), stage);

  const cover = new BoardCover(container);
  if (options.keepsProgress) {
    saved.follow(session);
    // 決着の画面に結果を出すため、パネルより先に記録する。
    records.follow(session);
    waves.follow(session);
  }
  const unreadable = loaded?.ok === false;
  const opening = unreadable ? RUN_UNREADABLE : resumed ? resumeMessage(session) : stageMessage(session);
  const kept = (): KeptRun | null => (loaded?.ok ? runs!.kept(session) : null);
  const progress = () => stageProgress(saved.reached, (id) => records.best(id), session, kept()?.stage);
  const titles = new SavedTitles(() => window.localStorage, () => {
    const rows = progress();
    return {
      gardens: rows.filter(({ cleared }) => cleared).length,
      stars: rows.filter(({ best }) => best !== null && starsOf(best) === 3).length,
      long: waves.best() ?? 0,
    };
  }, STAGES.length);
  // 番号か庭をURLで指定したときは、数えない。パネルより先に数え、決着の画面に出す。
  if (options.keepsRun) titles.follow(session);
  const guided = new SavedTutorial(() => window.localStorage);
  // 確認用のURLで開いたときは、案内を見たことも残さない。
  const tutorial = new Tutorial(session, options.keepsRun ? guided : null);
  let latest: Awaited<ReturnType<RunSlots['read']>> | null = null;
  const long: LongMode = {
    best: () => waves.best(),
    kept,
    version: () => (loaded?.ok ? runs!.version(session) : ''),
    refresh: async (target, act) => {
      // 途中保存をしない回は、読むものも、上書きするものもない。
      if (!loaded?.ok) return act(true);
      await runs!.read(slotOf(target), (read) => {
        latest = read;
        act(read.ok);
      });
    },
    resume: () => {
      if (!latest?.ok || !latest.saved) return;
      const { run, lap } = latest.saved;
      if (run.stage !== LONG_STAGE) saved.resume({ lap, stage: run.stage });
      session.switchTo(run);
    },
  };
  const sound = new SoundSetting(() => window.localStorage);
  const player = new SoundPlayer(sound);
  connectPlayer(player, sound);
  const stories = new SavedStories(() => window.localStorage);
  const story = mountStory(cover, () => player.play('build'));
  const playStory = (id: StoryId, done: () => void) => story.play(id, () => {
    stories.add(id);
    done();
  });
  const { show, map, announceStage } = mountPanel(
    session, cover, records, waves, titles, progress, long, { text: opening, rejected: unreadable }, () => tutorial.start(),
    () => {
      if (!options.keepsRun || !stories.isNew('ending')) return;
      const allCleared = progress().every(({ cleared }) => cleared);
      if (endingReady(session, allCleared, resumed !== null || kept() !== null)) playStory('ending', () => {});
    },
  );
  mountTutorial(tutorial, cover, () => show({ text: GUIDE_SKIPPED, rejected: false }));
  /** お話に隠れている間に、途中保存ができなかったか。 */
  let warned = false;
  const warnUnsaved = () => {
    warned = true;
    show({ text: RUN_UNSAVED, rejected: true });
  };
  if (loaded?.ok) runs?.follow(session, () => saved.lap, warnUnsaved);
  const motion = new MotionSetting(() => window.localStorage, window.matchMedia('(prefers-reduced-motion: reduce)'));
  const sounds = new GameSounds(session, player, motion);
  mountSettings({
    motion,
    sound,
    onSound: (channel) => {
      // 両方とも切だったときは、ここで初めて音を始める。
      player.unlock();
      if (channel === 'effects') player.play('build');
    },
    onGuide: () => map.startGuide(),
    stories: () => stories.seen,
    onStory: (id) => story.play(id, () => {}),
    // 確認用のURLで開いたときは、保存したものを変えない。
    erase: runs && (() => eraseProgress(runs, () => window.localStorage)),
    restart: () => location.reload(),
  });
  createBoard(container, session, cover, tutorial, motion, sounds);
  if (!options.keepsRun) return;
  // 庭を選んで始めたときだけ。やり直しと、続きからの再開では出さない。
  const openStory = () => {
    const { id } = session.stage;
    warned = false;
    // 庭の説明は、お話に隠れている間に消えるので、閉じた後に出し直す。途中保存ができない警告は、説明より優先する。
    if (id !== 'long' && stories.isNew(id)) playStory(id, () => (warned ? warnUnsaved() : announceStage()));
  };
  session.subscribe((event) => {
    if (event.type === 'scene' && event.change === 'select') openStory();
  });
  // 案内が入る前から遊んでいる人には、急に始めない。途中の状態を読めないときは、初めてかどうかが分からないので始めない。
  const played = runs?.found === true || progress().some(({ cleared }) => cleared);
  if (!unreadable && startsTutorial(guided.load(), played, session)) {
    tutorial.start();
    if (!resumed) openStory();
  } else {
    // 続きがあってもなくても、庭のマップから始める。URLで指定したときは、すぐに始める。
    map.openAtStart(resumed !== null, unreadable ? RUN_UNREADABLE : undefined);
  }
}

void start();

// 開発中は、変更前のファイルが出続けないように使わない。
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  // 使えない端末でも、オンラインならそのまま遊べる。
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
