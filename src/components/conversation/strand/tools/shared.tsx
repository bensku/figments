import { ChevronRight } from 'lucide-react';
import { type ReactNode, useState } from 'react';

// Renderer types

export type ToolCallRenderer = (props: {
    input: unknown;
    result?: unknown;
}) => React.ReactNode;

export type ToolResultRenderer = (props: {
    output: unknown;
}) => React.ReactNode;

// Shared components

export function ToolExpandButton({
    expanded,
    onToggle,
    canExpand = true,
    muted = false,
    children,
}: {
    expanded: boolean;
    onToggle: () => void;
    canExpand?: boolean;
    /**
     * De-emphasizes the button, for things that matter less than tool
     * calls usually do.
     */
    muted?: boolean;
    children: ReactNode;
}) {
    const color = muted
        ? `text-fg-subtle ${canExpand ? 'hover:text-fg-muted transition-colors' : ''}`
        : `text-fg-muted ${canExpand ? 'hover:text-fg transition-colors' : ''}`;
    return (
        <button
            type="button"
            onClick={(e) => {
                e.stopPropagation();
                if (canExpand) {
                    onToggle();
                }
            }}
            className={`inline-flex items-center gap-1 max-w-full whitespace-nowrap rounded-inner focus-visible:focus-ring ${color}`}
        >
            {canExpand && (
                <ChevronRight
                    className={`w-3 h-3 transition-transform duration-150 ${expanded ? 'rotate-90' : ''}`}
                    fill="currentColor"
                    aria-hidden="true"
                />
            )}
            {/* Align by baseline, so that labels in different fonts (e.g.
                monospace code next to a sans-serif label) line up */}
            <span className="flex items-baseline min-w-0">{children}</span>
        </button>
    );
}

export function ToolExpandPanel({ children }: { children: ReactNode }) {
    return (
        <div className="mt-2 pl-4 border-l-2 border-line space-y-1">
            {children}
        </div>
    );
}

export interface UrlResultItem {
    url: string;
    title?: string | null;
    date?: string | null;
}

export function UrlResultList({ items }: { items: UrlResultItem[] }) {
    return (
        <>
            {items.map((item) => (
                <div
                    key={item.url}
                    className="text-xs flex items-baseline gap-2"
                >
                    <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-fg hover:text-fg hover:underline truncate flex-1 min-w-0"
                        title={item.title ?? item.url}
                    >
                        {item.title ?? item.url}
                    </a>
                    {item.date && (
                        <span className="text-fg-subtle whitespace-nowrap flex-shrink-0">
                            {item.date}
                        </span>
                    )}
                </div>
            ))}
        </>
    );
}

/**
 * Safely extracts a hostname from a URL string.
 */
export function extractHostname(url: string): string {
    try {
        return new URL(url).hostname.replace(/^www\./, '');
    } catch {
        return url;
    }
}

/**
 * Formats a character count for display (e.g., "12.4k chars").
 */
export function formatCharCount(count: number): string {
    if (count >= 1000) {
        return `${(count / 1000).toFixed(1)}k chars`;
    }
    return `${count} chars`;
}

/**
 * Hook for expandable tool renderer state.
 */
export function useToolExpand(canExpand = true) {
    const [expanded, setExpanded] = useState(false);
    const toggle = () => {
        if (canExpand) setExpanded(!expanded);
    };
    return { expanded, toggle } as const;
}
