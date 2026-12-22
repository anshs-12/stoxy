/**
 * prefetch.ts — warm a stock/index page before the click lands.
 *
 * On hover (after a short intent delay), focus or touch, this loads the page's
 * code chunks and fires the same cached requests the page makes on mount
 * (details, live-price snapshot, first chart candles). By the time the user
 * clicks, the page renders from cache instead of waiting on the network.
 */
import {chartsApi, indexApi, INITIAL_CHART_INTERVAL, stocksApi, tickerApi} from './api';
import {initialExchangeFor, resolveStockPayload} from './stockPayload';

const REPEAT_WINDOW_MS = 30_000;
const HOVER_INTENT_MS = 80;
const recent = new Map<string, number>();

function saveData(): boolean {
    const conn = (navigator as any).connection;
    return Boolean(conn?.saveData) || /(^|-)2g$/.test(conn?.effectiveType ?? '');
}

function once(key: string, run: () => void) {
    if (saveData()) return;
    const now = Date.now();
    const last = recent.get(key);
    if (last && now - last < REPEAT_WINDOW_MS) return;
    recent.set(key, now);
    if (recent.size > 200) recent.delete(recent.keys().next().value!);
    run();
}

const ignore = () => {};
const loadChartChunk = () => import('../components/ui/StockChart').catch(ignore);

export function prefetchStock(symbol: string, preloadedState?: any) {
    once(`stock:${symbol}:${preloadedState?.exchange ?? ''}`, () => {
        import('../components/pages/StockDetails').catch(ignore);
        loadChartChunk();
        (async () => {
            const payload = await resolveStockPayload(symbol, preloadedState, initialExchangeFor(preloadedState));
            if (!payload) return;
            if (payload.instrumentKey) tickerApi.getLtpcSnapshot(payload.instrumentKey).catch(ignore);
            const r = await stocksApi.getDetails(payload);
            const key = r.data.instrumentKey;
            if (key) {
                chartsApi.intraday(key, INITIAL_CHART_INTERVAL.unit, INITIAL_CHART_INTERVAL.interval).catch(ignore);
                if (key !== payload.instrumentKey) tickerApi.getLtpcSnapshot(key).catch(ignore);
            }
        })().catch(ignore);
    });
}

export function prefetchIndex(instrumentKey: string) {
    once(`index:${instrumentKey}`, () => {
        import('../components/pages/IndexDetail').catch(ignore);
        loadChartChunk();
        indexApi.getByInstrumentKey(instrumentKey).catch(ignore);
        tickerApi.getLtpcSnapshot(instrumentKey).catch(ignore);
        chartsApi.intraday(instrumentKey, INITIAL_CHART_INTERVAL.unit, INITIAL_CHART_INTERVAL.interval).catch(ignore);
    });
}

// One pending hover at a time is enough: moving to another row cancels it.
let hoverTimer: ReturnType<typeof setTimeout> | undefined;

/** Spread onto a clickable element: prefetches on hover intent, focus or touch. */
export function prefetchOnIntent(run: () => void) {
    return {
        onMouseEnter: () => {
            clearTimeout(hoverTimer);
            hoverTimer = setTimeout(run, HOVER_INTENT_MS);
        },
        onMouseLeave: () => clearTimeout(hoverTimer),
        onFocus: run,
        onTouchStart: run,
    };
}
