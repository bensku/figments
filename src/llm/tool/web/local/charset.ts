/**
 * Decodes text that was downloaded from web.
 * @param contentType Content-Type header, if any.
 * @param isHtml Whether the text is HTML, which may tell its charset by itself.
 */
export function decodeText(
    data: Uint8Array,
    contentType: string,
    isHtml = false,
): string {
    // Byte order mark is more reliable than anything else
    if (data[0] === 0xff && data[1] === 0xfe) {
        return new TextDecoder('utf-16le').decode(data);
    }
    if (data[0] === 0xfe && data[1] === 0xff) {
        return new TextDecoder('utf-16be').decode(data);
    }
    let charset = /charset\s*=\s*["']?([\w:.-]+)/i.exec(contentType)?.[1];
    if (!charset && isHtml) {
        const start = new TextDecoder('latin1').decode(data.subarray(0, 2048));
        charset = /<meta\s[^>]*?charset\s*=\s*["']?([\w:.-]+)/i.exec(
            start,
        )?.[1];
    }
    if (charset) {
        try {
            return new TextDecoder(charset as Bun.Encoding).decode(data);
        } catch {
            // Unknown charset
        }
    }
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(data);
    } catch {
        return new TextDecoder('windows-1252').decode(data);
    }
}
