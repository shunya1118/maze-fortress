import * as Phaser from 'phaser';
import type { GameSession } from '../core/session';
import type { GameSounds } from '../audio/gameSounds';
import type { BoardCover } from '../ui/boardCover';
import type { MotionSetting } from '../ui/motionSetting';
import type { Tutorial } from '../ui/tutorial';
import { BoardScene } from './BoardScene';

/** 端末の実ピクセルに合わせた大きさと、CSS上の大きさへ戻す倍率を求める。 */
function measure(container: HTMLElement) {
  const ratio = window.devicePixelRatio || 1;
  return {
    width: Math.max(1, Math.round(container.clientWidth * ratio)),
    height: Math.max(1, Math.round(container.clientHeight * ratio)),
    zoom: 1 / ratio,
  };
}

export function createBoard(
  container: HTMLElement, session: GameSession, cover: BoardCover, tutorial: Pick<Tutorial, 'mark'>, motion: Pick<MotionSetting, 'reduced'>,
  sounds: Pick<GameSounds, 'update'>,
): Phaser.Game {
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: container,
    backgroundColor: '#a5cd8a',
    banner: false,
    // 音は src/audio/ で鳴らす。
    audio: { noAudio: true },
    scale: { mode: Phaser.Scale.NONE, ...measure(container) },
    scene: new BoardScene(session, cover, tutorial, motion, sounds),
  });

  // 画面回転、ウィンドウ変更、アドレスバーの伸縮で盤面領域が変わるたびに合わせ直す。
  new ResizeObserver(() => {
    const { width, height, zoom } = measure(container);
    if (width === game.scale.width && height === game.scale.height && zoom === game.scale.zoom) return;
    // 順序が大事。resizeは倍率1のときCSS上の大きさを更新しないので、後のsetZoomで確定させる。
    game.scale.resize(width, height);
    game.scale.setZoom(zoom);
  }).observe(container);

  return game;
}
