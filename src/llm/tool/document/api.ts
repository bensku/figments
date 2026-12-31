/**
 * Page of a document. What a page is depends on the format: for example, slides
 * and worksheets are pages, but text documents may have only one.
 */
export interface DocumentPage {
    /**
     * Page number, starting from 1.
     */
    number: number;

    /**
     * Content of the page in Markdown. Images are replaced with a note.
     */
    content: string;
}

/**
 * Extracts content of documents, usually with an external API.
 */
export interface OcrProvider {
    /**
     * Maximum size of a document. It is held in memory of the host, so this
     * must be reasonable.
     */
    maxBytes: number;

    /**
     * Extracts content of a document.
     * @param document The document. It comes from the sandbox, so it may be
     * anything, including formats that the provider doesn't support.
     * @param pages Numbers of pages to extract, starting from 1. If not given,
     * extracts all of them. Ignored for formats that don't have pages.
     * @param signal Aborted when the extraction should stop.
     * @returns Pages in order. Those that the document doesn't have are left
     * out.
     * @throws Error If the extraction failed, e.g. because the format is not
     * supported. Model sees the message.
     */
    extract(
        document: Uint8Array,
        pages: number[] | undefined,
        signal: AbortSignal,
    ): Promise<DocumentPage[]>;
}
