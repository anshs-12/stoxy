import { useCallback, useEffect, useRef, useState } from 'react';
import { Database, GitCommit, Globe, HeartPulse, Layers, RefreshCw, Server, Tag, Timer, Zap } from 'lucide-react';
import { api } from '../../lib/api';

/** Shape of GET /health (HealthResponseDTO on the backend). */
interface Health {
    status: string;
    application: string;
    version: string;
    commit: string;
    environment: string;
    timestamp: string;
    database: string;
    redis: string;
}

interface Check { at: number; ms: number | null; ok: boolean }

const POLL_MS = 30_000;
const HISTORY = 20;

const tone = (s?: string) => {
    const v = (s ?? '').toUpperCase();
    if (v === 'UP') return { text: 'text-positive', bg: 'bg-positive', soft: 'bg-[color-mix(in_srgb,var(--color-positive)_10%,transparent)] border-[color-mix(in_srgb,var(--color-positive)_30%,transparent)]', label: 'Operational' };
    if (v === 'DOWN' || v === 'OUT_OF_SERVICE') return { text: 'text-negative', bg: 'bg-negative', soft: 'bg-[color-mix(in_srgb,var(--color-negative)_10%,transparent)] border-[color-mix(in_srgb,var(--color-negative)_30%,transparent)]', label: 'Down' };
    return { text: 'text-muted-heavy', bg: 'bg-muted', soft: 'bg-neutral border-border', label: v ? v.charAt(0) + v.slice(1).toLowerCase() : 'Unknown' };
};

const fmtClock = (t: number | string) =>
    new Date(t).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

const HealthPage = () => {
    const [health, setHealth] = useState<Health | null>(null);
    const [unreachable, setUnreachable] = useState(false);
    const [loading, setLoading] = useState(true);
    const [history, setHistory] = useState<Check[]>([]);
    const inFlight = useRef(false);

    const check = useCallback(async () => {
        if (inFlight.current) return;
        inFlight.current = true;
        setLoading(true);
        const started = performance.now();
        try {
            const r = await api.get<Health>('/health', { timeout: 15000 });
            const ms = Math.round(performance.now() - started);
            setHealth(r.data);
            setUnreachable(false);
            setHistory(h => [...h, { at: Date.now(), ms, ok: r.data.status?.toUpperCase() === 'UP' }].slice(-HISTORY));
        } catch (e: any) {
            // A 503 still carries the body: Spring reports DOWN with details.
            if (e?.response?.data?.status) {
                setHealth(e.response.data);
                setUnreachable(false);
            } else {
                setUnreachable(true);
            }
            setHistory(h => [...h, { at: Date.now(), ms: null, ok: false }].slice(-HISTORY));
        } finally {
            inFlight.current = false;
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        check();
        const t = setInterval(() => { if (!document.hidden) check(); }, POLL_MS);
        return () => clearInterval(t);
    }, [check]);

    const last = history[history.length - 1];
    const overall = unreachable ? tone('DOWN') : tone(health?.status);
    const headline = unreachable
        ? 'Backend unreachable'
        : health?.status?.toUpperCase() === 'UP' ? 'All systems operational' : health ? 'Service degraded' : 'Checking…';
    const okChecks = history.filter(c => c.ok).length;
    const maxMs = Math.max(1, ...history.map(c => c.ms ?? 0));

    const components = [
        { name: 'API server', detail: 'Spring Boot', icon: Server, status: unreachable ? 'DOWN' : health?.status },
        { name: 'Database', detail: 'PostgreSQL', icon: Database, status: unreachable ? 'UNKNOWN' : health?.database },
        { name: 'Cache', detail: 'Redis', icon: Layers, status: unreachable ? 'UNKNOWN' : health?.redis },
    ];

    const details = [
        { label: 'Application', value: health?.application, icon: Globe },
        { label: 'Version', value: health?.version, icon: Tag },
        { label: 'Commit', value: health?.commit, icon: GitCommit, mono: true },
        { label: 'Environment', value: health?.environment, icon: Zap },
        { label: 'Server time', value: health?.timestamp ? `${fmtClock(health.timestamp)} IST` : undefined, icon: Timer },
        { label: 'Response time', value: last?.ms != null ? `${last.ms} ms` : undefined, icon: HeartPulse },
    ];

    return (
        <div className="space-y-6">
            {/* Hero */}
            <div className="bg-surface border border-border-light p-6 md:p-8 flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-2">
                        <HeartPulse className="h-3.5 w-3.5 text-play" />
                        <span className="text-[9px] font-mono text-muted uppercase tracking-widest">System / Health</span>
                    </div>
                    <h1 className="font-heading text-2xl md:text-3xl font-semibold text-primary tracking-tight">
                        System <span className="text-play">Health</span>
                    </h1>
                    <p className="text-[13px] text-muted leading-relaxed max-w-[52ch] mt-1">
                        Live checks against the Stoxy backend, its database and cache. Refreshes every 30 seconds.
                    </p>
                </div>
                <button
                    onClick={check}
                    disabled={loading}
                    className="flex items-center gap-2 border border-border px-3.5 py-2 text-[11px] font-mono uppercase tracking-wider text-muted-heavy transition-colors hover:border-play hover:text-play disabled:opacity-60"
                >
                    <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Check now
                </button>
            </div>

            {/* Overall banner */}
            <div role="status" className={`flex flex-wrap items-center justify-between gap-3 border px-6 py-5 ${overall.soft}`}>
                <div className="flex items-center gap-3">
                    <span className="relative flex h-3 w-3">
                        {!unreachable && health?.status?.toUpperCase() === 'UP' && (
                            <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${overall.bg}`} />
                        )}
                        <span className={`relative inline-flex h-3 w-3 rounded-full ${overall.bg}`} />
                    </span>
                    <span className={`font-heading text-lg font-semibold ${overall.text}`}>{headline}</span>
                </div>
                <span className="text-[11px] font-mono text-muted">
                    {last ? `Last checked ${fmtClock(last.at)}` : 'Running first check…'}
                </span>
            </div>

            {/* Components */}
            <div className="grid gap-4 sm:grid-cols-3">
                {components.map(({ name, detail, icon: Icon, status }) => {
                    const t = tone(status);
                    return (
                        <div key={name} className="bg-surface border border-border-light p-5">
                            <div className="flex items-center justify-between">
                                <span className="flex h-9 w-9 items-center justify-center bg-neutral">
                                    <Icon className="h-4 w-4 text-muted-heavy" />
                                </span>
                                <span className={`inline-flex items-center gap-1.5 border px-2 py-0.5 text-[10px] font-mono uppercase tracking-wider ${t.soft} ${t.text}`}>
                                    <span className={`h-1.5 w-1.5 rounded-full ${t.bg}`} /> {t.label}
                                </span>
                            </div>
                            <p className="mt-4 text-[14px] font-medium text-primary">{name}</p>
                            <p className="text-[12px] text-muted">{detail}</p>
                        </div>
                    );
                })}
            </div>

            <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
                {/* Recent checks */}
                <div className="bg-surface border border-border-light p-6">
                    <div className="flex items-center justify-between mb-5">
                        <h3 className="text-[9px] text-muted uppercase tracking-widest font-medium">Recent checks · this session</h3>
                        <span className="text-[11px] font-mono text-muted">{history.length ? `${okChecks}/${history.length} healthy` : '—'}</span>
                    </div>
                    <div className="flex h-24 items-end gap-1">
                        {Array.from({ length: HISTORY }).map((_, i) => {
                            const c = history[i - (HISTORY - history.length)];
                            if (!c) return <div key={i} className="flex-1 h-1 bg-neutral" />;
                            const h = c.ms == null ? 100 : Math.max(8, (c.ms / maxMs) * 100);
                            return (
                                <div key={i} title={`${fmtClock(c.at)} · ${c.ms == null ? 'failed' : `${c.ms} ms`}`}
                                     style={{ height: `${h}%` }}
                                     className={`flex-1 transition-[height] duration-300 ${c.ok ? 'bg-[color-mix(in_srgb,var(--color-positive)_70%,transparent)] hover:bg-positive' : 'bg-[color-mix(in_srgb,var(--color-negative)_70%,transparent)] hover:bg-negative'}`} />
                            );
                        })}
                    </div>
                    <p className="mt-3 text-[11px] text-muted">Bar height is response time. Red means the check failed.</p>
                </div>

                {/* Build details */}
                <div className="bg-surface border border-border-light p-6">
                    <h3 className="mb-4 text-[9px] text-muted uppercase tracking-widest font-medium">Deployment</h3>
                    <dl className="divide-y divide-border-light">
                        {details.map(({ label, value, icon: Icon, mono }) => (
                            <div key={label} className="flex items-center justify-between gap-4 py-2.5">
                                <dt className="flex items-center gap-2 text-[12px] text-muted">
                                    <Icon className="h-3.5 w-3.5" /> {label}
                                </dt>
                                <dd className={`truncate text-[12px] text-primary ${mono ? 'font-mono' : ''}`}>{value ?? '—'}</dd>
                            </div>
                        ))}
                    </dl>
                </div>
            </div>
        </div>
    );
};

export default HealthPage;
