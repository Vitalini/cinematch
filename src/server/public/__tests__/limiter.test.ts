import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canonicalAddress, LOOPBACK } from '../access.ts';
import { createLimiter } from '../limiter.ts';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const seconds = (n: number) => vi.advanceTimersByTime(n * 1000);
const passed = (limiter: ReturnType<typeof createLimiter>, address: string, calls: number) => Array.from({ length: calls }, () => limiter.take(address)).filter((v) => v.ok).length;

describe('the limit of one address', () => {
  it('lets 60 calls pass and tells the 61st when the oldest one ends', () => {
    const limiter = createLimiter({ perCaller: 60, total: 600 });
    expect(limiter.take('a').ok).toBe(true);
    seconds(20);
    expect(passed(limiter, 'a', 60)).toBe(59);
    expect(limiter.take('a')).toEqual({ ok: false, over: 'caller', retryAfterS: 40 });
    expect(limiter.take('b').ok).toBe(true);
    seconds(40);
    expect(passed(limiter, 'a', 2)).toBe(1);
  });

  it('has no edge that lets a double burst pass', () => {
    const limiter = createLimiter({ perCaller: 60, total: 600 });
    seconds(59);
    expect(passed(limiter, 'a', 60)).toBe(60);
    seconds(2);
    expect(limiter.take('a')).toEqual({ ok: false, over: 'caller', retryAfterS: 58 });
  });
});

describe('the limit of all addresses', () => {
  it('refuses the 601st call, also of a new address, and keeps every live window', () => {
    const limiter = createLimiter({ perCaller: 60, total: 600 });
    expect(passed(limiter, 'first', 60)).toBe(60);
    seconds(10);
    for (let i = 0; i < 540; i++) expect(limiter.take(`caller-${i}`).ok).toBe(true);
    for (let i = 0; i < 100; i++) expect(limiter.take(`new-${i}`)).toEqual({ ok: false, over: 'total', retryAfterS: 50 });
    expect(limiter.size).toBe(541);
    expect(limiter.take('first')).toMatchObject({ over: 'caller' });
    seconds(50);
    expect(limiter.size).toBe(540);
    seconds(10);
    expect(limiter.size).toBe(0);
  });
});

describe('the address a call counts for', () => {
  it.each([
    ['192.0.2.1', '192.0.2.1'],
    ['::ffff:192.0.2.1', '192.0.2.1'],
    ['::FFFF:c000:201', '192.0.2.1'],
    ['0:0:0:0:0:ffff:192.0.2.2', '192.0.2.2'],
    ['2001:db8:1:2::1', '2001:db8:1:2::/64'],
    ['2001:0DB8:0001:0002:aaaa:bbbb:cccc:dddd', '2001:db8:1:2::/64'],
    ['2001:db8:1:3::1', '2001:db8:1:3::/64'],
    ['fe80::1%en0', 'fe80:0:0:0::/64'],
    ['::1', LOOPBACK],
    ['127.0.0.5', LOOPBACK],
    ['::ffff:127.0.0.1', LOOPBACK],
    ['::ffff:7f00:1', LOOPBACK],
  ])('%s is %s', (raw, address) => expect(canonicalAddress(raw)).toBe(address));

  it.each(['', 'unknown', '192.0.2.1:80', '1.2.3', '::ffff:999.1.1.1'])('"%s" is no address', (raw) => expect(canonicalAddress(raw)).toBeNull());
});
