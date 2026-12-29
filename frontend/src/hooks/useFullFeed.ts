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
    // Merge: an LTPC-only tick for the same key must not wipe depth/OHLC fields.
    if (msg) setFeed((prev) => ({ ...prev, ...msg }) as unknown as FullFeedData);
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
        // Live ticks that already arrived win over the (possibly older) snapshot.
        const snap = r.data?.[instrumentKey];
        if (!cancelled && snap) setFeed((prev) => ({ ...snap, ...prev }));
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
