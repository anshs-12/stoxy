import { useEffect, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { ArrowUpRight, Coffee, Cookie, Github } from 'lucide-react';
import { requestConsentReopen } from '../../lib/consent';
import { Logo } from '../ui/Logo';

const columns = [
    { title: 'Markets', links: [
        { to: '/', label: 'Dashboard' }, { to: '/indices', label: 'Indices' },
        { to: '/screener', label: 'Screener' }, { to: '/search', label: 'Search' },
    ] },
    { title: 'Your space', links: [
        { to: '/watchlist', label: 'Watchlist' }, { to: '/portfolio', label: 'Portfolio' },
    ] },
    { title: 'Resources', links: [
        { to: '/learn', label: 'Learn' }, { to: '/status', label: 'Market Status' },
        { to: '/health', label: 'System Health' }, { to: '/contact', label: 'Contact' },
    ] },
];

/**
 * One mountain ridge drawn in text, built to tile seamlessly: every sine wave
 * repeats a whole number of times across W columns, and each row is written
 * twice so the strip can slide left by exactly half its width and loop.
 */
const W = 320, H = 12;
function ridge(base: number, amp: number, waves: [number, number, number], fill: string, edge: string, sparse = false) {
    const t = (k: number, x: number, ph: number) => Math.sin((2 * Math.PI * k * x) / W + ph);
    const h = (x: number) => base + amp * (t(waves[0], x, 0.3) * 0.55 + t(waves[1], x, 1.9) * 0.3 + t(waves[2], x, 4.2) * 0.15);
    const rows: string[] = [];
    for (let r = 0; r < H; r++) {
        const y = H - r;
        let line = '';
        for (let x = 0; x < W; x++) {
            const top = h(x);
            if (y > top) line += ' ';
            else if (y > top - 1) line += edge === '/' ? (h(x + 1) > h(x - 1) ? '/' : '\\') : edge;
            else line += sparse && (x + r) % 2 ? ' ' : fill;
        }
        rows.push(line + line);
    }
    return rows.join('\n');
}
const LAYERS = [
    { art: ridge(8.6, 3.2, [3, 7, 13], '\u00b7', '^', true), cls: 'opacity-[0.22]', dur: '180s' }, // far
    { art: ridge(5.8, 2.8, [4, 9, 17], ':', '/'), cls: 'opacity-[0.32]', dur: '95s' },               // middle
    { art: ridge(3.2, 2.2, [3, 6, 13], '#', '/'), cls: 'opacity-[0.4]', dur: '50s' },    // near
];
const STARS = [[6, 12], [14, 30], [9, 46], [22, 8], [4, 62], [18, 74], [11, 88], [3, 96], [26, 55], [7, 38]];

type BackendState = 'checking' | 'up' | 'degraded' | 'down';

/** Pings the backend's /health every 30s while the tab is visible. */
function useBackendStatus(): BackendState {
    const [state, setState] = useState<BackendState>('checking');
    useEffect(() => {
        let alive = true;
        const check = async () => {
            if (document.visibilityState !== 'visible') return;
            try {
                const r = await api.get<{ status?: string }>('/health', { timeout: 10000 });
                if (alive) setState(r.data?.status?.toUpperCase() === 'UP' ? 'up' : 'degraded');
            } catch (e: any) {
                // A 503 that still carries a body means the server answered but a component is down.
                if (alive) setState(e?.response?.data?.status ? 'degraded' : 'down');
            }
        };
        check();
        const id = window.setInterval(check, 30_000);
        document.addEventListener('visibilitychange', check);
        return () => { alive = false; clearInterval(id); document.removeEventListener('visibilitychange', check); };
    }, []);
    return state;
}

const STATUS_UI: Record<BackendState, { label: string; text: string; dot: string }> = {
    checking: { label: 'Checking systems\u2026', text: 'text-muted', dot: 'bg-muted' },
    up: { label: 'All systems operational', text: 'text-positive', dot: 'bg-positive shadow-[0_0_6px_var(--color-positive)]' },
    degraded: { label: 'Some systems degraded', text: 'text-amber-600', dot: 'bg-amber-500 shadow-[0_0_6px_theme(colors.amber.500)]' },
    down: { label: 'Backend unreachable', text: 'text-negative', dot: 'bg-negative shadow-[0_0_6px_var(--color-negative)]' },
};

const GITHUB_URL = 'https://github.com/anshs-12/stoxy';
const BMC_URL = 'https://buymeacoffee.com/anshx12';

export const Footer = () => {
    const status = STATUS_UI[useBackendStatus()];
    const year = new Date().getFullYear();

    return (
        <footer className="relative cursor-default overflow-hidden border-t border-border-light bg-base font-mono">
            {/* Statement + links */}
            <div className="relative z-10 mx-auto grid max-w-[1320px] gap-12 px-6 pt-16 pb-10 md:px-10 lg:grid-cols-[1.1fr_1fr]">
                <div>
                    <Logo className="text-lg" />
                    <h2 className="mt-6 font-heading text-[40px] leading-[1.02] tracking-tight text-primary sm:text-[56px]">
                        <span className="font-light">Markets move.</span><br />
                        <span className="font-semibold">Stay calm<span className="text-accent">.</span></span>
                    </h2>
                    <p className="mt-4 max-w-md text-[13px] leading-relaxed text-muted">
                        Live NSE &amp; BSE prices, watchlists, portfolio tracking and AI analysis, built for investors who want clarity over noise.
                    </p>
                    <p className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-muted">
                        <span className="font-medium text-accent">NSE</span>
                        <span className="font-medium text-amber-500 dark:text-amber-400">BSE</span>
                        <span className="h-3 w-px bg-border-light" />
                        <span>Mon – Fri · 09:15 – 15:30 IST</span>
                    </p>
                    <div className="mt-6 flex flex-wrap items-center gap-2.5">
                        <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer"
                           className="inline-flex h-10 items-center gap-2 border border-border bg-surface px-4 text-[12.5px] text-primary transition-colors hover:border-accent hover:text-accent">
                            <Github className="h-4 w-4" /> Star on GitHub
                        </a>
                        <a href={BMC_URL} target="_blank" rel="noopener noreferrer"
                           className="inline-flex h-10 items-center gap-2 border border-border bg-surface px-4 text-[12.5px] text-primary transition-colors hover:border-amber-500 hover:text-amber-600">
                            <Coffee className="h-4 w-4" /> Buy me a coffee
                        </a>
                    </div>
                </div>

                <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 lg:pt-2">
                    {columns.map(col => (
                        <nav key={col.title} aria-label={col.title}>
                            <h3 className="mb-4 text-[11px] uppercase tracking-widest text-muted">{col.title}</h3>
                            <ul className="space-y-2.5">
                                {col.links.map(({ to, label }) => (
                                    <li key={to}>
                                        <Link to={to} className="group inline-flex items-center gap-1 text-[13px] text-primary/80 transition-colors hover:text-accent">
                                            {label}
                                            <ArrowUpRight className="h-3 w-3 -translate-x-1 opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100" />
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        </nav>
                    ))}
                    <div className="col-span-2 sm:col-span-3 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-border-light pt-5 text-[11.5px] text-muted">
                        <Link to="/health" className={`inline-flex items-center gap-2 hover:underline underline-offset-2 ${status.text}`}>
                            <span className="relative flex h-2 w-2">
                                <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 motion-reduce:animate-none ${status.dot}`} />
                                <span className={`relative inline-flex h-2 w-2 rounded-full ${status.dot}`} />
                            </span>
                            {status.label}
                        </Link>
                        <span>
                            Data via{' '}
                            <a href="https://upstox.com/developer" target="_blank" rel="noopener noreferrer" className="text-primary transition-colors hover:text-[#5a298b] dark:hover:text-[#a98be0]">Upstox</a>
                        </span>
                    </div>
                </div>
            </div>

            {/* Drifting text-art landscape: three ridges sliding at different speeds, with twinkling stars. */}
            <div aria-hidden="true" className="pointer-events-none relative h-[150px] select-none overflow-hidden [mask-image:linear-gradient(to_bottom,transparent,black_35%)]">
                {STARS.map(([top, left], i) => (
                    <span key={i} className="footer-twinkle absolute font-mono text-[11px] text-accent"
                          style={{ top: `${top}px`, left: `${left}%`, animationDelay: `${i * 0.7}s` } as CSSProperties}>
                        {i % 3 ? '\u00b7' : '\u2726'}
                    </span>
                ))}
                {LAYERS.map(({ art, cls, dur }, i) => (
                    <pre key={i}
                         className={`footer-drift absolute bottom-0 left-0 m-0 w-max font-mono text-[10px] leading-[11px] text-accent ${cls}`}
                         style={{ animationDuration: dur }}>
                        {art}
                    </pre>
                ))}
            </div>

            {/* Bottom bar */}
            <div className="relative z-10 border-t border-border-light bg-base">
                <div className="mx-auto flex max-w-[1320px] flex-wrap items-center justify-between gap-3 px-6 py-4 text-[11.5px] text-muted md:px-10">
                    <span>© {year} Stoxy Finance</span>
                    <div className="flex flex-wrap items-center gap-5">
                        <Link to="/privacy" className="transition-colors hover:text-primary">Privacy</Link>
                        <Link to="/terms" className="transition-colors hover:text-primary">Terms</Link>
                        <button onClick={() => requestConsentReopen()}
                                className="inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 font-mono text-[11.5px] text-muted transition-colors hover:text-primary">
                            <Cookie className="h-3 w-3" /> Cookies
                        </button>
                    </div>
                </div>
            </div>
        </footer>
    );
};
