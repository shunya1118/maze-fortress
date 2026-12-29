import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EFFECT_NAMES, renderEffect, type EffectName } from '../src/audio/effects';
import { GameSounds, trackFor } from '../src/audio/gameSounds';
import { TRACK_NAMES, renderTrack } from '../src/audio/music';
import { SoundPlayer } from '../src/audio/player';
import { MAX_CROWD, MIN_GAP, SoundGate } from '../src/audio/soundGate';
import { SAMPLE_RATE } from '../src/audio/synth';
import { createGame } from '../src/core/game';
import { GameSession } from '../src/core/session';
import { STAGES } from '../src/core/stages';
import { SoundSetting } from '../src/ui/soundSetting';
import { at, row } from './helpers';

function localStore(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    store: () => ({ getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } }),
  };
}

const loudest = (samples: Float32Array) => samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);

describe('音の波形', () => {
  it('どの効果音も、割れない大きさで、無音から始まり無音で終わる', () => {
    for (const name of EFFECT_NAMES) {
      const samples = renderEffect(name);
      expect(samples.every(Number.isFinite), name).toBe(true);
      expect(loudest(samples), name).toBeGreaterThan(0.1);
      expect(loudest(samples), name).toBeLessThanOrEqual(0.701);
      expect(Math.abs(samples[0]!), name).toBeLessThan(0.01);
      expect(Math.abs(samples.at(-1)!), name).toBeLessThan(0.02);
      expect(samples.length / SAMPLE_RATE, name).toBeLessThan(2.5);
    }
  });

  it('曲は割れず、繰り返すときのつなぎ目で波が飛ばない', () => {
    for (const name of TRACK_NAMES) {
      const samples = renderTrack(name);
      expect(loudest(samples), name).toBeCloseTo(0.4);
      let step = 0;
      for (let i = 1; i < samples.length; i++) step = Math.max(step, Math.abs(samples[i]! - samples[i - 1]!));
      expect(Math.abs(samples[0]! - samples.at(-1)!), name).toBeLessThanOrEqual(step);
      expect(samples.length / SAMPLE_RATE, name).toBeGreaterThan(20);
    }
  });
});

describe('音の数を抑える', () => {
  it('同じ音は間を空け、敵の数だけ増える音は同時に鳴る数を限る。大事な音は混んでいても鳴る', () => {
    const gate = new SoundGate();
    expect([0, MIN_GAP / 2, MIN_GAP].map((now) => gate.accepts('kill', now, 100))).toEqual([true, false, true]);
    let accepted = 2;
    for (let now = 1; now < 5; now += MIN_GAP * 1.01) if (gate.accepts('archer', now, 100)) accepted++;
    expect(accepted).toBe(MAX_CROWD);
    expect(gate.accepts('leak', 5, 1)).toBe(true);
    expect(gate.accepts('archer', 101, 1)).toBe(true);
  });
});

function recorder() {
  const played: [EffectName, number][] = [];
  const tracks: (string | null)[] = [];
  return {
    played, tracks, names: () => played.splice(0).map(([name]) => name),
    output: {
      play: (name: EffectName, delay = 0) => { played.push([name, delay]); },
      setTrack: (track: string | null) => { tracks.push(track); },
    },
  };
}

const stage = STAGES[0]!;
const begin = () => new GameSession(createGame(stage.gold, stage.field), 1, stage);

describe('ゲームで起きたことの音', () => {
  it('建設、撤去、拒否、戻すを鳴らし分ける', () => {
    const session = begin();
    const { output, names } = recorder();
    new GameSounds(session, output, { reduced: false });
    const cell = at(1, 5);
    session.tapCell(cell);
    expect(names()).toEqual(['build']);
    session.tapCell(cell);
    expect(names()).toEqual(['reject']);
    session.dispatch({ type: 'undo' });
    expect(names()).toEqual(['remove']);
    session.setTool('archer');
    expect(names()).toEqual([]);
  });

  it('出撃から敗北まで、到達の音と結果の音を鳴らし、曲を替える', () => {
    const session = begin();
    const { output, names, tracks } = recorder();
    const sounds = new GameSounds(session, output, { reduced: false });
    session.startBattle();
    expect(names()).toEqual(['start']);
    while (session.phase === 'battle') sounds.update(session.advance(100));
    // 塔がないので、守り切っても倒されても、敵は必ず温室に着く。
    const heard = names();
    expect(heard).toContain('leak');
    expect(heard.at(-1)).toBe(session.phase === 'reward' ? 'waveClear' : 'defeat');
    expect(tracks).toEqual(['garden', 'battle', trackFor(session)]);
  });

  it('スイカの音は落ちるのに合わせ、倍速では早める。動きを減らすとすぐ鳴らす', () => {
    for (const [reduced, speed, delay] of [[false, 1, 0.13], [false, 2, 0.065], [true, 1, 0]] as const) {
      const session = begin();
      const { output, played } = recorder();
      const sounds = new GameSounds(session, output, { reduced });
      if (speed === 2) session.toggleSpeed();
      session.startBattle();
      session.toggleAim('meteor');
      session.tapCell(at(1, 5));
      expect(played.map(([name]) => name)).toEqual(['start']);
      sounds.update(session.advance(20));
      expect(played.at(-1)![0]).toBe('meteor');
      expect(played.at(-1)![1]).toBeCloseTo(delay);
    }
  });
});

describe('敵が30体以上いる戦闘', () => {
  it('最大の音量で全部を重ねても割れず、同時に鳴る数も限られる', () => {
    const open = STAGES[1]!;
    const waveIndex = open.waves.findIndex(({ spawns }) => spawns.length >= 30);
    expect(waveIndex).toBeGreaterThanOrEqual(0);
    // 資金を気にせず、塔を並べて音をいちばん増やす。
    const field = open.field;
    const session = new GameSession(createGame(100_000, field), 1, { ...open, waves: [open.waves[waveIndex]!] });
    for (const [n, kind] of (['archer', 'cannon', 'frost', 'archer', 'cannon', 'archer'] as const).entries()) {
      session.setTool(kind);
      for (const cell of row(3 + n * 2, 0, field.cols - 1)) if (cell.x !== field.entrance.x) session.tapCell(cell);
    }
    expect(session.state.facilities.size).toBeGreaterThan(30);

    const sounds = new Map(EFFECT_NAMES.map((name) => [name, renderEffect(name)]));
    const gate = new SoundGate();
    const mix = renderTrack('battle').slice();
    const ends: number[] = [];
    let [now, most, count] = [0, 0, 0];
    const game = new GameSounds(session, {
      setTrack: () => {},
      play: (name, delay = 0) => {
        const samples = sounds.get(name)!;
        if (!gate.accepts(name, now, samples.length / SAMPLE_RATE)) return;
        count++;
        const start = Math.round((now + delay) * SAMPLE_RATE);
        for (let i = 0; i < samples.length; i++) mix[(start + i) % mix.length]! += samples[i]!;
        ends.push(now + samples.length / SAMPLE_RATE);
        most = Math.max(most, ends.filter((end) => end > now).length);
      },
    }, { reduced: false });
    session.toggleSpeed();
    session.startBattle();
    for (; session.phase === 'battle' && now < 25; now += 1 / 60) {
      if (session.canCast('meteor')) {
        session.toggleAim('meteor');
        session.tapCell(at(field.entrance.x, 6));
      }
      game.update(session.advance(1000 / 60));
    }
    expect(session.battle!.spawned).toBeGreaterThanOrEqual(30);
    expect(count).toBeGreaterThan(30);
    expect(most).toBeLessThanOrEqual(MAX_CROWD + 4);
    // 音の出口には抑える処理もあるが、頼らなくても収まる大きさにする。
    expect(loudest(mix)).toBeLessThan(1);
  });
});

/** Web Audioの代わり。呼ばれたことだけを覚える。 */
function fakeAudio() {
  const sources: { loop: boolean; started: number | null; stopped: number | null }[] = [];
  const param = () => ({ value: 1, setTargetAtTime: () => {} });
  const node = () => ({ connect: () => {}, gain: param(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() });
  const context = {
    state: 'suspended', currentTime: 0, destination: {}, sources, gains: [] as ReturnType<typeof node>[],
    resume: vi.fn(async () => { context.state = 'running'; }),
    suspend: vi.fn(async () => { context.state = 'suspended'; }),
    createDynamicsCompressor: node,
    createGain: () => { const gain = node(); context.gains.push(gain); return gain; },
    createBuffer: (_: number, length: number, rate: number) => ({ duration: length / rate, copyToChannel: () => {} }),
    createBufferSource: () => {
      const source = {
        loop: false, started: null as number | null, stopped: null as number | null, connect: () => {},
        start: (when: number) => { source.started = when; }, stop: (when: number) => { source.stopped = when; },
      };
      sources.push(source);
      return source;
    },
  };
  const create = vi.fn(() => context as unknown as AudioContext);
  return { context, create };
}

describe('音の出口', () => {
  beforeEach(() => { vi.stubGlobal('navigator', {}); });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const setup = (initial: Record<string, string> = {}) => {
    const setting = new SoundSetting(localStore(initial).store);
    const audio = fakeAudio();
    return { setting, ...audio, player: new SoundPlayer(setting, audio.create) };
  };

  it('最初の操作まで何も作らない。操作の後に、今の場面の曲から始まる', () => {
    const { player, create, context } = setup();
    player.setTrack('garden');
    player.play('build');
    player.setHidden(true);
    player.setHidden(false);
    expect(create).not.toHaveBeenCalled();
    player.unlock();
    player.unlock();
    expect(create).toHaveBeenCalledTimes(1);
    expect(context.sources.map(({ loop }) => loop)).toEqual([true]);
    player.play('build');
    expect(context.sources).toHaveLength(2);
  });

  it('隠れたら止まり、戻ると同じ曲が続く。隠れている間の音は、戻った後にも鳴らさない', () => {
    const { player, context } = setup();
    player.setTrack('battle');
    player.unlock();
    player.setHidden(true);
    expect(context.state).toBe('suspended');
    player.play('kill');
    player.unlock();
    expect(context.state).toBe('suspended');
    player.setHidden(false);
    expect(context.state).toBe('running');
    expect(context.sources).toHaveLength(1);
    expect(context.sources[0]!.stopped).toBeNull();
  });

  it('電話などで止められて再開できない間は音をためず、次の操作で戻る', () => {
    vi.useFakeTimers();
    const { player, context } = setup({ 'maze-fortress.sound.music': 'off' });
    player.unlock();
    context.state = 'interrupted';
    vi.advanceTimersByTime(1000);
    player.play('kill');
    expect(context.sources).toHaveLength(0);
    player.unlock();
    expect(context.state).toBe('running');
    player.play('kill');
    expect(context.sources).toHaveLength(1);
  });

  it('曲を替えると前の曲を止め、同じ曲なら続ける', () => {
    const { player, context } = setup();
    player.unlock();
    for (const track of ['garden', 'garden', 'battle', null] as const) player.setTrack(track);
    expect(context.sources).toHaveLength(2);
    expect(context.sources.every(({ stopped }) => stopped !== null)).toBe(true);
  });

  it('切にすると鳴らさず、両方とも切なら音の処理ごと止める。戻すと鳴る', () => {
    const { player, setting, context, create } = setup({ 'maze-fortress.sound.effects': 'off', 'maze-fortress.sound.music': 'off' });
    player.setTrack('garden');
    player.unlock();
    expect(create).not.toHaveBeenCalled();
    setting.choose('music', 'high');
    player.unlock();
    player.play('build');
    expect(context.sources.map(({ loop }) => loop)).toEqual([true]);
    setting.choose('music', 'off');
    expect(context.sources[0]!.stopped).not.toBeNull();
    expect(context.state).toBe('suspended');
    setting.choose('effects', 'low');
    expect(context.state).toBe('running');
    player.play('build');
    expect(context.sources).toHaveLength(2);
  });

  it('音を使えない端末でも、遊びは止まらない', () => {
    const create = vi.fn(() => { throw new Error('使えない'); });
    const player = new SoundPlayer(new SoundSetting(localStore().store), create);
    player.unlock();
    player.unlock();
    player.play('build');
    player.setTrack('battle');
    expect(create).toHaveBeenCalledTimes(1);
  });
});

describe('音量の設定', () => {
  it('最初は中。選んだ音量は別々に残り、知らない値は中に戻す', () => {
    const { store, data } = localStore({ 'maze-fortress.sound.music': '?' });
    const setting = new SoundSetting(store);
    expect([setting.level('effects'), setting.level('music')]).toEqual(['mid', 'mid']);
    expect(setting.choose('effects', 'off')).toBe(true);
    expect(data.get('maze-fortress.sound.effects')).toBe('off');
    const reopened = new SoundSetting(store);
    expect([reopened.level('effects'), reopened.level('music')]).toEqual(['off', 'mid']);
  });

  it('保存を使えない端末でも、開いている間は効く', () => {
    const setting = new SoundSetting(() => { throw new Error('使えない'); });
    expect(setting.choose('music', 'high')).toBe(false);
    expect(setting.level('music')).toBe('high');
  });
});
