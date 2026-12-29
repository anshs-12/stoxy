import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CandleData } from '../../lib/api';

// ── lightweight-charts mock: records every series created and its calls ──
const charts = vi.hoisted(() => {
  const makeSeries = (kind: string) => ({ kind, setData: vi.fn(), update: vi.fn(), applyOptions: vi.fn() });
  const state = {
    series: [] as ReturnType<typeof makeSeries>[],
    created: 0,
    removed: 0,
    makeSeries,
  };
  return state;
});

vi.mock('lightweight-charts', () => {
  const timeScale = {
    subscribeVisibleLogicalRangeChange: vi.fn(),
    unsubscribeVisibleLogicalRangeChange: vi.fn(),
    fitContent: vi.fn(),
    getVisibleLogicalRange: vi.fn(() => null),
    setVisibleLogicalRange: vi.fn(),
    scrollToRealTime: vi.fn(),
  };
  return {
    ColorType: { Solid: 'solid' },
    CrosshairMode: { Normal: 0 },
    LastPriceAnimationMode: { Disabled: 0, Continuous: 1, OnDataUpdate: 2 },
    AreaSeries: 'Area',
    CandlestickSeries: 'Candlestick',
    HistogramSeries: 'Histogram',
    createChart: vi.fn(() => {
      charts.created += 1;
      return {
        timeScale: () => timeScale,
        priceScale: () => ({ applyOptions: vi.fn() }),
        subscribeCrosshairMove: vi.fn(),
        applyOptions: vi.fn(),
        addSeries: vi.fn((kind: string) => {
          const s = charts.makeSeries(kind);
          charts.series.push(s);
          return s;
        }),
        removeSeries: vi.fn(),
        remove: vi.fn(() => {
          charts.removed += 1;
        }),
      };
    }),
  };
});

vi.mock('../../context/ThemeContext', () => ({ useTheme: () => ({ isDark: false }) }));

const chartsApi = vi.hoisted(() => ({ intraday: vi.fn(), history: vi.fn() }));
vi.mock('../../lib/api', () => ({ chartsApi }));

// With prefers-reduced-motion the chart applies a tick instantly instead of gliding.
function reduceMotion() {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), media: q }));
}

import {
  DEFAULT_INTERVAL,
  INTERVAL_OPTIONS,
  IST_OFFSET,
  SESSION_OPEN_SECS,
  StockChart,
  fmtVol,
  getColors,
  isIntradayUnit,
  istMonthStart,
  istWeekStart,
  mapCandles,
  pageSpanDays,
  shiftDate,
  toChartTime,
} from './StockChart';

const candle = (date: string, close: number, open = close): CandleData => ({
  date,
  open,
  high: Math.max(open, close),
  low: Math.min(open, close),
  close,
  volume: 100,
});

describe('StockChart pure helpers', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('session constants: IST offset is +05:30 and the session opens at 09:15', () => {
    expect(IST_OFFSET).toBe(19_800);
    expect(SESSION_OPEN_SECS).toBe(33_300);
  });

  it('isIntradayUnit is true only for minutes/hours', () => {
    expect(isIntradayUnit('minutes')).toBe(true);
    expect(isIntradayUnit('hours')).toBe(true);
    expect(isIntradayUnit('days')).toBe(false);
    expect(isIntradayUnit('weeks')).toBe(false);
  });

  it('toChartTime shifts intraday timestamps so the UTC axis reads IST wall time', () => {
    // 09:15 IST on 2026-12-28 should display as 09:15 on the chart's UTC axis.
    expect(toChartTime('2026-12-28T09:15:00+05:30', 'minutes')).toBe(Date.UTC(2026, 11, 28, 9, 15) / 1000);
    expect(toChartTime('2026-12-28T00:00:00+05:30', 'days')).toBe('2026-12-28');
  });

  it('mapCandles dedupes by time and sorts ascending', () => {
    const pts = mapCandles(
      [candle('2026-12-24', 3), candle('2026-12-22', 1), candle('2026-12-23', 2), candle('2026-12-22', 99)],
      'days'
    );
    expect(pts.map((p) => [p._t, p.close])).toEqual([
      ['2026-12-22', 1],
      ['2026-12-23', 2],
      ['2026-12-24', 3],
    ]);
  });

  it('shiftDate does calendar math across month/year/leap boundaries', () => {
    expect(shiftDate('2026-01-01', -1)).toBe('2025-12-31');
    expect(shiftDate('2028-02-28', 1)).toBe('2028-02-29');
    expect(shiftDate('2026-03-01', -27)).toBe('2026-02-02');
  });

  it('pageSpanDays respects upstream retrieval limits per unit', () => {
    expect(pageSpanDays('minutes', '1')).toBe(27);
    expect(pageSpanDays('minutes', '15')).toBe(27);
    expect(pageSpanDays('minutes', '30')).toBe(85);
    expect(pageSpanDays('hours', '1')).toBe(85);
    expect(pageSpanDays('days', '1')).toBe(1095);
    expect(pageSpanDays('weeks', '1')).toBe(3650);
  });

  it('istWeekStart / istMonthStart use the IST date (Sunday night UTC is already Monday in IST)', () => {
    vi.useFakeTimers();
    // Sunday 2026-12-27 20:00 UTC = Monday 2026-12-28 01:30 IST
    vi.setSystemTime(new Date('2026-12-27T20:00:00Z'));
    expect(istWeekStart()).toBe('2026-12-28');
    // Thursday 2026-12-31 20:00 UTC = Friday 2027-01-01 01:30 IST
    vi.setSystemTime(new Date('2026-12-31T20:00:00Z'));
    expect(istWeekStart()).toBe('2026-12-28');
    expect(istMonthStart()).toBe('2027-01-01');
  });

  it('fmtVol abbreviates to Cr / L / K', () => {
    expect(fmtVol(0)).toBeNull();
    expect(fmtVol(undefined)).toBeNull();
    expect(fmtVol(25_000_000)).toBe('2.50Cr');
    expect(fmtVol(150_000)).toBe('1.50L');
    expect(fmtVol(1_500)).toBe('1.5K');
    expect(fmtVol(999)).toBe('999');
  });

  it('getColors returns different palettes for dark and light themes', () => {
    expect(getColors(true).pos).toBe('#5ab870');
    expect(getColors(false).pos).toBe('#2e7d32');
    expect(getColors(false).neg).not.toBe(getColors(false).pos);
  });

  it('every range has a default interval taken from its own options; 1D opens on 1m', () => {
    for (const [range, opt] of Object.entries(DEFAULT_INTERVAL)) {
      expect(INTERVAL_OPTIONS[range as keyof typeof INTERVAL_OPTIONS]).toContain(opt);
    }
    expect(DEFAULT_INTERVAL['1D']).toMatchObject({ unit: 'minutes', interval: '1', isIntraday: true });
  });
});

describe('<StockChart />', () => {
  beforeEach(() => {
    charts.series = [];
    charts.created = 0;
    charts.removed = 0;
    chartsApi.intraday.mockReset();
    chartsApi.history.mockReset();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      }
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const areaSeries = () => charts.series.filter((s) => s.kind === 'Area').slice(-1)[0];

  it('renders, loads 1m intraday candles and removes the chart on unmount', async () => {
    chartsApi.intraday.mockResolvedValue({ data: [candle('2026-12-28T09:15:00+05:30', 100)] });
    const { unmount } = render(<StockChart instrumentKey="NSE_EQ|X" />);

    expect(chartsApi.intraday).toHaveBeenCalledWith('NSE_EQ|X', 'minutes', '1', expect.any(AbortSignal));
    await waitFor(() => expect(areaSeries().setData).toHaveBeenCalled());
    expect(areaSeries().setData).toHaveBeenCalledWith([{ time: Date.UTC(2026, 11, 28, 9, 15) / 1000, value: 100 }]);
    expect(charts.created).toBe(1);

    unmount();
    expect(charts.removed).toBe(1);
  });

  it('shows an error message when the range has no data', async () => {
    chartsApi.intraday.mockResolvedValue({ data: [] });
    render(<StockChart instrumentKey="K" />);
    expect(await screen.findByText('No data available for this range')).toBeInTheDocument();
  });

  it('switching range requests history with that range default interval', async () => {
    chartsApi.intraday.mockResolvedValue({ data: [candle('2026-12-28T09:15:00+05:30', 100)] });
    chartsApi.history.mockResolvedValue({ data: [candle('2026-12-24', 1), candle('2026-12-28', 2)] });
    render(<StockChart instrumentKey="K" />);
    fireEvent.click(screen.getByRole('button', { name: '1Y' }));
    await waitFor(() =>
      expect(chartsApi.history).toHaveBeenCalledWith('K', '1Y', 'weeks', '1', expect.any(AbortSignal))
    );
  });

  it('a live tick glides the last point and lands exactly on the new price', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-28T04:37:30Z')); // 10:07:30 IST
    chartsApi.intraday.mockResolvedValue({ data: [candle('2026-12-28T10:07:00+05:30', 100)] });

    const { rerender } = render(<StockChart instrumentKey="K" marketOpen />);
    await waitFor(() => expect(areaSeries().setData).toHaveBeenCalled());

    // Drive animation frames by hand so the test does not depend on runner speed.
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    rerender(<StockChart instrumentKey="K" marketOpen livePrice={110} />);
    const start = performance.now();
    for (let i = 1; frames.length && i <= 60; i++) frames.shift()!(start + i * 16);
    expect(frames).toHaveLength(0);
    expect(areaSeries().update).toHaveBeenLastCalledWith({ time: Date.UTC(2026, 11, 28, 10, 7) / 1000, value: 110 });
    // Intermediate frames sit between the old and new price.
    const values = areaSeries().update.mock.calls.map((args: any[]) => args[0].value as number);
    expect(values.every((v: number) => v >= 100 && v <= 110)).toBe(true);
  });

  it('a live tick opens a new 1m bucket anchored to the 09:15 session', async () => {
    reduceMotion();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-28T04:37:30Z')); // 10:07:30 IST
    chartsApi.intraday.mockResolvedValue({ data: [candle('2026-12-28T10:06:00+05:30', 100)] });

    const { rerender } = render(<StockChart instrumentKey="K" marketOpen />);
    await waitFor(() => expect(areaSeries().setData).toHaveBeenCalled());

    rerender(<StockChart instrumentKey="K" marketOpen livePrice={101} />);
    expect(areaSeries().update).toHaveBeenCalledWith({ time: Date.UTC(2026, 11, 28, 10, 7) / 1000, value: 101 });
  });

  it('30m buckets run 09:15, 09:45, 10:15… so a 10:07 tick updates the 09:45 candle in place', async () => {
    reduceMotion();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-28T04:37:30Z')); // 10:07:30 IST
    chartsApi.intraday.mockImplementation((_k: string, _u: string, interval: string) =>
      Promise.resolve({
        data: interval === '30' ? [candle('2026-12-28T09:45:00+05:30', 100)] : [candle('2026-12-28T10:06:00+05:30', 100)],
      })
    );

    const { rerender } = render(<StockChart instrumentKey="K" marketOpen />);
    await waitFor(() => expect(areaSeries().setData).toHaveBeenCalled());
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '30m' }));
    });
    await waitFor(() =>
      expect(areaSeries().setData).toHaveBeenLastCalledWith([{ time: Date.UTC(2026, 11, 28, 9, 45) / 1000, value: 100 }])
    );

    rerender(<StockChart instrumentKey="K" marketOpen livePrice={105} />);
    expect(areaSeries().update).toHaveBeenLastCalledWith({ time: Date.UTC(2026, 11, 28, 9, 45) / 1000, value: 105 });
  });

  it('ignores live ticks while the market is closed', async () => {
    chartsApi.intraday.mockResolvedValue({ data: [candle('2026-12-28T10:06:00+05:30', 100)] });
    const { rerender } = render(<StockChart instrumentKey="K" />);
    await waitFor(() => expect(areaSeries().setData).toHaveBeenCalled());
    rerender(<StockChart instrumentKey="K" livePrice={101} />);
    expect(areaSeries().update).not.toHaveBeenCalled();
  });
});
