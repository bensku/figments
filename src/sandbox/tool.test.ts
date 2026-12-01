import { describe, expect, test } from 'bun:test';
import { ToolRunner } from '@/llm/tool/runner';
import type { Sandbox } from './api';
import { type FileViewer, sandboxAccessTools } from './tool';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
const PDF = new TextEncoder().encode('%PDF-1.7');

/**
 * Sandbox where running any code outputs the given stdout.
 */
function fakeSandbox(stdout: Uint8Array): Sandbox {
    return {
        runShell: async () => stdout,
        runJs: async () => stdout,
        readFile: async () => new Uint8Array(),
        mkdirs: async () => {},
        writeFile: async () => {},
        checkpoint: async () => 'checkpoint',
        destroy: async () => {},
    };
}

function tools(stdout: Uint8Array, viewer?: FileViewer) {
    const runner = new ToolRunner([], () => {}, new AbortController().signal);
    const { bash } = sandboxAccessTools(
        fakeSandbox(stdout),
        runner,
        false,
        viewer,
    );
    if (!bash?.execute || !bash.toModelOutput) {
        throw new Error('bash tool is missing');
    }
    const options = { toolCallId: 'call', messages: [], context: {} };
    return {
        bash,
        run: () =>
            bash.execute?.(
                { command: 'cat file' },
                // biome-ignore lint/suspicious/noExplicitAny: test doesn't need full options
                options as any,
            ) as Promise<unknown>,
        toModel: (output: unknown) =>
            bash.toModelOutput?.({ toolCallId: 'call', input: {}, output }),
    };
}

function pngViewer(saved: string[] = []): FileViewer {
    return {
        mediaTypes: ['image/png'],
        save: async (mediaType) => {
            saved.push(mediaType);
            return `id-${saved.length}`;
        },
    };
}

describe('sandbox access tools', () => {
    test('shows stdout that is a file to model', async () => {
        const saved: string[] = [];
        const { run, toModel } = tools(PNG, pngViewer(saved));

        const output = await run();
        const text = '(output is a image/png file (9 bytes), shown below)';
        expect(output).toEqual({
            type: 'files',
            text,
            files: [
                {
                    attachmentId: 'id-1',
                    mediaType: 'image/png',
                    filename: 'output.png',
                },
            ],
        });
        expect(saved).toEqual(['image/png']);
        expect(await toModel(output)).toEqual({
            type: 'content',
            value: [
                { type: 'text', text },
                {
                    type: 'file',
                    data: { type: 'data', data: PNG },
                    mediaType: 'image/png',
                    filename: 'output.png',
                },
            ],
        });
    });

    test('returns text output as text', async () => {
        const { run, toModel } = tools(
            new TextEncoder().encode('hello\n'),
            pngViewer(),
        );
        expect(await run()).toBe('hello\n');
        expect(await toModel('hello\n')).toEqual({
            type: 'text',
            value: 'hello\n',
        });
        expect(await tools(new Uint8Array(), pngViewer()).run()).toBe(
            '(no output)',
        );
    });

    test('does not show files that model cannot view', async () => {
        const saved: string[] = [];
        // Type that this model doesn't support
        expect(await tools(PDF, pngViewer(saved)).run()).toBe(
            "(output is a application/pdf file (8 bytes), which can't be directly shown to you)",
        );
        // Model that can't view files at all
        expect(await tools(PNG).run()).toBe(
            "(output is a image/png file (9 bytes), which can't be directly shown to you)",
        );
        // Too large
        const large = new Uint8Array(4 * 1024 * 1024 + 1);
        large.set(PNG);
        expect(await tools(large, pngViewer(saved)).run()).toContain(
            'too large to show you',
        );
        expect(saved).toEqual([]);
    });

    test('tells only models that can view files how to do it', () => {
        const description = (viewer?: FileViewer) =>
            tools(PNG, viewer).bash.description;
        expect(description(pngViewer())).toContain('image/png');
        expect(description()).not.toContain('stdout, e.g.');
    });
});
