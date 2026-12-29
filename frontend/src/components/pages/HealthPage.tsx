import { useCallback, useEffect, useRef, useState } from 'react';
import { Database, Server, Zap } from 'lucide-react';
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

// No manual button (it invites spamming); polls only while the tab is visible.
const POLL_MS = 5_000;

type Tone = 'up' | 'down' | 'unknown';
const toneOf = (s?: string): Tone => {
    const v = (s ?? '').toUpperCase();
    if (v === 'UP') return 'up';
    if (v === 'DOWN' || v === 'OUT_OF_SERVICE') return 'down';
    return 'unknown';
};
const TONE = {
    up: { dot: 'bg-positive', text: 'text-positive', tint: 'bg-[color-mix(in_srgb,var(--color-positive)_12%,transparent)]', label: 'Operational' },
    down: { dot: 'bg-negative', text: 'text-negative', tint: 'bg-[color-mix(in_srgb,var(--color-negative)_12%,transparent)]', label: 'Down' },
    unknown: { dot: 'bg-muted', text: 'text-muted', tint: 'bg-neutral', label: 'Unknown' },
} as const;

const fmtClock = (t: number | string) =>
    new Date(t).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

const HealthPage = () => {
    const [health, setHealth] = useState<Health | null>(null);
    const [unreachable, setUnreachable] = useState(false);
    const [loading, setLoading] = useState(true);
    const [last, setLast] = useState<{ at: number; ms: number | null } | null>(null);
    const [checks, setChecks] = useState({ ok: 0, total: 0 });
    const [history, setHistory] = useState<{ at: number; ms: number | null; ok: boolean }[]>([]);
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
            setHistory(h => [...h.slice(-59), { at: Date.now(), ms, ok }]);
            inFlight.current = false;
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        check();
        const t = setInterval(() => { if (!document.hidden) check(); }, POLL_MS);
        // Coming back to the tab: refresh right away instead of waiting.
        const onVis = () => { if (!document.hidden) check(); };
        document.addEventListener('visibilitychange', onVis);
        return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis); };
    }, [check]);

    const overall: Tone = unreachable ? 'down' : health ? (toneOf(health.status) === 'up' ? 'up' : 'down') : 'unknown';
    const headline = unreachable
        ? 'Backend unreachable'
        : !health ? 'Checking…' : overall === 'up' ? 'All systems operational' : 'Service degraded';

    const components = [
        { name: 'API', detail: 'Spring Boot', icon: Server, status: unreachable ? 'DOWN' : health?.status },
        { name: 'Database', detail: 'PostgreSQL', icon: Database, status: unreachable ? undefined : health?.database },
        { name: 'Cache', detail: 'Redis', icon: Zap, status: unreachable ? undefined : health?.redis },
    ];

    const details: [string, string | undefined][] = [
        ['Version', health?.version],
        ['Commit', health?.commit?.slice(0, 7)],
        ['Environment', health?.environment],
        ['Server time', health?.timestamp ? `${fmtClock(health.timestamp)} IST` : undefined],
    ];

    const uptime = checks.total ? Math.round((checks.ok / checks.total) * 100) : null;

    const msVals = history.map(h => h.ms).filter((v): v is number => v != null);
    const avg = msVals.length ? Math.round(msVals.reduce((x, y) => x + y, 0) / msVals.length) : null;
    const peak = msVals.length ? Math.max(...msVals) : null;

    return (
        <div className="mx-auto max-w-[880px] py-6 font-sans md:py-10">
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h1 className="font-heading text-[26px] font-semibold tracking-tight text-primary">System health</h1>
                    <p className="mt-1 text-[14px] text-muted">Live status of the services behind Stoxy.</p>
                </div>
                <span className="inline-flex items-center gap-2 rounded-full border border-border-light px-3 py-1 text-[12px] text-muted-heavy">
                    <span className={`h-1.5 w-1.5 rounded-full ${loading ? 'bg-accent animate-pulse' : 'bg-positive'}`} />
                    Live · checks every 5s
                </span>
            </div>

            <section role="status" className="mt-6 border border-border-light bg-surface">
                {/* Overall */}
                <div className="flex flex-wrap items-center gap-4 px-6 pb-5 pt-6">
                    <span className="relative flex h-3 w-3">
                        {overall === 'up' && (
                            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-positive opacity-50 motion-reduce:animate-none" />
                        )}
                        <span className={`relative inline-flex h-3 w-3 rounded-full ${TONE[overall].dot}`} />
                    </span>
                    <div className="min-w-0 flex-1">
                        <p className="text-[22px] font-semibold leading-tight tracking-tight text-primary">{headline}</p>
                        <p className="mt-1 text-[13px] text-muted">
                            {last ? `Last checked ${fmtClock(last.at)} IST` : 'Running first check…'}
                        </p>
                    </div>
                </div>

                {/* Numbers */}
                <div className="grid grid-cols-3 border-y border-border-light">
                    {[
                        ['Response', last?.ms != null ? `${last.ms}` : '—', 'ms'],
                        ['Average', avg != null ? `${avg}` : '—', 'ms'],
                        ['Healthy', uptime != null ? `${uptime}%` : '—', `${checks.ok}/${checks.total}`],
                    ].map(([label, value, unit], i) => (
                        <div key={label} className={`px-4 py-4 sm:px-6 ${i ? 'border-l border-border-light' : ''}`}>
                            <p className="text-[12px] text-muted">{label}</p>
                            <p className="mt-1 whitespace-nowrap text-[22px] font-semibold tabular-nums tracking-tight text-primary">
                                {value}<span className="ml-1 text-[12px] font-normal text-muted">{value !== '—' && unit}</span>
                            </p>
                        </div>
                    ))}
                </div>

                {/* Response time over this visit */}
                <div className="px-6 py-5">
                    <div className="mb-3 flex items-center justify-between text-[12px] text-muted">
                        <span>Response time, this visit</span>
                        {peak != null && <span className="tabular-nums">peak {peak} ms</span>}
                    </div>
                    <LatencyChart points={history} />
                </div>

                {/* Services */}
                <ul className="divide-y divide-border-light border-t border-border-light">
                    {components.map(({ name, detail, icon: Icon, status }) => {
                        const t = TONE[toneOf(status)];
                        return (
                            <li key={name} className="flex items-center gap-4 px-6 py-3.5">
                                <Icon className="h-4 w-4 flex-shrink-0 text-muted" />
                                <p className="min-w-0 flex-1 text-[14px] text-primary">
                                    <span className="font-medium">{name}</span>
                                    <span className="ml-2 text-[12px] text-muted">{detail}</span>
                                </p>
                                <span className={`inline-flex items-center gap-2 text-[13px] font-medium ${t.text}`}>
                                    <span className={`h-2 w-2 rounded-full ${t.dot}`} /> {t.label}
                                </span>
                            </li>
                        );
                    })}
                </ul>

                {/* Deployment — one quiet footer line */}
                <dl className="flex flex-wrap gap-x-6 gap-y-2 border-t border-border-light bg-neutral px-6 py-3.5 text-[12px]">
                    {details.map(([label, value]) => (
                        <div key={label} className="flex min-w-0 items-baseline gap-2">
                            <dt className="text-muted">{label}</dt>
                            <dd className="truncate font-mono text-primary">{value && value !== 'unknown' ? value : '—'}</dd>
                        </div>
                    ))}
                </dl>
            </section>
        </div>
    );
};

/** Thin area line of response times; red dots mark failed checks. */
function LatencyChart({ points }: { points: { at: number; ms: number | null; ok: boolean }[] }) {
    const W = 600, H = 72;
    if (points.length < 2) {
        return <div className="flex h-[72px] items-center justify-center text-[12px] text-muted">Collecting data…</div>;
    }
    const max = Math.max(10, ...points.map(p => p.ms ?? 0)) * 1.2;
    const x = (i: number) => (i / (points.length - 1)) * W;
    const y = (ms: number | null) => H - ((ms ?? 0) / max) * H;
    const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.ms).toFixed(1)}`).join(' ');
    const area = `${line} L${x(points.length - 1)},${H} L${x(0)},${H} Z`;
    return (
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-[72px] w-full overflow-visible" aria-label="Response time chart">
            <line x1="0" x2={W} y1={H} y2={H} stroke="var(--color-border-light)" />
            <path d={area} fill="color-mix(in srgb, var(--color-positive) 10%, transparent)" />
            <path d={line} fill="none" stroke="var(--color-positive)" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
            {points.map((p, i) => !p.ok && (
                <circle key={p.at} cx={x(i)} cy={y(p.ms)} r="3" fill="var(--color-negative)" vectorEffect="non-scaling-stroke" />
            ))}
        </svg>
    );
}

export default HealthPage;
