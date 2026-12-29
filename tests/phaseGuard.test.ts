import { describe, expect, it } from 'vitest';
import { PHASE_GUARD_MS, PhaseGuard } from '../src/ui/phaseGuard';

describe('PhaseGuard', () => {
  it('切り替え前は受け付け、切り替え後は500ms未満だけ無視する', () => {
    const guard = new PhaseGuard();
    expect(guard.accepts(0)).toBe(true);
    guard.phaseChanged(1000);
    expect(guard.accepts(1000)).toBe(false);
    expect(guard.accepts(1000 + PHASE_GUARD_MS - 1)).toBe(false);
    expect(guard.accepts(1000 + PHASE_GUARD_MS)).toBe(true);
  });

  it('無視している間に何度押しても、待ち時間は延びない', () => {
    const guard = new PhaseGuard();
    guard.phaseChanged(1000);
    for (let now = 1000; now < 1500; now += 50) guard.accepts(now);
    expect(guard.accepts(1500)).toBe(true);
  });

  it('決着の後の連打は、500ms以上途切れるまで受け付けない', () => {
    const guard = new PhaseGuard();
    guard.phaseChanged(1000);
    for (let now = 1100; now <= 4000; now += 200) expect(guard.acceptsAfterPause(now), String(now)).toBe(false);
    expect(guard.acceptsAfterPause(3900 + PHASE_GUARD_MS)).toBe(true);
  });
});
