import { useCallback, useEffect, useRef } from 'react';
import type { TickMessage } from '../lib/marketSocket';

export type TickBatch = Map<string, TickMessage>;

/**
 * Coalesces WebSocket ticks into a single state update per animation frame.
 *
 * Only the latest tick per instrument is kept, so a burst of messages for the
 * same symbol causes one render instead of one per message. Using rAF also
 * naturally pauses UI updates while the tab is hidden and flushes the latest
 * values when it becomes visible again.
 */
export function useCoalescedTicks(
  onBatch: (batch: TickBatch) => void
): (msg: TickMessage) => void {
  const onBatchRef = useRef(onBatch);
  onBatchRef.current = onBatch;

  const pendingRef = useRef<TickBatch>(new Map());
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      pendingRef.current.clear();
    };
  }, []);

  return useCallback((msg: TickMessage) => {
    if (!msg.instrumentKey) return;
    pendingRef.current.set(msg.instrumentKey, msg);
    if (rafRef.current != null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const batch = pendingRef.current;
      pendingRef.current = new Map();
      if (batch.size > 0) onBatchRef.current(batch);
    });
  }, []);
}
