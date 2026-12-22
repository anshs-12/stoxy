import { useEffect, useState } from 'react';
import { marketSocket } from '../lib/marketSocket';
import { tickerApi } from '../lib/api';
import { useCoalescedTicks } from './useCoalescedTicks';
import type { FullFeedData } from '../types';

/**
 * Live full-feed (OHLC + depth) for a single instrument.
 *
 * Self-contained: subscribes directly to the market socket and keeps state
 * local, so ticks for other instruments never re-render this component.
 */
export function useFullFeed(instrumentKey: string | null): FullFeedData | null {
  const [feed, setFeed] = useState<FullFeedData | null>(null);
  const pushTick = useCoalescedTicks((batch) => {
    if (!instrumentKey) return;
    const msg = batch.get(instrumentKey);
    if (msg) setFeed(msg as unknown as FullFeedData);
  });

  useEffect(() => {
    if (!instrumentKey) {
      setFeed(null);
      return;
    }

    let cancelled = false;
    setFeed(null);

    // Initial snapshot before the first socket tick arrives.
    tickerApi
      .getFullFeed([instrumentKey])
      .then((r) => {
        if (!cancelled) setFeed(r.data?.[instrumentKey] ?? null);
      })
      .catch(() => {
        // non-fatal — keep waiting for ticks
      });

    const wsUnsub = marketSocket.subscribe([instrumentKey], 'fullFeed');
    const tickUnsub = marketSocket.addTickListener(pushTick);

    return () => {
      cancelled = true;
      wsUnsub();
      tickUnsub();
    };
  }, [instrumentKey, pushTick]);

  return feed;
}
