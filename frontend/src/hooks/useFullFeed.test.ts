import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { TickMessage } from '../lib/marketSocket';

const socket = vi.hoisted(() => {
  const listeners = new Set<(m: TickMessage) => void>();
  return {
    listeners,
    subscribe: vi.fn(() => () => {}),
    addTickListener: vi.fn((fn: (m: TickMessage) => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }),
  };
});
vi.mock('../lib/marketSocket', () => ({ marketSocket: socket }));

const tickerApi = vi.hoisted(() => ({ getFullFeed: vi.fn() }));
vi.mock('../lib/api', () => ({ tickerApi }));

import { useFullFeed } from './useFullFeed';

const emit = (msg: TickMessage) => socket.listeners.forEach((fn) => fn(msg));
const level = { bidQ: 10, bidP: 100, askQ: 5, askP: 101 };

beforeEach(() => {
  socket.listeners.clear();
  tickerApi.getFullFeed.mockReset().mockResolvedValue({ data: {} });
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(0); return 1; });
  vi.stubGlobal('cancelAnimationFrame', () => {});
});
afterEach(() => vi.unstubAllGlobals());

it('keeps the order book when a plain LTPC tick for the same instrument arrives', async () => {
  const { result } = renderHook(() => useFullFeed('A'));
  await act(async () => {
    emit({ instrumentKey: 'A', ltp: 100, vtt: 500, marketLevel: [level] });
  });
  expect(result.current?.marketLevel).toEqual([level]);

  await act(async () => {
    emit({ instrumentKey: 'A', ltp: 100.5, cp: 99 }); // LTPC-only message
  });
  expect(result.current?.marketLevel).toEqual([level]);
});
