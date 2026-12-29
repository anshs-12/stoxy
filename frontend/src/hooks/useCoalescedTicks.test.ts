import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCoalescedTicks, type TickBatch } from './useCoalescedTicks';

// Drive requestAnimationFrame by hand so each "frame" is explicit.
let frames: Map<number, FrameRequestCallback>;
let nextId: number;
const flushFrame = () =>
  act(() => {
    const pending = [...frames.values()];
    frames.clear();
    pending.forEach((cb) => cb(performance.now()));
  });

beforeEach(() => {
  frames = new Map();
  nextId = 1;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    const id = nextId++;
    frames.set(id, cb);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useCoalescedTicks', () => {
  it('batches a burst into one callback per frame, keeping the latest tick per key', () => {
    const onBatch = vi.fn<(b: TickBatch) => void>();
    const { result } = renderHook(() => useCoalescedTicks(onBatch));

    result.current({ instrumentKey: 'A', ltp: 1 });
    result.current({ instrumentKey: 'A', ltp: 2 });
    result.current({ instrumentKey: 'B', ltp: 9 });
    expect(frames.size).toBe(1);
    expect(onBatch).not.toHaveBeenCalled();

    flushFrame();
    expect(onBatch).toHaveBeenCalledTimes(1);
    const batch = onBatch.mock.calls[0][0];
    expect(batch.get('A')).toEqual({ instrumentKey: 'A', ltp: 2 });
    expect(batch.get('B')?.ltp).toBe(9);
  });

  it('starts a fresh batch for the next frame', () => {
    const onBatch = vi.fn<(b: TickBatch) => void>();
    const { result } = renderHook(() => useCoalescedTicks(onBatch));
    result.current({ instrumentKey: 'A', ltp: 1 });
    flushFrame();
    result.current({ instrumentKey: 'C', ltp: 3 });
    flushFrame();
    expect(onBatch).toHaveBeenCalledTimes(2);
    expect([...onBatch.mock.calls[1][0].keys()]).toEqual(['C']);
  });

  it('ignores ticks without an instrumentKey', () => {
    const onBatch = vi.fn();
    const { result } = renderHook(() => useCoalescedTicks(onBatch));
    result.current({ instrumentKey: '', ltp: 1 });
    expect(frames.size).toBe(0);
  });

  it('always calls the latest onBatch and returns a stable push function', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { result, rerender } = renderHook(({ cb }) => useCoalescedTicks(cb), { initialProps: { cb: first } });
    const push = result.current;
    rerender({ cb: second });
    expect(result.current).toBe(push);
    push({ instrumentKey: 'A', ltp: 1 });
    flushFrame();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('cancels a pending frame on unmount', () => {
    const onBatch = vi.fn();
    const { result, unmount } = renderHook(() => useCoalescedTicks(onBatch));
    result.current({ instrumentKey: 'A', ltp: 1 });
    unmount();
    expect(frames.size).toBe(0);
    expect(onBatch).not.toHaveBeenCalled();
  });
});
