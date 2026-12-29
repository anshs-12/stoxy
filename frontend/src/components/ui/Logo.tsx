import type { CSSProperties } from 'react';

const SUFFIX = ' Finance';
const STEP_MS = 300 / SUFFIX.length; // whole word typed in ~300ms

/**
 * Brand wordmark: "Stoxy." at rest. On hover " Finance" is typed out letter by letter
 * before the dot, and erased right to left when the pointer leaves.
 */
export function Logo({ className = '' }: { className?: string }) {
    const letters = SUFFIX.split('');
    return (
        <span className={`group inline-flex items-baseline font-heading font-semibold tracking-tight whitespace-nowrap text-primary ${className}`}>
            <span className="sr-only">Stoxy Finance</span>
            <span aria-hidden="true">Stoxy</span>
            {letters.map((ch, i) => (
                <span
                    key={i}
                    aria-hidden="true"
                    style={{
                        '--in': `${i * STEP_MS}ms`,
                        '--out': `${(letters.length - 1 - i) * STEP_MS}ms`,
                    } as CSSProperties}
                    className="inline-block max-w-0 overflow-hidden text-accent transition-[max-width] duration-0
                               [transition-delay:var(--out)] group-hover:max-w-[1em] group-hover:[transition-delay:var(--in)]
                               motion-reduce:![transition-delay:0ms]"
                >
                    {ch === ' ' ? '\u00a0' : ch}
                </span>
            ))}
            <span aria-hidden="true" className="text-accent">.</span>
        </span>
    );
}
