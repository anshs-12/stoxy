import { prefetchOnIntent, prefetchStock } from '../../lib/prefetch';
import {useEffect, useState, useRef} from 'react';
import {useNavigate} from 'react-router-dom';
import {Briefcase, FileDown, History, Loader2, PieChart, RefreshCw, Search, X} from 'lucide-react';
import {PortfolioStock} from '../../types';
import {usePortfolio} from '../../hooks/usePortfolio';
import {fmt, getChangeColor} from '../../lib/utils';
import { useToast } from '../../context/ToastContext';
import { tickerApi } from '../../lib/api';

interface TradeModalProps {
    type: 'buy' | 'sell';
    stock: PortfolioStock | null;
    onClose: () => void;
    onConfirm: (symbol: string, qty: number) => void;
    loadingLTP?: boolean;
}

const TradeModal = ({type, stock, onClose, onConfirm, loadingLTP}: TradeModalProps) => {
    const [qtyStr, setQtyStr] = useState('1');
    if (!stock) return null;

    const qty = Math.max(1, parseInt(qtyStr, 10) || 1);
    const total = qty * (stock.ltp || 0);
    const overSell = type === 'sell' && qty > stock.totalQuantity;

    const handleQtyChange = (val: string) => {
        if (val === '' || /^\d+$/.test(val)) setQtyStr(val);
    };
    const handleQtyBlur = () => {
        const n = parseInt(qtyStr, 10);
        setQtyStr(String(Math.max(1, isNaN(n) || n <= 0 ? 1 : n)));
    };

    return (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4 font-sans">
            <div className="bg-surface rounded-xl p-6 w-full max-w-[400px] border border-border shadow-ambient">
                <div className="flex justify-between items-center mb-5">
                    <div>
                        <h3 className="text-base font-heading font-semibold text-primary">
                            {type === 'buy' ? 'Buy' : 'Sell'} {stock.stockSymbol}
                        </h3>
                        {stock.stockName && (
                            <p className="text-[11px] text-muted mt-0.5">{stock.stockName}</p>
                        )}
                    </div>
                    <button onClick={onClose}
                            className="text-muted hover:text-primary transition-colors p-1 rounded-md hover:bg-neutral">
                        <X className="h-4 w-4"/>
                    </button>
                </div>

                <div className="space-y-4">
                    <div>
                        <label className="text-[9px] text-muted uppercase tracking-widest block mb-2">Quantity</label>
                        <input
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            value={qtyStr}
                            onChange={e => handleQtyChange(e.target.value)}
                            onBlur={handleQtyBlur}
                            placeholder="Enter quantity"
                            className="w-full bg-neutral text-[22px] font-heading font-light px-4 py-3 outline-none rounded-lg focus:ring-1 focus:ring-border transition-colors tracking-tight text-primary"
                        />
                        {type === 'sell' && (
                            <p className="text-[10px] text-muted mt-1.5">
                                You hold <span className="text-primary font-medium">{stock.totalQuantity}</span> shares
                            </p>
                        )}
                        {overSell && (
                            <p className="text-[11px] text-negative mt-1">Quantity exceeds holdings</p>
                        )}
                    </div>

                    <div className="bg-neutral rounded-lg p-4 space-y-3">
                        <div className="flex justify-between text-[13px]">
                            <span className="text-muted">Last Traded Price</span>
                            {loadingLTP ? (
                                <span className="flex items-center gap-1.5 text-muted">
                  <Loader2 className="h-3 w-3 animate-spin"/> fetching...
                </span>
                            ) : (
                                <span className="font-medium text-primary">₹{fmt(stock.ltp)}</span>
                            )}
                        </div>
                        <div className="flex justify-between text-[13px]">
                            <span className="text-muted">Quantity</span>
                            <span className="text-primary">{qty}</span>
                        </div>
                        <div
                            className="flex justify-between text-[14px] font-semibold border-t border-border-light pt-3 mt-1 text-primary">
                            <span>Estimated Total</span>
                            <span>{loadingLTP ? '—' : `₹${fmt(total)}`}</span>
                        </div>
                    </div>

                    <div className="flex gap-2">
                        <button onClick={onClose}
                                className="flex-1 py-2.5 bg-neutral text-[12px] font-medium hover:opacity-80 transition-opacity rounded-lg text-primary">
                            Cancel
                        </button>
                        <button
                            onClick={() => onConfirm(stock.stockSymbol, qty)}
                            disabled={overSell || loadingLTP}
                            className={`flex-1 py-2.5 text-[12px] font-semibold transition-colors disabled:opacity-40 rounded-lg text-white ${
                                type === 'buy'
                                    ? 'bg-accent hover:opacity-90'
                                    : 'bg-negative hover:opacity-90'
                            }`}>
                            Confirm {type === 'buy' ? 'Buy' : 'Sell'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

// Literal tint classes (opacity modifiers don't work with the CSS-var colours).
const TINT = {
    pos: 'bg-[color-mix(in_srgb,var(--color-positive)_12%,transparent)]',
    neg: 'bg-[color-mix(in_srgb,var(--color-negative)_12%,transparent)]',
};
// Categorical slots in fixed order (CVD-checked); every colour sits next to its label.
const SLICE_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17'];
const signed = (n: number, f: (n: number) => string) => `${n >= 0 ? '+' : '−'}${f(Math.abs(n))}`;
const fmtDate = (d: string) => new Date(d).toLocaleDateString('en-IN', {day: 'numeric', month: 'short', year: 'numeric'});
const fmtTimeOfDay = (d: string) => new Date(d).toLocaleTimeString('en-IN', {hour: '2-digit', minute: '2-digit', hour12: false});

/** Search box that opens the buy dialog for the picked stock. */
const BuySearch = ({value, onChange, results, onPick, wide}: {
    value: string;
    onChange: (v: string) => void;
    results: { stockSymbol: string; stockName: string; instrumentKey: string }[];
    onPick: (s: { stockSymbol: string; stockName: string; instrumentKey: string }) => void;
    wide?: boolean;
}) => (
    <div className={`relative ${wide ? 'w-full max-w-sm' : 'w-full sm:w-64'}`}>
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"/>
        <input value={value} onChange={e => onChange(e.target.value)} placeholder="Search a stock to buy"
               className="w-full border border-border-light bg-surface py-2.5 pl-9 pr-3 text-[13px] text-primary outline-none transition-colors placeholder:text-muted focus:border-accent"/>
        {value.length >= 2 && results.length > 0 && (
            <div className="absolute left-0 right-0 top-full z-20 mt-1 border border-border-light bg-surface shadow-ambient">
                {results.map(s => (
                    <button key={s.stockSymbol} onClick={() => onPick(s)}
                            className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-[13px] text-primary transition-colors hover:bg-neutral">
                        <span className="truncate">{s.stockName}</span>
                        <span className="flex-shrink-0 font-mono text-[11px] text-muted">{s.stockSymbol}</span>
                    </button>
                ))}
            </div>
        )}
    </div>
);

export const Portfolio = () => {
    const navigate = useNavigate();
    const { addToast } = useToast();
    const {
        portfolio,
        loading,
        error,
        loadPortfolio,
        buyStock,
        sellStock,
        txHistory,
        txLoading,
        fetchTransactionHistory,
        exportPDF,
        buyResults,
        searchStocks
    } = usePortfolio();

    const [tradeModal, setTradeModal] = useState<{ type: 'buy' | 'sell'; stock: PortfolioStock | null } | null>(null);
    const [loadingLTP, setLoadingLTP] = useState(false);
    const [tab, setTab] = useState<'holdings' | 'transactions'>('holdings');
    const [txStock, setTxStock] = useState<string | null>(null);
    const [txType, setTxType] = useState<'ALL' | 'BUY' | 'SELL'>('ALL');
    const [exporting, setExporting] = useState(false);
    const [mixTab, setMixTab] = useState<'sector' | 'stock'>('stock');
    const [hoverSec, setHoverSec] = useState<string | null>(null);
    const [buySearch, setBuySearch] = useState('');
    const buyTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

    useEffect(() => {
        if (buySearch.length < 2) {
            return;
        }
        clearTimeout(buyTimerRef.current);
        buyTimerRef.current = setTimeout(() => {
            searchStocks(buySearch);
        }, 400);
        return () => clearTimeout(buyTimerRef.current);
    }, [buySearch, searchStocks]);

    const openBuyModal = async (stockSymbol: string, stockName: string, instrumentKey?: string) => {
        let ltp = 0;
        if (instrumentKey) {
            try {
                const t = await tickerApi.getLtpc([instrumentKey]);
                const liveData = t.data as any;
                ltp = Number(liveData[instrumentKey]?.ltp) || 0;
            } catch {
                // non-fatal
            }
        }
        if (!ltp || ltp <= 0) {
            addToast('Live price unavailable. Try during market hours.', 'error');
            return;
        }
        const skeleton: PortfolioStock = {
            stockSymbol, stockName, ltp,
            cp: null,
            totalQuantity: 0, avgBuyingPrice: 0, currentValue: 0,
            instrumentKey: instrumentKey || '',
            investedAmount: 0, unrealizedPnL: 0, unrealizedPnLPercent: 0,
            dayPnL: 0, dayPnLPercent: 0
        };
        setTradeModal({ type: 'buy', stock: skeleton });
    };
    const pickToBuy = (s: { stockSymbol: string; stockName: string; instrumentKey: string }) => {
        setBuySearch('');
        openBuyModal(s.stockSymbol, s.stockName, s.instrumentKey);
    };

    const handleTrade = async (symbol: string, quantity: number) => {
        const stock = tradeModal?.stock;
        if (!stock) return;
        const price = stock.ltp || 0;
        const instrumentKey = stock.instrumentKey || '';
        const success = tradeModal?.type === 'buy'
            ? await buyStock(symbol, quantity, price, instrumentKey)
            : await sellStock(symbol, quantity, price, instrumentKey);
        if (success) setTradeModal(null);
    };

    // Transactions load when their tab opens, for everything or one stock.
    const showTransactions = (symbol: string | null = null) => {
        setTxStock(symbol);
        setTxType('ALL');
        setTab('transactions');
        fetchTransactionHistory(symbol ?? undefined);
    };

    const download = async () => {
        setExporting(true);
        await exportPDF();
        setExporting(false);
    };

    const tradeDialog = tradeModal && (
        <TradeModal type={tradeModal.type} stock={tradeModal.stock} loadingLTP={loadingLTP}
                    onClose={() => {
                        setTradeModal(null);
                        setLoadingLTP(false);
                    }}
                    onConfirm={handleTrade}/>
    );

    const header = (sub: string) => (
        <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
                <h1 className="font-heading text-[28px] font-semibold tracking-tight text-primary">Portfolio</h1>
                <p className="mt-1 text-[14px] text-muted">{sub}</p>
            </div>
            <div className="flex w-full items-center gap-2 sm:w-auto">
                <BuySearch value={buySearch} onChange={setBuySearch} results={buyResults} onPick={pickToBuy}/>
                <button onClick={loadPortfolio} disabled={loading} aria-label="Refresh portfolio" title="Refresh"
                        className="flex h-[42px] w-[42px] flex-shrink-0 items-center justify-center border border-border-light bg-surface text-muted transition-colors hover:border-accent hover:text-primary disabled:opacity-50">
                    <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`}/>
                </button>
            </div>
        </div>
    );

    if (loading && !portfolio) return (
        <div className="space-y-4 pb-12 font-sans">
            <div className="h-10 w-48 skeleton animate-shimmer"/>
            <div className="h-44 border border-border-light skeleton animate-shimmer"/>
            <div className="h-72 border border-border-light skeleton animate-shimmer"/>
        </div>
    );

    if (error && !portfolio) return (
        <div className="space-y-6 pb-12 font-sans">
            {tradeDialog}
            {header('Track your holdings, returns and every trade you make.')}
            <div className="flex flex-col items-center border border-border-light bg-surface px-6 py-16 text-center">
                <span className="flex h-12 w-12 items-center justify-center bg-neutral text-primary">
                    <Briefcase className="h-5 w-5"/>
                </span>
                <p className="mt-5 text-[18px] font-semibold text-primary">Start your portfolio</p>
                <p className="mt-1 max-w-sm text-[14px] text-muted">{error}</p>
                <div className="mt-6 w-full max-w-sm">
                    <BuySearch value={buySearch} onChange={setBuySearch} results={buyResults} onPick={pickToBuy} wide/>
                </div>
            </div>
        </div>
    );

    if (!portfolio) return null;

    const stocks = portfolio.stocks ?? [];
    const totalValue = portfolio.totalCurrentValue || 0;
    const allocation = [...stocks]
        .sort((a, b) => b.currentValue - a.currentValue)
        .map((s, i) => ({ s, pct: totalValue ? (s.currentValue / totalValue) * 100 : 0, color: SLICE_COLORS[i % SLICE_COLORS.length] }));
    const colorOf = Object.fromEntries(allocation.map(a => [a.s.stockSymbol, a.color]));
    // sectorBreakdown values are already % of the amount invested (backend), not rupees.
    const sectors = Object.entries(portfolio.sectorBreakdown ?? {})
        .map(([name, pct]) => ({ name: !name || name === 'null' ? 'Other' : name, pct: Number(pct) || 0 }))
        .sort((a, b) => b.pct - a.pct)
        .map((x, i) => ({ ...x, color: SLICE_COLORS[i % SLICE_COLORS.length], amount: (x.pct / 100) * (portfolio.totalInvestedValue || 0) }));

    const txs = (txHistory ?? []).filter(t => txType === 'ALL' || t.type === txType);
    const bought = (txHistory ?? []).filter(t => t.type === 'BUY').reduce((n, t) => n + t.quantity * t.price, 0);
    const sold = (txHistory ?? []).filter(t => t.type === 'SELL').reduce((n, t) => n + t.quantity * t.price, 0);

    const stats = [
        { label: 'Invested', value: `₹${fmt(portfolio.totalInvestedValue)}`, sub: '\u00a0' as string | null, color: 'text-primary' },
        {
            label: 'Total returns',
            value: signed(portfolio.totalUnrealizedPnL ?? 0, n => `₹${fmt(n)}`),
            sub: signed(portfolio.totalUnrealizedPnLPercent ?? 0, n => `${fmt(n)}%`),
            color: getChangeColor(portfolio.totalUnrealizedPnL),
        },
        {
            label: "Today's P&L",
            value: signed(portfolio.totalDayPnL ?? 0, n => `₹${fmt(n)}`),
            sub: signed(portfolio.totalDayPnLPercent ?? 0, n => `${fmt(n)}%`),
            color: getChangeColor(portfolio.totalDayPnL),
        },
    ];

    return (
        <div className="space-y-6 pb-12 font-sans">
            {tradeDialog}
            {header(`${stocks.length} holding${stocks.length === 1 ? '' : 's'} · prices update live`)}

            {/* Key numbers */}
            <section className="grid grid-cols-2 gap-px border border-border-light bg-border-light lg:grid-cols-4">
                {[{ label: 'Current value', value: `₹${fmt(totalValue)}`, sub: '\u00a0' as string | null, color: 'text-primary' }, ...stats].map(k => (
                    <div key={k.label} className="min-w-0 bg-surface px-5 py-4">
                        <p className="text-[12px] text-muted">{k.label}</p>
                        <p className={`mt-1 truncate text-[18px] font-semibold tabular-nums sm:text-[20px] ${k.color}`}>{k.value}</p>
                        <p className={`text-[12px] tabular-nums ${k.sub && k.color !== 'text-primary' ? k.color : 'text-muted'}`}>{k.sub ?? `${stocks.length} holding${stocks.length === 1 ? '' : 's'}`}</p>
                    </div>
                ))}
            </section>

            {/* Allocation — Sectors | Stocks, same card style as the table below */}
            {(sectors.length > 0 || allocation.length > 0) && (() => {
                const view = mixTab === 'sector' && sectors.length ? 'sector' : 'stock';
                const rows = view === 'sector'
                    ? sectors.map(x => ({ key: x.name, name: x.name, pct: x.pct, color: x.color, right: `₹${fmt(x.amount)}` }))
                    : allocation.map(a => ({ key: a.s.stockSymbol, name: a.s.stockSymbol, pct: a.pct, color: a.color, right: `₹${fmt(a.s.currentValue)}` }));
                const top = rows[0];
                return (
                    <section className="border border-border-light bg-surface">
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-light px-5 py-3">
                            <div>
                                <h2 className="flex items-center gap-2 text-[14px] font-medium text-primary">
                                    {view === 'sector' ? <PieChart className="h-4 w-4"/> : <Briefcase className="h-4 w-4"/>}
                                    Holdings
                                </h2>
                                <p className="mt-0.5 text-[12px] text-muted">{view === 'sector' ? `${sectors.length} sectors · share of amount invested` : `${allocation.length} stock${allocation.length === 1 ? '' : 's'} · share of current value`}</p>
                            </div>
                            {sectors.length > 0 && (
                                <div role="tablist" aria-label="Allocation view" className="relative grid grid-cols-2 rounded-full bg-neutral p-0.5 text-[12px] font-medium">
                                    <span aria-hidden className={`absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-full bg-surface shadow-sm transition-transform duration-300 ease-out ${view === 'sector' ? 'translate-x-full' : ''}`}/>
                                    {([['stock', 'By stocks'], ['sector', 'By sectors']] as const).map(([id, label]) => (
                                        <button key={id} role="tab" aria-selected={view === id} onClick={() => setMixTab(id)}
                                                className={`relative z-10 px-3.5 py-1 transition-colors ${view === id ? 'text-primary' : 'text-muted hover:text-primary'}`}>
                                            {label}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>

                        {view === 'sector' ? (
                            <div className="flex flex-col items-center gap-6 p-5 sm:flex-row sm:items-center sm:gap-10">
                                {/* Donut — one slice per sector, 2px gaps */}
                                <svg viewBox="0 0 120 120" className="h-[180px] w-[180px] flex-shrink-0 -rotate-90" role="img" aria-label="Sector split">
                                    <circle cx="60" cy="60" r="48" fill="none" strokeWidth="16" className="stroke-[color:var(--color-bg-neutral)]"/>
                                    {(() => {
                                        const C = 2 * Math.PI * 48;
                                        const total = rows.reduce((t, r) => t + r.pct, 0) || 1;
                                        let off = 0;
                                        return rows.map(r => {
                                            const len = (r.pct / total) * C;
                                            const gap = rows.length > 1 ? Math.min(1.5, len / 3) : 0;
                                            const el = (
                                                <circle key={r.key} cx="60" cy="60" r="48" fill="none" stroke={r.color}
                                                        strokeWidth={hoverSec === r.key ? 20 : 16}
                                                        strokeDasharray={`${Math.max(0, len - gap)} ${C}`} strokeDashoffset={-off}
                                                        opacity={hoverSec && hoverSec !== r.key ? 0.3 : 1}
                                                        onMouseEnter={() => setHoverSec(r.key)} onMouseLeave={() => setHoverSec(null)}
                                                        className="cursor-pointer transition-all duration-200">
                                                    <title>{`${r.name} ${r.pct.toFixed(1)}%`}</title>
                                                </circle>
                                            );
                                            off += len;
                                            return el;
                                        });
                                    })()}
                                    {(() => {
                                        const h = rows.find(r => r.key === hoverSec);
                                        const name = h ? (h.name.length > 13 ? h.name.slice(0, 12) + '…' : h.name) : (rows.length === 1 ? 'sector' : 'sectors');
                                        return (
                                            <g transform="rotate(90 60 60)" className="pointer-events-none">
                                                <text x="60" y="56" textAnchor="middle" className="fill-[color:var(--color-text-primary)] text-[18px] font-semibold">{h ? `${h.pct.toFixed(1)}%` : rows.length}</text>
                                                <text x="60" y="72" textAnchor="middle" className="fill-[color:var(--color-text-muted)] text-[9px]">{name}</text>
                                            </g>
                                        );
                                    })()}
                                </svg>
                                <ul className="w-full min-w-0 flex-1">
                                    {rows.map((r, i) => (
                                        <li key={r.key} onMouseEnter={() => setHoverSec(r.key)} onMouseLeave={() => setHoverSec(null)}
                                            className={`-mx-2 flex items-center justify-between gap-4 px-2 py-2.5 text-[13px] transition-[background-color,opacity] duration-200 ${i ? 'border-t border-border-light' : ''} ${hoverSec === r.key ? 'bg-neutral' : ''} ${hoverSec && hoverSec !== r.key ? 'opacity-50' : ''}`}>
                                            <span className="flex min-w-0 items-center gap-2.5">
                                                <span className="h-2.5 w-2.5 flex-shrink-0 rounded-sm" style={{ background: r.color }}/>
                                                <span className="truncate font-medium text-primary">{r.name}</span>
                                            </span>
                                            <span className="flex-shrink-0 text-right tabular-nums">
                                                <span className="font-semibold text-primary">{r.pct.toFixed(1)}%</span>
                                                <span className="ml-3 hidden text-muted sm:inline">{r.right}</span>
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        ) : (<>
                        {/* One stacked bar for the whole split */}
                        {rows.length > 1 && <div className="px-5 pt-5">
                            <div className="flex h-3 w-full gap-[2px] overflow-hidden rounded-full bg-neutral">
                                {rows.map(r => (
                                    <div key={r.key} title={`${r.name} ${r.pct.toFixed(1)}%`} className="h-full transition-all duration-700"
                                         style={{ width: `${r.pct}%`, background: r.color }}/>
                                ))}
                            </div>
                        </div>}

                        <ul className={rows.length > 1 ? 'mt-3' : ''}>
                            {rows.slice(0, 8).map((r, i) => (
                                <li key={r.key}
                                    className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-5 py-3 text-[13px] transition-colors hover:bg-neutral sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_190px] ${i || rows.length > 1 ? 'border-t border-border-light' : ''}`}>
                                    <span className="flex min-w-0 items-center gap-2.5">
                                        <span className="h-2.5 w-2.5 flex-shrink-0 rounded-sm" style={{ background: r.color }}/>
                                        <span className="truncate font-medium text-primary">{r.name}</span>
                                    </span>
                                    <span className="hidden h-2 overflow-hidden rounded-full bg-neutral sm:block">
                                        <span className="block h-full rounded-full transition-all duration-700" style={{ width: `${Math.min(100, r.pct)}%`, background: r.color }}/>
                                    </span>
                                    <span className="text-right tabular-nums">
                                        <span className="font-semibold text-primary">{r.pct.toFixed(1)}%</span>
                                        <span className="ml-3 text-muted">{r.right}</span>
                                    </span>
                                </li>
                            ))}
                            {rows.length > 8 && <li className="border-t border-border-light px-5 py-2.5 text-[12px] text-muted">+{rows.length - 8} more</li>}
                        </ul>
                        </>)}

                        {top && top.pct >= 60 && (
                            <p className="border-t border-border-light px-5 py-3 text-[12px] text-muted">
                                {rows.length === 1
                                    ? <>Everything is in <span className="text-primary">{top.name}</span>. Adding {view === 'sector' ? 'other sectors' : 'more stocks'} spreads your risk.</>
                                    : <><span className="text-primary">{top.name}</span> is {top.pct.toFixed(0)}% of your portfolio — fairly concentrated.</>}
                            </p>
                        )}
                    </section>
                );
            })()}

            {/* Holdings | Transactions */}
            <section className="border border-border-light bg-surface">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-light px-4">
                    <div className="flex" role="tablist">
                        {([['holdings', `Holdings`, stocks.length], ['transactions', 'Transactions', null]] as const).map(([id, label, count]) => (
                            <button key={id} role="tab" aria-selected={tab === id}
                                    onClick={() => (id === 'transactions' ? showTransactions(null) : setTab('holdings'))}
                                    className={`-mb-px flex items-center gap-2 border-b-2 px-3 py-3.5 text-[14px] font-medium transition-colors ${tab === id ? 'border-accent text-primary' : 'border-transparent text-muted hover:text-primary'}`}>
                                {id === 'holdings' ? <Briefcase className="h-4 w-4"/> : <History className="h-4 w-4"/>}
                                {label}
                                {count != null && <span className="rounded-full bg-neutral px-2 py-0.5 text-[11px] text-muted-heavy">{count}</span>}
                            </button>
                        ))}
                    </div>
                    <button onClick={download} disabled={exporting}
                            className="my-2 inline-flex items-center gap-2 border border-border-light px-3.5 py-2 text-[13px] text-primary transition-colors hover:border-accent disabled:opacity-50">
                        {exporting ? <Loader2 className="h-4 w-4 animate-spin"/> : <FileDown className="h-4 w-4"/>}
                        Download statement
                        <span className="text-[11px] text-muted">PDF</span>
                    </button>
                </div>

                {tab === 'holdings' ? (
                    !stocks.length ? (
                        <div className="flex flex-col items-center px-6 py-14 text-center">
                            <p className="text-[16px] font-semibold text-primary">No holdings yet</p>
                            <p className="mt-1 text-[14px] text-muted">Search a stock above to make your first trade.</p>
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full min-w-[760px] text-[13px]">
                                <thead>
                                <tr className="text-left text-[12px] text-muted">
                                    <th className="px-5 py-3 font-medium">Stock</th>
                                    <th className="px-3 py-3 text-right font-medium">Qty</th>
                                    <th className="px-3 py-3 text-right font-medium">Avg · LTP</th>
                                    <th className="px-3 py-3 text-right font-medium">Current value</th>
                                    <th className="px-3 py-3 text-right font-medium">Returns</th>
                                    <th className="px-3 py-3 text-right font-medium">Today</th>
                                    <th className="px-5 py-3 text-right font-medium"><span className="sr-only">Actions</span></th>
                                </tr>
                                </thead>
                                <tbody>
                                {stocks.map((s: PortfolioStock) => (
                                    <tr key={s.stockSymbol} className="border-t border-border-light transition-colors hover:bg-neutral">
                                        <td className="px-5 py-3.5">
                                            <button onClick={() => navigate(`/stocks/${s.stockSymbol}`)}
                                                    {...prefetchOnIntent(() => prefetchStock(s.stockSymbol))}
                                                    className="flex items-center gap-3 text-left">
                                                <span className="h-8 w-1 flex-shrink-0 rounded-full" style={{ background: colorOf[s.stockSymbol] }}/>
                                                <span>
                                                    <span className="block font-semibold text-primary transition-colors hover:text-accent">{s.stockSymbol}</span>
                                                    <span className="block max-w-[220px] truncate text-[12px] text-muted">{s.stockName}</span>
                                                </span>
                                            </button>
                                        </td>
                                        <td className="px-3 py-3.5 text-right tabular-nums text-primary">{s.totalQuantity}</td>
                                        <td className="px-3 py-3.5 text-right tabular-nums">
                                            <span className="block text-muted">₹{fmt(s.avgBuyingPrice)}</span>
                                            <span className="block font-medium text-primary">₹{fmt(s.ltp)}</span>
                                        </td>
                                        <td className="px-3 py-3.5 text-right tabular-nums">
                                            <span className="block font-medium text-primary">₹{fmt(s.currentValue)}</span>
                                            <span className="block text-[12px] text-muted">of ₹{fmt(s.investedAmount)}</span>
                                        </td>
                                        <td className={`px-3 py-3.5 text-right tabular-nums ${getChangeColor(s.unrealizedPnL)}`}>
                                            <span className="block font-medium">{signed(s.unrealizedPnL ?? 0, n => `₹${fmt(n)}`)}</span>
                                            <span className="block text-[12px]">{signed(s.unrealizedPnLPercent ?? 0, n => `${fmt(n)}%`)}</span>
                                        </td>
                                        <td className={`px-3 py-3.5 text-right tabular-nums ${getChangeColor(s.dayPnL)}`}>
                                            <span className="block">{signed(s.dayPnL ?? 0, n => `₹${fmt(n)}`)}</span>
                                            <span className="block text-[12px]">{signed(s.dayPnLPercent ?? 0, n => `${fmt(n)}%`)}</span>
                                        </td>
                                        <td className="px-5 py-3.5">
                                            <div className="flex justify-end gap-1.5">
                                                <button onClick={() => setTradeModal({type: 'buy', stock: s})}
                                                        className={`px-2.5 py-1.5 text-[12px] font-medium text-positive transition-opacity hover:opacity-80 ${TINT.pos}`}>
                                                    Buy
                                                </button>
                                                <button onClick={() => setTradeModal({type: 'sell', stock: s})}
                                                        className={`px-2.5 py-1.5 text-[12px] font-medium text-negative transition-opacity hover:opacity-80 ${TINT.neg}`}>
                                                    Sell
                                                </button>
                                                <button onClick={() => showTransactions(s.stockSymbol)} title={`${s.stockSymbol} transactions`}
                                                        aria-label={`${s.stockSymbol} transactions`}
                                                        className="bg-neutral px-2 py-1.5 text-muted transition-colors hover:text-primary">
                                                    <History className="h-3.5 w-3.5"/>
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                                </tbody>
                            </table>
                        </div>
                    )
                ) : (
                    <div>
                        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                            <div className="flex flex-wrap items-center gap-2">
                                {(['ALL', 'BUY', 'SELL'] as const).map(t => (
                                    <button key={t} onClick={() => setTxType(t)}
                                            className={`rounded-full px-3 py-1 text-[12px] transition-colors ${txType === t ? 'bg-primary text-[color:var(--color-bg-base)]' : 'bg-neutral text-muted-heavy hover:text-primary'}`}>
                                        {t === 'ALL' ? 'All' : t === 'BUY' ? 'Buys' : 'Sells'}
                                    </button>
                                ))}
                                {txStock && (
                                    <button onClick={() => showTransactions(null)}
                                            className="inline-flex items-center gap-1.5 rounded-full border border-border-light px-3 py-1 text-[12px] text-primary hover:border-accent">
                                        {txStock} <X className="h-3 w-3"/>
                                    </button>
                                )}
                            </div>
                            {txHistory && txHistory.length > 0 && (
                                <p className="text-[12px] text-muted">
                                    {txHistory.length} trade{txHistory.length === 1 ? '' : 's'} · ₹{fmt(bought)} bought · ₹{fmt(sold)} sold
                                </p>
                            )}
                        </div>
                        {txLoading ? (
                            <div className="flex items-center justify-center py-12 text-muted">
                                <Loader2 className="mr-2 h-4 w-4 animate-spin text-accent"/>
                                <span className="text-[13px]">Loading transactions…</span>
                            </div>
                        ) : txs.length > 0 ? (
                            <div className="overflow-x-auto">
                                <table className="w-full min-w-[640px] text-[13px]">
                                    <thead>
                                    <tr className="border-t border-border-light text-left text-[12px] text-muted">
                                        <th className="px-5 py-3 font-medium">Date</th>
                                        <th className="px-3 py-3 font-medium">Stock</th>
                                        <th className="px-3 py-3 font-medium">Type</th>
                                        <th className="px-3 py-3 text-right font-medium">Qty</th>
                                        <th className="px-3 py-3 text-right font-medium">Price</th>
                                        <th className="px-5 py-3 text-right font-medium">Amount</th>
                                    </tr>
                                    </thead>
                                    <tbody>
                                    {txs.map((tx, i) => (
                                        <tr key={`${tx.stockSymbol}-${tx.transactionAt}-${i}`} className="border-t border-border-light transition-colors hover:bg-neutral">
                                            <td className="px-5 py-3">
                                                <span className="block text-primary">{fmtDate(tx.transactionAt)}</span>
                                                <span className="block text-[12px] text-muted tabular-nums">{fmtTimeOfDay(tx.transactionAt)}</span>
                                            </td>
                                            <td className="px-3 py-3 font-semibold text-primary">{tx.stockSymbol}</td>
                                            <td className="px-3 py-3">
                                                <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${tx.type === 'BUY' ? `text-positive ${TINT.pos}` : `text-negative ${TINT.neg}`}`}>
                                                    {tx.type === 'BUY' ? 'Buy' : 'Sell'}
                                                </span>
                                            </td>
                                            <td className="px-3 py-3 text-right tabular-nums text-primary">{tx.quantity}</td>
                                            <td className="px-3 py-3 text-right tabular-nums text-muted-heavy">₹{fmt(tx.price)}</td>
                                            <td className="px-5 py-3 text-right font-medium tabular-nums text-primary">₹{fmt(tx.quantity * tx.price)}</td>
                                        </tr>
                                    ))}
                                    </tbody>
                                </table>
                            </div>
                        ) : (
                            <p className="border-t border-border-light px-5 py-12 text-center text-[14px] text-muted">
                                {txHistory && txHistory.length > 0 ? 'No trades match this filter.' : 'No transactions yet.'}
                            </p>
                        )}
                    </div>
                )}
            </section>

        </div>
    );
};
