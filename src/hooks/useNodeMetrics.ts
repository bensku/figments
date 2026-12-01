import { eq } from '@bensku/y-query';
import { useQuery, useRow } from '@bensku/y-query-react';
import { useMemo } from 'react';
import { useSpaceDoc } from '@/context/space';
import { EventTable, NodeTable } from '@/tables/node';

export interface NodeMetrics {
    /** Time spent loading and preparing context on our side, in ms. */
    contextPrep?: number;
    /** Time spent creating or restoring the sandbox, in ms. */
    sandboxSetup?: number;
    /**
     * Time from sending request to LLM provider until it responded with
     * headers, in ms. Part of {@link ttft}.
     */
    providerHandshake?: number;
    /** Time from sending request to LLM provider until first token, in ms. */
    ttft?: number;
    /** Generation time (first_token -> stream_end), in ms. */
    generation?: number;
    /** Time spent saving the sandbox after generation, in ms. */
    sandboxSave?: number;
    /**
     * Total time from generate_start to stream_end, in ms. Falls back to
     * the sum of available subcomponents when either bookend event is
     * missing.
     */
    totalTime?: number;
    /** Output tokens per second of generation. */
    tokensPerSecond?: number;
    /** Input tokens reported by the provider. */
    inputTokens?: number;
    /** Cached input tokens reported by the provider. */
    cachedInputTokens?: number;
    /** Output tokens reported by the provider. */
    outputTokens?: number;
}

/**
 * Computes timing and token metrics for an LLM node from its EventTable rows
 * and the token counts stored on the node itself. Returned values are undefined
 * when the underlying events are missing (e.g. for generations that errored
 * before producing them).
 */
export function useNodeMetrics(nodeId: string): NodeMetrics {
    const doc = useSpaceDoc();
    const node = useRow(doc, NodeTable, nodeId, 'content');
    const events = useQuery(
        doc,
        EventTable,
        () => eq('node', nodeId),
        [nodeId],
        'content',
    );

    return useMemo(() => {
        const times = new Map<string, number>();
        for (const event of events) {
            times.set(event.type, event.time);
        }

        const generateStart = times.get('generate_start');
        const contextReady = times.get('context_ready');
        const sandboxReady = times.get('sandbox_ready');
        const streamStart = times.get('stream_start');
        const firstToken = times.get('first_token');
        const streamEnd = times.get('stream_end');
        const sandboxDone = times.get('sandbox_done');

        // Sandbox (if any) is set up first; context depends on what is there
        const sandboxSetup =
            generateStart !== undefined && sandboxReady !== undefined
                ? sandboxReady - generateStart
                : undefined;
        const contextStart = sandboxReady ?? generateStart;
        const contextPrep =
            contextStart !== undefined && contextReady !== undefined
                ? contextReady - contextStart
                : undefined;
        // Request is sent to provider right after that
        const requestStart = contextReady;
        const providerHandshake =
            requestStart !== undefined && streamStart !== undefined
                ? streamStart - requestStart
                : undefined;
        const ttft =
            requestStart !== undefined && firstToken !== undefined
                ? firstToken - requestStart
                : undefined;
        const generation =
            firstToken !== undefined && streamEnd !== undefined
                ? streamEnd - firstToken
                : undefined;
        const sandboxSave =
            streamEnd !== undefined && sandboxDone !== undefined
                ? sandboxDone - streamEnd
                : undefined;

        let totalTime: number | undefined;
        if (generateStart !== undefined && streamEnd !== undefined) {
            totalTime = streamEnd - generateStart;
        } else {
            // Handshake is part of TTFT, so don't count it twice
            const parts = [contextPrep, sandboxSetup, ttft, generation].filter(
                (x): x is number => x !== undefined,
            );
            totalTime =
                parts.length > 0 ? parts.reduce((a, b) => a + b, 0) : undefined;
        }

        const inputTokens = node?.inputTokens;
        const cachedInputTokens = node?.cachedInputTokens;
        const outputTokens = node?.outputTokens;
        const tokensPerSecond =
            outputTokens !== undefined &&
            outputTokens > 0 &&
            generation !== undefined &&
            generation > 0
                ? outputTokens / (generation / 1000)
                : undefined;

        return {
            contextPrep,
            sandboxSetup,
            providerHandshake,
            ttft,
            generation,
            sandboxSave,
            totalTime,
            tokensPerSecond,
            inputTokens,
            cachedInputTokens,
            outputTokens,
        };
    }, [
        events,
        node?.inputTokens,
        node?.cachedInputTokens,
        node?.outputTokens,
    ]);
}
