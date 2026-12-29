import { afterEach, describe, expect, it, vi } from 'vitest';
import { cn, fmt, fmtCr, getChangeColor, isMarketOpen } from './utils';

describe('isMarketOpen (NSE hours, Mon–Fri 09:15–15:30 IST)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  // All instants are given in UTC; IST = UTC+05:30. 2026-12-28 is a Monday.
  const at = (iso: string) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(iso));
    return isMarketOpen();
  };

  it.each([
    ['Saturday midday', '2026-12-26T06:00:00Z', false],
    ['Sunday midday', '2026-12-27T06:00:00Z', false],
    ['Monday 09:14 IST', '2026-12-28T03:44:00Z', false],
    ['Monday 09:15 IST (open)', '2026-12-28T03:45:00Z', true],
    ['Monday 12:00 IST', '2026-12-28T06:30:00Z', true],
    ['Monday 15:30 IST (last minute)', '2026-12-28T10:00:00Z', true],
    ['Monday 15:31 IST', '2026-12-28T10:01:00Z', false],
  ])('%s → %s', (_label, iso, expected) => {
    expect(at(iso)).toBe(expected);
  });

  it('uses the IST calendar day, not the UTC one', () => {
    // Friday 23:00 UTC is already Saturday 04:30 in IST → closed.
    expect(at('2027-01-01T23:00:00Z')).toBe(false);
    // Sunday 22:00 UTC is Monday 03:30 IST → still before the open.
    expect(at('2026-12-27T22:00:00Z')).toBe(false);
  });
});

describe('formatters', () => {
  it('fmt formats with 2 decimals in en-IN grouping and dashes nullish', () => {
    expect(fmt(1234567.891)).toBe('12,34,567.89');
    expect(fmt(0)).toBe('0.00');
    expect(fmt(null)).toBe('—');
    expect(fmt(undefined)).toBe('—');
  });

  it('fmtCr picks T / Cr / L / plain rupee units by magnitude', () => {
    expect(fmtCr(2.5e12)).toBe('₹2.50T');
    expect(fmtCr(3.25e7)).toBe('₹3.25 Cr');
    expect(fmtCr(4.5e5)).toBe('₹4.50 L');
    expect(fmtCr(999)).toBe('₹999.00');
    expect(fmtCr(-3.25e7)).toBe('₹-3.25 Cr');
    expect(fmtCr(null)).toBe('—');
  });

  it('getChangeColor maps sign to a colour class', () => {
    expect(getChangeColor(1)).toBe('text-positive');
    expect(getChangeColor(0)).toBe('text-positive');
    expect(getChangeColor(-0.01)).toBe('text-negative');
    expect(getChangeColor(undefined)).toBe('text-muted');
  });

  it('cn merges conditional classes and resolves tailwind conflicts', () => {
    expect(cn('px-2', false && 'hidden', 'px-4', { 'font-bold': true })).toBe('px-4 font-bold');
  });
});
