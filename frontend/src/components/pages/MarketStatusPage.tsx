import { useEffect, useState } from 'react';
import { CalendarDays, Clock, RefreshCw } from 'lucide-react';
import { marketApi } from '../../lib/api';
import type { MarketHoliday, MarketStatus } from '../../types';

const SESSION_START_MIN = 9 * 60 + 15; // 09:15 IST
const SESSION_END_MIN = 15 * 60 + 30;  // 15:30 IST
const DAY_MS = 86_400_000;

const nowInIST = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));

/** "2026-08-15" → local Date at midnight (no timezone shift). */
const parseDate = (d: string) => {
  const [y, mo, day] = d.split('-').map(Number);
  return new Date(y, mo - 1, day);
};

const fmtTime = (t?: string) => (t ? t.slice(0, 5) : '—');
const fmtDate = (d?: string) =>
  d ? parseDate(d).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' }) : '—';
const fmtSpan = (ms: number) => {
  const h = Math.floor(ms / 3.6e6);
  const m = Math.floor((ms % 3.6e6) / 60000);
  if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h`;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
};

const MarketStatusPage = () => {
  const [status, setStatus] = useState<MarketStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [holidays, setHolidays] = useState<MarketHoliday[] | null>(null);
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming');
  const [holidaysError, setHolidaysError] = useState(false);
  const [now, setNow] = useState(nowInIST);

  const load = (force = false) => {
    setLoading(true);
    marketApi
      .getStatus(force)
      .then(r => {
        setStatus(r.data);
        setError(false);
      })
      .catch(() => setError(true))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  useEffect(() => {
    marketApi
      .getHolidays()
      .then(r => setHolidays(r.data))
      .catch(() => setHolidaysError(true));
  }, []);

  useEffect(() => {
    const tick = () => { if (!document.hidden) setNow(nowInIST()); };
    const t = setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);

  const open = !!status?.isOpen;
  const nowMin = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
  const sessionPct = Math.min(100, Math.max(0, ((nowMin - SESSION_START_MIN) / (SESSION_END_MIN - SESSION_START_MIN)) * 100));

  // Live: time until today's close. Closed: time until the next opening the backend reports.
  const countdown = (() => {
    if (!status) return null;
    if (open) return nowMin >= SESSION_END_MIN ? 'Closing now' : `Closes in ${fmtSpan((SESSION_END_MIN - nowMin) * 60000)}`;
    const [h, m] = status.nextOpeningTime.split(':').map(Number);
    const next = parseDate(status.nextOpeningDate);
    next.setHours(h, m);
    const diff = next.getTime() - now.getTime();
    return diff > 0 ? `Opens in ${fmtSpan(diff)}` : 'Opening now';
  })();

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const upcoming = (holidays ?? []).filter(h => parseDate(h.date).getTime() >= today);
  const past = (holidays ?? []).filter(h => parseDate(h.date).getTime() < today).reverse();

  const stateLabel = error ? 'Unavailable' : !status ? 'Checking…' : open ? 'Live' : 'Closed';

  // Literal class names so Tailwind generates them.
  const TONE = {
    positive: { text: 'text-positive', dot: 'bg-positive', fill: 'bg-positive' },
    negative: { text: 'text-negative', dot: 'bg-negative', fill: 'bg-negative' },
    muted: { text: 'text-primary', dot: 'bg-muted', fill: 'bg-muted' },
  };
  const tone = TONE[error ? 'negative' : open ? 'positive' : 'muted'];

  const stats = [
    { label: 'NSE & BSE', value: stateLabel, sub: countdown ?? '—', cls: tone.text, dot: true },
    { label: 'Next open', value: status ? fmtDate(status.nextOpeningDate) : '—', sub: status ? fmtTime(status.nextOpeningTime) + ' IST' : '—', cls: 'text-primary', dot: false },
    { label: 'Last close', value: status ? fmtDate(status.lastClosingDate) : '—', sub: status ? fmtTime(status.lastClosingTime) + ' IST' : '—', cls: 'text-primary', dot: false },
    { label: 'Trading hours', value: '09:15 – 15:30', sub: 'Mon – Fri, IST', cls: 'text-primary', dot: false },
  ];

  // Timeline ticks across the session (09:15 → 15:30).
  const TICKS = [['09:15', 0], ['11:00', 28], ['13:00', 60], ['15:30', 100]] as const;
  const pastSession = !open && nowMin >= SESSION_END_MIN && now.getDay() > 0 && now.getDay() < 6;
  const fillPct = open ? sessionPct : pastSession ? 100 : 0;
  const sessionNote = open
    ? `${Math.round(sessionPct)}% of today's session done · ${countdown?.toLowerCase()}`
    : pastSession ? "Today's session has ended" : 'No session in progress';

  return (
    <div className="space-y-6 pb-12 font-sans">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-heading text-[28px] font-semibold tracking-tight text-primary">Market status</h1>
          <p className="mt-1 text-[14px] text-muted">NSE &amp; BSE trading session and exchange holidays.</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="font-mono text-[13px] tabular-nums text-muted">
            {now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })} IST
          </span>
          <button onClick={() => load(true)} disabled={loading} aria-label="Refresh market status" title="Refresh"
                  className="flex h-[42px] w-[42px] items-center justify-center border border-border-light bg-surface text-muted transition-colors hover:border-accent hover:text-primary disabled:opacity-50">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Key facts */}
      <section role="status" className="grid grid-cols-2 gap-px border border-border-light bg-border-light lg:grid-cols-4">
        {stats.map(k => (
          <div key={k.label} className="min-w-0 bg-surface px-5 py-4">
            <p className="text-[12px] text-muted">{k.label}</p>
            <p className={`mt-1 flex items-center gap-2 truncate text-[18px] font-semibold sm:text-[20px] ${k.cls}`}>
              {k.dot && (
                <span className="relative flex h-2.5 w-2.5 flex-shrink-0">
                  {open && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-positive opacity-60 motion-reduce:animate-none" />}
                  <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${tone.dot}`} />
                </span>
              )}
              {k.value}
            </p>
            <p className="truncate text-[12px] tabular-nums text-muted">{k.sub}</p>
          </div>
        ))}
      </section>
      {error && <p className="text-[13px] text-negative">Could not reach the market status endpoint. Try refreshing.</p>}

      {/* Today's session */}
      <section className="border border-border-light bg-surface">
        <div className="flex items-center justify-between gap-3 border-b border-border-light px-5 py-3.5">
          <h2 className="flex items-center gap-2 text-[14px] font-medium text-primary"><Clock className="h-4 w-4" />Today&apos;s session</h2>
          <span className="text-[12px] text-muted">{sessionNote}</span>
        </div>
        <div className="px-5 pb-5 pt-8">
          <div className="relative h-2.5 rounded-full bg-neutral">
            <div className={`absolute inset-y-0 left-0 rounded-full transition-all duration-700 ${open ? 'bg-positive' : 'bg-border'}`} style={{ width: `${fillPct}%` }} />
            {open && (
              <span className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2" style={{ left: `${sessionPct}%` }}>
                <span className="absolute bottom-4 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-sm bg-positive px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-white">Now</span>
                <span className="block h-4 w-4 rounded-full border-[3px] border-[color:var(--color-bg-surface)] bg-positive shadow" />
              </span>
            )}
          </div>
          <div className="relative mt-2.5 h-4 text-[12px] tabular-nums text-muted">
            {TICKS.map(([t, pos]) => (
              <span key={t} className={`absolute ${pos === 0 ? '' : pos === 100 ? '-translate-x-full' : '-translate-x-1/2'}`} style={{ left: `${pos}%` }}>{t}</span>
            ))}
          </div>
        </div>
      </section>

      {/* Holidays — Upcoming / Past with the same sliding toggle as Portfolio */}
      <section className="border border-border-light bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-light px-5 py-3">
          <div>
            <h2 className="flex items-center gap-2 text-[14px] font-medium text-primary"><CalendarDays className="h-4 w-4" />Exchange holidays</h2>
            {holidays && <p className="mt-0.5 text-[12px] text-muted">{upcoming.length} upcoming · {holidays.length} this year</p>}
          </div>
          <div role="tablist" aria-label="Holidays" className="relative grid grid-cols-2 rounded-full bg-neutral p-0.5 text-[12px] font-medium">
            <span aria-hidden className={`absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-full bg-surface shadow-sm transition-transform duration-300 ease-out ${tab === 'past' ? 'translate-x-full' : ''}`} />
            {([['upcoming', 'Upcoming'], ['past', 'Past']] as const).map(([id, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
                      className={`relative z-10 px-3.5 py-1 transition-colors ${tab === id ? 'text-primary' : 'text-muted hover:text-primary'}`}>
                {label}
              </button>
            ))}
          </div>
        </div>

        {(() => {
          const rows = tab === 'upcoming' ? upcoming : past;
          if (holidaysError) return <p className="px-5 py-10 text-center text-[13px] text-negative">Could not load holidays.</p>;
          if (!holidays) return <div className="m-5 h-24 skeleton animate-shimmer" />;
          if (rows.length === 0) return <p className="px-5 py-12 text-center text-[14px] text-muted">{tab === 'upcoming' ? 'No more holidays this year.' : 'No past holidays yet.'}</p>;
          return (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-[13px]">
                <thead>
                  <tr className="text-left text-[12px] text-muted">
                    <th className="px-5 py-3 font-medium">Date</th>
                    <th className="px-3 py-3 font-medium">Holiday</th>
                    <th className="px-3 py-3 font-medium">Day</th>
                    <th className="px-5 py-3 text-right font-medium">{tab === 'upcoming' ? 'In' : 'Ago'}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(h => {
                    const d = parseDate(h.date);
                    const days = Math.round((d.getTime() - today) / DAY_MS);
                    const soon = tab === 'upcoming';
                    return (
                      <tr key={h.date} className="border-t border-border-light transition-colors hover:bg-neutral">
                        <td className={`px-5 py-3 tabular-nums ${soon ? 'text-primary' : 'text-muted'}`}>
                          {d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                        </td>
                        <td className={`px-3 py-3 font-medium ${soon ? 'text-primary' : 'text-muted-heavy'}`}>
                          {h.holidayName === h.date ? 'Holiday' : h.holidayName}
                        </td>
                        <td className="px-3 py-3 text-muted">{d.toLocaleDateString('en-IN', { weekday: 'long' })}</td>
                        <td className={`px-5 py-3 text-right tabular-nums ${soon ? 'font-medium text-accent' : 'text-muted'}`}>
                          {days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : days === -1 ? 'Yesterday' : `${Math.abs(days)} days`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        })()}
      </section>

      <p className="text-[12px] text-muted">Status is computed server-side from the NSE &amp; BSE exchange calendar.</p>
    </div>
  );
};

export default MarketStatusPage;
