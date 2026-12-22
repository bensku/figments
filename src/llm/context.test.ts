import { expect, test } from 'bun:test';
import { getKey, upsert } from '@bensku/y-query';
import { type ModelMessage, streamText, tool } from 'ai';
import { MockLanguageModelV4, simulateReadableStream } from 'ai/test';
import * as Y from 'yjs';
import z from 'zod';
import { NodeTable } from '@/tables/node';
import { appendPromptSuffix, loadContext } from './context';
import type { Model } from './model';
import { FragmentWriter } from './writer';

const USAGE = {
    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 1, text: 1, reasoning: 0 },
};

function finish(unified: 'tool-calls' | 'stop') {
    return {
        type: 'finish' as const,
        finishReason: { unified, raw: undefined },
        usage: USAGE,
    };
}

test('Results of parallel tool calls are in the order AI SDK sent them', async () => {
    // What AI SDK sends to model when the first call finishes last
    let step = 0;
    const model = new MockLanguageModelV4({
        doStream: async () => ({
            stream: simulateReadableStream({
                chunks:
                    step++ === 0
                        ? [
                              ...['slow', 'fast'].map((id) => ({
                                  type: 'tool-call' as const,
                                  toolCallId: id,
                                  toolName: 'wait',
                                  input: JSON.stringify({
                                      ms: id === 'slow' ? 30 : 0,
                                  }),
                              })),
                              finish('tool-calls'),
                          ]
                        : [finish('stop')],
            }),
        }),
    });
    const result = streamText({
        model,
        prompt: 'test',
        tools: {
            wait: tool({
                inputSchema: z.object({ ms: z.number() }),
                execute: async ({ ms }) => {
                    await Bun.sleep(ms);
                    return 'done';
                },
            }),
        },
        stopWhen: () => step >= 2,
    });
    const finished: string[] = [];
    for await (const part of result.stream) {
        if (part.type === 'tool-result') finished.push(part.toolCallId);
    }
    expect(finished).toEqual(['fast', 'slow']);
    const sent = model.doStreamCalls[1]?.prompt.find((m) => m.role === 'tool');

    // What we reconstruct from fragments, which are in order of finishing
    const doc = new Y.Doc();
    upsert(doc, NodeTable, {
        key: 'node',
        parentId: 'root',
        role: 'llm',
        author: 'default',
        createdAt: 0,
        summary: '',
        completed: true,
    });
    // biome-ignore lint/style/noNonNullAssertion: we just created this
    const node = getKey(doc, NodeTable, 'node')!;
    const writer = new FragmentWriter(doc, node, 'main');
    for (const callId of ['slow', 'fast']) {
        writer.fragment({
            type: 'toolCall',
            callId,
            toolName: 'wait',
            input: {},
        });
    }
    writer.fragment({ type: 'turn_end' });
    for (const callId of finished) {
        writer.fragment({
            type: 'toolResult',
            callId,
            toolName: 'wait',
            output: { type: 'text', value: 'done' },
        });
    }
    const context = await loadContext('p', 's', doc, node, {} as Model, {
        includeTarget: true,
    });
    const rebuilt = context.find((m) => m.role === 'tool');

    const ids = (message: typeof sent | typeof rebuilt) =>
        message?.role === 'tool'
            ? message.content.map(
                  (p) => p.type === 'tool-result' && p.toolCallId,
              )
            : undefined;
    expect(ids(sent)).toEqual(['slow', 'fast']);
    expect(ids(rebuilt)).toEqual(ids(sent));
});

test('Prompt suffix is added after content of the latest user message', () => {
    const context: ModelMessage[] = [
        { role: 'user', content: [{ type: 'text', text: 'first' }] },
        { role: 'assistant', content: [{ type: 'text', text: 'reply' }] },
        { role: 'user', content: [{ type: 'text', text: 'second' }] },
    ];
    appendPromptSuffix(context, 'suffix');
    expect(context.map((m) => m.content)).toEqual([
        [{ type: 'text', text: 'first' }],
        [{ type: 'text', text: 'reply' }],
        [{ type: 'text', text: 'second\n---\nsuffix' }],
    ]);
});

test('Prompt suffix is added to a message that ends with a file', () => {
    const file = {
        type: 'file' as const,
        data: new Uint8Array([1]),
        mediaType: 'image/png',
    };
    const context: ModelMessage[] = [{ role: 'user', content: [file] }];
    appendPromptSuffix(context, 'suffix');
    expect(context[0]?.content).toEqual([
        file,
        { type: 'text', text: '\n---\nsuffix' },
    ]);
});
