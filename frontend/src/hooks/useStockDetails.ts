import { useState, useEffect, useCallback, useRef } from 'react';
import { stocksApi, portfolioApi, watchlistApi, tickerApi } from '../lib/api';
import { StockDetail, WatchlistSummary } from '../types';
import { useToast } from '../context/ToastContext';
import { marketSocket } from '../lib/marketSocket';
import { readPersisted, writePersisted } from '../lib/persist';
import { initialExchangeFor, resolveStockPayload, type Exchange } from '../lib/stockPayload';
import { useCoalescedTicks } from './useCoalescedTicks';

// Last-seen page data, shown instantly on a repeat visit while fresh data loads.
interface CachedStock {
  stock: StockDetail;
  ltp: number | null;
  ltt: number | null;
  cp: number | null;
}

const cacheKeyFor = (symbol: string, exchange: Exchange) => `stock:${symbol.toUpperCase()}:${exchange}`;

export const useStockDetails = (symbol: string | undefined, preloadedState?: any) => {
  const initialExchange = initialExchangeFor(preloadedState);
  // Read once on mount so the first render already shows cached data (no spinner flash).
  const [initialCache] = useState(() => symbol ? readPersisted<CachedStock>(cacheKeyFor(symbol, initialExchange)) : null);
  const [exchange, setExchange] = useState<Exchange>(initialExchange);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [stock, setStock] = useState<StockDetail | null>(initialCache?.stock ?? null);
  const [loading, setLoading] = useState(!initialCache);
  const [error, setError] = useState('');
  const [watchlists, setWatchlists] = useState<WatchlistSummary[]>([]);
  const [wlLoading, setWlLoading] = useState(false);
  const [ltp, setLtp] = useState<number | null>(initialCache?.ltp ?? null);
  const [ltt, setLtt] = useState<number | null>(initialCache?.ltt ?? null);   // last traded timestamp (ms)
  const [cp, setCp] = useState<number | null>(initialCache?.cp ?? null);     // previous close
  const instrumentKeyRef = useRef<string | null>(initialCache?.stock.instrumentKey || null);
  const { addToast } = useToast();

  const loadStock = useCallback(async () => {
    if (!symbol) return;
    const cacheKey = cacheKeyFor(symbol, exchange);
    const cached = readPersisted<CachedStock>(cacheKey);
    if (cached) {
      // Stale-while-revalidate: show the last-seen data now, refresh below.
      setStock(cached.stock);
      instrumentKeyRef.current = cached.stock.instrumentKey || null;
      setLtp(cached.ltp);
      setLtt(cached.ltt);
      setCp(cached.cp);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError('');
    try {
      const payload = await resolveStockPayload(symbol, preloadedState, exchange);
      if (!payload) {
        setError(`Stock "${symbol}" not found.`);
        return;
      }

      // The LTPC snapshot only needs the instrument key, which we already know
      // from the payload — start it alongside the details request.
      const snapshotKey = payload.instrumentKey;
      const snapshot = snapshotKey
        ? tickerApi.getLtpcSnapshot(snapshotKey).catch(() => null) // non-fatal — market may be closed
        : Promise.resolve(null);

      const r = await stocksApi.getDetails(payload);
      setStock(r.data);

      const key = r.data.instrumentKey;
      instrumentKeyRef.current = key || null;

      let live: { ltp: number | null; ltt: number | null; cp: number | null } | null = null;
      if (key) {
        const t = key === snapshotKey
          ? await snapshot
          : await tickerApi.getLtpcSnapshot(key).catch(() => null);
        const tick = t?.data?.[key];
        if (tick?.ltp != null) {
          live = {
            ltp: Number(tick.ltp),
            ltt: tick.ltt ? Number(tick.ltt) : null,
            cp: tick.cp != null ? Number(tick.cp) : null,
          };
          setLtp(live.ltp);
          setLtt(live.ltt);
          setCp(live.cp);
        }
      }
      writePersisted<CachedStock>(cacheKey, {
        stock: r.data,
        ltp: live?.ltp ?? cached?.ltp ?? null,
        ltt: live?.ltt ?? cached?.ltt ?? null,
        cp: live?.cp ?? cached?.cp ?? null,
      });
    } catch (err: any) {
      const status = err?.response?.status;
      if (exchange !== initialExchange) {
        // the requested exchange has no instrument for this stock — revert
        setSwitchError(`${exchange} stock does not exist for ${symbol}.`);
        setExchange(initialExchange);
      } else if (status === 404) {
        setError(`Stock "${symbol}" not found.`);
      } else if (!cached) {
        // With cached data on screen, a failed refresh keeps showing it.
        setError('Failed to load stock data. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  }, [symbol, preloadedState, exchange, initialExchange]);

  const loadWatchlists = useCallback(async () => {
    try {
      const r = await watchlistApi.getAll();
      setWatchlists(r.data);
    } catch {
      // non-fatal — user may not be logged in
    }
  }, []);

  const switchExchange = useCallback((ex: 'NSE' | 'BSE') => {
    if (ex !== exchange && stock) setExchange(ex);
  }, [exchange, stock]);

  const clearSwitchError = useCallback(() => setSwitchError(null), []);

  useEffect(() => {
    loadStock();
    loadWatchlists();
  }, [loadStock, loadWatchlists]);

  // ── Live price updates via WebSocket ──
  // Subscribe to fullFeed for the stock detail page (OHLC + depth).
  // Falls back gracefully: if market is closed (code 4000) the WebSocket is
  // not retried and we keep displaying the REST snapshot loaded above.
  const pushTick = useCoalescedTicks((batch) => {
    const key = instrumentKeyRef.current;
    if (!key) return;
    const msg = batch.get(key);
    if (!msg) return;
    if (msg.ltp != null) setLtp(Number(msg.ltp));
    if (msg.ltt != null) setLtt(Number(msg.ltt));
    if (msg.cp != null) setCp(Number(msg.cp));
  });

  useEffect(() => {
    const key = instrumentKeyRef.current;
    if (!key) return;

    // Subscribe returns an unsubscribe function
    const wsUnsub = marketSocket.subscribe([key], 'fullFeed');
    const tickUnsub = marketSocket.addTickListener(pushTick);

    return () => {
      wsUnsub();
      tickUnsub();
    };
  // Re-run when instrumentKey is resolved (stock loads asynchronously)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stock?.instrumentKey, pushTick]);

  const addToWatchlist = async (wlId: number, wlName: string) => {
    if (!symbol || !stock) return false;
    setWlLoading(true);
    try {
      const priceAddedAt = ltp ?? 0;
      await watchlistApi.addStock(wlId, stock.stockSymbol, stock.instrumentKey, priceAddedAt);
      addToast(`Added to ${wlName}`, 'success');
      return true;
    } catch (err: any) {
      addToast(err.response?.data?.message || `Failed to add to ${wlName}`, 'error');
      return false;
    } finally {
      setWlLoading(false);
    }
  };

  const buyStock = async (quantity: number, buyPrice: number) => {
    if (!symbol || !stock) return false;
    try {
      await portfolioApi.buyStock(stock.stockSymbol, quantity, buyPrice, stock.instrumentKey);
      addToast(`Bought ${quantity} shares of ${symbol}`, 'success');
      return true;
    } catch (err: any) {
      addToast(err.response?.data?.message || 'Purchase failed', 'error');
      return false;
    }
  };

  const sellStock = async (quantity: number, sellingPrice: number) => {
    if (!symbol || !stock) return false;
    try {
      await portfolioApi.sellStock(stock.stockSymbol, quantity, sellingPrice, stock.instrumentKey);
      addToast(`Sold ${quantity} shares of ${symbol}`, 'success');
      return true;
    } catch (err: any) {
      addToast(err.response?.data?.message || 'Sale failed', 'error');
      return false;
    }
  };

  return {
    stock,
    loading,
    error,
    ltp,
    ltt,
    cp,
    exchange,
    switchExchange,
    switchError,
    clearSwitchError,
    watchlists,
    wlLoading,
    addToWatchlist,
    buyStock,
    sellStock,
    refreshStock: loadStock,
  };
};
