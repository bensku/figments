import { and, eq, type Row, select } from '@bensku/y-query';
import type * as Y from 'yjs';
import { FragmentTable, type NodeTable } from '@/tables/node';
import { stripCitationMarkers } from './cite/marker';
import type { SourceStore } from './cite/sources';
import type { WebAccess } from './tool/web/access';
import type { FragmentWriter } from './writer';

/**
 * Stores what text of a reply refers to, so that it works after the reply has
 * ended: citations of earlier replies, and links that the user may ask about.
 * Text may be incomplete, e.g. if the user stopped the generation.
 * @param web Web access of the reply, if it had any.
 */
export function keepReferences(
    doc: Y.Doc,
    node: Row<typeof NodeTable>,
    writer: FragmentWriter,
    sources: SourceStore,
    web: WebAccess | undefined,
): void {
    const texts = select(
        doc,
        FragmentTable,
        and(eq('node', node.key), eq('role', 'main')),
    ).flatMap(({ data }) =>
        data.type === 'text' ? [data.text.toString()] : [],
    );
    const urls = new Set<string>();
    for (const text of texts) {
        sources.keepCitedIn(text);
        // Markers could be right after URLs, and would seem to be part of them
        const plain = stripCitationMarkers(text, () => false);
        for (const url of web?.mentionedLinks(plain) ?? []) {
            urls.add(url);
        }
    }
    if (urls.size > 0) {
        writer.fragment({ type: 'links', urls: [...urls] });
    }
}
