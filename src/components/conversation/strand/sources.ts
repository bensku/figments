import type { Row } from '@bensku/y-query';
import type { Citation } from '@/llm/citation';
import { findCitationMarkers } from '@/llm/cite/marker';
import type { FragmentTable } from '@/tables/node';
import { extractHostname } from './tools/shared';

/**
 * Web page or document that text of a message cites.
 */
export interface Source {
    /**
     * Identifies this among sources of the message.
     */
    key: string;
    title: string;
    /**
     * Address of the page. Documents that the user attached have none.
     */
    url?: string;
    quotes: { text: string; page?: number }[];
}

/**
 * Gets sources that text of a message cites, in the order they are first
 * cited. Quotes that the model looked up but did not use are left out, so
 * these are what the user needs to review.
 * @param fragments All fragments of the message, in any order.
 */
export function citedSources(fragments: Row<typeof FragmentTable>[]): Source[] {
    const known = new Map<string, Citation>();
    for (const { data } of fragments) {
        if (data.type === 'citation') {
            known.set(data.id, data.citation);
        }
    }

    const sources = new Map<string, Source>();
    const sorted = [...fragments].sort((a, b) => a.offset - b.offset);
    for (const { data } of sorted) {
        if (data.type !== 'text') {
            continue;
        }
        const markers = findCitationMarkers(data.text.toString(), (id) =>
            known.has(id),
        );
        for (const id of markers.flatMap(({ ids }) => ids)) {
            const citation = known.get(id);
            if (citation) {
                addCitation(sources, citation);
            }
        }
        // Citations that the provider attached to the text
        for (const citation of data.citations ?? []) {
            addCitation(sources, citation);
        }
    }
    return [...sources.values()];
}

/**
 * Groups sources by site, in the order the sites are first cited.
 * @returns Sites and their sources. Documents that are not from any site are
 * in a group of their own, without a site.
 */
export function groupBySite(
    sources: Source[],
): { site?: string; sources: Source[] }[] {
    const groups = new Map<string | undefined, Source[]>();
    for (const source of sources) {
        const site = source.url && extractHostname(source.url);
        const group = groups.get(site) ?? [];
        group.push(source);
        groups.set(site, group);
    }
    return [...groups].map(([site, sources]) => ({ site, sources }));
}

function addCitation(sources: Map<string, Source>, citation: Citation): void {
    const { title, citedText } = citation;
    const parsed = citation.url ? URL.parse(citation.url) : null;
    // Others would not be safe as links
    const url =
        parsed && /^https?:$/.test(parsed.protocol) ? parsed.href : undefined;
    const key = url ?? title ?? '';
    let source = sources.get(key);
    if (!source) {
        source = { key, title: title || url || 'Document', url, quotes: [] };
        sources.set(key, source);
    }
    const text = citedText?.trim();
    if (text && !source.quotes.some((quote) => quote.text === text)) {
        source.quotes.push({ text, page: citation.startPageNumber });
    }
}
