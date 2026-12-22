import { useEffect, useState } from 'react';
import { marketSocket } from '../lib/marketSocket';
import { tickerApi } from '../lib/api';
import { useCoalescedTicks } from './useCoalescedTicks';
import type { LtpcData } from '../types';

function keysSignature(keys: string[]): string {
  return [...new Set(keys)].sort().join(',');
}

/**
 * Live LTPC for a set of instruments.
 *
 * Self-contained: subscribes directly to the market socket and keeps state
 * local, so unrelated ticks never re-render the consuming component tree.
 */
export function useLtpc(instrumentKeys: string[]): Record<string, LtpcData | null> {
  const dedupedKeys = [...new Set(instrumentKeys)];
  const sig = keysSignature(dedupedKeys);
  const [data, setData] = useState<Record<string, LtpcData | null>>({});
  const keySet = new Set(dedupedKeys);
  const pushTick = useCoalescedTicks((batch) => {
    setData((prev) => {
      let next: Record<string, LtpcData | null> | null = null;
      batch.forEach((msg, key) => {
        if (!keySet.has(key)) return;
        if (!next) next = { ...prev };
        next[key] = msg as unknown as LtpcData;
      });
      return next ?? prev;
    });
  });

  useEffect(() => {
    if (!sig) {
      setData({});
      return;
    }

    const keys = sig.split(',');
    let cancelled = false;

    setData({});

    // Initial snapshot before the first socket tick arrives.
    tickerApi
      .getLtpc(keys)
      .then((r) => {
        if (!cancelled && r.data) {
          setData((prev) => ({ ...prev, ...r.data }));
        }
      })
      .catch(() => {
        // non-fatal — keep waiting for ticks
      });

    const wsUnsub = marketSocket.subscribe(keys, 'ltpc');
    const tickUnsub = marketSocket.addTickListener(pushTick);

    return () => {
      cancelled = true;
      wsUnsub();
      tickUnsub();
    };
  }, [sig, pushTick]);

  const result: Record<string, LtpcData | null> = {};
  for (const key of dedupedKeys) {
    result[key] = data[key] ?? null;
  }
  return result;
}

export function useLtpcSingle(instrumentKey: string | null): LtpcData | null {
  const data = useLtpc(instrumentKey ? [instrumentKey] : []);
  return instrumentKey ? data[instrumentKey] ?? null : null;
}
