import { prefetchIndex, prefetchOnIntent, prefetchStock } from '../../lib/prefetch';
import {useState, useEffect, useRef} from 'react';
import {NavLink, useLocation, useNavigate} from 'react-router-dom';
import {Search, Github, User, ChevronDown, ArrowRight, LogOut, Menu, Moon, Star, Sun} from 'lucide-react';
import {stocksApi, indexApi} from '../../lib/api';
import {useAuth} from '../../context/AuthContext';
import {useTheme} from '../../context/ThemeContext';
import {isMarketOpen} from '../../lib/utils';
import {Logo} from '../ui/Logo';

interface SearchResult {
    stockName: string;
    stockSymbol: string;
    exchange: string;
    companyName: string;
    instrumentKey: string;
    isin: string;
}

interface IndexSearchResult {
    indexName: string;
    indexSymbol: string;
    exchange: string;
    segment: string;
    instrumentKey: string;
}

// Once-a-second tick, kept in small leaf components so it doesn't re-render the whole header.
const useNow = () => {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const tick = () => { if (!document.hidden) setNow(Date.now()); };
        const timer = setInterval(tick, 1000);
        document.addEventListener('visibilitychange', tick);
        return () => {
            clearInterval(timer);
            document.removeEventListener('visibilitychange', tick);
        };
    }, []);
    return now;
};

const MarketLive = () => {
    useNow(); // re-evaluate open/closed as time passes
    const open = isMarketOpen();
    return (
        <NavLink to="/status" title="Market status"
                 className="hidden md:inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-muted transition-colors hover:text-primary">
            <span className="relative flex h-1.5 w-1.5">
                {open && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-positive opacity-60 motion-reduce:animate-none" />}
                <span className={`relative inline-flex h-1.5 w-1.5 rounded-full ${open ? 'bg-positive' : 'bg-muted'}`} />
            </span>
            <span className={open ? 'text-positive' : ''}>{open ? 'Market live' : 'Market closed'}</span>
        </NavLink>
    );
};

const HeaderTime = () => {
    const now = useNow();
    const date = new Date(now).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'Asia/Kolkata' });
    const time = new Date(now).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' });
    return (
        <div className="pointer-events-none absolute left-1/2 top-1/2 hidden -translate-x-1/2 -translate-y-1/2 xl:flex items-center gap-2.5 rounded-full border border-border-light bg-neutral px-3.5 py-1 font-mono">
            <span className="text-[12px] text-muted-heavy">{date}</span>
            <span className="h-3 w-px bg-border-light" aria-hidden />
            <span className="text-[13px] font-semibold tabular-nums text-primary">{time}</span>
            <span className="text-[11px] font-medium text-muted-heavy">IST</span>
        </div>
    );
};

const GITHUB_REPO = 'anshs-12/stoxy';

// Public star count, cached for the session so we hit GitHub's API at most once per visit.
const GithubStars = () => {
    const [stars, setStars] = useState<number | null>(() => {
        const v = sessionStorage.getItem('gh-stars');
        return v == null ? null : Number(v);
    });
    useEffect(() => {
        if (stars != null) return;
        const ctrl = new AbortController();
        fetch(`https://api.github.com/repos/${GITHUB_REPO}`, { signal: ctrl.signal })
            .then(r => (r.ok ? r.json() : null))
            .then(d => {
                if (typeof d?.stargazers_count === 'number') {
                    sessionStorage.setItem('gh-stars', String(d.stargazers_count));
                    setStars(d.stargazers_count);
                }
            })
            .catch(() => {});
        return () => ctrl.abort();
    }, [stars]);
    return (
        <a href={`https://github.com/${GITHUB_REPO}`} target="_blank" rel="noopener noreferrer"
           aria-label={`Star on GitHub${stars != null ? ` (${stars} stars)` : ''}`}
           className="group hidden sm:inline-flex h-8 items-center gap-2 px-1.5 text-muted transition-colors hover:text-primary">
            <Github className="h-4 w-4"/>
            <span className="inline-flex items-center gap-1 text-amber-500 dark:text-amber-400">
                <Star className="h-3.5 w-3.5 transition-transform duration-300 group-hover:rotate-[72deg] group-hover:fill-current"/>
                {stars != null && <span className="font-mono text-[12px] font-medium tabular-nums">{stars.toLocaleString('en-IN')}</span>}
            </span>
        </a>
    );
};

export const Header = ({onMenuClick}: { onMenuClick?: () => void }) => {
    const [query, setQuery] = useState('');
    const [results, setResults] = useState<SearchResult[]>([]);
    const [indexResults, setIndexResults] = useState<IndexSearchResult[]>([]);
    const [showDropdown, setShowDropdown] = useState(false);
    const [showProfile, setShowProfile] = useState(false);
    const navigate = useNavigate();
    const location = useLocation();
    const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
    const dropdownRef = useRef<HTMLDivElement>(null);
    const profileRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    // "/" or Cmd/Ctrl+K jumps to search from anywhere (except while typing in a field).
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const t = e.target as HTMLElement;
            const typing = t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName);
            if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) {
                e.preventDefault();
                inputRef.current?.focus();
            } else if (e.key === 'Escape' && t === inputRef.current) {
                inputRef.current?.blur();
                setShowDropdown(false);
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);
    const {user, logout} = useAuth();
    const {theme, setTheme, isDark} = useTheme();

    // Debounced search — stocks + indices in parallel
    useEffect(() => {
        let cancelled = false;
        if (query.length < 2) {
            setResults([]);
            setIndexResults([]);
            setShowDropdown(false);
            return () => { cancelled = true; };
        }
        clearTimeout(timerRef.current);
        const controller = new AbortController();
        timerRef.current = setTimeout(() => {
            Promise.all([
                stocksApi.search(query, 0, 6, controller.signal)
                    .then(r => r.data.content || [])
                    .catch(() => []),
                indexApi.search(query, controller.signal)
                    .then(r => r.data.indexSearchDTOList || [])
                    .catch(() => []),
            ]).then(([stocks, indices]) => {
                if (cancelled || controller.signal.aborted) return;
                setResults(stocks);
                setIndexResults(indices);
                setShowDropdown(true);
            });
        }, 400);
        return () => {
            cancelled = true;
            clearTimeout(timerRef.current);
            controller.abort();
        };
    }, [query]);

    // Close dropdowns on outside click
    useEffect(() => {
        const handler = (e: MouseEvent) => {
            if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) setShowDropdown(false);
            if (profileRef.current && !profileRef.current.contains(e.target as Node)) setShowProfile(false);
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, []);

    const selectStock = (stock: SearchResult) => {
        setQuery('');
        setShowDropdown(false);
        navigate(`/stocks/${stock.stockSymbol}`, {state: stock});
    };

    const selectIndex = (idx: IndexSearchResult) => {
        setQuery('');
        setShowDropdown(false);
        navigate(`/index/${encodeURIComponent(idx.instrumentKey)}`, {state: idx});
    };

    const handleLogout = () => {
        logout();
    };

    return (
        <header
            className="relative bg-base border-b border-border-light px-3 sm:px-4 md:px-6 h-14 flex items-center gap-3 md:gap-6 flex-shrink-0 transition-colors">
            {/* Left: brand + market state */}
            <div className="flex items-center gap-2 md:gap-6 flex-shrink-0">
                <button className="md:hidden p-1.5 -ml-1 rounded-md text-muted hover:text-primary hover:bg-neutral transition-colors"
                        onClick={onMenuClick} aria-label="Open menu">
                    <Menu className="h-5 w-5"/>
                </button>
                <NavLink to="/"
                         className="flex items-center text-base">
                    <Logo />
                </NavLink>
                <span className="hidden md:block h-4 w-px bg-border-light" />
                <MarketLive />
            </div>

            <HeaderTime />

            {/* Right: search + actions */}
            <div className="flex flex-1 items-center justify-end gap-2 md:gap-3 min-w-0">
                <div className="relative flex-1 min-w-0 md:flex-none md:w-60 lg:w-72" ref={dropdownRef}>
                    <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted"/>
                    <input ref={inputRef} type="text" value={query} onChange={e => setQuery(e.target.value)}
                           placeholder="Search stocks and indices"
                           aria-label="Search stocks and indices"
                           className="peer h-9 w-full bg-surface pl-9 pr-10 text-[13px] font-sans text-primary rounded-none border border-border-light outline-none transition-colors placeholder:text-muted hover:border-border focus:border-accent"/>
                    <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 hidden sm:inline-flex h-5 min-w-5 items-center justify-center border border-border-light px-1 font-mono text-[10px] text-muted peer-focus:opacity-0 transition-opacity">/</kbd>
                    {(showDropdown && (results.length > 0 || indexResults.length > 0)) && (
                        <div
                            className="absolute top-full left-0 right-0 sm:left-auto sm:w-80 mt-1 bg-surface border border-border rounded-none z-50 max-h-80 overflow-y-auto shadow-ambient">
                            {results.length > 0 && (
                                <>
                                    <div
                                        className="px-4 pt-2.5 pb-1 text-[9px] font-mono text-muted uppercase tracking-widest">Stocks</div>
                                    {results.map((r) => (
                                        <button key={r.stockSymbol} onClick={() => selectStock(r)}
                                                {...prefetchOnIntent(() => prefetchStock(r.stockSymbol, r))}
                                                className="w-full text-left px-4 py-2.5 transition-colors flex justify-between items-center gap-2">
                                            <div className="min-w-0">
                                                <div
                                                    className="text-[13px] font-medium text-primary truncate">{r.stockName}</div>
                                                <div className="text-[10px] text-muted">{r.companyName || r.stockName}</div>
                                            </div>
                                            <div className="flex items-center gap-1.5 flex-shrink-0">
                                                <span
                                                    className="text-[10px] font-mono text-muted tracking-wider">{r.stockSymbol}</span>
                                                {r.exchange && (
                                                    <span className={`text-[10px] font-mono font-medium ${
                                                        r.exchange === 'BSE' ? 'text-amber-500 dark:text-amber-400' : 'text-accent'
                                                    }`}>{r.exchange}</span>
                                                )}
                                            </div>
                                        </button>
                                    ))}
                                </>
                            )}
                            {indexResults.length > 0 && (
                                <>
                                    <div
                                        className="px-4 pt-2.5 pb-1 text-[9px] font-mono text-muted uppercase tracking-widest">Indices</div>
                                    {indexResults.map((r) => (
                                        <button key={r.instrumentKey} onClick={() => selectIndex(r)}
                                                {...prefetchOnIntent(() => prefetchIndex(r.instrumentKey))}
                                                className="w-full text-left px-4 py-2.5 transition-colors flex justify-between items-center gap-2">
                                            <div className="min-w-0">
                                                <div
                                                    className="text-[13px] font-medium text-primary truncate">{r.indexName}</div>
                                                <div className="text-[10px] text-muted">{r.segment}</div>
                                            </div>
                                            <div className="flex items-center gap-1.5 flex-shrink-0">
                                                <span
                                                    className="text-[10px] font-mono text-muted tracking-wider">{r.indexSymbol}</span>
                                                <span
                                                    className="text-[10px] font-mono font-medium text-accent">{r.exchange}</span>
                                            </div>
                                        </button>
                                    ))}
                                </>
                            )}
                        </div>
                    )}
                    {showDropdown && query.length >= 2 && results.length === 0 && indexResults.length === 0 && (
                        <div
                            className="absolute top-full left-0 right-0 sm:left-auto sm:w-80 mt-1 bg-surface border border-border rounded-none z-50 p-4 shadow-ambient">
                            <p className="text-[12px] text-muted text-center">No stocks or indices found for "{query}"</p>
                        </div>
                    )}
                </div>

                <div className="flex items-center gap-1 text-muted flex-shrink-0">
                    <button
                        onClick={() => setTheme(theme === 'dark' ? 'light' : theme === 'light' ? 'system' : 'dark')}
                        className="hidden sm:inline-flex h-8 w-8 items-center justify-center hover:text-primary transition-colors"
                        title={`Theme: ${theme}`} aria-label={`Theme: ${theme}`}
                    >
                        {isDark ? <Sun className="h-4 w-4 text-accent"/> : <Moon className="h-4 w-4"/>}
                    </button>
                    <span className="mx-1"><GithubStars /></span>

                    {!user && (
                        <NavLink to="/login" state={{from: location}}
                                 className="group hidden sm:inline-flex items-center gap-1.5 pl-3 text-[13px] font-medium text-primary transition-colors hover:text-accent">
                            Sign in <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"/>
                        </NavLink>
                    )}

                    {/* Profile */}
                    <div className={`relative ${user ? '' : 'sm:hidden'}`} ref={profileRef}>
                        <button
                            onClick={() => setShowProfile(v => !v)}
                            aria-label="Account" className="flex items-center gap-1.5 p-1 rounded-md hover:text-primary hover:bg-neutral transition-colors">
                            {user ? (
                                <div
                                    className="h-7 w-7 rounded-full bg-accent/15 flex items-center justify-center font-semibold text-[11px] text-accent uppercase">
                                    {user.name.charAt(0)}
                                </div>
                            ) : (
                                <div
                                    className="h-7 w-7 rounded-full bg-neutral border border-border flex items-center justify-center">
                                    <User className="h-3.5 w-3.5 text-muted"/>
                                </div>
                            )}
                            <ChevronDown
                                className={`h-3 w-3 transition-transform text-muted ${showProfile ? 'rotate-180' : ''}`}/>
                        </button>

                        {showProfile && (
                            <div
                                className="absolute top-full right-0 mt-2 w-56 bg-surface border border-border rounded-md z-50 shadow-ambient overflow-hidden">
                                {user ? (
                                    <>
                                        <div className="px-4 py-3 border-b border-border-light">
                                            <p className="text-[13px] font-semibold truncate text-primary">{user.name}</p>
                                            <p className="text-[11px] text-muted truncate mt-0.5">{user.email}</p>
                                        </div>
                                        <button onClick={handleLogout}
                                                className="w-full text-left px-4 py-2.5 text-[13px] text-negative hover:bg-negative/8 transition-colors flex items-center gap-2">
                                            <LogOut className="h-3.5 w-3.5"/> Sign out
                                        </button>
                                    </>
                                ) : (
                                    <NavLink to="/login" state={{from: location}} onClick={() => setShowProfile(false)}
                                       className="flex items-center gap-3 px-4 py-3 text-[13px] hover:bg-neutral transition-colors text-primary">
                                        <User className="h-4 w-4 text-muted"/> Sign in
                                    </NavLink>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </header>
    );
};