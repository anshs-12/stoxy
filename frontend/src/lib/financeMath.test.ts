import { describe, expect, it } from 'vitest';
import {
  currentValue,
  dayPnL,
  dayPnLPercent,
  formatPrice,
  investedValue,
  portfolioTotals,
  totalPnL,
  totalPnLPercent,
  validateSlippage,
  watchlistDelta,
} from './financeMath';

describe('financeMath', () => {
  it('avoids binary floating point errors (0.1 * 3)', () => {
    expect(currentValue(3, 0.1)).toBe('0.30');
    expect(investedValue(10, 123.456)).toBe('1234.56');
  });

  it('computes total P&L and percentage', () => {
    expect(totalPnL(10, 110, 100)).toBe('100.00');
    expect(totalPnLPercent(10, 110, 100)).toBe('10.00');
    expect(totalPnLPercent(10, 90, 100)).toBe('-10.00');
    expect(totalPnLPercent(0, 90, 100)).toBe('0');
  });

  it('computes day P&L against previous close and guards close = 0', () => {
    expect(dayPnL(5, 102, 100)).toBe('10.00');
    expect(dayPnLPercent(102, 100)).toBe('2.00');
    expect(dayPnLPercent(102, 0)).toBe('0');
  });

  it('sums portfolio totals', () => {
    const t = portfolioTotals([
      { qty: 10, ltp: 110, avgBuyPrice: 100, investedAmount: 1000 },
      { qty: 2, ltp: 40, avgBuyPrice: 50, investedAmount: 100 },
    ]);
    expect(t).toEqual({
      totalCurrentValue: '1180.00',
      totalInvestedValue: '1100.00',
      totalUnrealizedPnL: '80.00',
      totalUnrealizedPnLPercent: '7.27',
      totalDayPnL: '80.00',
    });
    expect(portfolioTotals([]).totalUnrealizedPnLPercent).toBe('0.00');
  });

  it('validateSlippage allows at most 1% away from the live price', () => {
    expect(validateSlippage(101, 100, 'buy')).toBe(true);
    expect(validateSlippage(101.01, 100, 'buy')).toBe(false);
    expect(validateSlippage(99, 100, 'sell')).toBe(true);
    expect(validateSlippage(98.99, 100, 'sell')).toBe(false);
  });

  it('formatPrice rounds half up and watchlistDelta handles a zero base', () => {
    expect(formatPrice(1.005)).toBe('1.01');
    expect(formatPrice('2')).toBe('2.00');
    expect(watchlistDelta(110, 100)).toEqual({ change: '10.00', changePercent: '10.00' });
    expect(watchlistDelta(5, 0)).toEqual({ change: '5.00', changePercent: '0.00' });
  });
});
