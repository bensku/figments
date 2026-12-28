import z from 'zod';
import { readStoredText } from '@/llm/tool/log';
import { formatByteCount } from '@/utils/bytes';
import {
    CODE_CLASS,
    extractHostname,
    formatCharCount,
    isErrorResult,
    shortList,
    ToolExpandButton,
    ToolExpandPanel,
    useToolExpand,
} from './shared';

/**
 * Renderers of our own web tools, see llm/tool/web. Their results have been
 * shortened for display, see llm/tool/log.ts.
 */

export const WebSearchInputSchema = z.string();

// The model may try anything, but only these are safe to show as links
export const WebUrlInputSchema = z.url({ protocol: /^https?$/ });

export const DownloadInputSchema = z.object({
    url: WebUrlInputSchema,
    path: z.string(),
});

const DownloadResult = z.object({ path: z.string(), size: z.number() });

const SearchResults = z.array(
    z.object({
        title: z.string(),
        url: z.string(),
        publishedDate: z.string().optional(),
        snippet: z.string().optional(),
        excerpts: z.array(z.string()),
    }),
);
type SearchResult = z.infer<typeof SearchResults>[number];

export const CiteInputSchema = z.array(
    z.object({ url: z.string(), quote: z.string() }),
);

// In the same order as input
export const CiteResults = z.array(
    z.union([z.object({ quote: z.string() }), z.object({ error: z.string() })]),
);

function Failed() {
    return (
        <span className="ml-1 text-danger-fg shrink-0">&middot; failed</span>
    );
}

/**
 * URL in header of a call.
 */
function HeaderUrl({ url }: { url: string }) {
    return (
        <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="ml-1 text-fg-muted hover:text-fg hover:underline truncate"
            title={url}
            onClick={(e) => e.stopPropagation()}
        >
            {/* Path too, since many pages of a site may be fetched */}
            {url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')}
        </a>
    );
}

function FullUrl({ url }: { url: string }) {
    return (
        <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="block text-xs text-link hover:underline break-all"
        >
            {url}
        </a>
    );
}

/**
 * Makes text that was shortened for display nicer to look at.
 */
function withEllipsis(text: string): string {
    return text.replace(/\[\.\.\. \d+ characters omitted \.\.\.\]$/, '…');
}

/**
 * Shows an error, or a result that is not in the format it should be.
 */
function RawResult({ result }: { result: unknown }) {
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

function SearchResultItem({ result }: { result: SearchResult }) {
    const { title, url, publishedDate, snippet, excerpts } = result;
    const text = snippet || excerpts[0];
    const preview = text && withEllipsis(text);
    // Time of day is not interesting
    const date = publishedDate?.replace(/^(\d{4}-\d{2}-\d{2})T.*/, '$1');
    return (
        <li className="text-xs">
            <div className="flex items-baseline gap-2">
                <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-fg font-medium hover:underline truncate min-w-0"
                    title={url}
                >
                    {title || url}
                </a>
                <span className="text-fg-subtle whitespace-nowrap shrink-0">
                    {extractHostname(url)}
                    {date && <> &middot; {date}</>}
                </span>
            </div>
            {preview && (
                <p className="text-fg-muted line-clamp-2 break-words">
                    {preview}
                </p>
            )}
        </li>
    );
}

export function WebSearchResultPanel({ result }: { result: unknown }) {
    const results = SearchResults.safeParse(result);
    return (
        <ToolExpandPanel>
            {results.success ? (
                <ul className="space-y-2">
                    {results.data.map((item, i) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: results never change, and same URL may be there twice
                        <SearchResultItem key={i} result={item} />
                    ))}
                </ul>
            ) : (
                <RawResult result={result} />
            )}
        </ToolExpandPanel>
    );
}

export function WebSearchCallRenderer({
    input: query,
    result,
}: {
    input: z.infer<typeof WebSearchInputSchema>;
    result?: unknown;
}) {
    const count = Array.isArray(result) ? result.length : undefined;
    const canExpand = result !== undefined && result !== null && count !== 0;
    const { expanded, toggle } = useToolExpand(canExpand);
    return (
        <div className="text-sm">
            <ToolExpandButton
                expanded={expanded}
                onToggle={toggle}
                canExpand={canExpand}
            >
                <span className="shrink-0">Web search</span>
                <span className="ml-1 truncate" title={query}>
                    &ldquo;{query}&rdquo;
                </span>
                {count !== undefined && (
                    <span className="ml-1 text-fg-muted shrink-0">
                        &middot; {count === 0 ? 'no' : count} result
                        {count !== 1 && 's'}
                    </span>
                )}
                {isErrorResult(result) && <Failed />}
            </ToolExpandButton>
            {expanded && <WebSearchResultPanel result={result} />}
        </div>
    );
}

export function WebFetchResultPanel({
    url,
    result,
}: {
    url: string;
    result: unknown;
}) {
    const page = typeof result === 'string' ? readStoredText(result) : null;
    return (
        <ToolExpandPanel>
            <FullUrl url={url} />
            {page ? (
                // Not rendered as Markdown, because it is from an untrusted page
                <pre className={CODE_CLASS}>{page.text}</pre>
            ) : (
                <RawResult result={result} />
            )}
            {page && page.omittedChars > 0 && (
                <div className="text-xs text-fg-subtle italic">
                    Only the beginning of the page is shown
                </div>
            )}
        </ToolExpandPanel>
    );
}

export function WebFetchCallRenderer({
    input: url,
    result,
}: {
    input: z.infer<typeof WebUrlInputSchema>;
    result?: unknown;
}) {
    const page = typeof result === 'string' ? readStoredText(result) : null;
    const canExpand = result !== undefined && result !== null;
    const { expanded, toggle } = useToolExpand(canExpand);
    return (
        <div className="text-sm">
            <ToolExpandButton
                expanded={expanded}
                onToggle={toggle}
                canExpand={canExpand}
            >
                <span className="shrink-0">Web fetch</span>
                <HeaderUrl url={url} />
                {page && (
                    <span className="ml-1 text-fg-muted shrink-0">
                        &middot;{' '}
                        {formatCharCount(page.text.length + page.omittedChars)}
                    </span>
                )}
                {isErrorResult(result) && <Failed />}
            </ToolExpandButton>
            {expanded && <WebFetchResultPanel url={url} result={result} />}
        </div>
    );
}

export function DownloadResultPanel({
    url,
    result,
}: {
    url: string;
    result: unknown;
}) {
    const file = DownloadResult.safeParse(result).data;
    return (
        <ToolExpandPanel>
            <FullUrl url={url} />
            {file ? (
                <div className="text-xs text-fg-muted break-all">
                    Saved to <code>{file.path}</code>
                </div>
            ) : (
                <RawResult result={result} />
            )}
        </ToolExpandPanel>
    );
}

export function DownloadCallRenderer({
    input: { url },
    result,
}: {
    input: z.infer<typeof DownloadInputSchema>;
    result?: unknown;
}) {
    const file = DownloadResult.safeParse(result).data;
    const canExpand = result !== undefined && result !== null;
    const { expanded, toggle } = useToolExpand(canExpand);
    return (
        <div className="text-sm">
            <ToolExpandButton
                expanded={expanded}
                onToggle={toggle}
                canExpand={canExpand}
            >
                <span className="shrink-0">Download</span>
                <HeaderUrl url={url} />
                {file && (
                    <span className="ml-1 text-fg-muted shrink-0">
                        &middot; {formatByteCount(file.size)}
                    </span>
                )}
                {isErrorResult(result) && <Failed />}
            </ToolExpandButton>
            {expanded && <DownloadResultPanel url={url} result={result} />}
        </div>
    );
}

export function CiteResultPanel({
    quotes,
    result,
}: {
    quotes: z.infer<typeof CiteInputSchema>;
    result?: unknown;
}) {
    const results = CiteResults.safeParse(result);
    return (
        <ToolExpandPanel>
            <ul className="space-y-2">
                {quotes.map(({ url, quote }, i) => {
                    const cited = results.data?.[i];
                    // Prefer the quote as it is on the page
                    const text =
                        cited && 'quote' in cited ? cited.quote : quote;
                    return (
                        // biome-ignore lint/suspicious/noArrayIndexKey: quotes never change, and same quote may be there twice
                        <li key={i} className="text-xs">
                            <p className="text-fg-muted break-words">
                                &ldquo;{withEllipsis(text)}&rdquo;
                            </p>
                            {/* The model may have written anything as the URL */}
                            {WebUrlInputSchema.safeParse(url).success ? (
                                <a
                                    href={url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-link hover:underline"
                                    title={url}
                                >
                                    {extractHostname(url)}
                                </a>
                            ) : (
                                <span className="text-fg-subtle break-all">
                                    {url}
                                </span>
                            )}
                            {cited && 'error' in cited && (
                                <p className="text-danger-fg break-words">
                                    {cited.error}
                                </p>
                            )}
                        </li>
                    );
                })}
            </ul>
            {result !== undefined && result !== null && !results.success && (
                <RawResult result={result} />
            )}
        </ToolExpandPanel>
    );
}

export function CiteCallRenderer({
    input: quotes,
    result,
}: {
    input: z.infer<typeof CiteInputSchema>;
    result?: unknown;
}) {
    const canExpand = quotes.length > 0 || isErrorResult(result);
    const { expanded, toggle } = useToolExpand(canExpand);
    const failed =
        CiteResults.safeParse(result).data?.filter((item) => 'error' in item)
            .length ?? 0;
    return (
        <div className="text-sm">
            <ToolExpandButton
                expanded={expanded}
                onToggle={toggle}
                canExpand={canExpand}
            >
                <span className="shrink-0">Cite</span>
                {quotes.length > 0 && (
                    <span className="ml-1 truncate">
                        &middot;{' '}
                        {shortList(
                            quotes.map(({ url }) => extractHostname(url)),
                        )}
                    </span>
                )}
                <span className="ml-1 shrink-0 text-fg-subtle">
                    &middot; {quotes.length} quote{quotes.length !== 1 && 's'}
                </span>
                {failed > 0 && (
                    <span className="ml-1 shrink-0 text-danger-fg">
                        &middot; {failed} failed
                    </span>
                )}
                {isErrorResult(result) && <Failed />}
            </ToolExpandButton>
            {expanded && <CiteResultPanel quotes={quotes} result={result} />}
        </div>
    );
}
