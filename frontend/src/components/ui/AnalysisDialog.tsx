import { Link, useLocation } from 'react-router-dom';
import {
  ChevronDown,
  Sparkles,
  LogIn,
  AlertTriangle,
  RefreshCw,
  Clock,
  X,
  Copy,
  Check,
  WifiOff,
  Circle,
  Loader2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { AnalysisError } from '../../lib/api';

interface AnalysisDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Hides the entire panel (close-X on the header). */
  onDismiss?: () => void;
  title: string;
  loading: boolean;
  error: AnalysisError | null;
  content: string | null;
  onRetry?: () => void;
  generatedAt?: Date | null;
}

/**
 * Inline AI analysis panel — collapsible header.
 *
 *  - Header chevron + title + timestamp. Click header to expand/collapse content.
 *  - X button on the header dismisses the whole panel (calls onDismiss).
 *  - States: loading (dot loader), error (variant-aware soft notice),
 *            content (markdown rendered normally).
 */
export function AnalysisDialog({
  open,
  onOpenChange,
  onDismiss,
  title,
  loading,
  error,
  content,
  onRetry,
  generatedAt,
}: AnalysisDialogProps) {
  const hasPayload = loading || !!error || !!content;

  // "AI Analysis — RELIANCE" → eyebrow + subject.
  const [eyebrow, subject] = title.includes(' — ') ? title.split(' — ', 2) : ['AI analysis', title];

  return (
    <section className="relative overflow-hidden border border-border-light bg-surface font-sans transition-colors">
      {/* Accent hairline: sweeps while the analysis is generating. */}
      <div className={`absolute inset-x-0 top-0 h-[2px] bg-[linear-gradient(90deg,transparent,var(--color-accent),transparent)] ${loading ? 'animate-pulse' : 'opacity-60'}`} />
      <header
        className="group flex cursor-pointer select-none items-center justify-between gap-4 border-b border-transparent px-5 py-3.5 transition-colors hover:bg-neutral"
        onClick={() => onOpenChange(!open)}
        role="button"
        aria-expanded={open}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpenChange(!open);
          }
        }}
      >
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-md bg-[color-mix(in_srgb,var(--color-accent)_12%,transparent)] text-accent">
            <Sparkles className={`h-4 w-4 ${loading ? 'animate-pulse' : ''}`} />
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-[15px] font-semibold tracking-tight text-primary">
              {eyebrow} <span className="font-normal text-muted">·</span> {subject}
            </h2>
            <p className="mt-0.5 flex items-center gap-1.5 text-[12px] text-muted">
              {loading ? (
                <span className="text-accent">Generating…</span>
              ) : error ? (
                <span>Didn&apos;t finish</span>
              ) : content ? (
                <><Clock className="h-3 w-3" />{generatedAt ? formatTimestamp(generatedAt) : 'just now'} · {readMinutes(content)} min read</>
              ) : (
                <span>Price action, news and fundamentals in one read</span>
              )}
            </p>
          </div>
        </div>
        <div className="flex flex-shrink-0 items-center gap-1">
          <span className="rounded-md p-1.5 text-muted transition-colors group-hover:text-primary">
            <ChevronDown className={`h-4 w-4 transition-transform duration-300 ${open ? 'rotate-180' : ''}`} />
          </span>
          {onDismiss && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onDismiss();
              }}
              aria-label="Close analysis"
              className="rounded-md p-1.5 text-muted transition-colors hover:bg-neutral hover:text-primary"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </header>

      {open && hasPayload && (
        <div className="analysis-prose fade-in-up border-t border-border-light px-5 py-6 md:px-6">
          {loading && <LoadingSteps />}

          {!loading && error && <ErrorBlock error={error} onRetry={onRetry} />}

          {!loading && !error && content && (
            <>
            <div className="max-w-[76ch]">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                p: ({ children }) => (
                  <p className="mb-4 font-sans text-[14px] leading-7 text-primary last:mb-0">
                    {children}
                  </p>
                ),
                h1: ({ children }) => (
                  <h1 className="mb-3 mt-8 font-heading text-[22px] font-semibold tracking-tight text-primary first:mt-0">
                    {children}
                  </h1>
                ),
                h2: ({ children }) => (
                  <h2 className="mb-3 mt-8 border-l-[3px] border-accent pl-3 font-heading text-[17px] font-semibold leading-tight tracking-tight text-primary first:mt-0">
                    {children}
                  </h2>
                ),
                h3: ({ children }) => (
                  <h3 className="mb-2 mt-6 font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-muted first:mt-0">
                    {children}
                  </h3>
                ),
                h4: ({ children }) => (
                  <h4 className="mb-1.5 mt-4 text-[14px] font-semibold text-primary first:mt-0">
                    {children}
                  </h4>
                ),
                ul: ({ children }) => (
                  <ul className="mb-4 list-disc space-y-1.5 pl-5 font-sans text-[14px] text-primary marker:text-accent">
                    {children}
                  </ul>
                ),
                ol: ({ children }) => (
                  <ol className="mb-4 list-decimal space-y-1.5 pl-5 font-sans text-[14px] text-primary marker:font-mono marker:text-muted">
                    {children}
                  </ol>
                ),
                li: ({ children }) => (
                  <li className="pl-1 leading-7">{children}</li>
                ),
                strong: ({ children }) => (
                  <strong className="font-semibold text-primary">{children}</strong>
                ),
                em: ({ children }) => (
                  <em className="italic text-primary">{children}</em>
                ),
                a: ({ children, href }) => (
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-accent underline underline-offset-2 hover:opacity-80"
                  >
                    {children}
                  </a>
                ),
                blockquote: ({ children }) => (
                  <blockquote className="my-4 border-l-2 border-accent bg-neutral py-2 pl-4 pr-3 text-[14px] text-muted">
                    {children}
                  </blockquote>
                ),
                code: ({ children }) => (
                  <code className="bg-neutral px-1 py-0.5 font-mono text-[12.5px] text-primary">
                    {children}
                  </code>
                ),
                hr: () => (
                  <hr className="my-6 border-border-light" />
                ),
                table: ({ children }) => (
                  <div className="my-4 overflow-x-auto border border-border-light">
                    <table className="w-full border-collapse font-sans text-[13px]">
                      {children}
                    </table>
                  </div>
                ),
                thead: ({ children }) => (
                  <thead className="border-b border-border-light bg-neutral">
                    {children}
                  </thead>
                ),
                th: ({ children }) => (
                  <th className="px-3 py-2.5 text-left font-mono text-[10.5px] font-medium uppercase tracking-[0.14em] text-muted">
                    {children}
                  </th>
                ),
                td: ({ children }) => (
                  <td className="border-b border-border-light px-3 py-2.5 tabular-nums text-primary">
                    {children}
                  </td>
                ),
              }}
            >
              {content}
            </ReactMarkdown>
            </div>

            <div className="mt-6 flex items-center justify-between gap-3 border-t border-border-light pt-4">
              <p className="text-[12px] text-muted">AI-generated, may be inaccurate. Not financial advice.</p>
              <CopyButton text={content} />
            </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}

function formatTimestamp(d: Date): string {
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return d.toLocaleString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: 'short',
  });
}

const STEPS = ['Reading price action', 'Scanning recent news', 'Checking fundamentals', 'Writing the summary'];

/** Step list that advances while the request runs — the call takes 20–60s, so show progress. */
function LoadingSteps() {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 6000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="grid gap-6 md:grid-cols-[220px_1fr]" role="status" aria-live="polite">
      <ol className="space-y-3">
        {STEPS.map((label, i) => (
          <li key={label} className={`flex items-center gap-2.5 text-[13px] transition-colors ${i < step ? 'text-muted' : i === step ? 'font-medium text-primary' : 'text-muted opacity-50'}`}>
            {i < step ? <Check className="h-4 w-4 text-positive" /> : i === step ? <Loader2 className="h-4 w-4 animate-spin text-accent" /> : <Circle className="h-4 w-4" />}
            {label}
          </li>
        ))}
      </ol>
      <div className="space-y-3" aria-hidden>
        {[92, 100, 84, 0, 96, 72].map((w, i) =>
          w === 0 ? <div key={i} className="h-2" /> : <div key={i} className="h-3 skeleton animate-shimmer rounded" style={{ width: `${w}%` }} />
        )}
      </div>
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => {
        navigator.clipboard?.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }).catch(() => {});
      }}
      className="inline-flex items-center gap-1.5 rounded-md border border-border-light px-2.5 py-1.5 text-[12px] text-muted transition-colors hover:border-accent hover:text-primary"
    >
      {copied ? <Check className="h-3 w-3 text-positive" /> : <Copy className="h-3 w-3" />}
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

function readMinutes(text: string): number {
  return Math.max(1, Math.round(text.split(/\s+/).length / 220));
}

function RetryButton({ onRetry }: { onRetry?: () => void }) {
  if (!onRetry) return null;
  return (
    <button
      onClick={onRetry}
      className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-[12px] font-medium text-white transition-opacity hover:opacity-90"
    >
      <RefreshCw className="h-3 w-3" />
      Try again
    </button>
  );
}

/** Variant-specific error UI: icon, plain-language message and a next step. */
function ErrorBlock({ error, onRetry }: { error: AnalysisError; onRetry?: () => void }) {
  switch (error.kind) {
    case 'rate_limit':
      return <RateLimitBlock retryAfterSeconds={error.retryAfterSeconds} />;
    case 'unauthorized':
      return <UnauthorizedBlock />;
    case 'network':
      return (
        <Notice
          icon={<WifiOff className="h-4 w-4" />}
          title="Couldn't reach the analysis server"
          body="The request didn't get a response. Check your connection, then try again. It can take up to a minute."
          action={<RetryButton onRetry={onRetry} />}
        />
      );
    case 'upstream':
      return (
        <Notice
          icon={<AlertTriangle className="h-4 w-4" />}
          title="AI service unavailable"
          body="Our analysis provider is having trouble right now. Please try again in a moment."
          action={<RetryButton onRetry={onRetry} />}
        />
      );
    case 'generic':
      return (
        <Notice
          icon={<AlertTriangle className="h-4 w-4" />}
          title="The analysis didn't finish"
          body={error.raw && error.raw !== 'Failed to fetch' ? error.raw : 'Something went wrong on our side. Please try again.'}
          action={<RetryButton onRetry={onRetry} />}
        />
      );
  }
}

function Notice({ icon, title, body, action }: {
  icon: React.ReactNode;
  title: string;
  body: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-4 py-8 text-center">
      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--color-accent)_12%,transparent)] text-accent">{icon}</span>
      <p className="mt-3 text-[15px] font-semibold text-primary">{title}</p>
      <p className="mt-1 max-w-[46ch] text-[13px] leading-6 text-muted">{body}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

function RateLimitBlock({ retryAfterSeconds: _retryAfterSeconds }: { retryAfterSeconds: number | null }) {
  return (
    <Notice
      icon={<Sparkles className="h-4 w-4" />}
      title="Free credits used for today"
      body="You've used all your free AI analyses. Please try again later."
    />
  );
}

function UnauthorizedBlock() {
  const location = useLocation();
  return (
    <Notice
      icon={<LogIn className="h-4 w-4" />}
      title="Sign in required"
      body="You need to be signed in to run an AI analysis."
      action={
        <Link
          to="/login"
          state={{ from: location, feature: 'ai' }}
          className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-[12px] font-medium text-white transition-opacity hover:opacity-90"
        >
          <LogIn className="h-3 w-3" />
          Sign in
        </Link>
      }
    />
  );
}