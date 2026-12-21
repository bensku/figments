import type { ReactNode } from 'react';

/**
 * Part of the gallery, with a heading.
 */
export function Section({
    title,
    children,
}: {
    title: string;
    children: ReactNode;
}) {
    return (
        <section className="space-y-stack">
            <h2 className="text-lg font-semibold text-fg border-b border-line pb-1">
                {title}
            </h2>
            {children}
        </section>
    );
}

/**
 * One thing shown in the gallery, with a small label above it.
 */
export function Sample({
    label,
    className = 'flex flex-wrap items-center gap-2',
    children,
}: {
    label: string;
    /**
     * Layout of the content; a wrapping row by default.
     */
    className?: string;
    children: ReactNode;
}) {
    return (
        <div className="space-y-1.5">
            <h3 className="text-xs font-medium text-fg-muted">{label}</h3>
            <div className={className}>{children}</div>
        </div>
    );
}
