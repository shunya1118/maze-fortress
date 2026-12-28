import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardCover } from '../src/ui/boardCover';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function setup() {
  const classes = new Set<string>();
  const cover = new BoardCover({ classList: { add: (name) => void classes.add(name), remove: (name) => void classes.delete(name) } });
  return { cover, guarded: () => classes.has('guarded') };
}

describe('盤面に重ねる画面', () => {
  it('閉じてから499msまでは盤面を守り、500msで解除する', () => {
    const { cover, guarded } = setup();
    cover.cover();
    expect(guarded()).toBe(false);
    cover.uncover();
    vi.advanceTimersByTime(499);
    expect(guarded()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(guarded()).toBe(false);
  });

  it('P2-1: 別の画面に切り替えてすぐ閉じても、最後に閉じてから500ms守る', () => {
    const { cover, guarded } = setup();
    cover.cover();
    cover.uncover();
    cover.cover();
    vi.advanceTimersByTime(330);
    cover.uncover();
    vi.advanceTimersByTime(499);
    expect(guarded()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(guarded()).toBe(false);
  });

  it('P2-2: 盤面が隠れるたびに知らせる。解除した相手には知らせない', () => {
    const { cover } = setup();
    const listener = vi.fn();
    const unsubscribe = cover.onCover(listener);
    cover.cover();
    cover.uncover();
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    cover.cover();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
