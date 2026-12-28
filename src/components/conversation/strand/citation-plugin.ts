import { findCitationMarkers } from '@/llm/cite/marker';

/**
 * Markdown syntax tree node, as much of it as we need.
 */
interface MarkdownNode {
    type: string;
    value?: string;
    identifier?: string;
    children?: MarkdownNode[];
    data?: { hName: string; hProperties: Record<string, string> };
}

/**
 * Remark plugin that replaces citation markers with <cite id="...">
 * elements. It works on parsed Markdown, so code that happens to contain
 * something like a marker is left as-is.
 * @param options.isKnown Checks if a citation exists. Markers of others are
 * left as text; they must not look like real citations.
 */
export function remarkCitations({
    isKnown,
}: {
    isKnown: (id: string) => boolean;
}) {
    return (tree: unknown) => replaceMarkers(tree as MarkdownNode, isKnown);
}

function replaceMarkers(
    parent: MarkdownNode,
    isKnown: (id: string) => boolean,
): void {
    parent.children = parent.children?.flatMap((node) => {
        // If the model also wrote a definition for the "footnote", these are
        // parsed as actual footnotes
        if (node.identifier !== undefined && isKnown(node.identifier)) {
            if (node.type === 'footnoteReference') {
                return [citeNode(node.identifier)];
            }
            if (node.type === 'footnoteDefinition') {
                return [];
            }
        }
        if (node.type === 'text' && node.value !== undefined) {
            return splitText(node.value, isKnown);
        }
        // Citations are links, which can't be inside other links
        if (node.children && node.type !== 'link') {
            replaceMarkers(node, isKnown);
        }
        return [node];
    });
}

function splitText(
    text: string,
    isKnown: (id: string) => boolean,
): MarkdownNode[] {
    const nodes: MarkdownNode[] = [];
    let last = 0;
    for (const { ids, start, end } of findCitationMarkers(text, isKnown)) {
        if (start > last) {
            nodes.push({ type: 'text', value: text.slice(last, start) });
        }
        nodes.push(...ids.map(citeNode));
        last = end;
    }
    if (last < text.length) {
        nodes.push({ type: 'text', value: text.slice(last) });
    }
    return nodes;
}

function citeNode(id: string): MarkdownNode {
    return {
        type: 'citation',
        children: [],
        data: { hName: 'cite', hProperties: { id } },
    };
}
