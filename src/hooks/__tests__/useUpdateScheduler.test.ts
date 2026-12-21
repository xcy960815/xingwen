import { describe, expect, it } from 'vitest';
import { isUpdateCheckDue } from '../useUpdateScheduler';

const HOUR_MS = 3_600_000;

describe('isUpdateCheckDue', () => {
  it('returns false when interval is disabled', () => {
    expect(isUpdateCheckDue(10 * HOUR_MS, 0, 0)).toBe(false);
    expect(isUpdateCheckDue(10 * HOUR_MS, 0, -1)).toBe(false);
  });

  it('returns false when lastCheckedAtMs is null', () => {
    expect(isUpdateCheckDue(10 * HOUR_MS, null, 4)).toBe(false);
  });

  it('returns false before the configured interval has elapsed', () => {
    expect(isUpdateCheckDue(4 * HOUR_MS - 1, 0, 4)).toBe(false);
  });

  it('returns true at the exact interval boundary', () => {
    expect(isUpdateCheckDue(4 * HOUR_MS, 0, 4)).toBe(true);
  });

  it('returns true after the interval has elapsed (e.g. wake from sleep)', () => {
    expect(isUpdateCheckDue(9 * HOUR_MS, 1 * HOUR_MS, 4)).toBe(true);
  });
});
