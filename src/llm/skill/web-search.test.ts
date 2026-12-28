// Not in the skill's directory, because everything there goes to sandbox
import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pdfText } from '../../../skills/web-search/pdf';
import { findText } from '../../../skills/web-search/text';

const TEXT = ['a', 'b', 'Match 1', 'd', 'e', 'f', 'g', 'match 2', 'i'].join(
    '\n',
);

describe('findText', () => {
    test('shows matches with surrounding lines', () => {
        expect(findText(TEXT, /match/i, 1)).toBe(
            '2: b\n3: Match 1\n4: d\n---\n7: g\n8: match 2\n9: i',
        );
    });

    test('shows overlapping and adjacent parts once', () => {
        const all = TEXT.split('\n').map((line, i) => `${i + 1}: ${line}`);
        expect(findText(TEXT, /match/i, 2)).toBe(all.join('\n'));
        expect(findText(TEXT, /match/i, 100)).toBe(all.join('\n'));
    });

    test('finds all matches with g and y flags', () => {
        expect(findText('xa\nxa\nxa', /xa/g, 0)).toBe('1: xa\n2: xa\n3: xa');
        expect(findText('xa\nxa\nxa', /a/y, 0)).toBe('1: xa\n2: xa\n3: xa');
    });

    test('matches strings literally, ignoring case', () => {
        expect(findText('costs $5 (USD)\nother', '(usd)', 0)).toBe(
            '1: costs $5 (USD)',
        );
    });

    test('tells if nothing was found', () => {
        expect(findText(TEXT, 'missing')).toBe('(no matches)');
    });
});

/**
 * Creates a PDF. It lacks a cross-reference table, but pdftotext can cope.
 * @param pages Text of each page.
 */
function createPdf(pages: string[]): Uint8Array {
    const kids = pages.map((_, i) => `${i * 2 + 4} 0 R`).join(' ');
    const objects = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`,
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        ...pages.flatMap((text, i) => {
            const content = text
                ? `BT /F1 12 Tf 50 700 Td (${text}) Tj ET`
                : '';
            return [
                `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents ${i * 2 + 5} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
                `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
            ];
        }),
    ];
    const body = objects.map((obj, i) => `${i + 1} 0 obj\n${obj}\nendobj\n`);
    return new TextEncoder().encode(
        `%PDF-1.4\n${body.join('')}trailer\n<< /Root 1 0 R /Size ${objects.length + 1} >>\n%%EOF\n`,
    );
}

// Sandbox image always has pdftotext, but this machine might not
describe.skipIf(!Bun.which('pdftotext'))('pdfText', () => {
    test('extracts text with page numbers', async () => {
        const pdf = createPdf(['First page', '', 'Third page']);
        const expected =
            '--- Page 1 ---\nFirst page\n--- Page 2 ---\n\n--- Page 3 ---\nThird page';
        expect(await pdfText(pdf)).toBe(expected);
        expect(await pdfText(pdf, { layout: true })).toContain('Third page');
    });

    test('reads files by path', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'figments-pdf-test-'));
        try {
            const path = join(dir, 'a b.pdf');
            await Bun.write(path, createPdf(['From file']));
            expect(await pdfText(path)).toBe('--- Page 1 ---\nFrom file');
            await expect(pdfText(`${path}.missing`)).rejects.toThrow(
                "can't read PDF",
            );
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    test('fails if there is no text', async () => {
        await expect(pdfText(createPdf(['']))).rejects.toThrow(
            'PDF has no text',
        );
    });

    test('fails if file is not a PDF', async () => {
        const html = new TextEncoder().encode('<html>Not found</html>');
        await expect(pdfText(html)).rejects.toThrow("can't read PDF");
    });
});
