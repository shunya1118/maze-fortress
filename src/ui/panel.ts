import { MANA_UNITS, MAX_MANA } from '../core/battle';
import { stepCount } from '../core/path';
import type { GameSession, Tool } from '../core/session';
import { WAVES } from '../core/waves';
import { PhaseGuard } from './phaseGuard';
import { describeEvent, formatDelta, toolMessage, type Message } from './messages';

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
  const deltaBox = text('delta-box');
  const message = text('message');
  const result = text('result');
  const proceed = button('continue');
  const restart = button('restart');
  const speed = button('speed');
  const meteor = button('meteor');
  const toolButtons: Record<Tool, HTMLButtonElement> = {
    wall: button('tool-wall'),
    archer: button('tool-archer'),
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
    }

    const facilities = [...state.facilities.values()];
    const walls = facilities.filter((kind) => kind === 'wall').length;
    text('board').setAttribute(
      'aria-label',
      `盤面。石壁${walls}個、弓塔${facilities.length - walls}基、入口から城まで${steps}歩`,
    );

    result.hidden = phase !== 'result';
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
    const cleared = won && session.isLastWave;
    result.textContent = cleared ? '城を守り切った！' : won ? `Wave ${session.waveNumber} 防衛成功！` : '敗北…';
    result.dataset.outcome = battle.outcome;
    proceed.textContent = won && !cleared ? '次のWaveの準備へ' : 'もう一度（Wave 1から）';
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
  proceed.addEventListener('click', () => {
    if (session.battle?.outcome === 'victory' && !session.isLastWave) session.nextWave();
    else session.retry();
  });

  // 各ボタンに届く前に止めるため、パネル全体で先に受け取る。
  const guard = new PhaseGuard();
  text('panel').addEventListener(
    'click',
    (event) => {
      if (!guard.accepts(performance.now())) event.stopPropagation();
    },
    { capture: true },
  );

  session.subscribe((event) => {
    const phase = app.dataset.phase;
    render();
    if (app.dataset.phase !== phase) guard.phaseChanged(performance.now());
    // MPの数値だけの変化では、読んでいる文を消さない。
    if (event.type !== 'mana') show(describeEvent(session, event));
  });

  text('wave-total').textContent = `/${WAVES.length}`;
  render();
  show({ text: toolMessage(session.tool), rejected: false });
}
