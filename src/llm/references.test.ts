import { expect, test } from 'bun:test';
import type { LanguageModelV4StreamPart } from '@ai-sdk/provider';
import { eq, getKey, select, upsert } from '@bensku/y-query';
import { MockLanguageModelV4 } from 'ai/test';
import * as Y from 'yjs';
import { PersonaConfig } from '@/config/schema';
import { FragmentTable, NodeTable } from '@/tables/node';
import { PersonaTable } from '@/tables/persona';
import type { Citation } from './citation';
import { generateFragments } from './generate';
import { MODEL_MAP, type Model } from './model';
import { FragmentWriter } from './writer';

test('citations are kept when user stops the reply', async () => {
    const doc = new Y.Doc();
    const addNode = (key: string, parentId: string, role: 'user' | 'llm') => {
        upsert(doc, NodeTable, {
            key,
            parentId,
            role,
            createdAt: 0,
            author: 'stopped-persona',
            summary: '',
            completed: role === 'user',
        });
        // biome-ignore lint/style/noNonNullAssertion: we just created this
        return getKey(doc, NodeTable, key)!;
    };
    const citation: Citation = {
        type: 'web_search_result_location',
        url: 'https://a.example/',
        citedText: 'Quote',
    };
    new FragmentWriter(doc, addNode('1', 'root', 'llm'), 'main').fragment({
        type: 'citation',
        id: 'k7f2',
        citation,
    });
    const { data } = new FragmentWriter(
        doc,
        addNode('2', '1', 'user'),
        'main',
    ).fragment({ type: 'text', text: new Y.Text() });
    if (data.type === 'text') {
        data.text.insert(0, 'Again?');
    }

    // Text never ends, because the generation is stopped before that
    const abort = new AbortController();
    const model = new MockLanguageModelV4({
        doStream: async ({ abortSignal }) => ({
            stream: new ReadableStream<LanguageModelV4StreamPart>({
                start: (controller) => {
                    controller.enqueue({ type: 'stream-start', warnings: [] });
                    controller.enqueue({ type: 'text-start', id: 't' });
                    controller.enqueue({
                        type: 'text-delta',
                        id: 't',
                        delta: 'Again.[^k7f2] And',
                    });
                    abortSignal?.addEventListener('abort', () =>
                        controller.error(abortSignal.reason),
                    );
                    setTimeout(() => abort.abort(), 50);
                },
            }),
        }),
    });
    MODEL_MAP.set('stopped-model', {
        id: 'stopped-model',
        model,
        config: { provider: 'openai', features: [] },
    } as unknown as Model);
    upsert(
        doc,
        PersonaTable,
        PersonaConfig.parse({
            key: 'stopped-persona',
            title: 'Test',
            model: 'stopped-model',
        }),
    );
    try {
        const reply = addNode('3', '2', 'llm');
        await generateFragments(
            'p',
            doc,
            reply,
            'main',
            's',
            undefined,
            abort.signal,
        );
    } finally {
        MODEL_MAP.delete('stopped-model');
    }

    const fragments = select(doc, FragmentTable, eq('node', '3'));
    const text = fragments.find((f) => f.data.type === 'text')?.data;
    expect(text?.type === 'text' && text.text.toString()).toBe(
        'Again.[^k7f2] And',
    );
    expect(fragments.map((f) => f.data)).toContainEqual({
        type: 'citation',
        id: 'k7f2',
        citation,
    });
});
