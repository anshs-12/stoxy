import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TickMessage } from '../lib/marketSocket';

const socket = vi.hoisted(() => {
  const listeners = new Set<(m: TickMessage) => void>();
  return {
    listeners,
    unsub: vi.fn(),
    subscribe: vi.fn(),
    addTickListener: vi.fn((fn: (m: TickMessage) => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }),
  };
});
vi.mock('../lib/marketSocket', () => ({ marketSocket: socket }));

const tickerApi = vi.hoisted(() => ({ getLtpc: vi.fn() }));
vi.mock('../lib/api', () => ({ tickerApi }));

import { useLtpc, useLtpcSingle } from './useLtpc';

const emit = (msg: TickMessage) => socket.listeners.forEach((fn) => fn(msg));

beforeEach(() => {
  socket.listeners.clear();
  socket.unsub.mockReset();
  socket.subscribe.mockReset().mockReturnValue(socket.unsub);
  tickerApi.getLtpc.mockReset().mockResolvedValue({ data: {} });
  // Run rAF callbacks synchronously so coalesced ticks land immediately.
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    cb(0);
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useLtpc', () => {
  it('subscribes once with deduped, sorted keys and seeds from the REST snapshot', async () => {
    tickerApi.getLtpc.mockResolvedValue({ data: { A: { ltp: 10, cp: 9 } } });
    const { result } = renderHook(() => useLtpc(['B', 'A', 'B']));

    expect(socket.subscribe).toHaveBeenCalledTimes(1);
    expect(socket.subscribe).toHaveBeenCalledWith(['A', 'B'], 'ltpc');
    expect(tickerApi.getLtpc).toHaveBeenCalledWith(['A', 'B']);
    expect(result.current).toEqual({ B: null, A: null });

    await waitFor(() => expect(result.current.A).toEqual({ ltp: 10, cp: 9 }));
    expect(result.current.B).toBeNull();
  });

  it('applies socket ticks for its keys and ignores other instruments', async () => {
    const { result } = renderHook(() => useLtpc(['A']));
    await act(async () => {
      emit({ instrumentKey: 'A', ltp: 11 });
      emit({ instrumentKey: 'Z', ltp: 99 });
    });
    expect(result.current).toEqual({ A: { instrumentKey: 'A', ltp: 11 } });
  });

  it('does nothing for an empty key list', () => {
    const { result } = renderHook(() => useLtpc([]));
    expect(socket.subscribe).not.toHaveBeenCalled();
    expect(tickerApi.getLtpc).not.toHaveBeenCalled();
    expect(result.current).toEqual({});
  });

  it('unsubscribes and removes its tick listener on unmount', () => {
    const { unmount } = renderHook(() => useLtpc(['A']));
    expect(socket.listeners.size).toBe(1);
    unmount();
    expect(socket.unsub).toHaveBeenCalledTimes(1);
    expect(socket.listeners.size).toBe(0);
  });

  it('does not resubscribe when re-rendered with the same keys in a new array', () => {
    const { rerender } = renderHook(({ keys }) => useLtpc(keys), { initialProps: { keys: ['A', 'B'] } });
    rerender({ keys: ['B', 'A'] });
    expect(socket.subscribe).toHaveBeenCalledTimes(1);
    rerender({ keys: ['C'] });
    expect(socket.unsub).toHaveBeenCalledTimes(1);
    expect(socket.subscribe).toHaveBeenLastCalledWith(['C'], 'ltpc');
  });

  it('useLtpcSingle returns the one instrument or null', async () => {
    const { result } = renderHook(() => useLtpcSingle('A'));
    expect(result.current).toBeNull();
    await act(async () => emit({ instrumentKey: 'A', ltp: 5 }));
    expect(result.current).toEqual({ instrumentKey: 'A', ltp: 5 });

    const { result: none } = renderHook(() => useLtpcSingle(null));
    expect(none.current).toBeNull();
  });
});
