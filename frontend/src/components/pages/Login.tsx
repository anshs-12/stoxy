import { useState } from 'react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { GOOGLE_AUTH_URL, rememberReturnPath } from '../layout/ReturnAfterLogin';
import { useAuth } from '../../context/AuthContext';
import { Activity, AlertCircle, ArrowRight, BookOpen, Briefcase, Eye, HeartPulse, Loader2, Mail, MoveLeft, ShieldCheck, Sparkles } from 'lucide-react';
import { Logo } from '../ui/Logo';

const ERRORS: Record<string, string> = {
    oauth: 'Google sign-in didn\u2019t complete. Please try again.',
    access_denied: 'You cancelled the Google sign-in.',
};

// Full class strings so Tailwind keeps them.
const quickLinks = [
    { to: '/status', label: 'Market status', icon: Activity, cls: 'border-[color-mix(in_srgb,var(--color-accent)_30%,transparent)] bg-[color-mix(in_srgb,var(--color-accent)_5%,transparent)] text-accent hover:bg-[color-mix(in_srgb,var(--color-accent)_10%,transparent)] hover:border-[color-mix(in_srgb,var(--color-accent)_60%,transparent)]' },
    { to: '/health', label: 'System health', icon: HeartPulse, cls: 'border-[color-mix(in_srgb,var(--color-positive)_30%,transparent)] bg-[color-mix(in_srgb,var(--color-positive)_5%,transparent)] text-positive hover:bg-[color-mix(in_srgb,var(--color-positive)_10%,transparent)] hover:border-[color-mix(in_srgb,var(--color-positive)_60%,transparent)]' },
    { to: '/learn', label: 'Learn', icon: BookOpen, cls: 'border-[color-mix(in_srgb,var(--color-play)_30%,transparent)] bg-[color-mix(in_srgb,var(--color-play)_5%,transparent)] text-play hover:bg-[color-mix(in_srgb,var(--color-play)_10%,transparent)] hover:border-[color-mix(in_srgb,var(--color-play)_60%,transparent)]' },
    { to: '/contact', label: 'Contact', icon: Mail, cls: 'border-border bg-surface text-primary hover:border-[color-mix(in_srgb,var(--color-text-primary)_40%,transparent)]' },
];

const perks = [
    { icon: Eye, title: 'Watchlists', text: 'Track the stocks you care about with live prices.' },
    { icon: Briefcase, title: 'Portfolio', text: 'Log holdings and see P&L, allocation and exports.' },
    { icon: Sparkles, title: 'AI analysis', text: 'News-aware summaries for any stock or index.' },
];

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
        <div className="flex min-h-[calc(100vh-12rem)] items-center justify-center py-4 bg-[radial-gradient(ellipse_at_center,rgba(255,79,0,0.09),transparent_65%)]">
            <div className="relative grid w-full max-w-4xl overflow-hidden border border-border bg-surface shadow-[0_30px_80px_-30px_rgba(0,0,0,0.35),0_8px_24px_-12px_rgba(0,0,0,0.15)] lg:grid-cols-[1.05fr_1fr]">
                <span aria-hidden="true" className="absolute inset-x-0 top-0 z-10 h-[3px] bg-gradient-to-r from-accent via-accent to-play" />
                {/* Pitch panel: desktop only */}
                <aside className="relative hidden lg:flex flex-col justify-between gap-10 border-r border-border bg-neutral p-10">
                    <div>
                        <Logo className="text-lg" />
                        <h2 className="mt-8 font-heading text-[28px] font-light leading-tight tracking-tight text-primary">
                            Your market,<br />
                            <span className="font-semibold">one quiet screen.</span>
                        </h2>
                        <p className="mt-3 max-w-xs text-[13px] leading-relaxed text-muted">
                            Live NSE data is free for everyone. Sign in to keep your own lists and holdings.
                        </p>
                    </div>
                    <ul className="space-y-5">
                        {perks.map(({ icon: Icon, title, text }) => (
                            <li key={title} className="flex gap-3">
                                <span className="mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-sm bg-[color-mix(in_srgb,var(--color-accent)_10%,transparent)]">
                                    <Icon className="h-4 w-4 text-accent" />
                                </span>
                                <div>
                                    <p className="text-[13px] font-medium text-primary">{title}</p>
                                    <p className="text-[12px] leading-relaxed text-muted">{text}</p>
                                </div>
                            </li>
                        ))}
                    </ul>
                    <div className="space-y-4 border-t border-border pt-5">
                        <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-widest text-accent">
                            <span className="relative flex h-2 w-2">
                                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-60" />
                                <span className="relative inline-flex h-2 w-2 rounded-full bg-accent" />
                            </span>
                            Real-time data during market hours
                        </div>
                        <nav className="grid grid-cols-2 gap-2">
                            {quickLinks.map(({ to, label, icon: Icon, cls }) => (
                                <Link key={to} to={to}
                                      className={`group flex items-center gap-2 border px-3 py-2 text-[12px] font-medium transition-all hover:-translate-y-px hover:shadow-ambient ${cls}`}>
                                    <Icon className="h-3.5 w-3.5 transition-transform group-hover:scale-110" />
                                    {label}
                                    <ArrowRight className="ml-auto h-3.5 w-3.5 opacity-0 -translate-x-1 transition-all group-hover:opacity-100 group-hover:translate-x-0" />
                                </Link>
                            ))}
                        </nav>
                    </div>
                </aside>

                {/* Sign-in panel */}
                <section className="flex flex-col justify-center px-6 py-10 sm:px-12 sm:py-14">
                    <p className="text-[10px] font-mono uppercase tracking-widest text-muted">Welcome</p>
                    <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight text-primary">
                        Sign in to Stoxy<span className="text-accent">.</span>
                    </h1>
                    <p className="mt-2 text-[13px] leading-relaxed text-muted">
                        {from !== '/'
                            ? <>You need an account to open <span className="font-mono text-primary">{from}</span>.</>
                            : 'One click with your Google account. No passwords to remember.'}
                    </p>

                    {error && (
                        <div role="alert" className="mt-6 flex items-start gap-2.5 border border-[color-mix(in_srgb,var(--color-negative)_25%,transparent)] bg-[color-mix(in_srgb,var(--color-negative)_5%,transparent)] px-3.5 py-3 text-[12px] text-negative">
                            <AlertCircle className="mt-px h-4 w-4 flex-shrink-0" />
                            <span>{error}</span>
                        </div>
                    )}

                    <button
                        type="button"
                        onClick={signIn}
                        disabled={redirecting}
                        className="mt-8 flex h-11 w-full items-center justify-center gap-3 border border-border bg-white px-4 text-[14px] font-medium text-[#1f1f1f] transition-[box-shadow,background-color,border-color] hover:border-accent hover:bg-[color-mix(in_srgb,var(--color-accent)_5%,transparent)] hover:shadow-[0_0_0_3px_rgba(255,79,0,0.15)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-wait disabled:opacity-80"
                    >
                        {redirecting ? <Loader2 className="h-[18px] w-[18px] animate-spin text-[#5f6368]" /> : <GoogleMark />}
                        <span>{redirecting ? 'Redirecting to Google\u2026' : 'Continue with Google'}</span>
                    </button>

                    <div className="mt-6 flex items-center gap-2 text-[11px] text-muted">
                        <ShieldCheck className="h-3.5 w-3.5 flex-shrink-0 text-positive" />
                        We only read your name and email. We never post or see your password.
                    </div>

                    <div className="mt-10 flex flex-col items-start gap-3 border-t border-border-light pt-6">
                        <Link to="/" className="group inline-flex items-center gap-2 text-[12px] text-muted transition-colors hover:text-accent">
                            <MoveLeft className="h-5 w-6 transition-transform group-hover:-translate-x-1" /> Keep browsing without an account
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
