/**
 * persist.ts — small localStorage cache for "show last data instantly, then
 * refresh" (stale-while-revalidate) on repeat visits.
 *
 * Entries are versioned, expire after maxAgeMs, and the store is capped at
 * MAX_ENTRIES (oldest evicted first). Every call is best-effort: storage being
 * full, disabled or corrupt just means a cache miss.
 */

const PREFIX = 'stoxy:swr:v1:';
const INDEX_KEY = `${PREFIX}__index`;
const MAX_ENTRIES = 60;
export const DAY_MS = 24 * 60 * 60_000;

interface Entry<T> {
    at: number;
    value: T;
}

function readIndex(): string[] {
    try {
        const raw = localStorage.getItem(INDEX_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function writeIndex(keys: string[]) {
    try {
        localStorage.setItem(INDEX_KEY, JSON.stringify(keys));
    } catch {
        /* ignore */
    }
}

export function readPersisted<T>(key: string, maxAgeMs = DAY_MS): T | null {
    try {
        const raw = localStorage.getItem(PREFIX + key);
        if (!raw) return null;
        const entry = JSON.parse(raw) as Entry<T>;
        if (!entry || typeof entry.at !== 'number' || Date.now() - entry.at > maxAgeMs) {
            return null;
        }
        return entry.value;
    } catch {
        return null;
    }
}

function clearAll() {
    try {
        for (const k of readIndex()) localStorage.removeItem(PREFIX + k);
        localStorage.removeItem(INDEX_KEY);
    } catch {
        /* ignore */
    }
}

export function writePersisted<T>(key: string, value: T) {
    const payload = JSON.stringify({at: Date.now(), value} satisfies Entry<T>);
    const index = readIndex().filter(k => k !== key);
    index.push(key);
    while (index.length > MAX_ENTRIES) {
        const evicted = index.shift()!;
        try {
            localStorage.removeItem(PREFIX + evicted);
        } catch {
            /* ignore */
        }
    }
    try {
        localStorage.setItem(PREFIX + key, payload);
        writeIndex(index);
    } catch {
        // Quota exceeded: drop our own entries and try once more.
        clearAll();
        try {
            localStorage.setItem(PREFIX + key, payload);
            writeIndex([key]);
        } catch {
            /* give up — persistence is optional */
        }
    }
}
