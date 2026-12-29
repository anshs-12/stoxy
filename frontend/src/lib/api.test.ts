import { afterEach, describe, expect, it, vi } from 'vitest';
import { cachedRequest, classifyAnalysisError, parseApiError } from './api';
import { CanceledError } from './http';

// The response cache is module-global, so every test uses its own keys.
let n = 0;
const key = () => `test-key-${++n}`;

const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe('cachedRequest', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('serves a fresh hit from cache without calling the fetcher again', async () => {
    const k = key();
    const fetcher = vi.fn().mockResolvedValue('v1');
    await expect(cachedRequest(k, 1000, fetcher)).resolves.toBe('v1');
    await expect(cachedRequest(k, 1000, fetcher)).resolves.toBe('v1');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('refetches once the TTL has passed', async () => {
    vi.useFakeTimers();
    const k = key();
    const fetcher = vi.fn().mockResolvedValueOnce('old').mockResolvedValueOnce('new');
    await cachedRequest(k, 1000, fetcher);
    vi.advanceTimersByTime(1001);
    await expect(cachedRequest(k, 1000, fetcher)).resolves.toBe('new');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('dedupes concurrent in-flight requests for the same key', async () => {
    const k = key();
    const d = deferred<string>();
    const fetcher = vi.fn(() => d.promise);
    const p1 = cachedRequest(k, 1000, fetcher);
    const p2 = cachedRequest(k, 1000, fetcher);
    d.resolve('shared');
    await expect(Promise.all([p1, p2])).resolves.toEqual(['shared', 'shared']);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('force bypasses the cache', async () => {
    const k = key();
    const fetcher = vi.fn().mockResolvedValueOnce('a').mockResolvedValueOnce('b');
    await cachedRequest(k, 60_000, fetcher);
    await expect(cachedRequest(k, 60_000, fetcher, { force: true })).resolves.toBe('b');
  });

  it('does not cache failures', async () => {
    const k = key();
    const fetcher = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce('ok');
    await expect(cachedRequest(k, 60_000, fetcher)).rejects.toThrow('boom');
    await expect(cachedRequest(k, 60_000, fetcher)).resolves.toBe('ok');
  });

  it('rejects immediately with CanceledError for an already-aborted signal', async () => {
    const c = new AbortController();
    c.abort();
    const fetcher = vi.fn();
    await expect(cachedRequest(key(), 1000, fetcher, { signal: c.signal })).rejects.toBeInstanceOf(CanceledError);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('aborting one waiter does not cancel the request for the other', async () => {
    const k = key();
    const d = deferred<string>();
    let networkSignal!: AbortSignal;
    const fetcher = vi.fn((s: AbortSignal) => {
      networkSignal = s;
      return d.promise;
    });
    const c1 = new AbortController();
    const c2 = new AbortController();
    const p1 = cachedRequest(k, 1000, fetcher, { signal: c1.signal });
    const p2 = cachedRequest(k, 1000, fetcher, { signal: c2.signal });

    c1.abort();
    await expect(p1).rejects.toBeInstanceOf(CanceledError);
    expect(networkSignal.aborted).toBe(false);

    d.resolve('done');
    await expect(p2).resolves.toBe('done');
  });

  it('cancels the network request once every signal-bearing waiter aborts', async () => {
    const k = key();
    let networkSignal!: AbortSignal;
    const fetcher = vi.fn((s: AbortSignal) => {
      networkSignal = s;
      return new Promise<string>(() => {});
    });
    const c1 = new AbortController();
    const c2 = new AbortController();
    const p1 = cachedRequest(k, 1000, fetcher, { signal: c1.signal });
    const p2 = cachedRequest(k, 1000, fetcher, { signal: c2.signal });
    c1.abort();
    c2.abort();
    await expect(p1).rejects.toBeInstanceOf(CanceledError);
    await expect(p2).rejects.toBeInstanceOf(CanceledError);
    expect(networkSignal.aborted).toBe(true);

    // A new caller starts a fresh request instead of joining the cancelled one.
    cachedRequest(k, 1000, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('a caller without a signal pins the request even if others abort', async () => {
    const k = key();
    const d = deferred<string>();
    let networkSignal!: AbortSignal;
    const fetcher = vi.fn((s: AbortSignal) => {
      networkSignal = s;
      return d.promise;
    });
    const pinned = cachedRequest(k, 1000, fetcher);
    const c = new AbortController();
    const p = cachedRequest(k, 1000, fetcher, { signal: c.signal });
    c.abort();
    await expect(p).rejects.toBeInstanceOf(CanceledError);
    expect(networkSignal.aborted).toBe(false);
    d.resolve('kept');
    await expect(pinned).resolves.toBe('kept');
  });
});

describe('error helpers', () => {
  it('parseApiError prefers server message, then string body, then err.message', () => {
    expect(parseApiError({ response: { data: { message: 'Bad symbol' } } })).toBe('Bad symbol');
    expect(parseApiError({ response: { data: 'plain text' } })).toBe('plain text');
    expect(parseApiError(new Error('network'))).toBe('network');
    expect(parseApiError({})).toBe('Request failed');
    expect(parseApiError(null)).toBe('An unknown error occurred');
  });

  it('classifyAnalysisError treats no-response failures as network errors', () => {
    expect(classifyAnalysisError({ code: 'ERR_NETWORK', message: 'Failed to fetch' }).kind).toBe('network');
    expect(classifyAnalysisError({ code: 'ECONNABORTED', message: 'timeout' }).kind).toBe('network');
    expect(classifyAnalysisError({ message: 'weird' }).kind).toBe('generic');
  });

  it('classifyAnalysisError maps status / error code to a kind', () => {
    expect(
      classifyAnalysisError({ response: { status: 429, headers: { 'retry-after': '12' }, data: {} } })
    ).toEqual({ kind: 'rate_limit', retryAfterSeconds: 12, raw: 'Request failed' });
    expect(classifyAnalysisError({ response: { status: 400, data: { error: 'RATE_LIMIT_EXCEEDED' } } }).kind).toBe(
      'rate_limit'
    );
    expect(classifyAnalysisError({ response: { status: 403, data: {} } }).kind).toBe('unauthorized');
    expect(classifyAnalysisError({ response: { status: 502, data: {} } }).kind).toBe('upstream');
    expect(classifyAnalysisError({ response: { status: 200, data: { error: 'UPSTOX_FEED_ERROR' } } }).kind).toBe(
      'upstream'
    );
    expect(classifyAnalysisError({ response: { status: 404, data: {} } }).kind).toBe('generic');
  });
});
