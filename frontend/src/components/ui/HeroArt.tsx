import { useEffect, useRef } from 'react';

/* Decorative backdrop for the dashboard hero. Pure decoration: aria-hidden, no pointer events. */

// Fades in from the left and out at the top/bottom so the art never sits under the title.
const MASK =
  'pointer-events-none absolute inset-x-0 -top-6 -bottom-6 -z-10 overflow-hidden ' +
  '[mask-image:linear-gradient(to_right,transparent_10%,black_55%),linear-gradient(to_bottom,transparent,black_30%,black_70%,transparent)] [mask-composite:intersect]';

/* ── Canvas renderer: DPR-aware, pauses when the tab is hidden, one still frame for reduced motion ── */
type Paint = (g: CanvasRenderingContext2D, w: number, h: number, t: number, c: { accent: string }) => void;

function Canvas({ paint }: { paint: Paint }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current, g = cv?.getContext('2d');
    if (!cv || !g) return;
    let w = 0, h = 0, raf = 0;
    const css = getComputedStyle(cv);
    const c = { accent: css.getPropertyValue('--color-accent').trim() || '#ff4f00' };
    const size = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = cv.clientWidth; h = cv.clientHeight;
      cv.width = w * dpr; cv.height = h * dpr;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(cv);
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const loop = (now: number) => {
      if (!document.hidden) { g.clearRect(0, 0, w, h); paint(g, w, h, now / 1000, c); }
      if (!still) raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, [paint]);
  return (
    <div aria-hidden="true" className={MASK}>
      <canvas ref={ref} className="h-full w-full" />
    </div>
  );
}

/* ── 5. Constellation: drifting nodes linked when close, a quiet market network ── */
const NODES = Array.from({ length: 46 }, (_, i) => ({
  x: ((i * 7919) % 1000) / 1000, y: ((i * 104729) % 1000) / 1000,
  vx: (((i * 31) % 17) - 8) / 9000, vy: (((i * 53) % 13) - 6) / 9000,
}));
const constellation: Paint = (g, w, h, t, c) => {
  const pts = NODES.map(n => ({
    x: (((n.x + n.vx * t * 60) % 1) + 1) % 1 * w,
    y: (((n.y + n.vy * t * 60) % 1) + 1) % 1 * h,
  }));
  g.strokeStyle = c.accent; g.fillStyle = c.accent;
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const d = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y);
      if (d > 130) continue;
      g.globalAlpha = 0.5 * (1 - d / 130);
      g.beginPath(); g.moveTo(pts[i].x, pts[i].y); g.lineTo(pts[j].x, pts[j].y); g.stroke();
    }
  }
  pts.forEach((p, i) => {
    g.globalAlpha = 0.5 + 0.4 * Math.sin(t * 2 + i);
    g.beginPath(); g.arc(p.x, p.y, i % 7 === 0 ? 2.6 : 1.6, 0, Math.PI * 2); g.fill();
  });
  g.globalAlpha = 1;
};

export const HeroArt = () => <Canvas paint={constellation} />;
