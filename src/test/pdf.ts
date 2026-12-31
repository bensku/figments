/**
 * Creates a PDF. It lacks a cross-reference table, but pdftotext can cope.
 * @param pages Text of each page. Long lines don't wrap; use line breaks.
 */
export function createPdf(pages: string[]): Uint8Array {
    const kids = pages.map((_, i) => `${i * 2 + 4} 0 R`).join(' ');
    const objects = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`,
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        ...pages.flatMap((text, i) => {
            const lines = text.split('\n').map((line) => `(${line}) Tj`);
            const content = text
                ? `BT /F1 12 Tf 14 TL 50 700 Td ${lines.join(' T* ')} ET`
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
