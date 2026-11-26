import { describe, expect, it } from 'vitest';
import { estimateRemaining, formatDuration, growCount, progressPercent } from '../admin/job-format.ts';

describe('job formatting', () => {
  it('formats elapsed seconds, minutes and hours', () => {
    expect(formatDuration(999)).toBe('0s');
    expect(formatDuration(61000)).toBe('1m 1s');
    expect(formatDuration(3661000)).toBe('1h 1m 1s');
  });
  it('handles invalid and negative elapsed times', () => {
    expect(formatDuration(-1)).toBe('0s');
    expect(formatDuration(NaN)).toBe('0s');
  });
  it('keeps zero and unknown totals indeterminate', () => {
    expect(progressPercent(0, 0)).toBeNull();
    expect(progressPercent(1, null)).toBeNull();
    expect(progressPercent(1, -1)).toBeNull();
    expect(progressPercent(NaN, 10)).toBeNull();
  });
  it('clamps progress within the bar', () => {
    expect(progressPercent(1, 4)).toBe(25);
    expect(progressPercent(20, 10)).toBe(100);
    expect(progressPercent(-1, 10)).toBe(0);
  });
  it('estimates remaining time only with measurable progress', () => {
    expect(estimateRemaining(1000, 1, 4)).toBe(3000);
    expect(formatDuration(estimateRemaining(2000, 1, 31)!)).toBe('1m 0s');
    expect(estimateRemaining(1000, 4, 4)).toBe(0);
    expect(estimateRemaining(1000, 0, 4)).toBeNull();
    expect(estimateRemaining(1000, 1, 0)).toBeNull();
    expect(estimateRemaining(0, 1, 4)).toBeNull();
  });
  it('accepts only whole grow counts within the API limits', () => {
    expect(growCount('1')).toBe(1);
    expect(growCount('2000')).toBe(2000);
    for (const value of ['', '0', '-1', '2001', '1.5', '1e2', 'NaN']) expect(growCount(value)).toBeNull();
  });
});
