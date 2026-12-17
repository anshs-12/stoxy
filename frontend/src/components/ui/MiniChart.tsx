import { memo, useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api';

// Production serves the API from a separate subdomain (api.stoxyfinance.app),
// while the deployed origin (www.stoxyfinance.app / stoxyfinance.app) is a
// static host that does not proxy /api/v2. The build-time VITE_API_URL may be
// relative ("/api/v2") which only exists behind the Vite dev proxy, so the base
// is resolved at runtime to keep the mini chart from 404ing in production.
function resolveApiBase(): string {
    const baked = (api.defaults.baseURL as string | undefined) ?? '/api/v2';
    if (baked.startsWith('http')) return baked;
    const { hostname } = window.location;
    if (hostname === 'stoxyfinance.app' || hostname === 'www.stoxyfinance.app') {
        return 'https://api.stoxyfinance.app/api/v2';
    }
    return baked;
}

const SPARK_TTL_MS = 55_000;
const sparkCache = new Map<string, { at: number; points: SparkPoint[] }>();
const sparkInflight = new Map<string, Promise<SparkPoint[]>>();

function sparkKey(instrumentKey: string, unit: string, interval: string) {
  return `${instrumentKey}|${unit}|${interval}`;
}

function getCachedSpark(
  instrumentKey: string,
  unit: string,
  interval: string,
): SparkPoint[] | null {
  const cached = sparkCache.get(sparkKey(instrumentKey, unit, interval));
  return cached && Date.now() - cached.at < SPARK_TTL_MS ? cached.points : null;
}

async function fetchSparkPoints(
  instrumentKey: string,
  unit: string,
  interval: string,
): Promise<SparkPoint[]> {
  const key = sparkKey(instrumentKey, unit, interval);
  const cached = sparkCache.get(key);
  if (cached && Date.now() - cached.at < SPARK_TTL_MS) return cached.points;

  const inflight = sparkInflight.get(key);
  if (inflight) return inflight;

  const promise = (async () => {
    const r = await api.get(`/charts/${encodeURIComponent(instrumentKey)}/intraday`, {
      baseURL: resolveApiBase(),
      params: { unit, interval },
    });
    const raw = r.data as any[];
    const IST_OFFSET = 5.5 * 60 * 60;
    const points: SparkPoint[] = Array.isArray(raw)
      ? raw.map(d => ({
          time: Math.floor(new Date(d.date).getTime() / 1000) + IST_OFFSET,
          value: d.close,
        }))
      : [];
    if (sparkCache.size >= 200) {
      const oldest = sparkCache.keys().next().value;
      if (oldest != null) sparkCache.delete(oldest);
    }
    sparkCache.set(key, { at: Date.now(), points });
    return points;
  })();

  sparkInflight.set(key, promise);
  try {
    return await promise;
  } finally {
    sparkInflight.delete(key);
  }
}

interface SparkPoint {
  time: number | string;
  value: number;
}

interface MiniChartProps {
  instrumentKey: string;
  /** Chart line color (positive green / negative red). */
  color: string;
  /** Chart height in pixels. Defaults to 28. */
  height?: number;
  /** Optional candle interval override. Defaults to intraday 1m candles
   *  (today's tape, minute-by-minute). */
  unit?: string;
  interval?: string;
  /** Optional fixed width (otherwise uses container width). */
  width?: number;
}

/**
/**
 * Tiny live intraday line chart for index/stock bento cards.
 * Uses the upstream `/charts/{key}/intraday` endpoint to fetch today's
 * minute-by-minute (1m) candles and renders them as a smooth area-fill +
 * line in an SVG.
 *
 * Re-fetches every 60s so the line tracks the live tape. Falls back to a
 * neutral grey line if no data is available (e.g. indices without history).
 */
const MiniChartBase = ({
  instrumentKey,
  color,
  height = 28,
  unit = 'minutes',
  interval = '1',
}: MiniChartProps) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [points, setPoints] = useState<SparkPoint[]>(
    () => getCachedSpark(instrumentKey, unit, interval) ?? []
  );
  const [loading, setLoading] = useState<boolean>(
    () => getCachedSpark(instrumentKey, unit, interval) == null
  );
  const [failed, setFailed] = useState(false);
  const [visible, setVisible] = useState(false);
  const prevKeyRef = useRef(sparkKey(instrumentKey, unit, interval));

  // If the card is reused for a different instrument, swap in cached data
  // immediately instead of showing the previous instrument's line.
  useEffect(() => {
    const key = sparkKey(instrumentKey, unit, interval);
    if (key === prevKeyRef.current) return;
    prevKeyRef.current = key;
    const cached = getCachedSpark(instrumentKey, unit, interval);
    setPoints(cached ?? []);
    setLoading(cached == null);
    setFailed(false);
  }, [instrumentKey, unit, interval]);

  // Defer the intraday fetch until the chart is near the viewport. Index grids
  // can contain dozens of mini charts; this avoids firing all of them at once.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: '200px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!instrumentKey || !visible) return;

    let cancelled = false;

    const fetchPoints = async () => {
      if (document.hidden) return;
      try {
        const mapped = await fetchSparkPoints(instrumentKey, unit, interval);
        if (cancelled) return;
        if (mapped.length === 0) {
          setFailed(true);
          setLoading(false);
          return;
        }
        setPoints(mapped);
        setLoading(false);
        setFailed(false);
      } catch {
        if (!cancelled) {
          setFailed(true);
          setLoading(false);
        }
      }
    };

    fetchPoints();
    const id = setInterval(fetchPoints, 60_000);
    const onVisibility = () => {
      if (!document.hidden) fetchPoints();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [instrumentKey, unit, interval, visible]);

  // Observe container width so SVG fills card width
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!containerRef.current) return;
    const ro = new ResizeObserver(entries => {
      const w = entries[0]?.contentRect?.width ?? 0;
      setWidth(w);
    });
    ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, []);

  if (loading) {
    return (
      <div ref={containerRef} className="w-full skeleton animate-shimmer" style={{ height }} />
    );
  }

  if (failed || points.length < 2 || width === 0) {
    // Fallback: faint dashed line (no fake data — clearly empty)
    return (
      <div ref={containerRef} className="w-full flex items-center" style={{ height }}>
        <svg viewBox="0 0 100 24" className="w-full h-full" preserveAspectRatio="none">
          <line x1="0" y1="12" x2="100" y2="12" stroke="var(--color-border-light)" strokeWidth="0.75" strokeDasharray="2,3" />
        </svg>
      </div>
    );
  }

  // Compute polyline + area path
  const W = 100;
  const H = 24;
  const vals = points.map(p => p.value);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const range = max - min || 1;
  const stepX = W / (points.length - 1);

  const coords: [number, number][] = points.map((p, i) => {
    const x = i * stepX;
    const y = H - ((p.value - min) / range) * (H - 2) - 1;
    return [x, y];
  });

  const polyPoints = coords.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
  const areaPath = `M 0,${H} L ${coords.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' L ')} L ${W},${H} Z`;

  const last = vals[vals.length - 1];
  const first = vals[0];
  const isUp = last >= first;

  return (
    <div ref={containerRef} className="w-full" style={{ height }}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-full block"
        preserveAspectRatio="none"
      >
        <path d={areaPath} fill={color} opacity="0.12" />
        <polyline
          points={polyPoints}
          fill="none"
          stroke={color}
          strokeWidth="1.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Live trailing dot */}
        {coords.length > 0 && (
          <circle
            cx={coords[coords.length - 1][0]}
            cy={coords[coords.length - 1][1]}
            r="1.4"
            fill={color}
            stroke="var(--color-bg-surface)"
            strokeWidth="0.6"
          >
            {isUp && (
              <animate attributeName="r" values="1.4;2;1.4" dur="1.6s" repeatCount="indefinite" />
            )}
          </circle>
        )}
      </svg>
    </div>
  );
};

export const MiniChart = memo(MiniChartBase);
