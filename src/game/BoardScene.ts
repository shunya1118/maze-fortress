import * as Phaser from 'phaser';
import { ARCHER } from '../core/battle';
import { FixedStepClock } from '../core/clock';
import type { RejectReason } from '../core/game';
import { cellIndex, sameCell, type Cell } from '../core/grid';
import type { GameSession, SessionEvent } from '../core/session';
import { formatDelta } from '../ui/messages';
import { BattleView } from './BattleView';
import { drawBoard } from './boardArt';
import { cellCenter, computeBoardLayout, pointToCell, type BoardLayout, type Point } from './boardLayout';
import { TapGesture, type PointerInput } from './tapGesture';

const TEXTURE_KEY = 'board';
const ARROW_CELLS_PER_SECOND = 0.8;
const COLOR = { arrow: 0x8a5a22, ok: 0x1d5fa8, ng: 0xb3261e, outline: 0x3d3020 };

/** 盤面上に短く出す拒否理由。載っていない理由は下部の文だけで伝える。 */
const SHORT_REASON: Partial<Record<RejectReason, string>> = {
  blocked: '封鎖になる',
  'insufficient-gold': '資金不足',
};

/** 盤面の描画、マスへのタップ・マウス操作、戦闘の時間進行を担当する。 */
export class BoardScene extends Phaser.Scene {
  readonly #session: GameSession;
  readonly #reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  #layout: BoardLayout = computeBoardLayout(1, 1);
  #board!: Phaser.GameObjects.Image;
  #arrows!: Phaser.GameObjects.Graphics;
  #overlay!: Phaser.GameObjects.Graphics;
  #tag!: Phaser.GameObjects.Text;
  readonly #clock = new FixedStepClock();
  #battleView!: BattleView;
  readonly #gesture = new TapGesture();
  #hovered: Cell | null = null;
  #popup: Phaser.GameObjects.Text | null = null;

  constructor(session: GameSession) {
    super('board');
    this.#session = session;
  }

  create(): void {
    this.textures.createCanvas(TEXTURE_KEY, this.scale.width, this.scale.height);
    this.#board = this.add.image(0, 0, TEXTURE_KEY).setOrigin(0);
    this.#arrows = this.add.graphics();
    this.#battleView = new BattleView(this);
    this.#overlay = this.add.graphics().setDepth(3);
    this.#tag = this.#createLabel().setVisible(false);
    this.#relayout();

    this.input.on('pointerdown', this.#onDown, this);
    this.input.on('pointermove', this.#onMove, this);
    this.input.on('pointerup', this.#onUp, this);
    this.input.on('pointerupoutside', this.#cancelPointer, this);
    this.input.on('gameout', this.#cancelPointer, this);
    this.scale.on('resize', this.#relayout, this);
    this.game.events.on(Phaser.Core.Events.BLUR, this.#abandonPointers, this);
    this.game.events.on(Phaser.Core.Events.HIDDEN, this.#onHidden, this);
    this.game.events.on(Phaser.Core.Events.VISIBLE, this.#onVisible, this);
    const unsubscribe = this.#session.subscribe((event) => this.#onSessionEvent(event));
    this.events.once('shutdown', () => {
      unsubscribe();
      this.scale.off('resize', this.#relayout, this);
      this.game.events.off(Phaser.Core.Events.BLUR, this.#abandonPointers, this);
      this.game.events.off(Phaser.Core.Events.HIDDEN, this.#onHidden, this);
      this.game.events.off(Phaser.Core.Events.VISIBLE, this.#onVisible, this);
    });
  }

  override update(time: number, delta: number): void {
    if (this.#session.battle) this.#updateBattle(delta);
    else this.#drawArrows(this.#reducedMotion.matches ? 0.5 : ((time / 1000) * ARROW_CELLS_PER_SECOND) % 1);
  }

  /** 経過時間を固定刻みに直して計算を進め、最後の状態だけを描く。 */
  #updateBattle(delta: number): void {
    if (this.#clock.suspended) return;
    for (let ticks = this.#clock.advance(delta); ticks > 0; ticks--) {
      if (this.#session.battle?.outcome !== 'fighting') break;
      this.#session.tickBattle();
      this.#battleView.addShots(this.#session.battle.shots);
    }
    const battle = this.#session.battle;
    if (!battle) return;
    const fraction = battle.outcome === 'fighting' ? this.#clock.fraction : 0;
    this.#battleView.draw(this.#layout, battle, fraction, delta, !this.#reducedMotion.matches);
  }

  #onDown(pointer: Phaser.Input.Pointer): void {
    this.#gesture.down(this.#toInput(pointer));
    this.#syncPreview();
  }

  #onMove(pointer: Phaser.Input.Pointer): void {
    this.#gesture.move(this.#toInput(pointer));
    this.#syncPreview();
  }

  #onUp(pointer: Phaser.Input.Pointer): void {
    const tapped = this.#gesture.up(this.#toInput(pointer));
    this.#syncPreview();
    // 決着後は結果の表示を残す。戦闘中のタップは、変更できない理由を出すために通す。
    const { battle } = this.#session;
    if (tapped && (!battle || battle.outcome === 'fighting')) this.#session.tapCell(tapped);
  }

  #cancelPointer(): void {
    this.#gesture.cancel();
    this.#syncPreview();
  }

  /**
   * アプリの切り替えなどでフォーカスを失うと、離した通知が届かないことがある。
   * 押下が残って次の操作が無視されないように、Phaser側の状態も含めて解除する。
   */
  #abandonPointers(): void {
    this.#cancelPointer();
    this.input.resetPointers();
  }

  /** 隠れている間は、描画の呼び出しが続く環境でも戦闘を進めない。 */
  #onHidden(): void {
    this.#abandonPointers();
    this.#clock.suspend();
  }

  #onVisible(): void {
    this.#clock.resume();
  }

  #toInput(pointer: Phaser.Input.Pointer): PointerInput {
    const { id, button, wasTouch, wasCanceled } = pointer;
    return { id, button, wasTouch, wasCanceled, cell: pointToCell(this.#layout, pointer) };
  }

  /** ポインターが動くたびに描き直さないよう、予告するマスが変わったときだけ更新する。 */
  #syncPreview(): void {
    const cell = this.#gesture.previewCell;
    const current = this.#hovered;
    if (cell === current || (cell && current && sameCell(cell, current))) return;
    this.#hovered = cell;
    this.#drawPreview();
  }

  #onSessionEvent(event: SessionEvent): void {
    if (event.type === 'battle') {
      this.#onBattleEvent();
      return;
    }
    if (event.type === 'tool') {
      this.#cancelPointer();
      return;
    }
    const { before, after, action, result } = event;
    // 押している間に戻す・リセットが行われたら、離しても確定させない。
    if (!('cell' in action)) this.#cancelPointer();
    if (before !== after) this.#redrawBoard();
    this.#drawPreview();
    // 古い結果が残って見えないように、盤面上に出す結果は常に最新の1件だけにする。
    this.#clearPopup();
    if (!('cell' in action)) return;
    if (!result.ok) this.#showPopup(action.cell, '✕', '#b3261e');
    else if (after.stepDelta) this.#showPopup(action.cell, `${formatDelta(after.stepDelta)}歩`, '#1d5fa8');
  }

  /** 開始と復帰のときだけ表示を切り替える。撃破などの途中経過では何もしない。 */
  #onBattleEvent(): void {
    const { battle } = this.#session;
    if (battle && battle.tick > 0) return;
    this.#cancelPointer();
    this.#clearPopup();
    this.#clock.reset();
    this.#battleView.clear();
    this.#arrows.clear();
  }

  #relayout(): void {
    const { width, height } = this.scale;
    this.#layout = computeBoardLayout(width, height);
    this.#gesture.cancel();
    this.#hovered = null;
    this.#clearPopup();
    this.#texture().setSize(width, height);
    this.#board.setTexture(TEXTURE_KEY).setDisplaySize(width, height);
    this.#battleView.relayout(this.#layout);
    this.#redrawBoard();
    this.#drawPreview();
  }

  #texture(): Phaser.Textures.CanvasTexture {
    return this.textures.get(TEXTURE_KEY) as Phaser.Textures.CanvasTexture;
  }

  #redrawBoard(): void {
    const texture = this.#texture();
    const { facilities, path } = this.#session.state;
    drawBoard(texture.context, this.#layout, facilities, path);
    texture.refresh();
  }

  /** 経路に沿って進む矢印。offset は0から1で、1マス分の進み具合を表す。 */
  #drawArrows(offset: number): void {
    const { path } = this.#session.state;
    const size = this.#layout.cellSize * 0.13;
    this.#arrows.clear().lineStyle(this.#layout.cellSize * 0.08, COLOR.arrow, 0.85);
    for (let i = 0; i < path.length - 1; i++) {
      const from = cellCenter(this.#layout, path[i]!);
      const to = cellCenter(this.#layout, path[i + 1]!);
      const dx = Math.sign(to.x - from.x);
      const dy = Math.sign(to.y - from.y);
      const tip = {
        x: from.x + (to.x - from.x) * offset + dx * size * 0.5,
        y: from.y + (to.y - from.y) * offset + dy * size * 0.5,
      };
      this.#arrows.beginPath();
      this.#arrows.moveTo(tip.x - (dx + dy) * size, tip.y - (dy + dx) * size);
      this.#arrows.lineTo(tip.x, tip.y);
      this.#arrows.lineTo(tip.x - (dx - dy) * size, tip.y - (dy - dx) * size);
      this.#arrows.strokePath();
    }
  }

  /** 確定前に、置いた（撤去した）場合の結果を盤面に示す。 */
  #drawPreview(): void {
    this.#overlay.clear();
    this.#tag.setVisible(false);
    const cell = this.#hovered;
    // 防衛中は配置を変えられないので、予告も出さない。
    if (!cell || this.#session.battle) return;

    const { cellSize: s } = this.#layout;
    const center = cellCenter(this.#layout, cell);
    const result = this.#session.preview(cell);
    const { tool } = this.#session;
    const placingArcher = tool === 'archer' && result.ok;
    if (placingArcher || this.#session.state.facilities.get(cellIndex(cell)) === 'archer') {
      this.#drawRange(center);
    }
    if (!result.ok) {
      const reason = SHORT_REASON[result.reason];
      this.#strokeCell(center, reason ? COLOR.ng : COLOR.outline);
      if (!reason) return;
      const r = s * 0.25;
      this.#overlay.lineStyle(s * 0.12, COLOR.ng, 1);
      this.#overlay.lineBetween(center.x - r, center.y - r, center.x + r, center.y + r);
      this.#overlay.lineBetween(center.x + r, center.y - r, center.x - r, center.y + r);
      this.#showTag(center, reason);
      return;
    }

    const next = result.state;
    const current = this.#session.state.path;
    const pathChanged =
      next.path.length !== current.length || next.path.some((c, i) => !sameCell(c, current[i]!));
    if (pathChanged) {
      this.#overlay.fillStyle(COLOR.ok, 0.85);
      for (const step of next.path) {
        const point = cellCenter(this.#layout, step);
        this.#overlay.fillCircle(point.x, point.y, s * 0.12);
      }
    }
    if (tool !== 'remove') {
      this.#overlay.fillStyle(tool === 'archer' ? 0xc4503a : 0x8d8a7e, 0.75);
      this.#overlay.fillRect(center.x - s * 0.44, center.y - s * 0.44, s * 0.88, s * 0.88);
    }
    this.#strokeCell(center, COLOR.ok);
    this.#showTag(center, `${formatDelta(next.stepDelta ?? 0)}歩`);
  }

  /** 弓塔が届く範囲。敵の中心がこの円に入ると攻撃する。 */
  #drawRange({ x, y }: Point): void {
    const s = this.#layout.cellSize;
    this.#overlay.fillStyle(0xfff3b0, 0.3).fillCircle(x, y, ARCHER.range * s);
    this.#overlay.lineStyle(s * 0.06, 0x8a5a22, 0.9).strokeCircle(x, y, ARCHER.range * s);
  }

  #strokeCell({ x, y }: Point, color: number): void {
    const s = this.#layout.cellSize;
    this.#overlay.lineStyle(s * 0.09, color, 1).strokeRect(x - s / 2, y - s / 2, s, s);
  }

  /** 指で隠れないようにマスの上へ出す。上端の行では下へ出す。 */
  #showTag(center: Point, text: string): void {
    const s = this.#layout.cellSize;
    const above = center.y - s * 1.6;
    this.#tag.setText(text);
    this.#placeLabel(this.#tag, center.x, above > s * 0.5 ? above : center.y + s * 1.6);
    this.#tag.setVisible(true);
  }

  /** 操作したマスを隠さないように、その上へ短く結果を出す。 */
  #showPopup(cell: Cell, text: string, color: string): void {
    const s = this.#layout.cellSize;
    const center = cellCenter(this.#layout, cell);
    const label = this.#createLabel().setText(text).setBackgroundColor(color);
    this.#placeLabel(label, center.x, Math.max(center.y - s, s * 0.5));
    this.#popup = label;
    this.tweens.add({
      targets: label,
      y: this.#reducedMotion.matches ? label.y : Math.max(label.y - s * 0.6, s * 0.5),
      alpha: { from: 1, to: 0 },
      ease: 'Cubic.easeIn',
      duration: 900,
      onComplete: () => {
        if (this.#popup === label) this.#clearPopup();
      },
    });
  }

  #clearPopup(): void {
    if (!this.#popup) return;
    this.tweens.killTweensOf(this.#popup);
    this.#popup.destroy();
    this.#popup = null;
  }

  #createLabel(): Phaser.GameObjects.Text {
    return this.add
      .text(0, 0, '', { color: '#ffffff', backgroundColor: '#1d5fa8', fontStyle: 'bold' })
      .setOrigin(0.5)
      .setDepth(4);
  }

  /** 文字の大きさを今のマスに合わせ、左右にはみ出さない位置へ置く。 */
  #placeLabel(label: Phaser.GameObjects.Text, x: number, y: number): void {
    const s = this.#layout.cellSize;
    label.setFontSize(Math.round(s * 0.5)).setPadding(s * 0.18, s * 0.1);
    const half = label.width / 2;
    label.setPosition(Phaser.Math.Clamp(x, half, Math.max(half, this.#layout.width - half)), y);
  }
}
