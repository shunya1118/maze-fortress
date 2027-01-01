import * as Phaser from 'phaser';
import { SPELLS, effectRange } from '../core/battle';
import type { FacilityKind } from '../core/facility';
import type { ActionResult } from '../core/game';
import { OPEN_FIELD, cellIndex, sameCell, type Cell } from '../core/grid';
import type { GameSession, SessionEvent } from '../core/session';
import type { GameSounds } from '../audio/gameSounds';
import type { BoardCover } from '../ui/boardCover';
import { formatDelta, nextUpgrade, previewReason } from '../ui/messages';
import type { MotionSetting } from '../ui/motionSetting';
import type { Tutorial } from '../ui/tutorial';
import { BattleView, SPELL_COLOR } from './BattleView';
import { BoardPainter } from './boardArt';
import { cellCenter, computeBoardLayout, pointToCell, pointToGrid, sameLayout, type BoardLayout, type Point } from './boardLayout';
import { previewMarks } from './previewMarks';
import { ShownOffset } from './shownOffset';
import { STAGE_THEME, type StageTheme } from './stageTheme';
import { besideColumn, tagRow } from './tagPosition';
import { TapGesture, upgradedCells, type PointerInput } from './tapGesture';

const TEXTURE_KEY = 'board';
const ARROW_CELLS_PER_SECOND = 0.8;
const COLOR = { arrow: 0x8a5a22, ok: 0x1d5fa8, ng: 0xb3261e, outline: 0x3d3020, guide: 0xffd23f };

const PREVIEW_COLOR: Readonly<Record<FacilityKind, number>> = {
  wall: 0x4f9f6b, pea: 0x9cc23c, archer: 0xc98544, cannon: 0xf08a2c, frost: 0x4f86d2, thorn: 0xc23a5c, ice: 0x5fb4dc, magic: 0x7a4fb0,
};

/** 届く範囲の円の色。範囲のない施設には使わない。 */
const RANGE_COLOR: Readonly<Record<FacilityKind, { readonly fill: number; readonly line: number }>> = {
  wall: { fill: 0xffffff, line: COLOR.outline },
  pea: { fill: 0xe6f2b4, line: 0x5c7d1c },
  archer: { fill: 0xfff3b0, line: 0x8a5a22 },
  cannon: { fill: 0xffe2b8, line: 0xc2601a },
  frost: { fill: 0xd6ecff, line: 0x3f6fc4 },
  thorn: { fill: 0xf3c0c8, line: 0x8c2f4a },
  ice: { fill: 0xc6ecfb, line: 0x2f7fa8 },
  magic: { fill: 0xffffff, line: COLOR.outline },
};

function sameCells(a: readonly Cell[] | null, b: readonly Cell[] | null): boolean {
  return a === b || (a !== null && b !== null && a.length === b.length && a.every((cell, i) => sameCell(cell, b[i]!)));
}

/** 盤面の描画、マスへのタップ・マウス操作、戦闘の時間進行を担当する。 */
export class BoardScene extends Phaser.Scene {
  readonly #session: GameSession;
  readonly #cover: BoardCover;
  readonly #tutorial: Pick<Tutorial, 'mark'>;
  readonly #motion: Pick<MotionSetting, 'reduced'>;
  readonly #sounds: Pick<GameSounds, 'update'>;
  #layout: BoardLayout = computeBoardLayout(OPEN_FIELD, 1, 1);
  #board!: Phaser.GameObjects.Image;
  readonly #painter = new BoardPainter();
  #theme: StageTheme | null = null;
  #arrows!: Phaser.GameObjects.Graphics;
  #range!: Phaser.GameObjects.Graphics;
  #guide!: Phaser.GameObjects.Graphics;
  #overlay!: Phaser.GameObjects.Graphics;
  #tag!: Phaser.GameObjects.Text;
  #battleView!: BattleView;
  readonly #gesture = new TapGesture();
  readonly #offset = new ShownOffset();
  #hovered: readonly Cell[] | null = null;
  #popup: Phaser.GameObjects.Text | null = null;

  constructor(
    session: GameSession, cover: BoardCover, tutorial: Pick<Tutorial, 'mark'>, motion: Pick<MotionSetting, 'reduced'>,
    sounds: Pick<GameSounds, 'update'>,
  ) {
    super('board');
    this.#session = session;
    this.#cover = cover;
    this.#tutorial = tutorial;
    this.#motion = motion;
    this.#sounds = sounds;
  }

  create(): void {
    this.textures.createCanvas(TEXTURE_KEY, this.scale.width, this.scale.height);
    this.#board = this.add.image(0, 0, TEXTURE_KEY).setOrigin(0);
    this.#arrows = this.add.graphics();
    this.#range = this.add.graphics();
    this.#battleView = new BattleView(this);
    this.#guide = this.add.graphics().setDepth(3);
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
    // 説明や一覧を開いたら、押している途中の指を後で離しても確定させない。
    const uncover = this.#cover.onCover(() => this.#cancelPointer());
    this.events.once('shutdown', () => {
      unsubscribe();
      uncover();
      this.scale.off('resize', this.#relayout, this);
      this.game.events.off(Phaser.Core.Events.BLUR, this.#abandonPointers, this);
      this.game.events.off(Phaser.Core.Events.HIDDEN, this.#onHidden, this);
      this.game.events.off(Phaser.Core.Events.VISIBLE, this.#onVisible, this);
    });
  }

  override update(time: number, delta: number): void {
    if (this.#session.battle) this.#updateBattle(delta);
    else this.#drawArrows(this.#motion.reduced ? 0.5 : ((time / 1000) * ARROW_CELLS_PER_SECOND) % 1);
    this.#drawGuide(time / 1000);
  }

  /** 遊び方の案内で、次に押すマスを光らせる。なぞるときは、列をまとめて囲み、向きを動く印で示す。 */
  #drawGuide(seconds: number): void {
    this.#guide.clear();
    const { cells, trace } = this.#tutorial.mark;
    if (cells.length === 0) return;
    const { cellSize: s } = this.#layout;
    const still = this.#motion.reduced;
    const glow = still ? 0.5 : 0.5 + Math.sin(seconds * 5) * 0.5;
    const frame = (from: Point, to: Point) => {
      const [x, y] = [Math.min(from.x, to.x) - s / 2, Math.min(from.y, to.y) - s / 2];
      const [width, height] = [Math.abs(to.x - from.x) + s, Math.abs(to.y - from.y) + s];
      // 魔法を狙うときは、マスにいる敵を隠さない。
      if (!this.#session.battle) this.#guide.fillStyle(COLOR.guide, 0.25 + glow * 0.3).fillRect(x, y, width, height);
      // 明るい庭でも、敵や施設の上でも見えるように、濃い縁を付ける。
      this.#guide.lineStyle(s * 0.16, COLOR.outline, 0.9).strokeRect(x, y, width, height);
      this.#guide.lineStyle(s * (0.07 + glow * 0.05), COLOR.guide, 1).strokeRect(x, y, width, height);
    };
    const centers = cells.map((cell) => cellCenter(this.#layout, cell));
    if (!trace) {
      for (const center of centers) frame(center, center);
      return;
    }
    const [first, last] = [centers[0]!, centers.at(-1)!];
    frame(first, last);
    // 端で少し止めて、始まりと終わりを分かりやすくする。
    const ratio = still ? 0.5 : Math.min(1, Math.max(0, ((seconds / 2) % 1) * 1.4 - 0.2));
    const tip = { x: first.x + (last.x - first.x) * ratio, y: first.y + (last.y - first.y) * ratio };
    const direction = Math.sign(last.x - first.x);
    this.#guide.fillStyle(COLOR.outline, 0.95).fillCircle(tip.x, tip.y, s * 0.36);
    this.#guide.fillStyle(0xffffff, 1).fillTriangle(
      tip.x + direction * s * 0.22, tip.y, tip.x - direction * s * 0.13, tip.y - s * 0.19, tip.x - direction * s * 0.13, tip.y + s * 0.19,
    );
  }

  /** 計算を進め、最後の状態だけを描く。矢や魔法の表示も、停止と倍速に合わせる。 */
  #updateBattle(delta: number): void {
    const session = this.#session;
    if (session.suspended) return;
    const update = session.advance(delta);
    this.#sounds.update(update);
    this.#battleView.addEffects(update, session.state.path);
    if (!session.battle) return;
    const moving = !this.#motion.reduced;
    // 停止中は滑りが終わらない。見えている敵に魔法が当たるように、狙うときは計算の位置で見せる。
    const slide = moving && !(session.paused && session.aiming);
    this.#battleView.draw(this.#layout, session.battle, session.fraction, update.elapsedMs, moving, {
      slide, aiming: session.aiming !== null, watched: session.watched?.id ?? null,
    });
    // 停止中と、魔法を狙っている間は揺らさない。
    const { x, y } = update.elapsedMs > 0 && !session.aiming ? this.#battleView.shake : { x: 0, y: 0 };
    this.cameras.main.setScroll(x, y);
  }

  #onDown(pointer: Phaser.Input.Pointer): void {
    const { scrollX, scrollY } = this.cameras.main;
    this.#offset.press(pointer.id, { x: scrollX, y: scrollY });
    const input = this.#toInput(pointer);
    // 離すまでに敵が進むので、押したときに見えていた敵で決める。
    this.#gesture.down({ ...input, enemy: this.#enemyAt(input) });
    this.#syncPreview();
  }

  /** 押した位置にいる敵。魔法と、範囲を見られる施設のマスを優先する。塔は道の隣にあり、敵を優先すると押せなくなるため。 */
  #enemyAt({ cell, position }: PointerInput): number | null {
    const { battle, phase, aiming } = this.#session;
    if (!battle || phase !== 'battle' || aiming || this.#session.hasRange(cell)) return null;
    return this.#battleView.enemyAt(battle, position);
  }

  #onMove(pointer: Phaser.Input.Pointer): void {
    this.#gesture.move(this.#toInput(pointer));
    this.#syncPreview();
  }

  #onUp(pointer: Phaser.Input.Pointer): void {
    const enemy = this.#gesture.pressedEnemy;
    const cells = this.#gesture.up(this.#toInput(pointer));
    this.#offset.release(pointer.id);
    this.#syncPreview();
    const { phase } = this.#session;
    if (!cells) return;
    if (enemy !== null) {
      this.#session.tapEnemy(enemy);
    } else if (cells.length > 1) {
      if (phase === 'build') this.#session.traceCells(cells);
    } else if (phase === 'build' || phase === 'battle') {
      // 決着後は結果の表示を残す。戦闘中のタップは、範囲を見るためと、変更できない理由を出すために通す。
      this.#session.tapCell(cells[0]!);
    }
  }

  #cancelPointer(): void {
    this.#gesture.cancel();
    this.#offset.clear();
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
    this.#session.suspend();
  }

  #onVisible(): void {
    this.#session.resume();
  }

  /** 画面の中での、盤面の位置と大きさ。同じ寸法のまま、位置だけが変わることもある。 */
  #frame(): string {
    const { left, top, width, height } = this.game.canvas.getBoundingClientRect();
    return [left, top, width, height].join();
  }

  #toInput(pointer: Phaser.Input.Pointer): PointerInput {
    const { id, button, wasTouch, wasCanceled } = pointer;
    const { scrollX, scrollY } = this.cameras.main;
    const point = this.#offset.toBoard(id, pointer, { x: scrollX, y: scrollY });
    return {
      field: this.#layout.field, id, button, wasTouch, wasCanceled, time: performance.now(),
      cell: pointToCell(this.#layout, point), position: pointToGrid(this.#layout, point),
      frame: this.#frame(),
      inView: this.#isBoardVisibleAt(pointer),
      // なぞるのは建設だけ。魔法を、押したマスと違う場所や盤外で離して使わないようにする。
      tracing: this.#session.phase === 'build',
    };
  }

  /**
   * 指している位置に、盤面が実際に見えているか。盤面の画像は端数の分だけパネルの下に入り込むので、大きさでは決めない。
   * 動かしたときのPhaserの判定（gameout）とそろえる。
   */
  #isBoardVisibleAt({ event, identifier }: Phaser.Input.Pointer): boolean {
    const point = 'changedTouches' in event
      ? [...event.changedTouches].find((touch) => touch.identifier === identifier) : event;
    return point !== undefined && document.elementFromPoint(point.clientX, point.clientY) === this.game.canvas;
  }

  /** ポインターが動くたびに描き直さないよう、予告するマスが変わったときだけ更新する。 */
  #syncPreview(): void {
    const cells = this.#gesture.previewCells;
    if (sameCells(cells, this.#hovered)) return;
    this.#hovered = cells;
    this.#drawPreview();
  }

  #onSessionEvent(event: SessionEvent): void {
    // 敵のHPと状態は、毎回描き直す戦闘の表示に出る。
    if (event.type === 'mana' || event.type === 'watch') return;
    this.#drawInspected();
    switch (event.type) {
      case 'scene': {
        const moved = event.change === 'select' || event.change === 'resume';
        this.#onSceneChange();
        // ステージが変わると、マスの大きさと位置も変わる。
        if (moved) this.#relayout();
        this.#redrawBoard();
        // 報酬のボタンは盤面に重なっているので、連打の2回目が建設にならないようにする。
        if (event.change === 'next' || moved) this.#gesture.phaseChanged(performance.now());
        return;
      }
      case 'tool':
        // 操作を選び直した後は、同じ塔への操作も続けて受け付ける。
        this.#gesture.upgraded([], 0);
        this.#cancelPointer();
        this.#drawPreview();
        return;
      case 'control':
        this.#cancelPointer();
        this.#drawPreview();
        return;
      case 'inspect':
        this.#clearPopup();
        return;
      case 'battle':
      case 'cast':
        // 目標選びが終わったら、狙いの表示を消す。
        this.#drawPreview();
        return;
    }
    const { before, after, action, result } = event;
    // 押している間に戻す・リセットが行われたら、離しても確定させない。
    if (action.type === 'undo' || action.type === 'reset') this.#cancelPointer();
    // 予告を描き直す前に伝え、続けて押した分を確定させない。
    if (result.ok) this.#gesture.upgraded(upgradedCells(action, result), performance.now());
    if (before !== after) this.#redrawBoard();
    this.#drawPreview();
    // 古い結果が残って見えないように、盤面上に出す結果は常に最新の1件だけにする。
    this.#clearPopup();
    if (action.type === 'undo' || action.type === 'reset') return;
    const cell = 'cell' in action ? action.cell : action.cells.at(-1);
    if (!cell) return;
    if (!result.ok) this.#showPopup(cell, '✕', '#b3261e');
    else if (action.type === 'upgrade') this.#showPopup(cell, `Lv${after.levels.get(cellIndex(cell))}`, '#1d5fa8');
    else if (after.stepDelta) this.#showPopup(cell, `${formatDelta(after.stepDelta)}歩`, '#1d5fa8');
  }

  /** 出撃、次のWave、やり直し。前の場面の表示を残さない。 */
  #onSceneChange(): void {
    this.#cancelPointer();
    this.#clearPopup();
    this.#battleView.clear();
    this.cameras.main.setScroll(0, 0);
    this.#arrows.clear();
  }

  #relayout(): void {
    const { width, height } = this.scale;
    const layout = computeBoardLayout(this.#session.state.field, width, height);
    const theme = STAGE_THEME[this.#session.stage.id];
    // 大きさを変えると、途中の寸法を含めて何度も通知が来る。同じ寸法なら描き直さない。広い庭と長い守りは、地形が同じでも背景が違う。
    if (theme === this.#theme && sameLayout(layout, this.#layout)) {
      this.#gesture.boardPlaced(this.#frame());
      this.#syncPreview();
      return;
    }
    this.#layout = layout;
    this.#theme = theme;
    this.#gesture.cancel();
    this.#hovered = null;
    this.#clearPopup();
    this.#texture().setSize(width, height);
    this.#board.setTexture(TEXTURE_KEY).setDisplaySize(width, height);
    this.#battleView.relayout(this.#layout);
    this.#painter.relayout(this.#layout, theme);
    // 揺れたときに、盤面の端から見える色。
    this.cameras.main.setBackgroundColor(theme.outside);
    this.#redrawBoard();
    this.#drawInspected();
    this.#drawPreview();
  }

  #texture(): Phaser.Textures.CanvasTexture {
    return this.textures.get(TEXTURE_KEY) as Phaser.Textures.CanvasTexture;
  }

  #redrawBoard(): void {
    const texture = this.#texture();
    const { state: { facilities, levels, path }, phase } = this.#session;
    this.#painter.draw(texture.context, facilities, levels, path, phase === 'build');
    texture.refresh();
  }

  /** 経路に沿って進む矢印。offset は0から1で、1マス分の進み具合を表す。 */
  #drawArrows(offset: number): void {
    const { path } = this.#session.state;
    const size = this.#layout.cellSize * 0.13;
    this.#arrows.clear().lineStyle(this.#layout.cellSize * 0.08, COLOR.arrow, 0.85);
    // 最後の矢印は、温室に重なる前に消す。
    const count = path.length - (offset < 0.4 ? 1 : 2);
    for (let i = 0; i < count; i++) {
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
    const cells = this.#hovered;
    if (!cells) return;
    const session = this.#session;
    const { cellSize: s } = this.#layout;
    // 防衛中は配置を変えられないので、建設の予告は出さない。
    if (session.battle) {
      const spell = session.aiming;
      if (spell) {
        this.#drawCircle(this.#overlay, cellCenter(this.#layout, cells[0]!), SPELLS[spell].radius, SPELL_COLOR[spell].fill, SPELL_COLOR[spell].line);
      }
      return;
    }

    const result = session.preview(...cells);
    const { tool, state } = session;
    const marks = previewMarks(cells, result);
    const facility = tool === 'remove' || tool === 'upgrade' ? null : tool;
    // なぞっている間は、指のあるマスの範囲だけを出す。
    const last = cells.at(-1)!;
    const placing = marks.at(-1)!.mark === 'ok' ? facility : null;
    this.#drawRange(this.#overlay, cellCenter(this.#layout, last), placing ?? state.facilities.get(cellIndex(last)));

    if (result.ok && !sameCells(result.state.path, state.path)) {
      this.#overlay.fillStyle(COLOR.ok, 0.85);
      for (const step of result.state.path) {
        const point = cellCenter(this.#layout, step);
        this.#overlay.fillCircle(point.x, point.y, s * 0.12);
      }
    }
    for (const { cell, mark } of marks) {
      const center = cellCenter(this.#layout, cell);
      if (mark !== 'ok') {
        this.#strokeCell(this.#overlay, center, mark === 'cross' ? COLOR.ng : COLOR.outline);
        if (mark === 'cross') this.#drawCross(center);
        continue;
      }
      if (facility) {
        this.#overlay.fillStyle(PREVIEW_COLOR[facility], 0.75);
        this.#overlay.fillRect(center.x - s * 0.44, center.y - s * 0.44, s * 0.88, s * 0.88);
      }
      this.#strokeCell(this.#overlay, center, COLOR.ok);
    }
    const text = this.#previewText(cells, result);
    if (text) this.#showTag(cells, text);
  }

  /** 予告の文。なぞっているときは、置ける数と資金の増減も出す。 */
  #previewText(cells: readonly Cell[], result: ActionResult): string | undefined {
    const { state, tool } = this.#session;
    if (tool === 'upgrade' && cells.length === 1) {
      const next = nextUpgrade(state, cells[0]!);
      if (next) return result.ok ? `Lv${next.level} −${next.cost}G` : `${next.cost}G ${previewReason(result.reason) ?? ''}`;
    }
    if (!result.ok) return previewReason(result.reason, tool === 'remove');
    const steps = `${formatDelta(result.state.stepDelta ?? 0)}歩`;
    if (cells.length === 1) return steps;
    const gold = result.state.gold - state.gold;
    if (tool === 'upgrade') return `${cells.length - (result.skipped?.length ?? 0)}基 ${formatDelta(gold)}G`;
    return `${cells.length - (result.skipped?.length ?? 0)}マス ${gold ? `${formatDelta(gold)}G ` : ''}${steps}`;
  }

  /** 塔や壁の効果が届く範囲。 */
  #drawRange(graphics: Phaser.GameObjects.Graphics, center: Point, kind: FacilityKind | undefined): void {
    const radius = kind && effectRange(kind, this.#session.stats);
    if (kind && radius) this.#drawCircle(graphics, center, radius, RANGE_COLOR[kind].fill, RANGE_COLOR[kind].line);
  }

  /** 防衛中に選んだ施設の範囲。指を離しても残し、敵とHPバーを隠さないように、その下に描く。 */
  #drawInspected(): void {
    this.#range.clear();
    const { inspected, state } = this.#session;
    if (!inspected) return;
    const center = cellCenter(this.#layout, inspected);
    this.#drawRange(this.#range, center, state.facilities.get(cellIndex(inspected)));
    this.#strokeCell(this.#range, center, COLOR.ok);
  }

  #drawCross(center: Point): void {
    const r = this.#layout.cellSize * 0.25;
    this.#overlay.lineStyle(r * 0.48, COLOR.ng, 1);
    this.#overlay.lineBetween(center.x - r, center.y - r, center.x + r, center.y + r);
    this.#overlay.lineBetween(center.x + r, center.y - r, center.x - r, center.y + r);
  }

  /** 塔や魔法が届く範囲。敵の中心がこの円に入ると当たる。 */
  #drawCircle(graphics: Phaser.GameObjects.Graphics, { x, y }: Point, radius: number, fill: number, line: number): void {
    const s = this.#layout.cellSize;
    graphics.fillStyle(fill, 0.3).fillCircle(x, y, radius * s);
    graphics.lineStyle(s * 0.06, line, 0.9).strokeCircle(x, y, radius * s);
  }

  #strokeCell(graphics: Phaser.GameObjects.Graphics, { x, y }: Point, color: number): void {
    const s = this.#layout.cellSize;
    graphics.lineStyle(s * 0.09, color, 1).strokeRect(x - s / 2, y - s / 2, s, s);
  }

  /** 指と、なぞったマスに重ならない位置へ出す。横に出すときは、狭い側でも収まるように歩数を2行目に送る。 */
  #showTag(cells: readonly Cell[], text: string): void {
    const y = tagRow(this.#layout, cells);
    this.#tag.setText(y === null ? text.replace(/ (?=\S*$)/, '\n') : text).setVisible(true);
    this.#placeLabel(this.#tag, cellCenter(this.#layout, cells.at(-1)!).x, y ?? 0);
    if (y !== null) return;
    const beside = besideColumn(this.#layout, cells, this.#tag.width);
    this.#tag.setPosition(beside.x, beside.y);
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
      y: this.#motion.reduced ? label.y : Math.max(label.y - s * 0.6, s * 0.5),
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
      .text(0, 0, '', { color: '#ffffff', backgroundColor: '#1d5fa8', fontStyle: 'bold', align: 'center' })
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
