import { eq, getKey, type Row, select } from '@bensku/y-query';
import type * as Y from 'yjs';
import { FragmentTable, NodeTable } from '@/tables/node';
import type { Citation } from '../citation';
import { findCitationMarkers, newCitationId } from './marker';
import { findQuote } from './quote';

/**
 * Page that the model has retrieved.
 */
interface Page {
    url: string;
    title?: string;
    /**
     * Content in Markdown.
     */
    content: string;
    /**
     * Whether content is only a part of the page.
     */
    isExcerpt?: boolean;
}

/**
 * Maximum total length of pages that are kept. If exceeded, oldest pages are
 * forgotten; the model needs to fetch them again to quote them.
 */
const MAX_TOTAL_CHARS = 32_000_000;

// Very short quotes could be found from almost any page
const MIN_QUOTE_CHARS = 12;
// Quotes are stored in the space, so they can't be entire pages
const MAX_QUOTE_CHARS = 600;

/**
 * Keeps track of pages that the model has retrieved while writing a reply,
 * and quotes that it cites from them. Because quotes are checked here, a
 * citation always has text that really was on the page.
 *
 * Whether the text supports what the model claims is another matter!
 * That we cannot and do not automatically check; hopefully, the user does.
 */
export class SourceStore {
    private pages: Page[] = [];
    private totalChars = 0;

    /**
     * Citations that have been stored for this reply, by id.
     */
    private readonly own = new Map<string, Citation>();

    /**
     * @param store Stores a citation for the reply that is being written.
     * @param earlier Citations of earlier replies, by id. The model sees
     * their ids in the conversation, so it may use them again.
     */
    constructor(
        private readonly store: (id: string, citation: Citation) => void = () =>
            undefined,
        private readonly earlier: Map<string, Citation> = new Map(),
    ) {}

    /**
     * Adds a page, or an excerpt of one, that the model can quote from now on.
     */
    addPage(page: Page): void {
        const url = normalizeUrl(page.url);
        if (!url) {
            return; // Would not be safe or useful as a link
        }
        // There may be several excerpts or versions of same page
        const known = this.pages.some(
            (p) => p.url === url && p.content === page.content,
        );
        if (known) {
            return;
        }
        this.pages.push({ ...page, url });
        this.totalChars += page.content.length;
        while (this.totalChars > MAX_TOTAL_CHARS) {
            this.totalChars -= this.pages.shift()?.content.length ?? 0;
        }
    }

    /**
     * Cites a quote from a page.
     * @returns Id that the model can cite the quote with, and the quote as it
     * is on the page.
     * @throws Error If the quote can't be cited. Message is for the model.
     */
    cite(url: string, quote: string): { id: string; quote: string } {
        const normalizedUrl = normalizeUrl(url);
        const versions = this.pages.filter((p) => p.url === normalizedUrl);
        if (!normalizedUrl || versions.length === 0) {
            throw new Error(
                'page has not been retrieved during this reply, and there are no excerpts of it; get it with webFetch first',
            );
        }
        if (quote.trim().length < MIN_QUOTE_CHARS) {
            throw new Error('quote is too short; include more of the sentence');
        }
        if (quote.length > MAX_QUOTE_CHARS) {
            throw new Error(
                `quote is too long; the limit is ${MAX_QUOTE_CHARS} characters`,
            );
        }

        for (const { content } of versions) {
            const found = findQuote(content, quote);
            if (found === undefined) {
                continue;
            }
            for (const [id, { url, citedText }] of this.own) {
                if (url === normalizedUrl && citedText === found) {
                    return { id, quote: found };
                }
            }
            const id = newCitationId(
                (id) => this.own.has(id) || this.earlier.has(id),
            );
            this.add(id, {
                type: 'web_search_result_location',
                url: normalizedUrl,
                title: versions.find((p) => p.title)?.title,
                citedText: found,
            });
            return { id, quote: found };
        }
        if (versions.every(({ isExcerpt }) => isExcerpt)) {
            throw new Error(
                'quote not found in excerpts of this page; copy one continuous passage of an excerpt exactly as it is, or get the page with webFetch',
            );
        }
        throw new Error(
            'quote not found on this page; copy one continuous passage exactly as it is, without omissions',
        );
    }

    /**
     * Makes sure that citations used in text of this reply are stored for it,
     * even if they were created for an earlier reply.
     * @param text Text that the model has written.
     */
    keepCitedIn(text: string): void {
        const isKnown = (id: string) =>
            this.own.has(id) || this.earlier.has(id);
        const markers = findCitationMarkers(text, isKnown);
        for (const id of markers.flatMap(({ ids }) => ids)) {
            const citation = this.earlier.get(id);
            if (citation && !this.own.has(id)) {
                this.add(id, citation);
            }
        }
    }

    private add(id: string, citation: Citation): void {
        this.own.set(id, citation);
        this.store(id, citation);
    }
}

/**
 * Gets citations of all replies before a node.
 * @returns Citations by id.
 */
export function earlierCitations(
    doc: Y.Doc,
    node: Row<typeof NodeTable>,
): Map<string, Citation> {
    const citations = new Map<string, Citation>();
    for (
        let ancestor = getKey(doc, NodeTable, node.parentId);
        ancestor;
        ancestor = getKey(doc, NodeTable, ancestor.parentId)
    ) {
        for (const { data } of select(
            doc,
            FragmentTable,
            eq('node', ancestor.key),
        )) {
            if (data.type === 'citation') {
                citations.set(data.id, data.citation);
            }
        }
    }
    return citations;
}

/**
 * Gets ids of citations that fragments of a node have. These include all that
 * its text uses, even those that were created for earlier replies.
 */
export function citationIds(fragments: Row<typeof FragmentTable>[]) {
    return new Set(
        fragments.flatMap(({ data }) =>
            data.type === 'citation' ? [data.id] : [],
        ),
    );
}

/**
 * Normalizes a URL for comparing it to others.
 * @returns The URL without fragment, or undefined if it is not a HTTP(S) URL.
 */
function normalizeUrl(url: string): string | undefined {
    const parsed = URL.parse(url);
    if (!parsed || !/^https?:$/.test(parsed.protocol)) {
        return undefined;
    }
    parsed.hash = '';
    return parsed.href;
}
