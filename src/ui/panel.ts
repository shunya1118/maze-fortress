import { CASTLE_MAX_HP, WAVE } from '../core/battle';
import { stepCount } from '../core/path';
import type { GameSession, Tool } from '../core/session';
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
  const back = button('back');
  const toolButtons: Record<Tool, HTMLButtonElement> = {
    wall: button('tool-wall'),
    archer: button('tool-archer'),
    remove: button('tool-remove'),
  };

  const render = () => {
    const { state, tool, battle } = session;
    const steps = stepCount(state.path);
    const change = state.stepDelta;
    app.dataset.phase = battle ? 'battle' : 'build';

    text('castle-hp').textContent = String(battle?.castleHp ?? CASTLE_MAX_HP);
    text('gold').textContent = String(state.gold);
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

    const finished = battle !== null && battle.outcome !== 'fighting';
    result.hidden = !finished;
    if (!battle) return;
    text('remaining').textContent = String(WAVE.count - battle.kills - battle.leaks);
    text('kills').textContent = String(battle.kills);
    text('leaks').textContent = String(battle.leaks);
    result.textContent = battle.outcome === 'victory' ? '防衛成功！' : '敗北…';
    result.dataset.outcome = battle.outcome;
    back.textContent = finished ? '配置を見直す' : '中断して建設に戻る';
    back.classList.toggle('primary', finished);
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
  back.addEventListener('click', () => session.returnToBuild());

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
    show(describeEvent(session, event));
  });

  render();
  show({ text: toolMessage(session.tool), rejected: false });
}
