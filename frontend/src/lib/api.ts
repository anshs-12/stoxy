import {createHttp, CanceledError} from './http';
import type {
    IndexDetail,
    IndexSearchResponse,
    IndexSearchDTO,
    StockSearchResponse,
    StockSearchDTO,
    StockDetail,
    ScreenerResponse,
    WatchlistSummary,
    WatchlistDetail,
    PortfolioResponse,
    TransactionResponse,
    UserInfo,
    LtpcData,
    FullFeedData,
    MarketStatus,
    MarketHoliday,
} from '../types';

// ── Base URL ──
// In dev, Vite proxies /api/v2 → stoxy-finance.onrender.com
// In prod, the deployed frontend should be served from the same origin or point to the live URL
const BASE_URL = import.meta.env.VITE_API_URL ?? '/api/v2';

export const api = createHttp({
    baseURL: BASE_URL,
    withCredentials: true,          // sends the HttpOnly JWT cookie automatically
    headers: {'Content-Type': 'application/json'},
    timeout: 30000,                 // 30s — Render free tier can be slow on cold start
});

// ── Error Utilities ──
export function parseApiError(err: unknown): string {
    if (!err) return 'An unknown error occurred';
    const e = err as any;
    if (e?.response?.data?.message) return String(e.response.data.message);
    if (e?.response?.data && typeof e.response.data === 'string') return e.response.data;
    if (e?.message) return String(e.message);
    return 'Request failed';
}

// ── Typed Analysis Errors ──
// Discriminated union: each variant carries the fields the UI needs to render a
// tailored message. classify() maps an axios error into one of these variants.
//
// Backend ErrorCode enum (from ApiErrorResponse.error):
//   RATE_LIMIT_EXCEEDED → 429 from RateLimitFilter
//   UNAUTHORIZED        → 401 from AuthEntryPoint
//   INTERNAL_SERVER_ERROR / UPSTOX_FEED_ERROR / unknown → treated as upstream
//   anything else → generic
export type AnalysisError =
    | { kind: 'rate_limit'; retryAfterSeconds: number | null; raw: string }
    | { kind: 'unauthorized'; raw: string }
    | { kind: 'upstream'; raw: string }
    | { kind: 'network'; raw: string }
    | { kind: 'generic'; raw: string };

export function classifyAnalysisError(err: unknown): AnalysisError {
    const raw = parseApiError(err);
    const e = err as any;
    const status: number | undefined = e?.response?.status;
    const code: string | undefined = e?.response?.data?.error;

    if (status === 429 || code === 'RATE_LIMIT_EXCEEDED') {
        // RateLimitFilter sends Retry-After (seconds) on 429.
        const retryAfterHeader = e?.response?.headers?.['retry-after'];
        const retryAfterSeconds = retryAfterHeader ? Number(retryAfterHeader) : null;
        return { kind: 'rate_limit', retryAfterSeconds, raw };
    }
    if (status === 401 || status === 403 || code === 'UNAUTHORIZED') {
        return { kind: 'unauthorized', raw };
    }
    if (
        status === 500 || status === 502 || status === 503 || status === 504 ||
        code === 'INTERNAL_SERVER_ERROR' || code === 'UPSTOX_FEED_ERROR'
    ) {
        return { kind: 'upstream', raw };
    }
    // No response at all: offline, server down, CORS, or the 2-minute timeout.
    if (!status && (e?.code === 'ERR_NETWORK' || e?.code === 'ECONNABORTED')) {
        return { kind: 'network', raw };
    }
    return { kind: 'generic', raw };
}

// ── No global 401 redirect ──
// Route protection is handled by <AuthGate> at the router level. Public pages
// make background calls to auth-required endpoints (e.g. /watchlist/), and
// individual hooks already catch those errors. 429 retries for GETs (honouring
// Retry-After) live in the http client.

// ── Lightweight in-memory request cache ──
// Dedupes in-flight GETs and keeps short-lived responses so mounting two
// components that need the same data (chart + candle stats, dashboard
// remounts, search-as-you-type) hits the backend once. Only read-only,
// idempotent endpoints are wrapped. Live ticker endpoints stay uncached.
interface CachedResponse<T> {
    value: T;
    at: number;
}

const SEARCH_TTL_MS = 5 * 60_000;
const DETAIL_TTL_MS = 5 * 60_000;
const INDEX_DETAIL_TTL_MS = 30_000;
const INTRADAY_TTL_MS = 8_000;
const LTPC_SNAPSHOT_TTL_MS = 5_000;
const HISTORY_TTL_MS = 60_000;
const MARKET_STATUS_TTL_MS = 10_000;
const HOLIDAYS_TTL_MS = 60 * 60_000;

const responseCache = new Map<string, CachedResponse<unknown>>();
const MAX_CACHE_ENTRIES = 120;

// One shared network request per key. Each caller may pass its own AbortSignal:
// aborting only detaches that caller. The underlying request is cancelled only
// once every signal-bearing caller has aborted (callers without a signal keep it
// alive). This stops one component's abort (route change, StrictMode remount,
// fast timeframe toggling) from failing the same request for everyone else.
interface PendingRequest {
    promise: Promise<unknown>;
    controller: AbortController;
    waiters: number;
}
const inFlight = new Map<string, PendingRequest>();

export interface CachedRequestOptions {
    force?: boolean;
    signal?: AbortSignal;
}

export function cachedRequest<T>(
    key: string,
    ttlMs: number,
    fetcher: (signal: AbortSignal) => Promise<T>,
    {force = false, signal}: CachedRequestOptions = {}
): Promise<T> {
    if (signal?.aborted) return Promise.reject(new CanceledError());

    const hit = responseCache.get(key);
    if (!force && hit && Date.now() - hit.at < ttlMs) {
        // Refresh recency for a tiny LRU effect.
        responseCache.delete(key);
        responseCache.set(key, hit);
        return Promise.resolve(hit.value as T);
    }

    let entry = inFlight.get(key);
    if (!entry || force) {
        const controller = new AbortController();
        const created: PendingRequest = {promise: Promise.resolve(), controller, waiters: 0};
        created.promise = fetcher(controller.signal)
            .then((value) => {
                if (responseCache.size >= MAX_CACHE_ENTRIES) {
                    const oldest = responseCache.keys().next().value;
                    if (oldest !== undefined) responseCache.delete(oldest);
                }
                responseCache.set(key, {value, at: Date.now()});
                return value;
            })
            .finally(() => {
                if (inFlight.get(key) === created) inFlight.delete(key);
            });
        inFlight.set(key, created);
        entry = created;
    }

    const shared = entry;
    shared.waiters += 1;
    if (!signal) {
        // A caller that can't cancel pins the request for good.
        shared.waiters = Number.POSITIVE_INFINITY;
        return shared.promise as Promise<T>;
    }

    return new Promise<T>((resolve, reject) => {
        const onAbort = () => {
            shared.waiters -= 1;
            if (shared.waiters <= 0) {
                if (inFlight.get(key) === shared) inFlight.delete(key);
                shared.controller.abort();
            }
            reject(new CanceledError());
        };
        signal.addEventListener('abort', onAbort, {once: true});
        (shared.promise as Promise<T>).then(
            (value) => {
                signal.removeEventListener('abort', onAbort);
                resolve(value);
            },
            (err) => {
                signal.removeEventListener('abort', onAbort);
                reject(err);
            }
        );
    });
}

// ── Index Endpoints ──
// GET /index/search?query=SENSEX  → { indexSearchDTOList: [...] }
// GET /index/search/{instrumentKey} → IndexDetailResponseDTO
export const indexApi = {
    search: (query: string, signal?: AbortSignal) =>
        cachedRequest(
            `index-search:${query.trim().toLowerCase()}`,
            SEARCH_TTL_MS,
            (s) => api.get<IndexSearchResponse>('/index/search', {params: {query}, signal: s}),
            {signal}
        ),
    getByInstrumentKey: (instrumentKey: string) =>
        cachedRequest(
            `index-detail:${instrumentKey}`,
            INDEX_DETAIL_TTL_MS,
            (s) => api.get<IndexDetail>(`/index/search/${encodeURIComponent(instrumentKey)}`, {signal: s})
        ),
};

// ── Stock Endpoints ──
// GET  /stocks/search?query=TCS → StockSearchResponseDTO { content: StockSearchDTO[] }
// POST /stocks/details body: StockSearchDTO → StockDetailResponseDTO
// GET  /stocks/search/screen?minPe=...&maxPe=...&sector=...&industry=...&pageNumber=...&pageSize=...&sortBy=...&sortOrder=...
export const stocksApi = {
    search: (query: string, page = 0, size = 10, signal?: AbortSignal) =>
        cachedRequest(
            `stock-search:${query.trim().toLowerCase()}:${page}:${size}`,
            SEARCH_TTL_MS,
            (s) =>
                api.get<StockSearchResponse>('/stocks/search', {
                    params: {query, pageNumber: page, pageSize: size},
                    signal: s,
                }),
            {signal}
        ),

    // Full StockSearchDTO: { stockName, stockSymbol, companyName, exchange, instrumentKey, isin }
    getDetails: (searchDTO: {
        stockName?: string;
        stockSymbol: string;
        companyName?: string;
        exchange?: string;
        instrumentKey?: string;
        isin?: string;
    }) =>
        cachedRequest(
            `stock-details:${searchDTO.instrumentKey ?? ''}:${searchDTO.exchange ?? ''}:${searchDTO.isin ?? ''}:${searchDTO.stockSymbol}`,
            DETAIL_TTL_MS,
            (s) => api.post<StockDetail>('/stocks/details', searchDTO, {signal: s})
        ),

    screen: (params: {
        minPe?: number;
        maxPe?: number;
        sector?: string;
        industry?: string;
        pageNumber?: number;
        pageSize?: number;
        sortBy?: string;
        sortOrder?: string;
    }) =>
        cachedRequest(
            `stock-screen:${JSON.stringify(params)}`,
            30_000,
            (s) => api.get<ScreenerResponse>('/stocks/search/screen', {params, signal: s})
        ),
};

// ── Watchlist Endpoints ──
// POST /watchlist/create body: { watchlistName }
// GET  /watchlist/ → WatchlistSummaryDTO[]
// GET  /watchlist/{id} → WatchlistResponseDTO
// DELETE /watchlist/{id}
// POST /watchlist/{id}/stocks body: { stockSymbol, instrumentKey, isin, priceAddedAt }
// DELETE /watchlist/{id}/stocks?stockInstrumentKey=...
export const watchlistApi = {
    getAll: () => api.get<WatchlistSummary[]>('/watchlist/'),
    getById: (id: number) => api.get<WatchlistDetail>(`/watchlist/${id}`),
    create: (watchlistName: string) =>
        api.post<WatchlistDetail>('/watchlist/create', {watchlistName}),
    delete: (id: number) => api.delete(`/watchlist/${id}`),

    // WatchlistStockRequestDTO: { stockSymbol, instrumentKey, isin, priceAddedAt }
    addStock: (
        watchlistId: number,
        stockSymbol: string,
        instrumentKey: string,
        priceAddedAt: number,
        isin?: string
    ) =>
        api.post(`/watchlist/${watchlistId}/stocks`, {
            stockSymbol,
            instrumentKey,
            isin: isin ?? '',
            priceAddedAt,
        }),

    removeStock: (watchlistId: number, stockInstrumentKey: string) =>
        api.delete(`/watchlist/${watchlistId}/stocks`, {
            params: {stockInstrumentKey},
        }),
};

// ── Ticker Endpoints ──
// GET /ticker/live/ltpc?instrumentKeyList=KEY1&instrumentKeyList=KEY2...
// GET /ticker/live/fullFeed?instrumentKeyList=KEY1&instrumentKeyList=KEY2...
//
// Spring @RequestParam List<String> works with repeated query params:
//   ?instrumentKeyList=NSE_EQ|INE002A01018&instrumentKeyList=NSE_EQ|INE009A01021
// Axios serializes arrays as repeated params by default.
export const tickerApi = {
    getLtpc: (instrumentKeys: string[]) =>
        api.get<Record<string, LtpcData>>('/ticker/live/ltpc', {
            params: {instrumentKeyList: instrumentKeys},
            // Serialize as repeated params: instrumentKeyList=K1&instrumentKeyList=K2
            paramsSerializer: (params) => {
                const parts: string[] = [];
                for (const key of params.instrumentKeyList as string[]) {
                    parts.push(`instrumentKeyList=${encodeURIComponent(key)}`);
                }
                return parts.join('&');
            },
        }),

    // Single-key snapshot for opening a detail page. Cached briefly so a hover
    // prefetch and the page's own mount request share one call; live ticks
    // take over from the WebSocket right after.
    getLtpcSnapshot: (instrumentKey: string) =>
        cachedRequest(
            `ltpc-snapshot:${instrumentKey}`,
            LTPC_SNAPSHOT_TTL_MS,
            (s) => api.get<Record<string, LtpcData>>('/ticker/live/ltpc', {
                params: {instrumentKeyList: [instrumentKey]},
                signal: s,
            })
        ),

    getFullFeed: (instrumentKeys: string[]) =>
        api.get<Record<string, FullFeedData>>('/ticker/live/fullFeed', {
            params: {instrumentKeyList: instrumentKeys},
            paramsSerializer: (params) => {
                const parts: string[] = [];
                for (const key of params.instrumentKeyList as string[]) {
                    parts.push(`instrumentKeyList=${encodeURIComponent(key)}`);
                }
                return parts.join('&');
            },
        }),
};

// ── Portfolio Endpoints ──
// GET  /portfolio/ → PortfolioResponseDTO
// POST /portfolio/buyStock body: { stockSymbol, quantity, buyPrice, instrumentKey, isin }
// POST /portfolio/sellStock body: { stockSymbol, quantity, instrumentKey, sellingPrice }
// GET  /portfolio/transaction/{stockSymbol} → TransactionResponseDTO[]
// GET  /portfolio/transactions → TransactionResponseDTO[]
// GET  /portfolio/transactions/export → PDF blob
export const portfolioApi = {
    getPortfolio: () => api.get<PortfolioResponse>('/portfolio/'),

    // BuyStockRequestDTO: { stockSymbol, quantity, buyPrice, instrumentKey, isin }
    buyStock: (
        stockSymbol: string,
        quantity: number,
        buyPrice: number,
        instrumentKey: string,
        isin?: string
    ) =>
        api.post('/portfolio/buyStock', {
            stockSymbol,
            quantity,
            buyPrice,
            instrumentKey,
            isin: isin ?? '',
        }),

    // SellStockRequestDTO: { stockSymbol, quantity, instrumentKey, sellingPrice }
    sellStock: (
        stockSymbol: string,
        quantity: number,
        sellingPrice: number,
        instrumentKey: string
    ) =>
        api.post('/portfolio/sellStock', {
            stockSymbol,
            quantity,
            sellingPrice,
            instrumentKey,
        }),

    getTransactionsByStock: (stockSymbol: string) =>
        api.get<TransactionResponse[]>(`/portfolio/transaction/${encodeURIComponent(stockSymbol)}`),

    getTransactionHistory: () =>
        api.get<TransactionResponse[]>('/portfolio/transactions'),

    exportTransactionsPDF: () =>
        api.get('/portfolio/transactions/export', {responseType: 'blob'}),
};

// ── Market Status Endpoints ──
// GET /market/status → MarketStatusResponse { isOpen, nextOpeningTime, ... }
// GET /market/holidays → MarketHolidayResponse[] { date, holidayName }
export const marketApi = {
    getStatus: (force = false) =>
        cachedRequest(
            'market-status',
            MARKET_STATUS_TTL_MS,
            (s) => api.get<MarketStatus>('/market/status', {signal: s}),
            {force}
        ),
    getHolidays: (force = false) =>
        cachedRequest(
            'market-holidays',
            HOLIDAYS_TTL_MS,
            (s) => api.get<MarketHoliday[]>('/market/holidays', {signal: s}),
            {force}
        ),
};

// ── Auth Endpoints ──
// GET /auth/userInfo → UserInfoResponseDTO { userName, userEmailId, jwtToken, providerType }
// GET /auth/logout → clears JWT cookie, returns string
export const authApi = {
    getUserInfo: () => api.get<UserInfo>('/auth/userInfo'),
    logout: () => api.get('/auth/logout', { withCredentials: true }),
};

// ── Chart Types ──
export interface CandleData {
    date: string;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
}

export interface HistoryWindow {
    /** yyyy-MM-dd, inclusive. When set, overrides `range` on the backend. */
    fromDate?: string;
    /** yyyy-MM-dd, inclusive. */
    toDate?: string;
}

// The candle interval StockChart opens with (1D range → 1m candles). Hover
// prefetch requests exactly this so the chart's first load is a cache hit;
// keep in step with DEFAULT_INTERVAL['1D'] in StockChart.
export const INITIAL_CHART_INTERVAL = {unit: 'minutes', interval: '1'} as const;

// ── Charts Endpoints ──
// GET /charts/{instrumentKey}/intraday?unit=minutes&interval=15
// GET /charts/{instrumentKey}/history?range=1M&unit=days&interval=1[&fromDate=..&toDate=..]
export const chartsApi = {
    intraday: (instrumentKey: string, unit = 'minutes', interval = '15', signal?: AbortSignal) =>
        cachedRequest(
            `chart-intraday:${instrumentKey}:${unit}:${interval}`,
            INTRADAY_TTL_MS,
            (s) => api.get<CandleData[]>(`/charts/${encodeURIComponent(instrumentKey)}/intraday`, {params: {unit, interval}, signal: s}),
            {signal}
        ),

    history: (
        instrumentKey: string,
        range = '1M',
        unit = 'days',
        interval = '1',
        signal?: AbortSignal,
        dates: HistoryWindow = {}
    ) =>
        cachedRequest(
            `chart-history:${instrumentKey}:${range}:${unit}:${interval}:${dates.fromDate ?? ''}:${dates.toDate ?? ''}`,
            HISTORY_TTL_MS,
            (s) => api.get<CandleData[]>(`/charts/${encodeURIComponent(instrumentKey)}/history`, {
                params: {range, unit, interval, ...dates},
                signal: s,
            }),
            {signal}
        ),
};

// ── Analysis Endpoints (LLM-powered, slow) ──
// POST /analyze/stock body: StockSearchDTO → String (LLM prose)
// POST /analyze/index  body: IndexSearchDTO → String (LLM prose)
// These hit Tavily + ChatClient; default 30s timeout is too short.
export const analysisApi = {
    stock: (body: StockSearchDTO) =>
        api.post<string>('/analyze/stock', body, { timeout: 120_000 }),
    index: (body: IndexSearchDTO) =>
        api.post<string>('/analyze/index', body, { timeout: 120_000 }),
};


export default api;
