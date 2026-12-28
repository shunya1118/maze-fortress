import type { SpellKind } from '../core/battle';
import {
  isSpecialWall, isTower, ownedSpecialWalls, type FacilityKind, type SpecialWall, type TowerKind,
} from '../core/facility';
import { stepCount } from '../core/path';
import type { GameSession, Tool } from '../core/session';
import { WAVES } from '../core/waves';
import {
  FACILITY_NAME, currentMessage, describeEvent, isPassing, describeReward, formatDelta, nextFacility, priceLabel, spellCost, toolMessage, type Message,
} from './messages';
import { PhaseGuard } from './phaseGuard';

/** 魔法の結果などを出しておく時間。その後は、今の状況を伝える文に戻す。 */
const PASSING_MS = 2000;

/** 狭いボタンに収まる名前。 */
const SHORT_NAME: Readonly<Record<FacilityKind, string>> = {
  ...FACILITY_NAME, frost: '氷塔', thorn: '棘壁', ice: '氷壁', magic: '魔壁',
};

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`要素 #${id} が見つかりません`);
  return found;
}

/** 上部の数値表示と下部の操作パネルを、ゲームの状態に結び付ける。 */
export function mountPanel(session: GameSession): void {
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
  const toolButtons = {
    wall: button('tool-wall'),
    remove: button('tool-remove'),
  };
  const special = button('tool-special');
  /** 特殊壁のボタンが受け持っている種類。最後に選んだか、もらったもの。 */
  let specialKind: SpecialWall = 'thorn';
  const tower = button('tool-tower');
  /** 塔のボタンが受け持っている種類。最後に選んだもの。 */
  let towerKind: TowerKind = 'archer';
  const showKind = (node: HTMLButtonElement, kind: FacilityKind) => {
    node.setAttribute('aria-pressed', String(kind === session.tool));
    node.querySelector('span')!.textContent = SHORT_NAME[kind];
    node.querySelector('small')!.textContent = priceLabel(session.state, kind);
  };

  const render = () => {
    const { state, tool, battle, phase } = session;
    const steps = stepCount(state.path);
    const change = state.stepDelta;
    app.dataset.phase = phase;

    text('castle-hp').textContent = String(session.castleHp);
    text('wave').textContent = String(session.waveNumber);
    text('gold').textContent = String(state.gold + session.earnedGold);
    text('steps').textContent = String(steps);
    text('delta').textContent = change === null ? 'なし' : formatDelta(change);
    deltaBox.classList.toggle('none', change === null);
    deltaBox.classList.toggle('longer', change !== null && change > 0);
    deltaBox.classList.toggle('shorter', change !== null && change < 0);
    button('undo').disabled = state.history.length === 0;
    for (const [key, node] of Object.entries(toolButtons)) {
      node.setAttribute('aria-pressed', String(key === tool));
      if (key !== 'remove') node.querySelector('small')!.textContent = priceLabel(state, key as FacilityKind);
    }

    // 特殊壁は、報酬でもらった後だけ選べる。種類が増えても押しやすい幅を保つため、1つのボタンで切り替える。
    const owned = ownedSpecialWalls(state.facilities, state.stock);
    if (isSpecialWall(tool)) specialKind = tool;
    else if (!owned.includes(specialKind)) specialKind = owned[0] ?? specialKind;
    special.hidden = owned.length === 0;
    special.classList.toggle('switchable', owned.length > 1);
    showKind(special, specialKind);
    if (isTower(tool)) towerKind = tool;
    showKind(tower, towerKind);

    const count = (kind: FacilityKind) => [...state.facilities.values()].filter((k) => k === kind).length;
    const specials = owned.map((kind) => `、${FACILITY_NAME[kind]}${count(kind)}個`).join('');
    text('board').setAttribute(
      'aria-label',
      `盤面。石壁${count('wall')}個、弓塔${count('archer')}基、砲塔${count('cannon')}基、氷結塔${count('frost')}基${specials}、入口から城まで${steps}歩`,
    );

    overlay.hidden = phase !== 'result' && phase !== 'reward';
    renderRewards();
    if (!battle) return;
    text('remaining').textContent = String(battle.wave.spawns.length - battle.kills - battle.leaks);
    button('pause').textContent = session.paused ? '再開' : '停止';
    button('pause').classList.toggle('primary', session.paused);
    restart.disabled = !session.paused;
    restart.querySelector('small')!.textContent = session.paused ? 'W1へ' : '停止中に';
    const fast = session.speed === 2;
    speed.setAttribute('aria-pressed', String(fast));
    speed.querySelector('small')!.textContent = fast ? 'オン' : 'オフ';
    text('mana').textContent = String(session.mana);
    // 押すと理由を出せるように、MPが足りなくても無効にはしない。
    for (const [kind, node] of spells) {
      node.classList.toggle('short', !session.canCast(kind));
      node.setAttribute('aria-pressed', String(session.aiming === kind));
    }

    const won = battle.outcome === 'victory';
    title.textContent = !won ? '敗北…' : phase === 'reward'
      ? `Wave ${session.waveNumber} 防衛成功！ 報酬を選ぶ` : '城を守り切った！';
    overlay.dataset.outcome = battle.outcome;
    text('seed').textContent = phase === 'result' ? `報酬の並びの番号：${session.seed}` : '';
  };

  /** 候補が変わったときだけ作り直す。押している途中のボタンを消さないため。 */
  let shown = '';
  const renderRewards = () => {
    const { offers, stats } = session;
    if (offers.join() === shown) return;
    shown = offers.join();
    rewards.replaceChildren(...offers.map((id) => {
      const { name, effect } = describeReward(id, stats);
      const card = document.createElement('button');
      card.type = 'button';
      card.dataset.reward = id;
      const small = document.createElement('small');
      small.textContent = effect;
      card.append(name, small);
      card.addEventListener('click', () => session.chooseReward(id));
      return card;
    }));
  };

  let passing = 0;
  const show = ({ text: content, rejected }: Message) => {
    window.clearTimeout(passing);
    message.textContent = content;
    message.classList.toggle('rejected', rejected);
  };

  for (const [key, node] of Object.entries(toolButtons)) {
    node.addEventListener('click', () => session.setTool(key as Tool));
  }
  /** 1回目で選び、もう一度押すと次の種類に切り替える。 */
  const select = (kind: FacilityKind) =>
    session.setTool(session.tool === kind ? nextFacility(session.state, kind) : kind);
  tower.addEventListener('click', () => select(towerKind));
  special.addEventListener('click', () => select(specialKind));
  button('undo').addEventListener('click', () => session.dispatch({ type: 'undo' }));
  button('reset').addEventListener('click', () => session.dispatch({ type: 'reset' }));
  button('start').addEventListener('click', () => session.startBattle());
  button('pause').addEventListener('click', () => session.togglePause());
  speed.addEventListener('click', () => session.toggleSpeed());
  restart.addEventListener('click', () => session.retry());
  for (const [kind, node] of spells) {
    node.querySelector('small')!.textContent = `${spellCost(kind)}MP`;
    node.addEventListener('click', () => session.toggleAim(kind));
  }
  button('continue').addEventListener('click', () => session.retry());

  // 各ボタンに届く前に止めるため、パネルと報酬の全体で先に受け取る。
  const guard = new PhaseGuard();
  for (const area of [text('panel'), overlay]) {
    area.addEventListener(
      'click',
      (event) => {
        if (!guard.accepts(performance.now())) event.stopPropagation();
      },
      { capture: true },
    );
  }

  session.subscribe((event) => {
    const phase = app.dataset.phase;
    if (event.type === 'scene' && event.change === 'next' && isSpecialWall(event.reward)) specialKind = event.reward;
    render();
    if (app.dataset.phase !== phase) guard.phaseChanged(performance.now());
    // MPの数値だけの変化では、読んでいる文を消さない。
    if (event.type === 'mana') return;
    show(describeEvent(session, event));
    if (isPassing(session, event)) {
      passing = window.setTimeout(() => show({ text: currentMessage(session), rejected: false }), PASSING_MS);
    }
  });

  text('wave-total').textContent = `/${WAVES.length}`;
  render();
  show({ text: toolMessage(session.state, session.tool), rejected: false });
}
