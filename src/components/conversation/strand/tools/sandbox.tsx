import z from 'zod';
import { useAttachmentUrl } from '@/hooks/useAttachmentUrl';
import { FileToolOutput } from '@/llm/tool/file-output';
import { isInlineMediaType } from '@/utils/media-type';
import { ToolExpandButton, ToolExpandPanel, useToolExpand } from './shared';

/**
 * Renderers of the tools that models use to access their sandbox, see
 * sandboxAccessTools() and skillTools(). Running code is de-emphasized;
 * tools that the code calls are shown as tool calls of their own.
 */

/**
 * Names of the tools that run code in sandbox. Users can hide their calls.
 */
export const CODE_EXECUTION_TOOLS = ['bash', 'js'];

export const BashInputSchema = z.object({ command: z.string() });
export const JsInputSchema = z.object({ code: z.string() });
export const LoadSkillInputSchema = z.object({ name: z.string() });

const CODE_CLASS =
    'text-xs font-mono bg-code-surface rounded-control p-2 max-h-64 overflow-y-auto whitespace-pre-wrap break-words text-fg-muted';

function Label({ children }: { children: string }) {
    return <div className="text-xs text-fg-subtle mb-1">{children}</div>;
}

/**
 * Checks if a tool result, as stored in tool result fragments, is an error.
 */
function isErrorResult(result: unknown): boolean {
    const type = (result as { type?: unknown } | null | undefined)?.type;
    return type === 'error-text' || type === 'error-json';
}

/**
 * Shows what code that ran in sandbox output: text, an error, or files that
 * the model viewed.
 */
function SandboxOutput({ result }: { result: unknown }) {
    const attachmentUrl = useAttachmentUrl();
    if (result === undefined || result === null) {
        return <div className="text-xs text-fg-subtle italic">Running...</div>;
    }

    const files = FileToolOutput.safeParse(result);
    if (files.success) {
        return (
            <div className="space-y-1">
                {files.data.files.map((file) => {
                    const src = attachmentUrl(
                        file.attachmentId,
                        file.mediaType,
                    );
                    return file.mediaType.startsWith('image/') &&
                        isInlineMediaType(file.mediaType) ? (
                        <img
                            key={file.attachmentId}
                            src={src}
                            alt={file.filename}
                            className="max-w-full max-h-96 rounded-control border border-line"
                        />
                    ) : (
                        <a
                            key={file.attachmentId}
                            href={src}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block text-xs text-link hover:underline"
                        >
                            {file.filename} ({file.mediaType})
                        </a>
                    );
                })}
            </div>
        );
    }

    const value = (result as { value?: unknown }).value;
    const text =
        typeof result === 'string'
            ? result
            : typeof value === 'string'
              ? value
              : JSON.stringify(result, null, 2);
    return (
        <pre
            className={`${CODE_CLASS} ${isErrorResult(result) ? 'text-danger-fg bg-danger-subtle' : ''}`}
        >
            {text}
        </pre>
    );
}

export function BashCallRenderer({
    input,
    result,
}: {
    input: z.infer<typeof BashInputSchema>;
    result?: unknown;
}) {
    const { expanded, toggle } = useToolExpand();
    return (
        <div className="text-sm">
            <ToolExpandButton expanded={expanded} onToggle={toggle} muted>
                <span>Shell</span>
                {isErrorResult(result) && (
                    <span className="ml-1 text-danger-fg">&middot; failed</span>
                )}
            </ToolExpandButton>
            {expanded && (
                <ToolExpandPanel>
                    <div>
                        <Label>Command</Label>
                        <pre className={CODE_CLASS}>{input.command}</pre>
                    </div>
                    <div>
                        <Label>Output</Label>
                        <SandboxOutput result={result} />
                    </div>
                </ToolExpandPanel>
            )}
        </div>
    );
}

export function JsCallRenderer({
    input,
    result,
}: {
    input: z.infer<typeof JsInputSchema>;
    result?: unknown;
}) {
    const { expanded, toggle } = useToolExpand();
    return (
        <div className="text-sm">
            <ToolExpandButton expanded={expanded} onToggle={toggle} muted>
                <span>Code</span>
                {isErrorResult(result) && (
                    <span className="ml-1 text-danger-fg">&middot; failed</span>
                )}
            </ToolExpandButton>
            {expanded && (
                <ToolExpandPanel>
                    <div>
                        <Label>Code</Label>
                        <pre className={CODE_CLASS}>{input.code}</pre>
                    </div>
                    <div>
                        <Label>Output</Label>
                        <SandboxOutput result={result} />
                    </div>
                </ToolExpandPanel>
            )}
        </div>
    );
}

export function LoadSkillCallRenderer({
    input,
    result,
}: {
    input: z.infer<typeof LoadSkillInputSchema>;
    result?: unknown;
}) {
    const hasResult = result !== undefined && result !== null;
    const { expanded, toggle } = useToolExpand(hasResult);
    return (
        <div className="text-sm">
            <ToolExpandButton
                expanded={expanded}
                onToggle={toggle}
                canExpand={hasResult}
            >
                <span>Skill</span>
                <span className="ml-1 font-mono text-fg-muted">
                    {input.name}
                </span>
                {isErrorResult(result) && (
                    <span className="ml-1 text-danger-fg">&middot; failed</span>
                )}
            </ToolExpandButton>
            {expanded && (
                <ToolExpandPanel>
                    <SandboxOutput result={result} />
                </ToolExpandPanel>
            )}
        </div>
    );
}
