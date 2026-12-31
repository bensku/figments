import z from 'zod';
import { SandboxExecError } from '@/sandbox/api';
import { limiter } from '@/utils/limiter';
import type { ToolDef, ToolSandbox } from '../define';
import type { DocumentPage, OcrProvider } from './api';

/**
 * How many documents are extracted at once, by all users in total.
 * Documents waiting consume memory, so this avoids OOMs.
 */
const limited = limiter(4);

/**
 * How many pages can be OCR'ed with one call. Pages cost money, so models
 * should first find out which ones they need. They can still get everything
 * from longer documents by repeatedly asking for more pages.
 */
const MAX_OCR_PAGES = 50;

const ExtractInput = z.object({
    path: z
        .string()
        .regex(/^\/.*[^/]$/, 'must be an absolute path to a file')
        .describe('Absolute path to the document in the sandbox'),
    pages: z
        .array(z.int().positive())
        .min(1)
        .optional()
        .describe(
            `Numbers of pages to extract, from 1. By default, all of them. At most ${MAX_OCR_PAGES} pages can be OCR'ed at once`,
        ),
    ocr: z
        .boolean()
        .default(false)
        .describe(
            'Use OCR for a PDF instead of the text in it. Other files always use OCR',
        ),
});
const ExtractOutput = z.string();

/**
 * Creates the tool for extracting content of documents. See skills/documents.
 */
export function extractTool(
    provider: OcrProvider,
): ToolDef<typeof ExtractInput, typeof ExtractOutput> {
    return {
        name: 'extract',
        description:
            "Extracts content of a document, such as a PDF, image or Office file. Uses text that is in the PDF, or OCR if asked to; other files always use OCR. Each page starts with a line like '--- Page 1 ---'.",
        input: ExtractInput,
        output: ExtractOutput,
        execute: async ({ path, pages, ocr }, { callId, signal, sandbox }) => {
            const count = await pdfPageCount(sandbox, path);
            const selected =
                pages &&
                [...new Set(pages)]
                    .filter((page) => count === undefined || page <= count)
                    .sort((a, b) => a - b);
            if (selected?.length === 0) {
                throw new Error(`this PDF has only ${count} pages`);
            }
            if (count !== undefined && !ocr) {
                return formatPages(await pdfText(sandbox, path, selected));
            }

            const ocrCount = selected?.length ?? count ?? 0;
            if (ocrCount > MAX_OCR_PAGES) {
                throw new Error(
                    `only ${MAX_OCR_PAGES} pages can be OCR'ed at once, but this would be ${ocrCount}. Choose the ones you need with the pages option.`,
                );
            }
            if (count === undefined || !selected) {
                return formatPages(
                    await ocrFile(provider, sandbox, path, selected, signal),
                );
            }
            // Limits of the provider then apply only to the selected pages
            const part = `/tmp/extract-${callId}.pdf`;
            try {
                await sandbox.runShell(
                    `timeout 30 qpdf --warning-exit-0 --empty --pages ${quote(path)} ${selected.join(',')} -- ${part}`,
                );
                const extracted = await ocrFile(
                    provider,
                    sandbox,
                    part,
                    undefined,
                    signal,
                );
                return formatPages(
                    extracted.map(({ number, content }) => ({
                        number: selected[number - 1] ?? number,
                        content,
                    })),
                );
            } finally {
                await sandbox.runShell(`rm -f ${part}`).catch(() => {});
            }
        },
    };
}

/**
 * Gets text that is in a PDF, without OCR.
 * @param pages Pages to get, in order. If not given, gets all of them.
 */
async function pdfText(
    sandbox: ToolSandbox,
    path: string,
    pages: number[] | undefined,
): Promise<DocumentPage[]> {
    const first = pages?.[0] ?? 1;
    const last = pages?.at(-1);
    // Without -layout, cells of tables are in a wrong order or go missing.
    // It leaves columns of text side by side, but models can read that.
    const output = await sandbox.runShell(
        `timeout 60 pdftotext -layout -enc UTF-8 -f ${first}${last ? ` -l ${last}` : ''} ${quote(path)} -`,
    );
    const wanted = pages && new Set(pages);
    const found = new TextDecoder()
        .decode(output)
        .split('\f')
        .slice(0, -1) // Every page, including the last one, ends with it
        .map((text, i) => ({
            number: first + i,
            // Keep indentation of the first line; it may be a table
            content: text.replace(/^\s*\n/, '').replace(/\n{3,}/g, '\n\n'),
        }))
        .filter(({ number }) => !wanted || wanted.has(number));
    if (found.every(({ content }) => !content.trim())) {
        throw new Error(
            'there is no text in the PDF or the chosen pages, probably because they are scanned. Use the ocr: true option.',
        );
    }
    return found.map(({ number, content }) => ({
        number,
        content: content.trim()
            ? content
            : '[no text; if the page is not empty, use ocr: true]',
    }));
}

/**
 * Extracts content of a file in the sandbox with OCR.
 * @param pages Pages to extract. Not needed for PDFs, because they can be
 * split before this.
 */
function ocrFile(
    provider: OcrProvider,
    sandbox: ToolSandbox,
    path: string,
    pages: number[] | undefined,
    signal: AbortSignal,
): Promise<DocumentPage[]> {
    return limited(signal, async () => {
        const document = await sandbox.readFile(path, provider.maxBytes);
        if (document.length === 0) {
            throw new Error('the file is empty');
        }
        const extracted = await provider.extract(document, pages, signal);
        if (extracted.length === 0) {
            throw new Error(
                pages
                    ? 'the document does not have any of these pages'
                    : 'the document has no pages',
            );
        }
        return extracted;
    });
}

/**
 * Formats pages in the same way as pdfText() of web-search skill.
 */
function formatPages(pages: DocumentPage[]): string {
    if (pages.every(({ content }) => !content.trim())) {
        throw new Error('no text was found');
    }
    return pages
        .map(
            ({ number, content }) =>
                `--- Page ${number} ---\n${content.trimEnd()}`,
        )
        .join('\n');
}

/**
 * Gets number of pages in a PDF. Code in the sandbox could fake it, but that
 * would only cost more, like asking for all of the pages does.
 * @returns Number of pages, or undefined if the file is not a PDF or can't be
 * read. The provider may still be able to read it.
 */
async function pdfPageCount(
    sandbox: ToolSandbox,
    path: string,
): Promise<number | undefined> {
    try {
        const info = await sandbox.runShell(
            `timeout 20 pdfinfo ${quote(path)}`,
        );
        const match = /^Pages:\s+(\d+)$/m.exec(new TextDecoder().decode(info));
        return match ? Number(match[1]) : undefined;
    } catch (e) {
        if (e instanceof SandboxExecError) {
            return undefined;
        }
        throw e;
    }
}

function quote(text: string): string {
    return `'${text.replaceAll("'", "'\\''")}'`;
}
