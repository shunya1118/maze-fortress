import { MANA_UNITS, MAX_MANA } from '../core/battle';
import type { FacilityKind } from '../core/facility';
import { stepCount } from '../core/path';
import type { GameSession, Tool } from '../core/session';
import { WAVES } from '../core/waves';
import {
  describeEvent, describeReward, formatDelta, priceLabel, toolMessage, type Message,
} from './messages';
import { PhaseGuard } from './phaseGuard';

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
  const meteor = button('meteor');
  const toolButtons: Record<Tool, HTMLButtonElement> = {
    wall: button('tool-wall'),
    archer: button('tool-archer'),
    thorn: button('tool-thorn'),
    remove: button('tool-remove'),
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

    const count = (kind: FacilityKind) => [...state.facilities.values()].filter((k) => k === kind).length;
    // 棘の壁は、報酬でもらった後だけ選べる。
    toolButtons.thorn.hidden = state.stock.thorn + count('thorn') === 0;
    text('board').setAttribute(
      'aria-label',
      `盤面。石壁${count('wall')}個、弓塔${count('archer')}基、棘の壁${count('thorn')}個、入口から城まで${steps}歩`,
    );

    overlay.hidden = phase !== 'result' && phase !== 'reward';
    renderRewards();
    if (!battle) return;
    text('remaining').textContent = String(battle.wave.count - battle.kills - battle.leaks);
    button('pause').textContent = session.paused ? '再開' : '停止';
    button('pause').classList.toggle('primary', session.paused);
    restart.disabled = !session.paused;
    restart.querySelector('small')!.textContent = session.paused ? 'Wave 1へ' : '停止中に';
    const fast = session.speed === 2;
    speed.setAttribute('aria-pressed', String(fast));
    speed.querySelector('small')!.textContent = fast ? 'オン' : 'オフ';
    text('mana').textContent = String(session.mana);
    text('mana-bar').style.width = `${(session.mana * MANA_UNITS * 100) / MAX_MANA}%`;
    // 押すと理由を出せるように、MPが足りなくても無効にはしない。
    meteor.classList.toggle('short', !session.canCast);
    meteor.setAttribute('aria-pressed', String(session.aiming));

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

  const show = ({ text: content, rejected }: Message) => {
    message.textContent = content;
    message.classList.toggle('rejected', rejected);
  };

  for (const [key, node] of Object.entries(toolButtons)) {
    node.addEventListener('click', () => session.setTool(key as Tool));
  }
  button('undo').addEventListener('click', () => session.dispatch({ type: 'undo' }));
  button('reset').addEventListener('click', () => session.dispatch({ type: 'reset' }));
  button('start').addEventListener('click', () => session.startBattle());
  button('pause').addEventListener('click', () => session.togglePause());
  speed.addEventListener('click', () => session.toggleSpeed());
  restart.addEventListener('click', () => session.retry());
  meteor.addEventListener('click', () => session.toggleAim());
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
    render();
    if (app.dataset.phase !== phase) guard.phaseChanged(performance.now());
    // MPの数値だけの変化では、読んでいる文を消さない。
    if (event.type !== 'mana') show(describeEvent(session, event));
  });

  text('wave-total').textContent = `/${WAVES.length}`;
  render();
  show({ text: toolMessage(session.state, session.tool), rejected: false });
}
