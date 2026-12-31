// Responses here are made up, but in the same format as those of actual APIs
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { SandboxExecError } from '@/sandbox/api';
import type { ToolSandbox } from '../define';
import { ToolRunner } from '../runner';
import type { DocumentPage, OcrProvider } from './api';
import { extractTool } from './extract';
import { ocrProvider } from './providers';

const ORIGINAL_KEY = process.env.MISTRAL_API_KEY;
const fetchSpy = spyOn(globalThis, 'fetch');
let requests: { url: string; init: RequestInit }[] = [];

function respond(status: number, body: unknown) {
    fetchSpy.mockImplementation((async (url: string, init: RequestInit) => {
        requests.push({ url, init });
        return Response.json(body, { status });
    }) as unknown as typeof fetch);
}

beforeEach(() => {
    requests = [];
    process.env.MISTRAL_API_KEY = 'mistral-key';
});

afterEach(() => {
    fetchSpy.mockReset();
    if (ORIGINAL_KEY === undefined) {
        delete process.env.MISTRAL_API_KEY;
    } else {
        process.env.MISTRAL_API_KEY = ORIGINAL_KEY;
    }
});

const { signal } = new AbortController();
const DOCUMENT = new TextEncoder().encode('document');

function mistral(baseUrl?: string): OcrProvider {
    return ocrProvider({ provider: 'mistral', baseUrl });
}

describe('mistral', () => {
    test('missing API key is noticed before any requests', () => {
        delete process.env.MISTRAL_API_KEY;
        expect(() => mistral()).toThrow('MISTRAL_API_KEY is not set');
    });

    test('extracts pages', async () => {
        const markdown =
            '# Title\n![img-0.jpeg](img-0.jpeg)\n![other](https://a.example/)';
        respond(200, {
            pages: [
                { index: 1, markdown, images: [{ id: 'img-0.jpeg' }] },
                { index: 2, markdown: 'Text', images: [] },
            ],
        });
        // Part of a larger buffer, the rest of which must not be sent
        const document = new TextEncoder()
            .encode('secret document')
            .subarray('secret '.length);
        expect(await mistral().extract(document, [2, 3], signal)).toEqual([
            {
                number: 2,
                content: '# Title\n[image]\n![other](https://a.example/)',
            },
            { number: 3, content: 'Text' },
        ]);
        expect(requests).toHaveLength(1);
        expect(requests[0]?.url).toBe('https://api.mistral.ai/v1/ocr');
        expect(requests[0]?.init.headers).toMatchObject({
            Authorization: 'Bearer mistral-key',
        });
        expect(JSON.parse(requests[0]?.init.body as string)).toEqual({
            model: 'mistral-ocr-latest',
            document: {
                type: 'document_url',
                document_url: `data:application/pdf;base64,${btoa('document')}`,
            },
            pages: [1, 2],
            include_blocks: false,
        });
    });

    test('uses custom base URL', async () => {
        respond(200, { pages: [] });
        const provider = mistral('https://api.eu.mistral.ai/v1/');
        await provider.extract(DOCUMENT, undefined, signal);
        expect(requests[0]?.url).toBe('https://api.eu.mistral.ai/v1/ocr');
    });

    test('tells why a request failed, without repeating the file', async () => {
        const extract = () => mistral().extract(DOCUMENT, undefined, signal);
        respond(400, {
            object: 'error',
            message:
                "Document type 'image/x-tga' is not supported for 'data:application/pdf;base64,AAEC...+/v8='",
        });
        await expect(extract()).rejects.toThrow(
            "Mistral OCR API failed with HTTP 400: Document type 'image/x-tga' is not supported for 'data:...'",
        );
        respond(401, { detail: 'Invalid API Key' });
        await expect(extract()).rejects.toThrow('HTTP 401: Invalid API Key');
        respond(422, { detail: [{ msg: 'one' }, { msg: 'two' }] });
        await expect(extract()).rejects.toThrow('HTTP 422: one; two');
    });
});

describe('extract tool', () => {
    let extracted: { document: Uint8Array; pages?: number[] }[] = [];
    let commands: string[] = [];

    /**
     * Calls the tool with a provider that returns given pages.
     */
    function extract(
        input: unknown,
        pages: DocumentPage[],
        document = DOCUMENT,
        pdfPages?: number,
        pdfText = '',
    ) {
        extracted = [];
        commands = [];
        const tool = extractTool({
            maxBytes: 10,
            extract: async (document, pages) => {
                extracted.push({ document, pages });
                return result;
            },
        });
        const result = pages;
        const sandbox: ToolSandbox = {
            mkdirs: async () => {},
            writeFile: async () => {},
            runShell: async (command) => {
                commands.push(command);
                if (command.includes('pdftotext')) {
                    return new TextEncoder().encode(pdfText);
                }
                if (!command.includes('pdfinfo')) {
                    return new Uint8Array();
                }
                if (pdfPages === undefined) {
                    throw new SandboxExecError(1, '', 'not a PDF');
                }
                return new TextEncoder().encode(
                    `Title:  Pages: 1\nPages:           ${pdfPages}\nEncrypted: no\n`,
                );
            },
            readFile: async (_path, maxBytes) => {
                expect(maxBytes).toBe(10);
                return document;
            },
        };
        const runner = new ToolRunner(
            // biome-ignore lint/suspicious/noExplicitAny: registerTool() does this too
            [tool as any],
            () => {},
            signal,
            {},
            undefined,
            undefined,
            sandbox,
        );
        return runner.call('extract', input);
    }

    const path = '/uploads/a.pdf';

    test('returns pages with their numbers', async () => {
        expect(
            await extract({ path, pages: [2, 4] }, [
                { number: 2, content: '# Two\n' },
                { number: 4, content: '' },
            ]),
        ).toBe('--- Page 2 ---\n# Two\n--- Page 4 ---\n');
        expect(extracted).toEqual([{ document: DOCUMENT, pages: [2, 4] }]);
    });

    test('fails if there is no content', async () => {
        await expect(extract({ path, pages: [9] }, [])).rejects.toThrow(
            'does not have any of these pages',
        );
        await expect(
            extract({ path }, [{ number: 1, content: ' \n' }]),
        ).rejects.toThrow('no text was found');
        await expect(extract({ path }, [], new Uint8Array())).rejects.toThrow(
            'the file is empty',
        );
        expect(extracted).toEqual([]); // Empty file was not sent
    });

    test('text of PDFs is used unless OCR is asked for', async () => {
        const text = '\n\n  A    B\n  1    2\n\n\n\nEnd\n\f\fThree\n\f';
        expect(await extract({ path }, [], DOCUMENT, 3, text)).toBe(
            [
                '--- Page 1 ---\n  A    B\n  1    2\n\nEnd',
                '--- Page 2 ---\n[no text; if the page is not empty, use ocr: true]',
                '--- Page 3 ---\nThree',
            ].join('\n'),
        );
        // Only the range that has the chosen pages is read. No limit for them
        const pages = Array.from({ length: 60 }, (_, i) => 70 - i);
        const result = await extract(
            { path, pages: [...pages, 5, 999] },
            [],
            DOCUMENT,
            100,
            Array.from({ length: 66 }, (_, i) => `p${i + 5}\f`).join(''),
        );
        expect(commands[1]).toContain(" -f 5 -l 70 '/uploads/a.pdf' -");
        expect(result).toStartWith('--- Page 5 ---\np5\n--- Page 11 ---\np11');
        expect(result).toEndWith('--- Page 70 ---\np70');

        await expect(
            extract({ path }, [], DOCUMENT, 2, '\f\n\f'),
        ).rejects.toThrow('Use the ocr: true option');
        expect(extracted).toEqual([]);
    });

    test("too many pages are not OCR'ed at once", async () => {
        const result = [{ number: 1, content: 'Text' }];
        const pages = Array.from({ length: 51 }, (_, i) => i + 1);
        const error = "only 50 pages can be OCR'ed at once";
        await expect(
            extract({ path, ocr: true }, result, DOCUMENT, 51),
        ).rejects.toThrow(error);
        await expect(
            extract({ path, ocr: true, pages }, result, DOCUMENT, 60),
        ).rejects.toThrow(error);
        await expect(extract({ path, pages }, result)).rejects.toThrow(error);
        expect(extracted).toEqual([]);
        await extract({ path, ocr: true }, result, DOCUMENT, 50);
        expect(extracted).toHaveLength(1);
    });

    test("only chosen pages of PDFs are sent to be OCR'ed", async () => {
        const pages = [1, 2].map((number) => ({ number, content: 'Text' }));
        expect(
            await extract(
                { path, pages: [1500, 7, 9999, 7], ocr: true },
                pages,
                DOCUMENT,
                2000,
            ),
        ).toBe('--- Page 7 ---\nText\n--- Page 1500 ---\nText');
        // They have been split to a file that has nothing else
        expect(extracted).toEqual([{ document: DOCUMENT, pages: undefined }]);
        expect(commands[1]).toContain(
            "--pages '/uploads/a.pdf' 7,1500 -- /tmp/",
        );
        expect(commands[2]).toStartWith('rm -f /tmp/extract-');

        await expect(
            extract({ path, pages: [3] }, pages, DOCUMENT, 2),
        ).rejects.toThrow('this PDF has only 2 pages');
        expect(extracted).toEqual([]);
    });

    test('paths are quoted in shell', async () => {
        await extract({ path: "/a 'b' $(c)" }, [{ number: 1, content: 'x' }]);
        expect(commands).toEqual(["timeout 20 pdfinfo '/a '\\''b'\\'' $(c)'"]);
    });

    test('validates input', async () => {
        for (const input of [
            { path: 'a.pdf' },
            { path, pages: [0] },
            { path, pages: [] },
            { path, ocr: 'yes' },
            path,
        ]) {
            await expect(extract(input, [])).rejects.toThrow('invalid input');
        }
        expect(extracted).toEqual([]);
    });
});
