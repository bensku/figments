import type { ReactNode } from 'react';
import z from 'zod';
import {
    AnthropicWebFetchCallRenderer,
    AnthropicWebFetchInputSchema,
    AnthropicWebFetchResultSchema,
} from './anthropic-web-fetch';
import {
    AnthropicWebSearchCallRenderer,
    AnthropicWebSearchInputSchema,
    AnthropicWebSearchResultSchema,
} from './anthropic-web-search';
import { GenericToolCallRenderer, GenericToolResultRenderer } from './generic';
import {
    BashCallRenderer,
    BashInputSchema,
    JsCallRenderer,
    JsInputSchema,
    LoadSkillCallRenderer,
    LoadSkillInputSchema,
} from './sandbox';
import type { ToolCallRenderer, ToolResultRenderer } from './shared';
import {
    CiteCallRenderer,
    CiteInputSchema,
    DownloadCallRenderer,
    DownloadInputSchema,
    WebFetchCallRenderer,
    WebSearchCallRenderer,
    WebSearchInputSchema,
    WebUrlInputSchema,
} from './web';

export { GenericToolCallRenderer, GenericToolResultRenderer };
export type { ToolCallRenderer, ToolResultRenderer };

/**
 * AI SDK wraps locally-executed tool results in { type: 'json', value: ... }.
 * Unwrap to get the actual result data.
 */
function unwrapToolResult(result: unknown): unknown {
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
 * Wraps a typed tool call renderer with zod validation.
 * If input parsing fails, falls back to GenericToolCallRenderer.
 * Result parsing is best-effort: the typed renderer receives undefined
 * if the result is absent or doesn't match the schema.
 */
function withCallValidation<I, R>(
    toolName: string,
    inputSchema: z.ZodType<I>,
    resultSchema: z.ZodType<R> | undefined,
    Renderer: (props: { input: I; result?: R }) => ReactNode,
): ToolCallRenderer {
    return function ValidatedCallRenderer({
        input,
        result: rawResult,
    }: {
        input: unknown;
        result?: unknown;
    }) {
        const parsedInput = inputSchema.safeParse(input);
        if (!parsedInput.success) {
            return (
                <GenericToolCallRenderer
                    toolName={toolName}
                    input={input}
                    result={rawResult}
                />
            );
        }
        const result = unwrapToolResult(rawResult);
        const parsedResult =
            resultSchema && result != null
                ? resultSchema.safeParse(result)
                : undefined;
        return (
            <Renderer
                input={parsedInput.data}
                result={parsedResult?.success ? parsedResult.data : undefined}
            />
        );
    };
}

const ANY_RESULT = z.unknown();

export const toolCallRenderers: Record<string, ToolCallRenderer> = {
    web_search: withCallValidation(
        'web_search',
        AnthropicWebSearchInputSchema,
        AnthropicWebSearchResultSchema,
        AnthropicWebSearchCallRenderer,
    ),
    web_fetch: withCallValidation(
        'web_fetch',
        AnthropicWebFetchInputSchema,
        AnthropicWebFetchResultSchema,
        AnthropicWebFetchCallRenderer,
    ),
    // Sandbox access. Their results come in several shapes (text, errors,
    // files), which the renderers handle themselves.
    bash: withCallValidation(
        'bash',
        BashInputSchema,
        ANY_RESULT,
        BashCallRenderer,
    ),
    js: withCallValidation('js', JsInputSchema, ANY_RESULT, JsCallRenderer),
    load_skill: withCallValidation(
        'load_skill',
        LoadSkillInputSchema,
        ANY_RESULT,
        LoadSkillCallRenderer,
    ),
    // Our own web tools, called by code in sandbox; web_search and web_fetch
    // are Anthropic's. The renderers also show errors, so they need any result.
    webSearch: withCallValidation(
        'webSearch',
        WebSearchInputSchema,
        ANY_RESULT,
        WebSearchCallRenderer,
    ),
    webFetch: withCallValidation(
        'webFetch',
        WebUrlInputSchema,
        ANY_RESULT,
        WebFetchCallRenderer,
    ),
    download: withCallValidation(
        'download',
        DownloadInputSchema,
        ANY_RESULT,
        DownloadCallRenderer,
    ),
    cite: withCallValidation(
        'cite',
        CiteInputSchema,
        ANY_RESULT,
        CiteCallRenderer,
    ),
};
