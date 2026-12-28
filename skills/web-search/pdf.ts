import { resolve } from 'node:path';

/**
 * Extracts text of a PDF file.
 * @param pdf Content of the PDF, or path to it.
 * @param options.layout Keeps text where it is on the page. Helps with
 * tables, but mixes up text that is in multiple columns.
 * @returns Text of all pages. Each page starts with a line that has its
 * number, e.g. `--- Page 1 ---`.
 * @throws Error If the file can't be read or has no text.
 */
export async function pdfText(
    pdf: Uint8Array | string,
    options: { layout?: boolean } = {},
): Promise<string> {
    // Large files might not fit in memory, so don't read them here
    const [file, stdin] =
        typeof pdf === 'string' ? [resolve(pdf), null] : ['-', pdf];
    const args = options.layout ? ['-layout'] : [];
    const process = Bun.spawn(
        ['pdftotext', '-enc', 'UTF-8', ...args, file, '-'],
        { stdin, stdout: 'pipe', stderr: 'pipe' },
    );
    const [text, error, exitCode] = await Promise.all([
        new Response(process.stdout).text(),
        new Response(process.stderr).text(),
        process.exited,
    ]);
    if (exitCode !== 0) {
        throw new Error(`can't read PDF: ${error.trim()}`);
    }
    if (!text.trim()) {
        throw new Error('PDF has no text; its pages may be scanned images');
    }
    // Every page, including the last one, ends with a form feed
    return text
        .split('\f')
        .slice(0, -1)
        .map((page, i) => `--- Page ${i + 1} ---\n${page.trimEnd()}`)
        .join('\n');
}
