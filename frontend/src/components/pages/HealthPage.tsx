import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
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

const POLL_MS = 30_000;

type Tone = 'up' | 'down' | 'unknown';
const toneOf = (s?: string): Tone => {
    const v = (s ?? '').toUpperCase();
    if (v === 'UP') return 'up';
    if (v === 'DOWN' || v === 'OUT_OF_SERVICE') return 'down';
    return 'unknown';
};
const TONE = {
    up: { dot: 'bg-positive', text: 'text-positive', label: 'Operational' },
    down: { dot: 'bg-negative', text: 'text-negative', label: 'Down' },
    unknown: { dot: 'bg-muted', text: 'text-muted', label: 'Unknown' },
} as const;

const fmtClock = (t: number | string) =>
    new Date(t).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

const HealthPage = () => {
    const [health, setHealth] = useState<Health | null>(null);
    const [unreachable, setUnreachable] = useState(false);
    const [loading, setLoading] = useState(true);
    const [last, setLast] = useState<{ at: number; ms: number | null } | null>(null);
    const [checks, setChecks] = useState({ ok: 0, total: 0 });
    const inFlight = useRef(false);

    const check = useCallback(async () => {
        if (inFlight.current) return;
        inFlight.current = true;
        setLoading(true);
        const started = performance.now();
        let ok = false, ms: number | null = null;
        try {
            const r = await api.get<Health>('/health', { timeout: 15000 });
            ms = Math.round(performance.now() - started);
            setHealth(r.data);
            setUnreachable(false);
            ok = r.data.status?.toUpperCase() === 'UP';
        } catch (e: any) {
            // A 503 still carries the body: Spring reports DOWN with details.
            if (e?.response?.data?.status) {
                setHealth(e.response.data);
                setUnreachable(false);
            } else {
                setUnreachable(true);
            }
        } finally {
            setLast({ at: Date.now(), ms });
            setChecks(c => ({ ok: c.ok + (ok ? 1 : 0), total: c.total + 1 }));
            inFlight.current = false;
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        check();
        const t = setInterval(() => { if (!document.hidden) check(); }, POLL_MS);
        return () => clearInterval(t);
    }, [check]);

    const overall: Tone = unreachable ? 'down' : health ? (toneOf(health.status) === 'up' ? 'up' : 'down') : 'unknown';
    const headline = unreachable
        ? 'Backend unreachable'
        : !health ? 'Checking…' : overall === 'up' ? 'All systems operational' : 'Service degraded';

    const components = [
        { name: 'API', detail: 'Spring Boot', status: unreachable ? 'DOWN' : health?.status },
        { name: 'Database', detail: 'PostgreSQL', status: unreachable ? undefined : health?.database },
        { name: 'Cache', detail: 'Redis', status: unreachable ? undefined : health?.redis },
    ];

    const details: [string, string | undefined][] = [
        ['Version', health?.version],
        ['Commit', health?.commit?.slice(0, 7)],
        ['Environment', health?.environment],
        ['Server time', health?.timestamp ? `${fmtClock(health.timestamp)} IST` : undefined],
    ];

    return (
        <div className="mx-auto max-w-[720px] py-6 md:py-12">
            {/* Headline */}
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted">Status</p>
            <div role="status" className="mt-4 flex items-center gap-3.5">
                <span className="relative flex h-3 w-3 flex-shrink-0">
                    {overall === 'up' && (
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-positive opacity-50 motion-reduce:animate-none" />
                    )}
                    <span className={`relative inline-flex h-3 w-3 rounded-full ${TONE[overall].dot}`} />
                </span>
                <h1 className="font-heading text-[28px] md:text-[36px] font-semibold tracking-tight text-primary leading-tight">
                    {headline}
                </h1>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 font-mono text-[12px] text-muted">
                <span>{last ? `Checked ${fmtClock(last.at)}` : 'Running first check'}</span>
                {last?.ms != null && <span>{last.ms} ms</span>}
                {checks.total > 0 && <span>{checks.ok}/{checks.total} healthy this visit</span>}
                <button
                    onClick={check}
                    disabled={loading}
                    aria-label="Check now"
                    className="ml-auto inline-flex items-center gap-1.5 text-muted transition-colors hover:text-primary disabled:opacity-50"
                >
                    <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
                </button>
            </div>

            {/* Components */}
            <ul className="mt-10 border-y border-border-light divide-y divide-border-light">
                {components.map(({ name, detail, status }) => {
                    const t = TONE[toneOf(status)];
                    return (
                        <li key={name} className="flex items-center justify-between gap-4 py-4">
                            <div className="flex items-baseline gap-3">
                                <span className="text-[15px] font-medium text-primary">{name}</span>
                                <span className="text-[13px] text-muted">{detail}</span>
                            </div>
                            <span className={`inline-flex items-center gap-2 text-[13px] ${t.text}`}>
                                <span className={`h-1.5 w-1.5 rounded-full ${t.dot}`} /> {t.label}
                            </span>
                        </li>
                    );
                })}
            </ul>

            {/* Deployment */}
            <dl className="mt-10 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
                {details.map(([label, value]) => (
                    <div key={label} className="min-w-0">
                        <dt className="font-mono text-[10.5px] uppercase tracking-[0.15em] text-muted">{label}</dt>
                        <dd className="mt-1.5 truncate font-mono text-[13px] text-primary">{value ?? '—'}</dd>
                    </div>
                ))}
            </dl>

            <p className="mt-12 text-[12px] text-muted">Refreshes every 30 seconds while this tab is open.</p>
        </div>
    );
};

export default HealthPage;
