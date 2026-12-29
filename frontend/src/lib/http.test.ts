import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CanceledError, HttpError, createHttp } from './http';

const fetchMock = vi.fn();

const res = (body: string, status = 200, headers: Record<string, string> = {}) =>
  new Response(body, { status, headers });

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('createHttp', () => {
  it('joins baseURL + url, serialises params (arrays repeated, nullish skipped) and parses JSON', async () => {
    fetchMock.mockResolvedValue(res('{"ok":true}'));
    const http = createHttp({ baseURL: 'http://api.test/api/v2/' });
    const r = await http.get('/x', { params: { a: 1, k: ['p', 'q'], skip: undefined, nil: null } });
    expect(fetchMock.mock.calls[0][0]).toBe('http://api.test/api/v2/x?a=1&k=p&k=q');
    expect(r.data).toEqual({ ok: true });
    expect(r.status).toBe(200);
  });

  it('returns non-JSON bodies as text and JSON-encodes POST data', async () => {
    fetchMock.mockResolvedValue(res('hello'));
    const http = createHttp({ headers: { 'Content-Type': 'application/json' } });
    const r = await http.post('/p', { a: 1 });
    expect(r.data).toBe('hello');
    const init = fetchMock.mock.calls[0][1];
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{"a":1}');
  });

  it('rejects non-2xx with an HttpError carrying the response', async () => {
    fetchMock.mockResolvedValue(res('{"message":"nope"}', 404));
    const http = createHttp();
    const err = await http.get('/missing').catch((e) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect(err.code).toBe('ERR_BAD_REQUEST');
    expect(err.response.status).toBe(404);
    expect(err.response.data).toEqual({ message: 'nope' });
  });

  it('rejects with CanceledError when the caller aborts', async () => {
    fetchMock.mockImplementation((_url, init: RequestInit) =>
      new Promise((_r, reject) => init.signal!.addEventListener('abort', () => reject(new Error('aborted'))))
    );
    const c = new AbortController();
    const p = createHttp().get('/slow', { signal: c.signal });
    c.abort();
    await expect(p).rejects.toBeInstanceOf(CanceledError);
  });

  it('retries a 429 GET once after Retry-After', async () => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(res('', 429, { 'Retry-After': '2' }))
      .mockResolvedValueOnce(res('"ok"'));
    const p = createHttp().get('/limited');
    await vi.advanceTimersByTimeAsync(2000);
    await expect(p).resolves.toMatchObject({ data: 'ok' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not retry a 429 POST', async () => {
    fetchMock.mockResolvedValue(res('', 429));
    await expect(createHttp().post('/x', {})).rejects.toBeInstanceOf(HttpError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
