/**
 * http.ts — a tiny fetch-based HTTP client with the slice of the axios API this
 * app uses (get/post/delete, `response.data`, `err.response.{status,data,headers}`,
 * CanceledError, params, timeout, blob responses).
 *
 * Replaces axios (~13 kB gzip) in the initial bundle. Behaviour kept from axios:
 *  - non-2xx rejects with an HttpError carrying `response`
 *  - response bodies are JSON-parsed when possible, otherwise returned as text
 *  - params skip null/undefined; arrays become repeated keys
 *  - aborts reject with CanceledError (name 'CanceledError', code 'ERR_CANCELED')
 * Added: one automatic retry for GETs rejected with 429, honouring Retry-After.
 */

export type Params = Record<string, unknown>;

export interface RequestConfig {
    url?: string;
    method?: 'get' | 'post' | 'put' | 'delete';
    baseURL?: string;
    params?: Params;
    paramsSerializer?: (params: Params) => string;
    data?: unknown;
    headers?: Record<string, string>;
    signal?: AbortSignal;
    timeout?: number;
    withCredentials?: boolean;
    responseType?: 'json' | 'text' | 'blob';
}

export interface HttpResponse<T = any> {
    data: T;
    status: number;
    headers: Record<string, string>;
    config: RequestConfig;
}

export class HttpError<T = any> extends Error {
    code: string;
    config: RequestConfig;
    response?: HttpResponse<T>;

    constructor(message: string, code: string, config: RequestConfig, response?: HttpResponse<T>) {
        super(message);
        this.name = 'HttpError';
        this.code = code;
        this.config = config;
        this.response = response;
    }
}

export class CanceledError extends HttpError {
    constructor(config: RequestConfig = {}) {
        super('canceled', 'ERR_CANCELED', config);
        this.name = 'CanceledError';
    }
}

function serializeParams(params: Params): string {
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
        if (value === undefined || value === null) continue;
        if (Array.isArray(value)) {
            for (const v of value) if (v !== undefined && v !== null) qs.append(key, String(v));
        } else {
            qs.append(key, String(value));
        }
    }
    return qs.toString();
}

function buildUrl(config: RequestConfig): string {
    const url = config.url ?? '';
    const base = config.baseURL ?? '';
    let full = /^https?:\/\//.test(url) || !base
        ? url
        : `${base.replace(/\/+$/, '')}/${url.replace(/^\/+/, '')}`;
    if (config.params) {
        const qs = config.paramsSerializer
            ? config.paramsSerializer(config.params)
            : serializeParams(config.params);
        if (qs) full += (full.includes('?') ? '&' : '?') + qs;
    }
    return full;
}

function parseBody(text: string): unknown {
    if (!text) return text;
    try {
        return JSON.parse(text);
    } catch {
        return text;
    }
}

const sleep = (ms: number, signal?: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
        const t = setTimeout(resolve, ms);
        signal?.addEventListener('abort', () => {
            clearTimeout(t);
            reject(new CanceledError());
        }, {once: true});
    });

export function createHttp(defaults: RequestConfig = {}) {
    async function send<T>(config: RequestConfig): Promise<HttpResponse<T>> {
        const method = (config.method ?? 'get').toUpperCase();
        const callerSignal = config.signal;
        if (callerSignal?.aborted) throw new CanceledError(config);

        // Merge the caller's signal with a timeout into one controller.
        const controller = new AbortController();
        let timedOut = false;
        const onCallerAbort = () => controller.abort();
        callerSignal?.addEventListener('abort', onCallerAbort, {once: true});
        const timer = config.timeout
            ? setTimeout(() => { timedOut = true; controller.abort(); }, config.timeout)
            : null;

        const headers: Record<string, string> = {...config.headers};
        let body: BodyInit | undefined;
        if (config.data !== undefined && method !== 'GET') {
            if (typeof config.data === 'string' || config.data instanceof FormData || config.data instanceof Blob) {
                body = config.data as BodyInit;
            } else {
                body = JSON.stringify(config.data);
            }
        } else if (method === 'GET' || method === 'DELETE') {
            delete headers['Content-Type'];
        }

        let res: Response;
        try {
            res = await fetch(buildUrl(config), {
                method,
                headers,
                body,
                credentials: config.withCredentials ? 'include' : 'same-origin',
                signal: controller.signal,
            });
        } catch (err) {
            if (timedOut) {
                throw new HttpError(`timeout of ${config.timeout}ms exceeded`, 'ECONNABORTED', config);
            }
            if (controller.signal.aborted) throw new CanceledError(config);
            throw new HttpError((err as Error)?.message || 'Network Error', 'ERR_NETWORK', config);
        } finally {
            if (timer) clearTimeout(timer);
            callerSignal?.removeEventListener('abort', onCallerAbort);
        }

        const resHeaders: Record<string, string> = {};
        res.headers.forEach((value, key) => { resHeaders[key.toLowerCase()] = value; });

        let data: unknown;
        try {
            data = config.responseType === 'blob' && res.ok
                ? await res.blob()
                : config.responseType === 'text'
                    ? await res.text()
                    : parseBody(await res.text());
        } catch (err) {
            if (callerSignal?.aborted) throw new CanceledError(config);
            throw new HttpError((err as Error)?.message || 'Failed to read response', 'ERR_BAD_RESPONSE', config);
        }

        const response: HttpResponse<T> = {data: data as T, status: res.status, headers: resHeaders, config};
        if (!res.ok) {
            throw new HttpError(
                `Request failed with status code ${res.status}`,
                res.status >= 500 ? 'ERR_BAD_RESPONSE' : 'ERR_BAD_REQUEST',
                config,
                response
            );
        }
        return response;
    }

    async function request<T = any>(config: RequestConfig): Promise<HttpResponse<T>> {
        const merged: RequestConfig = {
            ...defaults,
            ...config,
            headers: {...defaults.headers, ...config.headers},
        };
        try {
            return await send<T>(merged);
        } catch (err) {
            // Rate-limited GETs get one retry after the server's Retry-After (≤5s).
            const e = err as HttpError;
            if (e.response?.status === 429 && (merged.method ?? 'get') === 'get') {
                const retryAfter = Number(e.response.headers['retry-after']);
                const delayMs = Number.isFinite(retryAfter) && retryAfter > 0
                    ? Math.min(retryAfter * 1000, 5000)
                    : 1000;
                await sleep(delayMs, merged.signal);
                return send<T>(merged);
            }
            throw err;
        }
    }

    return {
        defaults,
        request,
        get: <T = any>(url: string, config: RequestConfig = {}) =>
            request<T>({...config, url, method: 'get'}),
        delete: <T = any>(url: string, config: RequestConfig = {}) =>
            request<T>({...config, url, method: 'delete'}),
        post: <T = any>(url: string, data?: unknown, config: RequestConfig = {}) =>
            request<T>({...config, url, data, method: 'post'}),
        put: <T = any>(url: string, data?: unknown, config: RequestConfig = {}) =>
            request<T>({...config, url, data, method: 'put'}),
    };
}

export type HttpClient = ReturnType<typeof createHttp>;
