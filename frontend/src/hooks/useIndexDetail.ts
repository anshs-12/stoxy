import { useState, useEffect, useCallback } from 'react';
import { indexApi, tickerApi } from '../lib/api';
import { marketSocket } from '../lib/marketSocket';
import { readPersisted, writePersisted } from '../lib/persist';
import { useCoalescedTicks } from './useCoalescedTicks';
import type { IndexDetail, LtpcData } from '../types';

export interface IndexDetailWithLive extends IndexDetail {
  liveLtp: number | null;
  liveCp: number | null;
  liveChange: number | null;
  livePChange: number | null;
}

const cacheKeyFor = (instrumentKey: string) => `index:${instrumentKey}`;

export const useIndexDetail = (rawSymbol: string | undefined) => {
  // React Router v7 already URL-decodes params, so rawSymbol is the decoded key
  // e.g. "NSE_INDEX|Nifty 50" (NOT "NSE_INDEX%7CNifty%2050")
  const instrumentKey = rawSymbol ? decodeURIComponent(rawSymbol) : undefined;

  // Last-seen data shows instantly on a repeat visit (no spinner flash), then refreshes.
  const [index, setIndex] = useState<IndexDetailWithLive | null>(() =>
    instrumentKey ? readPersisted<IndexDetailWithLive>(cacheKeyFor(instrumentKey)) : null
  );
  const [loading, setLoading] = useState(() => index == null);
  const [error, setError] = useState('');

  const loadIndex = useCallback(async () => {
    if (!instrumentKey) return;
    const cached = readPersisted<IndexDetailWithLive>(cacheKeyFor(instrumentKey));
    if (cached) {
      setIndex(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError('');
    try {
      // Detail and live snapshot only need the instrument key — fetch in parallel.
      const [r, t] = await Promise.all([
        indexApi.getByInstrumentKey(instrumentKey),
        tickerApi.getLtpcSnapshot(instrumentKey).catch(() => null), // non-fatal — market may be closed
      ]);
      const data = r.data;

      let ltp: number | null = null;
      let cp: number | null = null;
      const live: LtpcData | null = t?.data?.[instrumentKey] ?? null;
      if (live?.ltp != null) {
        ltp = live.ltp;
        cp = live.cp ?? live.ltp;
      }

      const change = ltp != null && cp != null ? ltp - cp : null;
      const pChange =
        cp != null && cp > 0 && change != null ? (change / cp) * 100 : null;

      const next: IndexDetailWithLive = {
        ...data,
        liveLtp: ltp,
        liveCp: cp,
        liveChange: change,
        livePChange: pChange,
      };
      setIndex(next);
      writePersisted(cacheKeyFor(instrumentKey), next);
    } catch (err: any) {
      const status = err?.response?.status;
      // With cached data on screen, a failed refresh keeps showing it.
      if (status === 404 || !cached) {
        setError(status === 404 ? `Index not found.` : 'Failed to load index data.');
      }
    } finally {
      setLoading(false);
    }
  }, [instrumentKey]);

  // Initial load
  useEffect(() => {
    loadIndex();
  }, [loadIndex]);

  // ── Live price updates via WebSocket (ltpc mode for indices) ──
  // No polling interval — ticks pushed from backend.
  // If market is closed (code 4000) the socket won't reconnect; we keep
  // showing the REST snapshot data loaded above.
  const pushTick = useCoalescedTicks((batch) => {
    if (!instrumentKey) return;
    const msg = batch.get(instrumentKey);
    if (!msg || msg.ltp == null) return;
    const ltp = msg.ltp;
    const cpVal = msg.cp ?? ltp;
    const change = ltp - cpVal;
    const pChange = cpVal > 0 ? (change / cpVal) * 100 : 0;
    setIndex(prev =>
      prev
        ? { ...prev, liveLtp: ltp, liveCp: cpVal, liveChange: change, livePChange: pChange }
        : prev
    );
  });

  useEffect(() => {
    if (!instrumentKey) return;

    const wsUnsub = marketSocket.subscribe([instrumentKey], 'ltpc');
    const tickUnsub = marketSocket.addTickListener(pushTick);

    return () => {
      wsUnsub();
      tickUnsub();
    };
  }, [instrumentKey, pushTick]);

  return {
    index,
    loading,
    error,
    refreshIndex: loadIndex,
  };
};
