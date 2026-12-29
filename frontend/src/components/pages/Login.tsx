import { useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { GOOGLE_AUTH_URL, rememberReturnPath } from '../layout/ReturnAfterLogin';
import { useAuth } from '../../context/AuthContext';
import { Activity, AlertCircle, Briefcase, Download, Eye, Gauge, ListPlus, Loader2, MousePointerClick, MoveLeft, Newspaper, PieChart, ShieldCheck, Sparkles, TrendingUp, Zap } from 'lucide-react';
import { Logo } from '../ui/Logo';

const ERRORS: Record<string, string> = {
    oauth: 'Google sign-in didn\u2019t complete. Please try again.',
    access_denied: 'You cancelled the Google sign-in.',
};

/** Deterministic ASCII candlestick chart used as a faint background texture. */
const ASCII_CHART = (() => {
    const rows = 26, candles = 44;
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    let price = 9;
    const bars = Array.from({ length: candles }, () => {
        const open = price;
        price = Math.max(3, Math.min(rows - 3, price + (rand() - 0.42) * 3.2));
        const close = price;
        return { open, close, high: Math.max(open, close) + rand() * 2, low: Math.min(open, close) - rand() * 2 };
    });
    const grid: string[][] = Array.from({ length: rows }, (_, r) =>
        Array.from({ length: candles * 2 }, (_, c) => (r % 5 === 0 && c % 2 === 0 ? '\u00b7' : ' ')));
    bars.forEach((b, i) => {
        const col = i * 2;
        for (let r = 0; r < rows; r++) {
            const y = rows - 1 - r; // row 0 at the top
            if (y > b.high || y < b.low) continue;
            const inBody = y <= Math.max(b.open, b.close) && y >= Math.min(b.open, b.close);
            grid[r][col] = inBody ? (b.close >= b.open ? '\u2588' : '\u2592') : '\u2502';
        }
    });
    return grid.map(row => row.join('')).join('\n');
})();

/** Watchlist art: rows of tickers with a sparkline and day change. */
const ASCII_WATCHLIST = (() => {
    const names = ['RELIANCE', 'TCS', 'HDFCBANK', 'INFY', 'ICICIBANK', 'SBIN', 'ITC', 'LT', 'BHARTIARTL', 'AXISBANK', 'KOTAKBANK', 'MARUTI', 'TITAN', 'WIPRO'];
    const bars = '\u2581\u2582\u2583\u2584\u2585\u2586\u2587';
    let seed = 11;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    return names.map(n => {
        const spark = Array.from({ length: 16 }, () => bars[Math.floor(rand() * bars.length)]).join('');
        const chg = (rand() * 4 - 1.6);
        return `${n.padEnd(11)} ${spark}  ${chg >= 0 ? '\u25b2' : '\u25bc'} ${Math.abs(chg).toFixed(2)}%  \u2605`;
    }).join('\n');
})();

/** Portfolio art: an allocation breakdown as horizontal bars. */
const ASCII_PORTFOLIO = (() => {
    const rows: [string, number][] = [['EQUITY', 46], ['BANKING', 31], ['IT', 24], ['FMCG', 17], ['AUTO', 12], ['PHARMA', 9], ['ENERGY', 7], ['METALS', 5]];
    const lines = rows.map(([k, v]) => `${k.padEnd(8)} \u2502${'\u2588'.repeat(Math.round(v * 0.8))}${'\u2591'.repeat(40 - Math.round(v * 0.8))}\u2502 ${String(v).padStart(2)}%`);
    return ['\u2500'.repeat(58), ...lines, '\u2500'.repeat(58), 'P&L  +\u20b9 \u2581\u2582\u2584\u2583\u2585\u2586\u2585\u2587\u2587'].join('\n');
})();

/** AI art: a dotted trend line with sparkle markers on the turning points. */
const ASCII_AI = (() => {
    const W = 88, H = 22;
    const grid = Array.from({ length: H }, () => Array(W).fill(' '));
    const y = (x: number) => H / 2 + Math.sin(x / 9) * 6 + Math.sin(x / 3.3) * 1.6 - x / 18;
    for (let x = 0; x < W; x++) {
        const r = Math.round(y(x));
        if (r >= 0 && r < H) grid[r][x] = x % 2 ? '\u00b7' : '\u2022';
        const isPeak = y(x) < y(x - 1) && y(x) <= y(x + 1) || y(x) > y(x - 1) && y(x) >= y(x + 1);
        if (isPeak && r - 2 >= 0) grid[r - 2][x] = '\u2726';
    }
    for (let i = 0; i < 30; i++) { const r = (i * 7) % H, c = (i * 37) % W; if (grid[r][c] === ' ') grid[r][c] = i % 3 ? '\u00b7' : '+'; }
    return grid.map(row => row.join('')).join('\n');
})();

const AsciiBackdrop = ({ art, className = '' }: { art: string; className?: string }) => (
    <pre aria-hidden="true"
         className={`pointer-events-none select-none absolute inset-x-0 bottom-0 -z-10 overflow-hidden p-0 m-0 font-mono text-[11px] leading-[11px] text-accent opacity-[0.2] [mask-image:linear-gradient(to_top,black_40%,transparent)] ${className}`}>
        {art}
    </pre>
);

type Perk = { icon: typeof Eye; title: string; text: string };
type Variant = { eyebrow: string; title: ReactNode; subtitle: string; pitchA: string; pitchB: string; blurb: string; perks: Perk[]; art: string };

const VARIANTS: Record<'default' | 'watchlist' | 'portfolio' | 'ai', Variant> = {
    default: {
        eyebrow: 'Welcome', title: 'Sign in to Stoxy', subtitle: 'One click with your Google account. No passwords to remember.',
        pitchA: 'Your market,', pitchB: 'one quiet screen.', blurb: 'Live NSE & BSE data is free for everyone. Sign in to keep your own lists and holdings.',
        art: ASCII_CHART,
        perks: [
            { icon: Eye, title: 'Watchlists', text: 'Track the stocks you care about with live prices.' },
            { icon: Briefcase, title: 'Portfolio', text: 'Log holdings and see P&L, allocation and exports.' },
            { icon: Sparkles, title: 'AI analysis', text: 'News-aware summaries for any stock or index.' },
        ],
    },
    watchlist: {
        eyebrow: 'Watchlists', title: 'Sign in to open your watchlists', subtitle: 'Your lists are saved to your account and follow you to any device.',
        pitchA: 'Every stock you follow,', pitchB: 'live on one list.', blurb: 'Group the names you care about and watch them tick in real time.',
        art: ASCII_WATCHLIST,
        perks: [
            { icon: ListPlus, title: 'Multiple lists', text: 'Split ideas, holdings-to-be and sectors into separate lists.' },
            { icon: Zap, title: 'Live prices', text: 'Price and day change stream in while the market is open.' },
            { icon: MousePointerClick, title: 'One click to detail', text: 'Jump from any row to the full chart and AI analysis.' },
        ],
    },
    portfolio: {
        eyebrow: 'Portfolio', title: 'Sign in to track your portfolio', subtitle: 'Your holdings stay private to your account. Only you can see them.',
        pitchA: 'Know where you stand,', pitchB: 'down to the rupee.', blurb: 'Log what you own once and Stoxy keeps the numbers current for you.',
        art: ASCII_PORTFOLIO,
        perks: [
            { icon: TrendingUp, title: 'Live P&L', text: 'Unrealised gain and loss on every holding, updated live.' },
            { icon: PieChart, title: 'Allocation', text: 'See how your money splits across stocks and sectors.' },
            { icon: Download, title: 'Export', text: 'Download your holdings any time as a spreadsheet.' },
        ],
    },
    ai: {
        eyebrow: 'AI analysis', title: 'Sign in to run AI analysis', subtitle: 'Free accounts get a daily allowance of AI analyses.',
        pitchA: 'The news behind the move,', pitchB: 'in plain English.', blurb: 'Stoxy reads the latest headlines and price action, then sums up what matters.',
        art: ASCII_AI,
        perks: [
            { icon: Newspaper, title: 'News-aware', text: 'Grounded in recent headlines for the stock or index.' },
            { icon: Sparkles, title: 'Clear summary', text: 'Key drivers, risks and context in a few short paragraphs.' },
            { icon: Gauge, title: 'Any stock or index', text: 'Run it from any detail page with one click.' },
        ],
    },
};

const GoogleMark = () => (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px] flex-shrink-0" aria-hidden="true">
        <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"/>
        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
        <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
        <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
    </svg>
);

export const Login = () => {
    const { isLoggedIn, authLoading } = useAuth();
    const location = useLocation();
    const [params] = useSearchParams();
    const [redirecting, setRedirecting] = useState(false);
    const from: string = location.state?.from?.pathname || '/';
    const feature: string | undefined = location.state?.feature;
    const v = VARIANTS[feature === 'ai' ? 'ai' : from.startsWith('/watchlist') ? 'watchlist' : from.startsWith('/portfolio') ? 'portfolio' : 'default'];
    const errorKey = params.get('error');
    const error = errorKey !== null ? (ERRORS[errorKey] ?? ERRORS.oauth) : null;

    if (authLoading) {
        return (
            <div className="flex min-h-[70vh] items-center justify-center text-muted">
                <Loader2 className="h-5 w-5 animate-spin" />
            </div>
        );
    }
    if (isLoggedIn) return <Navigate to={from} replace />;

    const signIn = () => {
        rememberReturnPath(from);
        setRedirecting(true);
        window.location.href = GOOGLE_AUTH_URL;
    };

    return (
        <div className="flex min-h-[calc(100vh-12rem)] items-center justify-center py-4">
            <div className="grid w-full max-w-4xl overflow-hidden border border-border-light bg-surface shadow-ambient lg:grid-cols-[1.05fr_1fr]">
                {/* Pitch panel: desktop only */}
                <aside className="relative isolate overflow-hidden hidden lg:flex flex-col justify-between gap-10 border-r border-border-light bg-base p-10">
                    <AsciiBackdrop art={v.art} />
                    <div>
                        <Logo className="text-lg" />
                        <h2 className="mt-8 font-heading text-[28px] font-light leading-tight tracking-tight text-primary">
                            {v.pitchA}<br />
                            <span className="font-semibold">{v.pitchB}</span>
                        </h2>
                        <p className="mt-3 max-w-xs text-[13px] leading-relaxed text-muted">
                            {v.blurb}
                        </p>
                    </div>
                    <ul className="space-y-5">
                        {v.perks.map(({ icon: Icon, title, text }) => (
                            <li key={title} className="flex gap-3">
                                <span className="mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-sm bg-accent/10">
                                    <Icon className="h-4 w-4 text-accent" />
                                </span>
                                <div>
                                    <p className="text-[13px] font-medium text-primary">{title}</p>
                                    <p className="text-[12px] leading-relaxed text-muted">{text}</p>
                                </div>
                            </li>
                        ))}
                    </ul>
                    <div className="border-t border-border-light pt-5 text-[10px] font-mono uppercase tracking-widest text-muted">
                        <div className="flex items-center gap-2">
                            <Activity className="h-3 w-3 text-accent" /> Real-time data during market hours
                        </div>
                    </div>
                </aside>

                {/* Sign-in panel */}
                <section className="relative isolate overflow-hidden flex flex-col justify-center px-6 py-10 sm:px-12 sm:py-14">
                    <AsciiBackdrop art={v.art} className="lg:hidden !opacity-[0.1]" />
                    <p className="text-[10px] font-mono uppercase tracking-widest text-muted">{v.eyebrow}</p>
                    <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight text-primary">
                        {v.title}<span className="text-accent">.</span>
                    </h1>
                    <p className="mt-2 text-[13px] leading-relaxed text-muted">
                        {v.subtitle}
                    </p>

                    {error && (
                        <div role="alert" className="mt-6 flex items-start gap-2.5 border border-negative/25 bg-negative/5 px-3.5 py-3 text-[12px] text-negative">
                            <AlertCircle className="mt-px h-4 w-4 flex-shrink-0" />
                            <span>{error}</span>
                        </div>
                    )}

                    <button
                        type="button"
                        onClick={signIn}
                        disabled={redirecting}
                        className="mt-8 flex h-11 w-full items-center justify-center gap-3 border border-border bg-white px-4 text-[14px] font-medium text-[#1f1f1f] transition-[box-shadow,background-color] hover:bg-[#f8f8f8] hover:shadow-ambient focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-wait disabled:opacity-80"
                    >
                        {redirecting ? <Loader2 className="h-[18px] w-[18px] animate-spin text-[#5f6368]" /> : <GoogleMark />}
                        <span>{redirecting ? 'Redirecting to Google\u2026' : 'Continue with Google'}</span>
                    </button>

                    <div className="mt-6 flex items-center gap-2 text-[12.5px] text-muted">
                        <ShieldCheck className="h-4 w-4 flex-shrink-0 text-positive" />
                        We only read your name and email. We never post or see your password.
                    </div>

                    <div className="mt-10 flex flex-col items-start gap-3 border-t border-border-light pt-6">
                        <Link to="/" className="inline-flex items-center gap-2 text-[12px] text-muted transition-colors hover:text-primary">
                            <MoveLeft className="h-4 w-5" /> Keep browsing without an account
                        </Link>
                        <p className="text-[11px] text-muted">
                            By continuing you agree to the{' '}
                            <Link to="/terms" className="underline underline-offset-2 hover:text-primary">Terms</Link> &amp;{' '}
                            <Link to="/privacy" className="underline underline-offset-2 hover:text-primary">Privacy</Link>.
                        </p>
                    </div>
                </section>
            </div>
        </div>
    );
};
