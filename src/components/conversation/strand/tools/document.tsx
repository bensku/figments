import z from 'zod';
import { readStoredText } from '@/llm/tool/log';
import {
    CODE_CLASS,
    Failed,
    formatCharCount,
    isErrorResult,
    RawResult,
    ToolExpandButton,
    ToolExpandPanel,
    useToolExpand,
} from './shared';

/**
 * Renderer of our document extraction tool, see llm/tool/document. Its results
 * have been shortened for display, see llm/tool/log.ts.
 */

export const ExtractInputSchema = z.object({
    path: z.string(),
    pages: z.array(z.number()).optional(),
});

/**
 * Gets name of a file from its path.
 */
export function fileName(path: string): string {
    return path.slice(path.lastIndexOf('/') + 1);
}

export function ExtractResultPanel({
    path,
    result,
}: {
    path: string;
    result: unknown;
}) {
    const document = typeof result === 'string' ? readStoredText(result) : null;
    return (
        <ToolExpandPanel>
            <div className="text-xs text-fg-muted break-all">
                <code>{path}</code>
            </div>
            {document ? (
                // Not rendered as Markdown, because it may be from anyone
                <pre className={CODE_CLASS}>{document.text}</pre>
            ) : (
                <RawResult result={result} />
            )}
            {document && document.omittedChars > 0 && (
                <div className="text-xs text-fg-subtle italic">
                    Only the beginning of the content is shown
                </div>
            )}
        </ToolExpandPanel>
    );
}

export function ExtractCallRenderer({
    input: { path, pages },
    result,
}: {
    input: z.infer<typeof ExtractInputSchema>;
    result?: unknown;
}) {
    const document = typeof result === 'string' ? readStoredText(result) : null;
    const canExpand = result !== undefined && result !== null;
    const { expanded, toggle } = useToolExpand(canExpand);
    return (
        <div className="text-sm">
            <ToolExpandButton
                expanded={expanded}
                onToggle={toggle}
                canExpand={canExpand}
            >
                <span className="shrink-0">Read document</span>
                <span className="ml-1 truncate" title={path}>
                    {fileName(path)}
                </span>
                {pages && (
                    <span className="ml-1 text-fg-muted shrink-0">
                        &middot; {pages.length} page{pages.length !== 1 && 's'}
                    </span>
                )}
                {document && (
                    <span className="ml-1 text-fg-muted shrink-0">
                        &middot;{' '}
                        {formatCharCount(
                            document.text.length + document.omittedChars,
                        )}
                    </span>
                )}
                {isErrorResult(result) && <Failed />}
            </ToolExpandButton>
            {expanded && <ExtractResultPanel path={path} result={result} />}
        </div>
    );
}
