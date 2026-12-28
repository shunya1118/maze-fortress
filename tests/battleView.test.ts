import type * as Phaser from 'phaser';
import { describe, expect, it } from 'vitest';
import { CASTLE_MAX_HP, createBattle, type Enemy } from '../src/core/battle';
import { createGame } from '../src/core/game';
import { BASE_STATS } from '../src/core/rewards';
import { createWave } from '../src/core/waves';
import { BattleView } from '../src/game/BattleView';
import { computeBoardLayout } from '../src/game/boardLayout';

/** 描画の命令だけを記録する、画面の代わり。 */
function fakeScene() {
  const bars: number[] = [];
  const depths = new Map<string, number>();
  let color = 0;
  const graphics = {
    setDepth: () => graphics,
    clear: () => graphics,
    fillStyle: (value: number) => { color = value; return graphics; },
    // 赤い部分の幅だけを、描いた順に残す。
    fillRect: (_x: number, _y: number, width: number) => { if (color === 0xe25b45) bars.push(width); return graphics; },
  };
  const image = (_x: number, _y: number, key: string) => {
    const sprite = {
      texture: { key },
      setPosition: () => sprite,
      setFlipX: () => sprite,
      setTexture: () => sprite,
      setDepth: (depth: number) => { depths.set(key, depth); return sprite; },
      destroy: () => {},
    };
    return sprite;
  };
  const scene = { textures: { createCanvas: () => {} }, add: { graphics: () => graphics, image } };
  return { scene: scene as unknown as Phaser.Scene, bars, depths };
}

describe('重なった敵のHPバー（P2）', () => {
  const layout = computeBoardLayout(390, 697);
  const { facilities, path } = createGame();
  const wave = createWave({ kind: 'slime', count: 1, hp: 60, interval: 14 }, { kind: 'wolf', count: 1, hp: 140, interval: 18 });
  const battle = createBattle(facilities, path, { stats: BASE_STATS, wave, castleHp: CASTLE_MAX_HP, mana: 0 });
  /** レビューの場面。先に出たHP 1/60のスライムと、後から出たHP 137/140のウルフ。 */
  const render = (wolfProgress: number) => {
    const { scene, bars, depths } = fakeScene();
    const enemies: Enemy[] = [{ id: 0, hp: 1, progress: 4608 }, { id: 1, hp: 137, progress: wolfProgress }];
    new BattleView(scene).draw(layout, { ...battle, enemies }, 0, 0, false);
    const full = layout.cellSize * 0.6;
    return {
      frontSprite: depths.get('slime-normal')! > depths.get('wolf-normal')! ? 'slime' : 'wolf',
      // 最後に描いたバーが手前に見える。
      bars: bars.map((width) => (width / full < 0.5 ? 'slime' : 'wolf')),
    };
  };

  it('同じ位置では先に出たスライムの絵とバーが手前になる', () => {
    expect(render(4608)).toEqual({ frontSprite: 'slime', bars: ['wolf', 'slime'] });
  });

  it('ウルフが追い抜くと、絵とバーの前後が一緒に入れ替わる', () => {
    expect(render(4609)).toEqual({ frontSprite: 'wolf', bars: ['slime', 'wolf'] });
  });
});
