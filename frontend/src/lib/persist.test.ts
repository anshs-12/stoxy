import { afterEach, describe, expect, it, vi } from 'vitest';
import { DAY_MS, readPersisted, writePersisted } from './persist';

const PREFIX = 'stoxy:swr:v1:';

describe('persist (localStorage SWR cache)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('round-trips a value', () => {
    writePersisted('dash', { a: 1 });
    expect(readPersisted('dash')).toEqual({ a: 1 });
  });

  it('returns null for missing, expired or corrupt entries', () => {
    expect(readPersisted('nope')).toBeNull();

    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-28T00:00:00Z'));
    writePersisted('old', 1);
    vi.setSystemTime(new Date(Date.now() + DAY_MS + 1));
    expect(readPersisted('old')).toBeNull();
    expect(readPersisted('old', 2 * DAY_MS)).toBe(1);

    localStorage.setItem(PREFIX + 'bad', '{not json');
    expect(readPersisted('bad')).toBeNull();
  });

  it('evicts the oldest entries beyond 60 keys', () => {
    for (let i = 0; i < 61; i++) writePersisted(`k${i}`, i);
    expect(readPersisted('k0')).toBeNull();
    expect(readPersisted('k1')).toBe(1);
    expect(readPersisted('k60')).toBe(60);
  });

  it('re-writing a key moves it to the newest slot', () => {
    for (let i = 0; i < 60; i++) writePersisted(`k${i}`, i);
    writePersisted('k0', 'fresh');
    writePersisted('extra', 'x');
    expect(readPersisted('k0')).toBe('fresh');
    expect(readPersisted('k1')).toBeNull();
  });

  it('on quota errors clears its own entries and retries once', () => {
    writePersisted('a', 1);
    const realSet = Storage.prototype.setItem;
    let calls = 0;
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      calls += 1;
      if (calls === 1) throw new DOMException('full', 'QuotaExceededError');
      return realSet.call(this, k, v);
    });
    writePersisted('b', 2);
    spy.mockRestore();
    expect(readPersisted('a')).toBeNull();
    expect(readPersisted('b')).toBe(2);
  });
});
