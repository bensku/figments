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

/**
 * Style of code, tool output and other preformatted text.
 */
export const CODE_CLASS =
    'text-xs font-mono bg-code-surface rounded-control p-2 max-h-64 overflow-y-auto whitespace-pre-wrap break-words text-fg-muted';

/**
 * AI SDK wraps locally-executed tool results in { type: 'json', value: ... }.
 * Unwrap to get the actual result data.
 */
export function unwrapToolResult(result: unknown): unknown {
    if (
        result &&
        typeof result === 'object' &&
        'type' in result &&
        (result as { type: unknown }).type === 'json' &&
        'value' in result
    ) {
        return (result as { value: unknown }).value;
    }
    return result;
}

/**
 * Checks if a tool result, as stored in tool result fragments, is an error.
 */
export function isErrorResult(result: unknown): boolean {
    const type = (result as { type?: unknown } | null | undefined)?.type;
    return type === 'error-text' || type === 'error-json';
}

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
            aria-expanded={canExpand ? expanded : undefined}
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
                    className={`w-3 h-3 shrink-0 transition-transform duration-150 ${expanded ? 'rotate-90' : ''}`}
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

/**
 * Tells in header of a call that it failed.
 */
export function Failed() {
    return (
        <span className="ml-1 text-danger-fg shrink-0">&middot; failed</span>
    );
}

/**
 * Shows an error, or a result that is not in the format it should be.
 */
export function RawResult({ result }: { result: unknown }) {
    const value = isErrorResult(result)
        ? (result as { value?: unknown }).value
        : result;
    return (
        <pre
            className={`${CODE_CLASS} ${isErrorResult(result) ? 'text-danger-fg bg-danger-subtle' : ''}`}
        >
            {typeof value === 'string' ? value : JSON.stringify(value, null, 2)}
        </pre>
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
 * Lists the first few of distinct texts.
 */
export function shortList(texts: string[]): string {
    const distinct = [...new Set(texts)].filter((text) => text !== '');
    const shown = distinct.slice(0, 3).join(', ');
    return distinct.length > 3 ? `${shown}, +${distinct.length - 3}` : shown;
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
