import { useCallback, useId, useRef, useState } from 'react';
import { Popover } from '@/components/ui/popover';
import { cn } from '@/utils/cn';
import { groupBySite, type Source } from './sources';
import { extractHostname, shortList, ToolExpandPanel } from './tools/shared';

function SourceItem({ source: { title, url, quotes } }: { source: Source }) {
    const [showQuotes, setShowQuotes] = useState(false);
    return (
        <li>
            <div className="flex items-baseline gap-2">
                {url ? (
                    <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-w-0 truncate text-link rounded-inner hover:underline focus-visible:focus-ring"
                        title={url}
                    >
                        {title}
                    </a>
                ) : (
                    <span className="min-w-0 truncate" title={title}>
                        {title}
                    </span>
                )}
                {quotes.length > 0 && (
                    <button
                        type="button"
                        aria-expanded={showQuotes}
                        onClick={() => setShowQuotes(!showQuotes)}
                        className="ml-auto shrink-0 text-xs text-fg-muted rounded-inner hover:text-fg hover:underline focus-visible:focus-ring"
                    >
                        {showQuotes ? 'Hide' : quotes.length} quote
                        {quotes.length !== 1 && 's'}
                    </button>
                )}
            </div>
            {showQuotes && (
                <ToolExpandPanel>
                    {quotes.map(({ text, page }) => (
                        <p
                            key={text}
                            className="text-fg-muted break-words whitespace-pre-line"
                        >
                            &ldquo;{text}&rdquo;
                            {page !== undefined && (
                                <span className="text-fg-subtle">
                                    {' '}
                                    p. {page}
                                </span>
                            )}
                        </p>
                    ))}
                </ToolExpandPanel>
            )}
        </li>
    );
}

/**
 * Button that shows what a message cites in a popover, for the user to
 * review. This must not be inside anything that hides its overflow.
 */
export function SourceList({ sources }: { sources: Source[] }) {
    const [open, setOpen] = useState(false);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const headingId = useId();
    const close = useCallback(() => setOpen(false), []);
    const names = sources.map(({ url, title }) =>
        url ? extractHostname(url) : title,
    );
    return (
        // biome-ignore lint/a11y/useKeyWithClickEvents: Wrapper only stops click propagation
        // biome-ignore lint/a11y/noStaticElementInteractions: Wrapper only stops click propagation
        <div
            className="relative mt-3"
            // Message would be selected or focused
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
        >
            <button
                ref={buttonRef}
                type="button"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
                className={cn(
                    'inline-flex max-w-full px-2 py-0.5 rounded-badge border text-xs text-fg-muted whitespace-nowrap transition-colors focus-visible:focus-ring',
                    open
                        ? 'border-fg-subtle'
                        : 'border-line hover:border-line-strong',
                )}
            >
                <span className="shrink-0 font-medium text-fg">Sources</span>
                <span className="ml-1 truncate">
                    &middot; {shortList(names)}
                </span>
            </button>
            {open && (
                <Popover
                    anchorRef={buttonRef}
                    onClose={close}
                    className="w-[36rem] max-w-full text-sm"
                >
                    <section
                        aria-labelledby={headingId}
                        className="flex flex-col max-h-[40vh]"
                    >
                        <h3
                            id={headingId}
                            className="px-3 pt-2.5 pb-1.5 text-xs font-medium text-fg-muted"
                        >
                            Sources cited in this message
                        </h3>
                        <div className="min-h-0 overflow-y-auto px-3 pb-3 space-y-1.5">
                            {groupBySite(sources).map(({ site, sources }) => (
                                <div
                                    key={site ?? ''}
                                    className="sm:flex sm:gap-3"
                                >
                                    <div
                                        className="sm:w-32 shrink-0 truncate text-fg-muted"
                                        title={site}
                                    >
                                        {site ?? 'Documents'}
                                    </div>
                                    <ul className="flex-1 min-w-0 space-y-1">
                                        {sources.map((source) => (
                                            <SourceItem
                                                key={source.key}
                                                source={source}
                                            />
                                        ))}
                                    </ul>
                                </div>
                            ))}
                        </div>
                    </section>
                </Popover>
            )}
        </div>
    );
}
