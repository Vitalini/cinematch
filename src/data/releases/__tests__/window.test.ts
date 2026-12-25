import { describe, expect, it } from 'vitest';
import { RECENT_DAYS, recentWindow, SOON_DAYS, soonWindow } from '../window.ts';

const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;
const length = ({ from, to }: { from: string; to: string }) => dayNumber(to) - dayNumber(from) + 1;

describe('the release windows', () => {
  it('has the days of 24 December 2026', () => {
    expect(recentWindow('2026-12-24')).toEqual({ from: '2026-10-29', to: '2026-12-24' });
    expect(soonWindow('2026-12-24')).toEqual({ from: '2026-12-25', to: '2027-03-24' });
  });

  it('leaves no gap and no overlap on any day of a year', () => {
    for (let i = 0; i < 365; i++) {
      const today = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
      expect(dayNumber(soonWindow(today).from) - dayNumber(recentWindow(today).to), today).toBe(1);
    }
  });

  it.each([
    ['a year end', '2027-01-10', '2026-11-15', '2027-04-10'],
    ['29 February', '2028-02-29', '2028-01-04', '2028-05-29'],
    ['a window that crosses 29 February', '2028-03-10', '2028-01-14', '2028-06-08'],
  ])('counts the days over %s', (_name, today, from, to) => {
    expect(recentWindow(today).from).toBe(from);
    expect(soonWindow(today).to).toBe(to);
    expect(length(recentWindow(today))).toBe(RECENT_DAYS + 1);
    expect(length(soonWindow(today))).toBe(SOON_DAYS);
  });
});
