import { useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import {
    createChart,
    ColorType,
    CrosshairMode,
    AreaSeries,
    CandlestickSeries,
    HistogramSeries,
    LastPriceAnimationMode,
    type IChartApi,
    type ISeriesApi,
    type LogicalRange,
} from 'lightweight-charts';
import { useTheme } from '../../context/ThemeContext';
import { chartsApi, type CandleData } from '../../lib/api';
import { Skeleton } from './skeleton';
import { Logo } from './Logo';

type Range = '1D' | '1W' | '1M' | '3M' | '6M' | '1Y' | '5Y' | '10Y';
type ChartType = 'area' | 'candle';

interface IntervalOption {
    label: string;
    unit: string;
    interval: string;
    isIntraday: boolean;
}

interface ChartPoint extends CandleData {
    _t: number | string;
}

const RANGES: Range[] = ['1D', '1W', '1M', '3M', '6M', '1Y', '5Y', '10Y'];

// Upstox constraints:
// minutes: max 1M retrieval (≤15min intervals), 1 quarter (>15min)
// hours:   max 1 quarter retrieval
// days:    max 1 decade
// weeks:   no limit
// months:  no limit
export const INTERVAL_OPTIONS: Record<Range, IntervalOption[]> = {
    '1D': [
        { label: '1m',  unit: 'minutes', interval: '1',  isIntraday: true },
        { label: '5m',  unit: 'minutes', interval: '5',  isIntraday: true },
        { label: '15m', unit: 'minutes', interval: '15', isIntraday: true },
        { label: '30m', unit: 'minutes', interval: '30', isIntraday: true },
        { label: '1h',  unit: 'minutes', interval: '60', isIntraday: true },
    ],
    // hours max retrieval = 1 quarter, fully covers 1W
    '1W': [
        { label: '1h', unit: 'hours', interval: '1', isIntraday: false },
        { label: '2h', unit: 'hours', interval: '2', isIntraday: false },
        { label: '3h', unit: 'hours', interval: '3', isIntraday: false },
    ],
    // hours max retrieval = 1 quarter, fully covers 1M
    '1M': [
        { label: '1h', unit: 'hours', interval: '1', isIntraday: false },
        { label: '2h', unit: 'hours', interval: '2', isIntraday: false },
        { label: '1D', unit: 'days',  interval: '1', isIntraday: false },
    ],
    // hours max = 1 quarter = ~3M, right at the edge — use 2h+ only
    '3M': [
        { label: '2h', unit: 'hours', interval: '2', isIntraday: false },
        { label: '1D', unit: 'days',  interval: '1', isIntraday: false },
        { label: '1W', unit: 'weeks', interval: '1', isIntraday: false },
    ],
    // hours max is 1 quarter, can't cover 6M — days/weeks only
    '6M': [
        { label: '1D', unit: 'days',  interval: '1', isIntraday: false },
        { label: '1W', unit: 'weeks', interval: '1', isIntraday: false },
    ],
    '1Y': [
        { label: '1D', unit: 'days',   interval: '1', isIntraday: false },
        { label: '1W', unit: 'weeks',  interval: '1', isIntraday: false },
        { label: '1M', unit: 'months', interval: '1', isIntraday: false },
    ],
    '5Y': [
        { label: '1W', unit: 'weeks',  interval: '1', isIntraday: false },
        { label: '1M', unit: 'months', interval: '1', isIntraday: false },
    ],
    '10Y': [
        { label: '1M', unit: 'months', interval: '1', isIntraday: false },
    ],
};

export const DEFAULT_INTERVAL: Record<Range, IntervalOption> = {
    '1D':  INTERVAL_OPTIONS['1D'][0],  // 1m — must match INITIAL_CHART_INTERVAL (hover prefetch)
    '1W':  INTERVAL_OPTIONS['1W'][0],  // 1h
    '1M':  INTERVAL_OPTIONS['1M'][2],  // 1D
    '3M':  INTERVAL_OPTIONS['3M'][1],  // 1D
    '6M':  INTERVAL_OPTIONS['6M'][0],  // 1D
    '1Y':  INTERVAL_OPTIONS['1Y'][1],  // 1W
    '5Y':  INTERVAL_OPTIONS['5Y'][1],  // 1M
    '10Y': INTERVAL_OPTIONS['10Y'][0], // 1M
};

// Scroll-back pages are fetched as explicit fromDate/toDate windows that end
// just before the oldest loaded candle, so each page only carries new candles.
// Sizes stay inside Upstox's per-request retrieval limits:
//   minutes ≤15 → 1 month, minutes >15 / hours → 1 quarter, days → 1 decade.
export function pageSpanDays(unit: string, interval: string): number {
    if (unit === 'minutes') return Number(interval) <= 15 ? 27 : 85;
    if (unit === 'hours') return 85;
    if (unit === 'days') return 3 * 365;
    return 10 * 365; // weeks / months — no upstream limit
}

/** Shift a yyyy-MM-dd date by `days` (calendar arithmetic in UTC, no TZ drift). */
export function shiftDate(ymd: string, days: number): string {
    const [y, m, d] = ymd.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1, d) + days * 86_400_000);
    return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
}

export const IST_OFFSET = 5.5 * 60 * 60;
// How long the last candle takes to glide to a new tick's price.
const TICK_GLIDE_MS = 350;
export const SESSION_OPEN_SECS = (9 * 60 + 15) * 60; // 09:15 IST

export const isIntradayUnit = (unit: string) => unit === 'minutes' || unit === 'hours';

function getThemeOptions(isDark: boolean) {
    return {
        layout: {
            background: { type: ColorType.Solid, color: 'transparent' },
            textColor: isDark ? '#a1a1aa' : '#52525b',
            fontSize: 13,
        },
        grid: {
            vertLines: { visible: false },
            horzLines: { color: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)' },
        },
        rightPriceScale: {
            borderColor: isDark ? '#27272a' : '#e4e4e7',
            minimumWidth: 80,
            // Leave the bottom third for the volume bars.
            scaleMargins: { top: 0.08, bottom: 0.22 },
        },
        timeScale: {
            borderColor: isDark ? '#27272a' : '#e4e4e7',
        },
    };
}

export function getColors(isDark: boolean) {
    return {
        pos: isDark ? '#5ab870' : '#2e7d32',
        neg: isDark ? '#e06060' : '#c62828',
        areaTop: isDark ? 'rgba(90,184,112,0.18)' : 'rgba(46,125,50,0.12)',
        // Soft, solid-looking tints (like Groww) — readable without fighting the candles.
        volPos: isDark ? 'rgba(90,184,112,0.26)' : 'rgba(46,160,90,0.22)',
        volNeg: isDark ? 'rgba(224,96,96,0.26)' : 'rgba(230,90,70,0.22)',
    };
}

interface HoveredData {
    open: number; high: number; low: number; close: number; volume?: number;
}

const fmt = (n: number) =>
    n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const fmtVol = (n?: number): string | null => {
    if (!n || n === 0) return null;
    if (n >= 10_000_000) return `${(n / 10_000_000).toFixed(2)}Cr`;
    if (n >= 100_000)    return `${(n / 100_000).toFixed(2)}L`;
    if (n >= 1_000)      return `${(n / 1_000).toFixed(1)}K`;
    return String(n);
};

// Time mapper — JS Date correctly handles +05:30 offset, no manual IST math needed.
// Timestamps are shifted by IST_OFFSET so the chart's UTC axis displays IST.
export function toChartTime(date: string, unit: string): number | string {
    return isIntradayUnit(unit)
        ? Math.floor(new Date(date).getTime() / 1000) + IST_OFFSET
        : date.slice(0, 10);
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Current calendar date in IST as { y, m, d }. */
function istToday(): { y: number; m: number; d: number } {
    const s = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(new Date());
    const [y, m, d] = s.split('-').map(Number);
    return { y, m, d };
}

/** Date string of the current week's Monday (IST), matching weekly candle keys. */
export function istWeekStart(): string {
    const { y, m, d } = istToday();
    const utc = Date.UTC(y, m - 1, d);
    const dow = new Date(utc).getUTCDay(); // 0 = Sunday
    const monday = new Date(utc - ((dow + 6) % 7) * 86_400_000);
    return `${monday.getUTCFullYear()}-${pad2(monday.getUTCMonth() + 1)}-${pad2(monday.getUTCDate())}`;
}

/** Date string of the first day of the current month (IST). */
export function istMonthStart(): string {
    const { y, m } = istToday();
    return `${y}-${pad2(m)}-01`;
}

export function mapCandles(raw: CandleData[], unit: string): ChartPoint[] {
    const seen = new Set<string | number>();
    const points: ChartPoint[] = [];
    for (const candle of raw) {
        const t = toChartTime(candle.date, unit);
        if (seen.has(t)) continue;
        seen.add(t);
        points.push({ ...candle, _t: t });
    }
    points.sort((a, b) => (a._t > b._t ? 1 : a._t < b._t ? -1 : 0));
    return points;
}

interface StockChartProps {
    instrumentKey: string;
    livePrice?: number | null;
    marketOpen?: boolean;
    /** Shown next to the logo in fullscreen. */
    title?: string;
}

const CHART_HEIGHT = 400;

export const StockChart = ({ instrumentKey, livePrice, marketOpen = false, title }: StockChartProps) => {
    const { isDark } = useTheme();
    const isDarkRef    = useRef(isDark);
    const containerRef = useRef<HTMLDivElement>(null);
    const chartRef     = useRef<IChartApi | null>(null);
    const seriesRef    = useRef<ISeriesApi<any> | null>(null);
    const volSeriesRef = useRef<ISeriesApi<any> | null>(null);
    const seriesTypeRef = useRef<ChartType>('area');

    const [range, setRange]                       = useState<Range>('1D');
    const [selectedInterval, setSelectedInterval] = useState<IntervalOption>(DEFAULT_INTERVAL['1D']);
    const [chartType, setChartType]               = useState<ChartType>('area');
    const [loading, setLoading]                   = useState(true);
    const [loadingOlder, setLoadingOlder]         = useState(false);
    const [hasMore, setHasMore]                   = useState(true);
    const [error, setError]                       = useState('');
    const [hovered, setHovered]                   = useState<HoveredData | null>(null);
    const [lastBar, setLastBar]                   = useState<HoveredData | null>(null);
    const [showVolume, setShowVolume]             = useState(true);
    const [fullscreen, setFullscreen]             = useState(false);
    const wrapRef = useRef<HTMLDivElement>(null);
    // Drag-to-measure: indices into dataRef for the drag start and current end.
    const [measure, setMeasure] = useState<{ a: number; b: number } | null>(null);
    const dragStartRef = useRef<number | null>(null);
    const fullscreenRef = useRef(false);
    fullscreenRef.current = fullscreen;

    const dataRef            = useRef<ChartPoint[]>([]);
    const metaRef            = useRef({ unit: selectedInterval.unit, interval: selectedInterval.interval });
    const chartTypeRef       = useRef<ChartType>(chartType);
    const hasMoreRef         = useRef(true);
    const loadingOlderRef    = useRef(false);
    const suppressScrollRef  = useRef(false);
    const requestIdRef       = useRef(0);
    const lastLiveRef        = useRef<number | null>(null);
    const marketOpenRef      = useRef(marketOpen);
    // In-flight glide of the last candle towards the newest tick.
    const tweenRef           = useRef<{ raf: number; value: number; finish: () => void } | null>(null);
    const lastLoadAtRef      = useRef(0);
    const loadOlderRef       = useRef<() => void>(() => {});

    const showVolumeRef = useRef(showVolume);
    showVolumeRef.current = showVolume;
    isDarkRef.current = isDark;
    metaRef.current = { unit: selectedInterval.unit, interval: selectedInterval.interval };
    chartTypeRef.current = chartType;
    marketOpenRef.current = marketOpen;

    function cancelTween() {
        if (tweenRef.current) cancelAnimationFrame(tweenRef.current.raf);
        tweenRef.current = null;
    }

    // Chart instance lives for the component's lifetime; data changes update series.
    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;

        const chart = createChart(container, {
            ...getThemeOptions(isDarkRef.current),
            crosshair: { mode: CrosshairMode.Normal },
            timeScale: {
                ...getThemeOptions(isDarkRef.current).timeScale,
                timeVisible: isIntradayUnit(metaRef.current.unit),
                secondsVisible: false,
            },
            width:  container.clientWidth,
            height: CHART_HEIGHT,
            // Mouse drag measures (see below); wheel / trackpad / touch still pan and zoom.
            handleScroll: { mouseWheel: true, pressedMouseMove: false, horzTouchDrag: true, vertTouchDrag: false },
            handleScale:  true,
        });
        chartRef.current = chart;

        const onVisibleRangeChange = (logical: LogicalRange | null) => {
            if (!logical || suppressScrollRef.current) return;
            if (logical.from > 4) return;
            if (!hasMoreRef.current || loadingOlderRef.current) return;
            if (Date.now() - lastLoadAtRef.current < 900) return;
            loadOlderRef.current();
        };
        chart.timeScale().subscribeVisibleLogicalRangeChange(onVisibleRangeChange);

        chart.subscribeCrosshairMove((param) => {
            const series = seriesRef.current;
            if (!param.point || !series || !param.seriesData.has(series)) {
                setHovered(null);
                return;
            }
            const idx = Number(param.logical ?? -1);
            const d = idx >= 0 ? dataRef.current[idx] : undefined;
            if (!d) {
                setHovered(null);
                return;
            }
            if (seriesTypeRef.current === 'candle') {
                const sd = param.seriesData.get(series) as any;
                if (!sd) {
                    setHovered(null);
                    return;
                }
                setHovered({ open: sd.open, high: sd.high, low: sd.low, close: sd.close, volume: d.volume });
            } else {
                setHovered({ open: d.open, high: d.high, low: d.low, close: d.close, volume: d.volume });
            }
        });

        const observer = new ResizeObserver(() => {
            const width = container.clientWidth;
            const height = container.clientHeight;
            if (width > 0) chart.applyOptions(fullscreenRef.current && height > 0 ? { width, height } : { width });
        });
        observer.observe(container);

        return () => {
            cancelTween();
            observer.disconnect();
            chart.timeScale().unsubscribeVisibleLogicalRangeChange(onVisibleRangeChange);
            chart.remove();
            chartRef.current = null;
            seriesRef.current = null;
            volSeriesRef.current = null;
        };
    }, []);

    // Theme-only effect — applyOptions, never recreates the chart.
    useEffect(() => {
        const chart = chartRef.current;
        if (!chart) return;
        chart.applyOptions(getThemeOptions(isDark));

        const c = getColors(isDark);
        if (seriesRef.current) {
            if (seriesTypeRef.current === 'area') {
                seriesRef.current.applyOptions({
                    lineColor: c.pos,
                    topColor: c.areaTop,
                    bottomColor: 'rgba(0,0,0,0)',
                });
            } else {
                seriesRef.current.applyOptions({
                    upColor: c.pos,
                    downColor: c.neg,
                    wickUpColor: c.pos,
                    wickDownColor: c.neg,
                });
            }
        }
        if (volSeriesRef.current && dataRef.current.length) {
            volSeriesRef.current.setData(
                dataRef.current.map((d) => ({
                    time: d._t as any,
                    value: d.volume,
                    color: d.close >= d.open ? c.volPos : c.volNeg,
                }))
            );
        }
    }, [isDark]);

    // Initial load for the selected range/interval.
    useEffect(() => {
        if (!chartRef.current) return;

        const controller = new AbortController();
        const requestId = ++requestIdRef.current;

        setLoading(true);
        setError('');
        setHovered(null);
        cancelTween();
        dataRef.current = [];
        lastLiveRef.current = null;
        loadingOlderRef.current = false;
        setLoadingOlder(false);
        hasMoreRef.current = true;
        setHasMore(true);

        const load = async () => {
            try {
                const res = selectedInterval.isIntraday
                    ? await chartsApi.intraday(instrumentKey, selectedInterval.unit, selectedInterval.interval, controller.signal)
                    : await chartsApi.history(instrumentKey, range, selectedInterval.unit, selectedInterval.interval, controller.signal);

                if (controller.signal.aborted || requestId !== requestIdRef.current) return;

                const raw = (res.data ?? []) as CandleData[];
                if (raw.length === 0) {
                    setError('No data available for this range');
                    hasMoreRef.current = false;
                    setHasMore(false);
                    seriesRef.current?.setData([]);
                    volSeriesRef.current?.setData([]);
                    return;
                }

                const points = mapCandles(raw, selectedInterval.unit);
                dataRef.current = points;
                renderSeries(points, chartTypeRef.current);
                chartRef.current?.timeScale().fitContent();
            } catch (err: any) {
                if (controller.signal.aborted || requestId !== requestIdRef.current) return;
                if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') return;
                console.error('Chart error:', err);
                setError('Failed to load chart data');
            } finally {
                if (requestId === requestIdRef.current) setLoading(false);
            }
        };

        load();
        return () => controller.abort();
    }, [instrumentKey, range, selectedInterval]);

    // Chart type switch — reuse loaded data, keep the viewport where it was.
    useEffect(() => {
        const chart = chartRef.current;
        if (!chart || dataRef.current.length === 0) return;
        const visible = chart.timeScale().getVisibleLogicalRange();
        suppressScrollRef.current = true;
        renderSeries(dataRef.current, chartType);
        if (visible) chart.timeScale().setVisibleLogicalRange(visible);
        requestAnimationFrame(() => { suppressScrollRef.current = false; });
    }, [chartType]);

    useEffect(() => {
        volSeriesRef.current?.applyOptions({ visible: showVolume });
    }, [showVolume]);

    // Fullscreen: native API when available, fixed overlay either way; Esc exits.
    useEffect(() => {
        const el = wrapRef.current;
        if (fullscreen) {
            document.body.style.overflow = 'hidden';
            if (el && !document.fullscreenElement) el.requestFullscreen?.().catch(() => {});
        } else {
            document.body.style.overflow = '';
            if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
            // Back to the inline size.
            chartRef.current?.applyOptions({ height: CHART_HEIGHT });
        }
        // Re-fit once the container has its new size so the data spans the full width.
        const fit = setTimeout(() => chartRef.current?.timeScale().fitContent(), 150);
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setFullscreen(false); };
        const onFs = () => { if (!document.fullscreenElement) setFullscreen(false); };
        window.addEventListener('keydown', onKey);
        document.addEventListener('fullscreenchange', onFs);
        return () => {
            window.removeEventListener('keydown', onKey);
            document.removeEventListener('fullscreenchange', onFs);
            document.body.style.overflow = '';
            clearTimeout(fit);
        };
    }, [fullscreen]);

    // Pulse the live dot only while the market is open.
    useEffect(() => {
        if (seriesTypeRef.current !== 'area') return;
        seriesRef.current?.applyOptions({
            lastPriceAnimation: marketOpen ? LastPriceAnimationMode.Continuous : LastPriceAnimationMode.Disabled,
        });
    }, [marketOpen]);

    // Live price — update the latest candle (or open a new bucket) as ticks arrive.
    useEffect(() => {
        if (livePrice == null || !Number.isFinite(livePrice) || !marketOpen) return;
        const chart = chartRef.current;
        const series = seriesRef.current;
        const data = dataRef.current;
        if (!chart || !series || data.length === 0) return;
        if (lastLiveRef.current === livePrice) return;
        lastLiveRef.current = livePrice;

        const { unit, interval } = metaRef.current;
        const last = data[data.length - 1];
        let time: number | string = last._t;
        let append = false;

        if (isIntradayUnit(unit)) {
            // Upstox buckets intraday candles from the 09:15 session open
            // (30m → 09:15, 09:45…; 1h → 09:15, 10:15…), not from the clock hour.
            const seconds = Number(interval) * (unit === 'minutes' ? 60 : 3600);
            const now = Math.floor(Date.now() / 1000) + IST_OFFSET;
            const sessionOpen = Math.floor(now / 86_400) * 86_400 + SESSION_OPEN_SECS;
            if (now < sessionOpen) return;
            const bucket = sessionOpen + Math.floor((now - sessionOpen) / seconds) * seconds;
            if (bucket > (last._t as number)) {
                time = bucket;
                append = true;
            }
        } else if (unit === 'days') {
            const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
            if (today > (last._t as string)) {
                time = today;
                append = true;
            }
        } else if (unit === 'weeks') {
            const weekStart = istWeekStart();
            if (weekStart > (last._t as string)) {
                time = weekStart;
                append = true;
            }
        } else if (unit === 'months') {
            const monthStart = istMonthStart();
            if (monthStart > (last._t as string)) {
                time = monthStart;
                append = true;
            }
        } else {
            return;
        }

        const close = livePrice;
        const open = append ? last.close : last.open;
        const high = append ? close : Math.max(last.high, close);
        const low = append ? close : Math.min(last.low, close);
        const point: ChartPoint = append
            ? { date: String(time), open, high, low, close, volume: 0, _t: time }
            : { ...last, open, high, low, close };

        const visible = chart.timeScale().getVisibleLogicalRange();
        const wasAtRight = !visible || visible.to >= data.length - 2;

        if (append) data.push(point);
        else data[data.length - 1] = point;

        // Glide the line/candle from where it is drawn now to the new price
        // instead of jumping, so the chart visibly "draws" as ticks stream in.
        const isArea = seriesTypeRef.current === 'area';
        const draw = (v: number) => {
            if (isArea) series.update({ time: time as any, value: v });
            else series.update({ time: time as any, open, high: Math.max(high, v), low: Math.min(low, v), close: v });
        };
        const from = append ? open : (tweenRef.current?.value ?? last.close);
        // A new candle is starting: land the previous one on its final price first.
        if (append) tweenRef.current?.finish();
        cancelTween();
        const reduceMotion = typeof window !== 'undefined'
            && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        if (reduceMotion || from === close || document.hidden) {
            draw(close);
        } else {
            const started = performance.now();
            const step = (now: number) => {
                // rAF timestamps can precede performance.now() taken this frame; clamp so we never overshoot backwards.
                const t = Math.min(1, Math.max(0, (now - started) / TICK_GLIDE_MS));
                const eased = 1 - Math.pow(1 - t, 3); // ease-out cubic
                const v = from + (close - from) * eased;
                draw(v);
                if (t < 1) tweenRef.current = { raf: requestAnimationFrame(step), value: v, finish: () => draw(close) };
                else tweenRef.current = null;
            };
            tweenRef.current = { raf: requestAnimationFrame(step), value: from, finish: () => draw(close) };
        }

        const c = getColors(isDarkRef.current);
        volSeriesRef.current?.update({
            time: time as any,
            value: point.volume,
            color: close >= open ? c.volPos : c.volNeg,
        });

        setLastBar({ open: point.open, high: point.high, low: point.low, close: point.close, volume: point.volume });
        if (append && wasAtRight) chart.timeScale().scrollToRealTime();
    }, [livePrice, marketOpen]);

    function renderSeries(points: ChartPoint[], type: ChartType) {
        const chart = chartRef.current;
        if (!chart) return;
        cancelTween();

        const c = getColors(isDarkRef.current);
        chart.applyOptions({
            timeScale: {
                timeVisible: isIntradayUnit(metaRef.current.unit),
                secondsVisible: false,
            },
        });

        if (!seriesRef.current || seriesTypeRef.current !== type) {
            if (seriesRef.current) {
                chart.removeSeries(seriesRef.current);
                seriesRef.current = null;
            }
            if (volSeriesRef.current) {
                chart.removeSeries(volSeriesRef.current);
                volSeriesRef.current = null;
            }

            if (type === 'area') {
                seriesRef.current = chart.addSeries(AreaSeries, {
                    lineColor: c.pos,
                    topColor: c.areaTop,
                    bottomColor: 'rgba(0,0,0,0)',
                    lineWidth: 2,
                    priceLineVisible: false,
                    lastPriceAnimation: marketOpenRef.current
                        ? LastPriceAnimationMode.Continuous
                        : LastPriceAnimationMode.Disabled,
                });
            } else {
                seriesRef.current = chart.addSeries(CandlestickSeries, {
                    upColor: c.pos,
                    downColor: c.neg,
                    borderVisible: false,
                    wickUpColor: c.pos,
                    wickDownColor: c.neg,
                });
            }
            seriesTypeRef.current = type;

            volSeriesRef.current = chart.addSeries(HistogramSeries, {
                priceFormat: { type: 'volume' },
                priceScaleId: 'vol',
                lastValueVisible: false,
                priceLineVisible: false,
                visible: showVolumeRef.current,
            });
            chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
        }

        const tail = points[points.length - 1];
        if (tail) setLastBar({ open: tail.open, high: tail.high, low: tail.low, close: tail.close, volume: tail.volume });

        const series = seriesRef.current!;
        if (type === 'area') {
            series.setData(points.map((p) => ({ time: p._t as any, value: p.close })));
        } else {
            series.setData(
                points.map((p) => ({
                    time: p._t as any,
                    open: p.open,
                    high: p.high,
                    low: p.low,
                    close: p.close,
                }))
            );
        }

        volSeriesRef.current!.setData(
            points.map((p) => ({
                time: p._t as any,
                value: p.volume,
                color: p.close >= p.open ? c.volPos : c.volNeg,
            }))
        );
    }

    function loadOlder() {
        if (loadingOlderRef.current || !hasMoreRef.current) return;
        const current = dataRef.current;
        if (current.length === 0) return;

        const { unit, interval } = metaRef.current;
        const oldestDate = current[0].date.slice(0, 10);
        const toDate = shiftDate(oldestDate, -1);
        const fromDate = shiftDate(toDate, -pageSpanDays(unit, interval));

        const requestId = requestIdRef.current;
        loadingOlderRef.current = true;
        lastLoadAtRef.current = Date.now();
        setLoadingOlder(true);

        chartsApi
            .history(instrumentKey, range, unit, interval, undefined, { fromDate, toDate })
            .then((res) => {
                if (requestId !== requestIdRef.current) return;
                const raw = (res.data ?? []) as CandleData[];
                const seen = new Set(current.map((p) => p._t));
                const older = mapCandles(raw, unit).filter((p) => !seen.has(p._t));

                // An empty page means we've walked past the start of the
                // instrument's (or the upstream's) available history.
                if (older.length === 0) {
                    hasMoreRef.current = false;
                    setHasMore(false);
                    return;
                }

                const merged = older[older.length - 1]._t < current[0]._t
                    ? [...older, ...current]
                    : [...older, ...current].sort((a, b) => (a._t > b._t ? 1 : a._t < b._t ? -1 : 0));
                dataRef.current = merged;

                const chart = chartRef.current;
                if (!chart) return;
                const visible = chart.timeScale().getVisibleLogicalRange();
                suppressScrollRef.current = true;
                renderSeries(merged, chartTypeRef.current);
                if (visible) {
                    const anchorIdx = merged.findIndex((p) => p._t === current[0]._t);
                    const added = anchorIdx >= 0 ? anchorIdx : merged.length - current.length;
                    chart.timeScale().setVisibleLogicalRange({
                        from: visible.from + added,
                        to: visible.to + added,
                    });
                }
                requestAnimationFrame(() => { suppressScrollRef.current = false; });
            })
            .catch(() => {
                if (requestId !== requestIdRef.current) return;
                // Transient failure — back off ~5s before the edge can retry.
                lastLoadAtRef.current = Date.now() + 5_000;
            })
            .finally(() => {
                if (requestId !== requestIdRef.current) return;
                loadingOlderRef.current = false;
                setLoadingOlder(false);
            });
    }

    loadOlderRef.current = loadOlder;

    const handleRangeChange = (r: Range) => {
        setRange(r);
        setSelectedInterval(DEFAULT_INTERVAL[r]);
    };

    const indexAt = (clientX: number): number | null => {
        const chart = chartRef.current, el = containerRef.current, n = dataRef.current.length;
        if (!chart || !el || !n) return null;
        const logical = chart.timeScale().coordinateToLogical(clientX - el.getBoundingClientRect().left);
        if (logical == null) return null;
        return Math.max(0, Math.min(n - 1, Math.round(Number(logical))));
    };
    const onMeasureDown = (e: React.PointerEvent) => {
        if (e.pointerType !== 'mouse' || e.button !== 0) return;
        const i = indexAt(e.clientX);
        if (i == null) return;
        dragStartRef.current = i;
        setMeasure({ a: i, b: i });
    };
    const onMeasureMove = (e: React.PointerEvent) => {
        if (dragStartRef.current == null) return;
        const i = indexAt(e.clientX);
        if (i != null) setMeasure({ a: dragStartRef.current, b: i });
    };
    const endMeasure = () => { dragStartRef.current = null; setMeasure(null); };

    const fmtWhen = (iso: string) => {
        const d = new Date(iso);
        return isIntradayUnit(metaRef.current.unit)
            ? d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
            : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
    };

    const measureOverlay = (() => {
        if (!measure || measure.a === measure.b) return null;
        const chart = chartRef.current, series = seriesRef.current, data = dataRef.current;
        if (!chart || !series) return null;
        const [i1, i2] = measure.a < measure.b ? [measure.a, measure.b] : [measure.b, measure.a];
        const p1 = data[i1], p2 = data[i2];
        const x1 = chart.timeScale().logicalToCoordinate(i1 as any);
        const x2 = chart.timeScale().logicalToCoordinate(i2 as any);
        if (!p1 || !p2 || x1 == null || x2 == null) return null;
        const y1 = series.priceToCoordinate(p1.close), y2 = series.priceToCoordinate(p2.close);
        const diff = p2.close - p1.close;
        const pct = p1.close ? (diff / p1.close) * 100 : 0;
        const pos = diff >= 0;
        const sign = pos ? '+' : '-';
        return (
            <div className="pointer-events-none absolute inset-x-0 top-0 z-20" style={{ bottom: chart.timeScale().height() }}>
                <div className={`absolute inset-y-0 border-x border-dashed border-muted ${pos ? 'bg-[color-mix(in_srgb,var(--color-positive)_10%,transparent)]' : 'bg-[color-mix(in_srgb,var(--color-negative)_10%,transparent)]'}`}
                     style={{ left: x1, width: x2 - x1 }} />
                {[[x1, y1], [x2, y2]].map(([x, y], k) => y != null && (
                    <span key={k} className={`absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-[var(--color-bg-surface)] ${pos ? 'bg-positive' : 'bg-negative'}`}
                          style={{ left: x as number, top: y as number }} />
                ))}
                <div className="absolute top-2 whitespace-nowrap rounded-md border border-border-light bg-surface px-3 py-2 shadow-sm"
                     style={{ left: Math.max(0, Math.min(x1, (containerRef.current?.clientWidth ?? 0) - 210)) }}>
                    <p className={`font-mono text-[13px] font-semibold tabular-nums ${pos ? 'text-positive' : 'text-negative'}`}>
                        {sign}{fmt(Math.abs(diff))} ({sign}{Math.abs(pct).toFixed(2)}%)
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted">{fmtWhen(p1.date)} – {fmtWhen(p2.date)}</p>
                </div>
            </div>
        );
    })();

    const bar = hovered ?? lastBar;
    const up = bar ? bar.close >= bar.open : true;

    return (
        <div ref={wrapRef}
             className={fullscreen ? 'fixed inset-0 z-[100] flex flex-col gap-2 bg-base p-4 md:p-6' : 'space-y-2'}>

            {fullscreen && (
                <div className="flex items-center justify-between gap-4 border-b border-border-light pb-3">
                    <div className="flex min-w-0 items-baseline gap-3">
                        <Logo className="text-[20px]" />
                        {title && <span className="truncate text-[14px] font-medium text-muted">{title}</span>}
                    </div>
                    <button onClick={() => setFullscreen(false)} aria-label="Exit fullscreen"
                            className="flex items-center gap-1.5 rounded-md border border-border-light px-2.5 py-1.5 text-[12px] text-muted transition-colors hover:border-accent hover:text-primary">
                        <Minimize2 className="h-3.5 w-3.5" /> Exit <kbd className="font-mono text-[10px] opacity-70">Esc</kbd>
                    </button>
                </div>
            )}

            {/* Top row — sub-interval buttons + live / scroll-back status */}
            <div className="flex items-center justify-between gap-2">
                <div className="flex gap-1 flex-wrap">
                    {INTERVAL_OPTIONS[range].map(opt => (
                        <button
                            key={opt.label}
                            onClick={() => setSelectedInterval(opt)}
                            className={`px-2 py-1 text-[10px] font-mono rounded-md transition-colors ${
                                selectedInterval.label === opt.label
                                    ? 'bg-accent text-white'
                                    : 'text-muted hover:text-primary hover:bg-neutral'
                            }`}
                        >
                            {opt.label}
                        </button>
                    ))}
                </div>
                <div className="flex items-center gap-3 shrink-0">
                    {loadingOlder && (
                        <span className="text-[9px] font-mono text-muted uppercase tracking-widest">
                            Loading older…
                        </span>
                    )}
                    {!loadingOlder && !loading && !error && hasMore && (
                        <span className="hidden text-[9px] font-mono text-muted uppercase tracking-widest sm:inline">
                            Drag to measure · scroll for history
                        </span>
                    )}
                    {marketOpen && (
                        <span className="flex items-center gap-1 text-[9px] font-mono text-positive uppercase tracking-widest">
                            <span className="h-1.5 w-1.5 rounded-full bg-positive animate-pulse" />
                            Live
                        </span>
                    )}
                    {!fullscreen && (
                        <button onClick={() => setFullscreen(true)} aria-label="Fullscreen chart" title="Fullscreen"
                                className="rounded-md p-1.5 text-muted transition-colors hover:bg-neutral hover:text-primary">
                            <Maximize2 className="h-3.5 w-3.5" />
                        </button>
                    )}
                </div>
            </div>

            {/* OHLC + volume legend — last candle by default, hovered candle on hover */}
            <div className="flex min-h-5 flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums">
                {bar ? (
                    <span className="flex flex-wrap items-center gap-x-3">
                        {(['O', 'H', 'L', 'C'] as const).map(k => (
                            <span key={k} className="text-muted">
                                {k} <span className={up ? 'text-positive' : 'text-negative'}>
                                    {fmt(k === 'O' ? bar.open : k === 'H' ? bar.high : k === 'L' ? bar.low : bar.close)}
                                </span>
                            </span>
                        ))}
                    </span>
                ) : (
                    <span className="text-muted text-[10px]">&nbsp;</span>
                )}
                <label className="flex cursor-pointer select-none items-center gap-1.5 text-muted">
                    <input type="checkbox" checked={showVolume} onChange={e => setShowVolume(e.target.checked)}
                           className="h-3 w-3 cursor-pointer accent-[color:var(--color-accent)]" />
                    Volume
                    {showVolume && fmtVol(bar?.volume) && (
                        <span className={up ? 'text-positive' : 'text-negative'}>{fmtVol(bar?.volume)}</span>
                    )}
                </label>
            </div>

            {/* Chart area */}
            <div className={`relative ${fullscreen ? 'min-h-0 flex-1' : ''}`}>
                {loading && (
                    <div className="absolute inset-0 z-10 flex flex-col gap-2 pointer-events-none">
                        <Skeleton className="rounded-lg" style={{ height: fullscreen ? '78%' : 320 }} />
                        <Skeleton className="rounded-lg" style={{ height: fullscreen ? '18%' : 64 }} />
                    </div>
                )}
                {error && !loading && (
                    <div className="absolute inset-0 z-10 flex items-center justify-center text-[12px] text-muted bg-base/60">
                        {error}
                    </div>
                )}
                <div ref={containerRef} className={fullscreen ? 'absolute inset-0' : 'w-full'}
                     onPointerDown={onMeasureDown} onPointerMove={onMeasureMove}
                     onPointerUp={endMeasure} onPointerLeave={endMeasure} />
                {measureOverlay}
            </div>

            {/* Bottom row — range selector + chart type */}
            <div className="flex items-center justify-between pt-1">
                <div className="flex gap-1 flex-wrap">
                    {RANGES.map(r => (
                        <button
                            key={r}
                            onClick={() => handleRangeChange(r)}
                            className={`px-2.5 py-1 text-[10px] font-mono rounded-md transition-colors ${
                                range === r
                                    ? 'bg-accent text-white'
                                    : 'text-muted hover:text-primary hover:bg-neutral'
                            }`}
                        >
                            {r}
                        </button>
                    ))}
                </div>
                <div className="flex gap-1">
                    {(['area', 'candle'] as ChartType[]).map(t => (
                        <button
                            key={t}
                            onClick={() => setChartType(t)}
                            className={`px-2.5 py-1 text-[10px] font-mono rounded-md transition-colors capitalize ${
                                chartType === t
                                    ? 'bg-accent text-white'
                                    : 'text-muted hover:text-primary hover:bg-neutral'
                            }`}
                        >
                            {t}
                        </button>
                    ))}
                </div>
            </div>
        </div>
    );
};
