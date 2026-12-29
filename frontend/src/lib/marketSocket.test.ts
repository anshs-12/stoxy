import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeWebSocket } from '../test/fakeWebSocket';
import type { SocketStatus, TickMessage } from './marketSocket';

// marketSocket exports a module-level singleton, so each test imports a fresh
// copy of the module to start from a clean state.
async function freshSocket() {
  vi.resetModules();
  const mod = await import('./marketSocket');
  return mod.marketSocket;
}

beforeEach(() => {
  FakeWebSocket.reset();
  vi.stubGlobal('WebSocket', FakeWebSocket);
  vi.spyOn(console, 'debug').mockImplementation(() => {});
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('marketSocket connection', () => {
  it('does not open a socket until something subscribes', async () => {
    await freshSocket();
    expect(FakeWebSocket.instances).toHaveLength(0);
  });

  it('ignores subscribe calls with no keys', async () => {
    const ms = await freshSocket();
    const unsub = ms.subscribe([], 'ltpc');
    expect(FakeWebSocket.instances).toHaveLength(0);
    expect(() => unsub()).not.toThrow();
  });

  it('opens one socket for several subscriptions and reports connecting → open', async () => {
    const ms = await freshSocket();
    const statuses: SocketStatus[] = [];
    ms.addStatusListener((s) => statuses.push(s));

    ms.subscribe(['NSE_EQ|A'], 'ltpc');
    ms.subscribe(['NSE_EQ|B'], 'fullFeed');
    expect(FakeWebSocket.instances).toHaveLength(1);

    FakeWebSocket.latest().serverOpen();
    expect(statuses).toEqual(['closed', 'connecting', 'open']);
    expect(ms.getStatus()).toBe('open');
  });

  it('derives a ws:// URL from an absolute VITE_API_URL', async () => {
    vi.stubEnv('VITE_API_URL', 'http://localhost:8080/api/v2/');
    const ms = await freshSocket();
    ms.subscribe(['K'], 'ltpc');
    expect(FakeWebSocket.latest().url).toBe('ws://localhost:8080/api/v2/wss/market');
  });

  it('derives a wss:// URL from an https VITE_API_URL', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.example.com/api/v2');
    const ms = await freshSocket();
    ms.subscribe(['K'], 'ltpc');
    expect(FakeWebSocket.latest().url).toBe('wss://api.example.com/api/v2/wss/market');
  });

  it('falls back to the page host for a relative VITE_API_URL', async () => {
    vi.stubEnv('VITE_API_URL', '/api/v2');
    const ms = await freshSocket();
    ms.subscribe(['K'], 'ltpc');
    expect(FakeWebSocket.latest().url).toBe(`ws://${window.location.host}/api/v2/wss/market`);
  });
});

describe('marketSocket ref-counted subscriptions', () => {
  it('sends a sub message with the backend contract shape once the socket opens', async () => {
    const ms = await freshSocket();
    ms.subscribe(['NSE_EQ|A', 'NSE_EQ|B'], 'ltpc');
    const ws = FakeWebSocket.latest();
    expect(ws.sent).toHaveLength(0); // not open yet

    ws.serverOpen();
    expect(ws.sentJson).toEqual([
      { guid: expect.any(String), method: 'sub', data: { mode: 'ltpc', instrumentKeys: ['NSE_EQ|A', 'NSE_EQ|B'] } },
    ]);
  });

  it('sends sub immediately when subscribing on an already-open socket', async () => {
    const ms = await freshSocket();
    ms.subscribe(['A'], 'ltpc');
    const ws = FakeWebSocket.latest();
    ws.serverOpen();
    ws.sent = [];

    ms.subscribe(['B'], 'fullFeed');
    expect(ws.sentJson).toEqual([
      { guid: expect.any(String), method: 'sub', data: { mode: 'fullFeed', instrumentKeys: ['B'] } },
    ]);
  });

  it('treats the same keys in a different order as the same subscription', async () => {
    const ms = await freshSocket();
    ms.subscribe(['A', 'B'], 'ltpc');
    ms.subscribe(['B', 'A'], 'ltpc');
    const ws = FakeWebSocket.latest();
    ws.serverOpen();
    // resubscribeAll on open sends one message for the single (deduped) subscription
    expect(ws.sentJson).toHaveLength(1);
    expect(ws.sentJson[0].data.instrumentKeys).toEqual(['A', 'B']);
  });

  it('only sends unsub when the last subscriber of a key set leaves', async () => {
    const ms = await freshSocket();
    const unsub1 = ms.subscribe(['A'], 'ltpc');
    const unsub2 = ms.subscribe(['A'], 'ltpc');
    const ws = FakeWebSocket.latest();
    ws.serverOpen();
    ws.sent = [];

    unsub1();
    expect(ws.sent).toHaveLength(0);

    unsub2();
    expect(ws.sentJson).toEqual([
      { guid: expect.any(String), method: 'unsub', data: { mode: 'ltpc', instrumentKeys: ['A'] } },
    ]);
  });

  it('calling the same unsubscribe twice does not send a second unsub', async () => {
    const ms = await freshSocket();
    const unsub = ms.subscribe(['A'], 'ltpc');
    const ws = FakeWebSocket.latest();
    ws.serverOpen();
    ws.sent = [];

    unsub();
    unsub();
    expect(ws.sentJson.filter((m) => m.method === 'unsub')).toHaveLength(1);
  });

  it('uses a unique guid per message', async () => {
    const ms = await freshSocket();
    ms.subscribe(['A'], 'ltpc');
    const ws = FakeWebSocket.latest();
    ws.serverOpen();
    ms.subscribe(['B'], 'ltpc');
    const [first, second] = ws.sentJson;
    expect(first.guid).not.toBe(second.guid);
  });

  it('resubscribes everything on open, grouped by mode with keys deduped', async () => {
    const ms = await freshSocket();
    ms.subscribe(['A', 'B'], 'ltpc');
    ms.subscribe(['B', 'C'], 'ltpc');
    ms.subscribe(['X'], 'fullFeed');
    const ws = FakeWebSocket.latest();
    ws.serverOpen();

    const byMode = Object.fromEntries(ws.sentJson.map((m) => [m.data.mode, m.data.instrumentKeys]));
    expect(ws.sentJson).toHaveLength(2);
    expect(ws.sentJson.every((m) => m.method === 'sub')).toBe(true);
    expect([...byMode.ltpc].sort()).toEqual(['A', 'B', 'C']);
    expect(byMode.fullFeed).toEqual(['X']);
  });
});

describe('marketSocket close handling', () => {
  it('code 4000 marks the market closed and never reconnects', async () => {
    vi.useFakeTimers();
    const ms = await freshSocket();
    ms.subscribe(['A'], 'ltpc');
    FakeWebSocket.latest().serverOpen();
    FakeWebSocket.latest().serverClose(4000, 'market closed');

    expect(ms.getStatus()).toBe('market_closed');
    expect(ms.isMarketClosed()).toBe(true);

    vi.advanceTimersByTime(120_000);
    expect(FakeWebSocket.instances).toHaveLength(1);

    // Later subscribers don't reopen it either.
    ms.subscribe(['B'], 'ltpc');
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it('other close codes schedule a reconnect after 1s', async () => {
    vi.useFakeTimers();
    const ms = await freshSocket();
    ms.subscribe(['A'], 'ltpc');
    FakeWebSocket.latest().serverOpen();
    FakeWebSocket.latest().serverClose(1006);

    expect(ms.getStatus()).toBe('reconnecting');
    vi.advanceTimersByTime(999);
    expect(FakeWebSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it('backs off exponentially (1s, 2s, 4s, 8s…) and caps at 30s', async () => {
    vi.useFakeTimers();
    const ms = await freshSocket();
    ms.subscribe(['A'], 'ltpc');

    const expected = [1000, 2000, 4000, 8000, 16000, 30000, 30000];
    for (const delay of expected) {
      const before = FakeWebSocket.instances.length;
      FakeWebSocket.latest().serverClose(1006); // fails before ever opening
      vi.advanceTimersByTime(delay - 1);
      expect(FakeWebSocket.instances).toHaveLength(before);
      vi.advanceTimersByTime(1);
      expect(FakeWebSocket.instances).toHaveLength(before + 1);
    }
  });

  it('resets the backoff after a successful open', async () => {
    vi.useFakeTimers();
    const ms = await freshSocket();
    ms.subscribe(['A'], 'ltpc');

    FakeWebSocket.latest().serverClose(1006);
    vi.advanceTimersByTime(1000);
    FakeWebSocket.latest().serverClose(1006);
    vi.advanceTimersByTime(2000);
    FakeWebSocket.latest().serverOpen();
    FakeWebSocket.latest().serverClose(1006);

    const before = FakeWebSocket.instances.length;
    vi.advanceTimersByTime(1000);
    expect(FakeWebSocket.instances).toHaveLength(before + 1);
  });

  it('re-sends active subscriptions after reconnecting', async () => {
    vi.useFakeTimers();
    const ms = await freshSocket();
    ms.subscribe(['A'], 'ltpc');
    ms.subscribe(['F'], 'fullFeed');
    FakeWebSocket.latest().serverOpen();
    FakeWebSocket.latest().serverClose(1006);
    vi.advanceTimersByTime(1000);

    const ws2 = FakeWebSocket.latest();
    ws2.serverOpen();
    expect(ws2.sentJson.map((m) => [m.method, m.data.mode, m.data.instrumentKeys])).toEqual(
      expect.arrayContaining([
        ['sub', 'ltpc', ['A']],
        ['sub', 'fullFeed', ['F']],
      ])
    );
  });

  it('does not reconnect when nothing is subscribed anymore', async () => {
    vi.useFakeTimers();
    const ms = await freshSocket();
    const unsub = ms.subscribe(['A'], 'ltpc');
    FakeWebSocket.latest().serverOpen();
    unsub();
    FakeWebSocket.latest().serverClose(1006);
    vi.advanceTimersByTime(60_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it('destroy() closes the socket, clears subs and cancels pending reconnects', async () => {
    vi.useFakeTimers();
    const ms = await freshSocket();
    ms.subscribe(['A'], 'ltpc');
    const ws = FakeWebSocket.latest();
    ws.serverOpen();

    ms.destroy();
    expect(ws.closeCalls).toBe(1);
    expect(ws.onclose).toBeNull();
    expect(ms.getStatus()).toBe('closed');
    vi.advanceTimersByTime(60_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });
});

describe('marketSocket listeners', () => {
  it('delivers parsed tick messages to every tick listener', async () => {
    const ms = await freshSocket();
    const a = vi.fn<(m: TickMessage) => void>();
    const b = vi.fn<(m: TickMessage) => void>();
    ms.addTickListener(a);
    ms.addTickListener(b);
    ms.subscribe(['A'], 'ltpc');
    const ws = FakeWebSocket.latest();
    ws.serverOpen();

    ws.serverMessage({ instrumentKey: 'A', ltp: 101.5, cp: 100 });
    expect(a).toHaveBeenCalledWith({ instrumentKey: 'A', ltp: 101.5, cp: 100 });
    expect(b).toHaveBeenCalledTimes(1);
  });

  it('ignores malformed frames and frames without instrumentKey', async () => {
    const ms = await freshSocket();
    const listener = vi.fn();
    ms.addTickListener(listener);
    ms.subscribe(['A'], 'ltpc');
    const ws = FakeWebSocket.latest();
    ws.serverOpen();

    expect(() => ws.serverMessage('not json {')).not.toThrow();
    ws.serverMessage({ ltp: 5 });
    ws.serverMessage('null');
    expect(listener).not.toHaveBeenCalled();
  });

  it('stops delivering ticks after the listener is removed', async () => {
    const ms = await freshSocket();
    const listener = vi.fn();
    const remove = ms.addTickListener(listener);
    ms.subscribe(['A'], 'ltpc');
    const ws = FakeWebSocket.latest();
    ws.serverOpen();

    remove();
    ws.serverMessage({ instrumentKey: 'A', ltp: 1 });
    expect(listener).not.toHaveBeenCalled();
  });

  it('notifies a status listener immediately and on each change until removed', async () => {
    vi.useFakeTimers();
    const ms = await freshSocket();
    const statuses: SocketStatus[] = [];
    const remove = ms.addStatusListener((s) => statuses.push(s));
    expect(statuses).toEqual(['closed']);

    ms.subscribe(['A'], 'ltpc');
    FakeWebSocket.latest().serverOpen();
    FakeWebSocket.latest().serverClose(1006);
    expect(statuses).toEqual(['closed', 'connecting', 'open', 'reconnecting']);

    remove();
    vi.advanceTimersByTime(1000);
    expect(statuses).toHaveLength(4);
  });
});
