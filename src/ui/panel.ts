import { stepCount } from '../core/path';
import type { BuildMode, GameSession } from '../core/session';
import { describeEvent, formatDelta, modeMessage } from './messages';

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`要素 #${id} が見つかりません`);
  return found;
}

/** 上部の数値表示と下部の操作パネルを、ゲームの状態に結び付ける。 */
export function mountPanel(session: GameSession): void {
  const gold = element('gold', HTMLElement);
  const steps = element('steps', HTMLElement);
  const delta = element('delta', HTMLElement);
  const deltaBox = element('delta-box', HTMLElement);
  const board = element('board', HTMLElement);
  const message = element('message', HTMLElement);
  const undo = element('undo', HTMLButtonElement);
  const reset = element('reset', HTMLButtonElement);
  const modeButtons: Record<BuildMode, HTMLButtonElement> = {
    build: element('mode-build', HTMLButtonElement),
    remove: element('mode-remove', HTMLButtonElement),
  };

  const render = () => {
    const { state, mode } = session;
    const change = state.stepDelta;
    gold.textContent = String(state.gold);
    steps.textContent = String(stepCount(state.path));
    delta.textContent = change === null ? 'なし' : formatDelta(change);
    deltaBox.classList.toggle('none', change === null);
    deltaBox.classList.toggle('longer', change !== null && change > 0);
    deltaBox.classList.toggle('shorter', change !== null && change < 0);
    undo.disabled = state.history.length === 0;
    modeButtons.build.setAttribute('aria-pressed', String(mode === 'build'));
    modeButtons.remove.setAttribute('aria-pressed', String(mode === 'remove'));
    board.setAttribute(
      'aria-label',
      `盤面。石壁${state.walls.size}個、入口から城まで${stepCount(state.path)}歩`,
    );
  };

  modeButtons.build.addEventListener('click', () => session.setMode('build'));
  modeButtons.remove.addEventListener('click', () => session.setMode('remove'));
  undo.addEventListener('click', () => session.dispatch({ type: 'undo' }));
  reset.addEventListener('click', () => session.dispatch({ type: 'reset' }));

  session.subscribe((event) => {
    render();
    message.textContent = describeEvent(event);
    message.classList.toggle('rejected', event.outcome?.result.ok === false);
  });

  render();
  message.textContent = modeMessage(session.mode);
}
