import { remainingEnemies, type SpellKind } from '../core/battle';
import {
  SPECIAL_WALLS, TOWERS, isSpecialWall, ownedSpecialWalls, type FacilityKind,
} from '../core/facility';
import { canAfford, cheapestUpgrade } from '../core/game';
import { stepCount } from '../core/path';
import type { GameSession, Tool } from '../core/session';
import { starsOf } from '../core/stars';
import {
  FACILITY_NAME, SPELL_NAME, STAR_RULE, describeReward, rewardTag, watchedMessage, formatDelta, priceLabel, defeatMessage, recordMessage, resumeMessage, spellCost, stageLabel, stageMessage, starMarks, upgradeLabel, wavesMessage, type Message,
} from './messages';
import { describeWatched } from './enemyGuide';
import { mountEnemySheet } from './enemySheet';
import { MessageLine } from './messageLine';
import { enemyIcon, facilityIcon, potIcon, removeIcon, greenhouseIcon, rewardIcon, spellIcon, upgradeIcon } from './icons';
import type { BoardCover } from './boardCover';
import { PhaseGuard } from './phaseGuard';
import type { SavedRecords } from './savedRecords';
import type { SavedWaves } from './savedWaves';
import type { SavedTitles } from './savedTitles';
import { node } from './sheet';
import { mountStageMap, type LongMode, type StageMap } from './stageMap';
import type { StageProgress } from './stageProgress';
import { mountTitles, titleNews } from './titleSheet';

/** 開いた直後に、ステージの説明を出しておく時間。 */
const STAGE_MESSAGE_MS = 4000;

/** 狭いボタンに収まる名前。 */
const SHORT_NAME: Readonly<Record<FacilityKind, string>> = {
  ...FACILITY_NAME, pea: '豆', archer: 'どんぐり', cannon: 'かぼちゃ', frost: '霧吹き', thorn: 'バラ', ice: 'ミント', magic: '月見草',
};

/** ボタンを並べる順。特殊壁は、手に入れるまで隠しておく。 */
const TOOLS: readonly Tool[] = ['wall', ...TOWERS, ...SPECIAL_WALLS, 'upgrade', 'remove'];
const TOOL_ICON_SIZE = 22;

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`要素 #${id} が見つかりません`);
  return found;
}

/** 後から案内を出す関数と、庭のマップ。 */
export interface Panel {
  readonly show: (message: Message) => void;
  readonly map: StageMap;
  /** 庭の説明を、始まりと同じ長さだけ出す。 */
  readonly announceStage: () => void;
}

/** 上部の数値表示と下部の操作パネルを、ゲームの状態に結び付ける。opening は開いた直後の案内。progress はマップに出す庭の様子。waves は長く続けるモードの記録、titles は称号、long はマップでの選び方。onGuide は、マップで遊び方の案内を選び、その庭を始めた後に呼ぶ。onMap は、マップを開いたときに呼ぶ。 */
export function mountPanel(
  session: GameSession, cover: BoardCover, records: SavedRecords, waves: SavedWaves, titles: SavedTitles, progress: () => readonly StageProgress[], long: LongMode,
  opening: Message,
  onGuide: () => void,
  onMap: () => void,
): Panel {
  const app = element('app', HTMLElement);
  const text = (id: string) => element(id, HTMLElement);
  const button = (id: string) => element(id, HTMLButtonElement);
  const overlay = text('result');
  const rewards = text('rewards');
  const deltaBox = text('delta-box');
  const message = text('message');
  const title = text('result-title');
  const restart = button('restart');
  const speed = button('speed');
  const spells: readonly (readonly [SpellKind, HTMLButtonElement])[] = [
    ['meteor', button('spell-meteor')],
    ['blizzard', button('spell-blizzard')],
    ['tornado', button('spell-tornado')],
  ];
  const toolButtons = TOOLS.map((tool) => {
    const node = document.createElement('button');
    node.type = 'button';
    node.id = `tool-${tool}`;
    const label = document.createElement('small');
    if (tool === 'remove') {
      label.textContent = '返却';
      node.append(removeIcon(TOOL_ICON_SIZE), '撤去', label);
    } else if (tool === 'upgrade') {
      node.append(upgradeIcon(TOOL_ICON_SIZE), '強化', label);
    } else {
      node.append(facilityIcon(tool, TOOL_ICON_SIZE), SHORT_NAME[tool], label);
    }
    node.addEventListener('click', () => session.setTool(tool));
    return { tool, node, label };
  });
  text('tools').append(...toolButtons.map(({ node }) => node));

  const render = () => {
    const { state, tool, battle, phase } = session;
    const steps = stepCount(state.path);
    const change = state.stepDelta;
    app.dataset.phase = phase;

    text('castle-hp').textContent = String(session.castleHp);
    text('wave').textContent = String(session.waveNumber);
    text('wave-total').textContent = `/${session.stage.waves.length}`;
    text('stage-name').textContent = stageLabel(session);
    text('gold').textContent = String(state.gold + session.earnedGold);
    text('steps').textContent = String(steps);
    text('delta').textContent = change === null ? 'なし' : formatDelta(change);
    deltaBox.classList.toggle('none', change === null);
    deltaBox.classList.toggle('longer', change !== null && change > 0);
    deltaBox.classList.toggle('shorter', change !== null && change < 0);
    button('undo').disabled = state.history.length === 0;
    const owned = ownedSpecialWalls(state.facilities, state.stock);
    for (const { tool: kind, node, label } of toolButtons) {
      node.setAttribute('aria-pressed', String(kind === tool));
      if (kind === 'remove') continue;
      if (kind === 'upgrade') {
        label.textContent = upgradeLabel(state);
        const cost = cheapestUpgrade(state);
        node.classList.toggle('short', cost === null || state.gold < cost);
        continue;
      }
      node.hidden = isSpecialWall(kind) && !owned.includes(kind);
      label.textContent = priceLabel(state, kind);
      node.setAttribute('aria-label', `${FACILITY_NAME[kind]} ${label.textContent}`);
      // 押すと特徴と理由を出せるように、買えなくても無効にはしない。
      node.classList.toggle('short', !canAfford(state, kind));
    }

    const count = (kind: FacilityKind) => [...state.facilities.values()].filter((k) => k === kind).length;
    const specials = owned.map((kind) => `、${FACILITY_NAME[kind]}${count(kind)}個`).join('');
    const { rocks, ponds, beds } = state.field;
    const water = ponds?.size ?? 0;
    const terrain = `${rocks.size > water ? `岩${rocks.size - water}個、` : ''}${water ? `池${water}マス、` : ''}${beds.size ? `花壇${beds.size}マス、` : ''}`;
    const raised = state.levels.size ? `（うち${state.levels.size}基を強化済み）` : '';
    text('board').setAttribute(
      'aria-label',
      `${session.isLong ? '' : `${stageLabel(session)}、`}${session.stage.name}の盤面。${terrain}生け垣${count('wall')}個、豆の垣${count('pea')}個、どんぐり小屋${count('archer')}基、かぼちゃ砲${count('cannon')}基、霧吹きの塔${count('frost')}基${raised}${specials}、入口から温室まで${steps}歩`,
    );

    overlay.hidden = phase !== 'result' && phase !== 'reward';
    // 低い画面で、決着の紙をキーボードでもスクロールできるようにする。報酬選びでは、札だけを順に選ぶ。
    if (phase === 'result') overlay.tabIndex = 0;
    else overlay.removeAttribute('tabindex');
    renderRewards();
    renderWatched();
    if (!battle) return;
    text('remaining').textContent = String(remainingEnemies(battle));
    button('pause').textContent = session.paused ? '再開' : '停止';
    button('pause').classList.toggle('primary', session.paused);
    restart.disabled = !session.paused;
    restart.querySelector('small')!.textContent = session.paused ? 'Wave 1へ' : '停止中に押せます';
    const fast = session.speed === 2;
    speed.setAttribute('aria-pressed', String(fast));
    speed.querySelector('small')!.textContent = fast ? 'オン' : 'オフ';
    text('mana').textContent = String(session.mana);
    // 押すと理由を出せるように、MPが足りなくても無効にはしない。
    for (const [kind, node] of spells) {
      node.querySelector('small')!.textContent = `${spellCost(kind, state.field)}MP`;
      node.classList.toggle('short', !session.canCast(kind));
      node.setAttribute('aria-pressed', String(session.aiming === kind));
    }

    const won = battle.outcome === 'victory';
    title.textContent = !won ? '敗北…' : phase === 'reward'
      ? `Wave ${session.waveNumber} 防衛成功！ 報酬を選ぶ` : session.isLong ? `全${session.stage.waves.length}Wave 防衛！` : session.nextStage ? `${stageLabel(session)} クリア！` : '全ステージ クリア！';
    overlay.dataset.outcome = battle.outcome;
    // 庭をクリアしたらマップへ、負けたらもう一度を目立たせる。
    const toMap = button('to-map');
    // 長く続けるモードには、次のステージも星もない。
    const cleared = session.cleared && !session.isLong;
    toMap.classList.toggle('primary', cleared);
    toMap.textContent = cleared ? 'マップへ進む' : 'マップ';
    button('continue').classList.toggle('primary', !cleared);
    const stars = text('stars');
    stars.hidden = !cleared;
    text('star-rule').textContent = cleared ? STAR_RULE : '';
    if (cleared) {
      const count = starsOf(session.castleHp);
      stars.textContent = starMarks(count);
      stars.setAttribute('aria-label', `星${count}（3つまで）`);
    }
    text('record').textContent = phase !== 'result' ? '' : session.isLong
      ? wavesMessage(session.waveNumber - (won ? 0 : 1), waves.latest)
      : cleared ? recordMessage(session.castleHp, records.latest) : defeatMessage(session.waveNumber, records.best(session.stage.id));
    // 勝てば赤いリボンの勲章、負ければ灰色の温室を、紙に貼る。
    const rosette = text('rosette');
    rosette.hidden = phase !== 'result' || !won;
    rosette.querySelector('small')!.textContent = session.isLong ? '守ったWave' : '温室のHP';
    rosette.querySelector('b')!.textContent = String(session.isLong ? session.waveNumber : session.castleHp);
    ruin.hidden = phase !== 'result' || won;
    renderNews();
    text('seed').textContent = phase === 'result' ? `報酬の並びの番号：${session.seed}` : '';
  };

  /** 選んだ敵の名前と数値。盤面を隠さないように、上部の、防衛中に使わない数値の場所に出す。 */
  const watch = text('watch');
  let watchedKind: string | null = null;
  const renderWatched = () => {
    const { battle, watched } = session;
    watch.hidden = !battle || !watched;
    if (!battle || !watched) return;
    const { kind, name, hp, maxHp, speed, damage } = describeWatched(battle, watched);
    if (kind !== watchedKind) {
      watchedKind = kind;
      watch.querySelector('span')!.replaceChildren(enemyIcon(kind, 32));
      text('watch-name').textContent = name;
    }
    text('watch-hp').textContent = `${hp}/${maxHp}`;
    text('watch-ability').textContent = `毎秒${speed}マス　温室へ${damage}ダメージ`;
  };

  const ruin = text('ruin');
  ruin.append(greenhouseIcon(104));

  const news = text('title-news');
  const renderNews = () => {
    const { latest } = titles;
    const content = titleNews(latest);
    // 同じ知らせを読み上げ直さない。
    if (news.textContent === content) return;
    news.replaceChildren(...latest.slice(0, 3).map(({ id }) => potIcon(id, 'flower', 52)), ...(content ? [node('span', '', content)] : []));
  };

  /** 候補が変わったときだけ作り直す。押している途中のボタンを消さないため。 */
  let shown = '';
  const renderRewards = () => {
    const { offers } = session;
    if (offers.join() === shown) return;
    shown = offers.join();
    rewards.replaceChildren(...offers.map((id) => {
      const { name, effect } = describeReward(id, session);
      const card = document.createElement('button');
      card.type = 'button';
      card.dataset.reward = id;
      card.setAttribute('aria-label', `${name}。${effect}`);
      const tag = rewardTag(id, session);
      card.append(rewardIcon(id), node('span', 'price', node('b', '', tag.name), node('strong', '', tag.value), node('small', '', tag.note)));
      card.addEventListener('click', () => session.chooseReward(id));
      return card;
    }));
  };

  const line = new MessageLine(session, ({ text: content, rejected }) => {
    // 同じ文を読み上げ直さない。
    if (message.textContent !== content) message.textContent = content;
    // 敵の特徴と、特徴のある庭の説明は長いので、同じ高さの中に2行で出す。
    message.classList.toggle('detail', content.includes('\n') || content === watchedMessage(session));
    message.classList.toggle('rejected', rejected);
  });

  button('undo').addEventListener('click', () => session.dispatch({ type: 'undo' }));
  button('reset').addEventListener('click', () => session.dispatch({ type: 'reset' }));
  button('start').addEventListener('click', () => session.startBattle());
  button('pause').addEventListener('click', () => session.togglePause());
  speed.addEventListener('click', () => session.toggleSpeed());
  restart.addEventListener('click', () => session.retry());
  for (const [kind, node] of spells) {
    node.prepend(spellIcon(kind, 21));
    node.querySelector('span')!.textContent = SPELL_NAME[kind];
    node.addEventListener('click', () => session.toggleAim(kind));
  }
  button('continue').addEventListener('click', () => session.retry());

  // 各ボタンに届く前に止めるため、上部の表示、パネル、報酬の全体で先に受け取る。
  const guard = new PhaseGuard();
  for (const area of [text('hud'), text('panel'), overlay]) {
    area.addEventListener(
      'click',
      (event) => {
        const now = performance.now();
        // 決着の直前からの連打で、結果を見ないうちに「もう一度」やマップへ進まないように、止まるまで受け付けない。
        const accepted = session.phase === 'result' ? guard.acceptsAfterPause(now) : guard.accepts(now);
        if (!accepted) event.stopPropagation();
      },
      { capture: true },
    );
  }

  session.subscribe((event) => {
    if (event.type === 'watch') {
      renderWatched();
      line.onEvent(event);
      return;
    }
    const phase = app.dataset.phase;
    render();
    if (app.dataset.phase !== phase) guard.phaseChanged(performance.now());
    line.onEvent(event);
  });

  mountEnemySheet(session, {
    opener: button('enemies'), sheet: text('enemy-sheet'), list: text('enemy-list'),
    close: button('enemy-close'), title: text('enemy-title'),
  }, cover);
  const announce = (message: Message) => line.showFor(message, STAGE_MESSAGE_MS);
  const announceStage = () => announce({ text: stageMessage(session), rejected: false });
  const renderTitles = mountTitles(titles);
  const map = mountStageMap(session, progress, long, {
    opener: button('stages'), map: text('map'), close: button('map-close'), guide: button('map-guide'), resume: button('map-resume'), list: text('map-list'), body: text('map-body'), longBox: text('map-long'),
    confirm: text('map-confirm'),
    onOpen: () => {
      renderTitles();
      onMap();
    },
    onClose: (launched) => {
      guard.phaseChanged(performance.now());
      // 開いた直後の案内は、マップに隠れている間に消えているので、もう一度出す。
      // 途中保存ができない警告は、庭の説明や再開の案内より優先する。
      if (launched) announce(opening.rejected ? opening : { text: resumeMessage(session), rejected: false });
    },
    onGuide,
    onStay: () => { if (!session.inProgress) announceStage(); },
  }, cover);
  button('to-map').addEventListener('click', () => map.open());

  render();
  announce(opening);
  return { show: (message) => line.show(message), map, announceStage };
}
