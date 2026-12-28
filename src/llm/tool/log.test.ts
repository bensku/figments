import { expect, test } from 'bun:test';
import { eq, getKey, select, upsert } from '@bensku/y-query';
import * as Y from 'yjs';
import z from 'zod';
import { FragmentTable, NodeTable } from '@/tables/node';
import { FragmentWriter } from '../writer';
import { readStoredText, toolCallLogger } from './log';
import { ToolRunner } from './runner';

/**
 * Calls a tool that returns given output, logging the call to a new document.
 */
async function callAndLog(output: unknown) {
    const doc = new Y.Doc();
    upsert(doc, NodeTable, {
        key: 'node',
        parentId: 'root',
        role: 'llm',
        createdAt: 0,
        author: 'default',
        summary: '',
        completed: false,
    });
    // biome-ignore lint/style/noNonNullAssertion: we just created this
    const node = getKey(doc, NodeTable, 'node')!;
    const runner = new ToolRunner(
        [
            {
                name: 'get',
                description: 'Returns the output.',
                input: z.string(),
                output: z.unknown(),
                execute: async () => output,
            },
        ],
        toolCallLogger(new FragmentWriter(doc, node, 'main')),
        new AbortController().signal,
    );
    const returned = await runner.call('get', 'input', 'parent');
    const result = select(doc, FragmentTable, eq('node', 'node'))
        .map((fragment) => fragment.data)
        .find((data) => data.type === 'toolResult');
    return {
        returned,
        logged: result?.output,
        docSize: Y.encodeStateAsUpdate(doc).length,
    };
}

test('binary output of tools is not stored in the document', async () => {
    const bytes = new Uint8Array(1024 * 1024).fill(0xff);
    const { returned, logged, docSize } = await callAndLog(bytes);
    expect(returned).toBe(bytes);
    expect(logged).toEqual({
        type: 'json',
        value: '(1048576 bytes of binary data)',
    });
    expect(docSize).toBeLessThan(2_000);
});

test('only the beginning of large output is stored in the document', async () => {
    const page = `Page${'x'.repeat(1_000_000)}`;
    const { returned, logged, docSize } = await callAndLog(page);
    expect(returned).toEqual(page);
    expect(logged.value).toStartWith('"Pagexxx');
    expect(logged.value).toEndWith('characters omitted ...]');
    expect(docSize).toBeLessThan(12_000);
});

test('stored text can be read', async () => {
    // Different offsets, so that escapes are cut at different places
    for (let offset = 0; offset < 8; offset++) {
        const page = 'x'.repeat(offset) + '"\\\n\u0001'.repeat(5000);
        const { logged } = await callAndLog(page);
        const { text, omittedChars } = readStoredText(logged.value);
        expect(text.length).toBeGreaterThan(3000);
        expect(page).toStartWith(text);
        expect(omittedChars).toBeGreaterThan(0);
    }
    // Short text is stored as is
    for (const text of ['', '# Page\n"quoted"', '"quoted"']) {
        expect(readStoredText(text)).toEqual({ text, omittedChars: 0 });
    }
});

test('large output keeps its structure if possible', async () => {
    const url = `https://example.com/${'a'.repeat(200)}`;
    const results = Array.from({ length: 10 }, () => ({
        url,
        excerpts: ['x'.repeat(1500), 'short'],
    }));
    const { returned, logged, docSize } = await callAndLog(results);
    expect(returned).toEqual(results);
    expect(logged.value).toHaveLength(10);
    expect(logged.value[9].url).toBe(url);
    expect(logged.value[9].excerpts).toEqual([
        expect.stringMatching(/^x+\[\.\.\. \d+ characters omitted \.\.\.\]$/),
        'short',
    ]);
    expect(docSize).toBeLessThan(12_000);
});

test('small output is stored as is', async () => {
    const { logged } = await callAndLog({ answer: 42 });
    expect(logged).toEqual({ type: 'json', value: { answer: 42 } });
});
