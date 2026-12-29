/** Brand wordmark: "Stoxy." at rest, slides open to "Stoxy Finance." on hover. */
export function Logo({ className = '' }: { className?: string }) {
    return (
        <span className={`group inline-flex items-baseline font-heading font-semibold tracking-tight whitespace-nowrap text-primary ${className}`}>
            <span className="sr-only">Stoxy Finance</span>
            <span aria-hidden="true">Stoxy</span>
            <span aria-hidden="true"
                  className="grid grid-cols-[0fr] group-hover:grid-cols-[1fr] transition-[grid-template-columns] duration-300 ease-out motion-reduce:transition-none">
                <span className="overflow-hidden text-accent opacity-0 group-hover:opacity-100 transition-opacity duration-300">&nbsp;Finance</span>
            </span>
            <span aria-hidden="true" className="text-accent">.</span>
        </span>
    );
}
