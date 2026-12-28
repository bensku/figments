import type { Row } from '@bensku/y-query';
import { ChevronRight, File as FileIcon, ImageIcon } from 'lucide-react';
import {
    Children,
    cloneElement,
    isValidElement,
    type ReactNode,
    useEffect,
    useMemo,
    useState,
} from 'react';
import Markdown, { type Components } from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import { Badge } from '@/components/ui/badge';
import { Callout } from '@/components/ui/callout';
import { useAttachmentUrl } from '@/hooks/useAttachmentUrl';
import { usePersona } from '@/hooks/usePersonas';
import type { Citation } from '@/llm/citation';
import type { FragmentTable } from '@/tables/node';
import { isInlineMediaType } from '@/utils/media-type';
import { remarkCitations } from './citation-plugin';
import {
    GenericToolCallRenderer,
    GenericToolResultRenderer,
    toolCallRenderers,
} from './tools';
import { AgentCallRenderer, isAgentCallInput } from './tools/agent-call';

type Fragment = Row<typeof FragmentTable>;
type FragmentData = Fragment['data'];
type TextFragment = Fragment & {
    data: Extract<FragmentData, { type: 'text' }>;
};

interface FragmentProps<T extends FragmentData['type']> {
    fragment: Fragment & { data: Extract<FragmentData, { type: T }> };
}

/**
 * Shows images of Markdown as links, instead of loading them. Otherwise,
 * prompt injection can use this as a trivial, zero-click data exfiltration
 * channel.
 */
const MarkdownImage: Components['img'] = ({ src, alt }) => {
    if (typeof src !== 'string' || !src) {
        return alt ? <span>{alt}</span> : null;
    }
    return (
        <a href={src} target="_blank" rel="noopener noreferrer">
            <ImageIcon
                className="inline w-4 h-4 mr-1 align-text-bottom"
                aria-hidden="true"
            />
            {alt || src}
        </a>
    );
};

/**
 * Components that all Markdown from models must be rendered with.
 */
const MARKDOWN_COMPONENTS: Components = { img: MarkdownImage };

function ThinkingFragment({ fragment }: FragmentProps<'thinking'>) {
    const [expanded, setExpanded] = useState(false);
    const [content, setContent] = useState(fragment.data.text.toString());

    useEffect(() => {
        const observer = () => {
            setContent(fragment.data.text.toString());
        };
        fragment.data.text.observe(observer);
        return () => fragment.data.text.unobserve(observer);
    }, [fragment.data.text]);

    return (
        <div className="text-sm">
            <button
                type="button"
                onClick={(e) => {
                    e.stopPropagation();
                    setExpanded(!expanded);
                }}
                className="inline-flex items-center gap-1 rounded-inner text-fg-subtle hover:text-fg-muted transition-colors focus-visible:focus-ring"
            >
                <ChevronRight
                    className={`w-3 h-3 transition-transform duration-150 ${expanded ? 'rotate-90' : ''}`}
                    fill="currentColor"
                    aria-hidden="true"
                />
                <span>Thinking</span>
            </button>
            {expanded && (
                <div className="mt-2 pl-4 border-l-2 border-line text-fg-muted">
                    <div className="prose prose-sm max-w-none break-words [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 prose-code:before:content-none prose-code:after:content-none">
                        <Markdown
                            remarkPlugins={[remarkGfm]}
                            rehypePlugins={[rehypeHighlight]}
                            components={MARKDOWN_COMPONENTS}
                        >
                            {content}
                        </Markdown>
                    </div>
                </div>
            )}
        </div>
    );
}

const NO_SOURCES: Map<string, Citation> = new Map();

// Marker for citation insertion points in Markdown (using Unicode private use area)
const CITE_MARKER = '\uE000';

function CitationBadge({ citation }: { citation: Citation }) {
    // Web citations with URL
    if (citation.url) {
        const domain = new URL(citation.url).hostname.replace(/^www\./, '');
        return (
            <a
                href={citation.url}
                target="_blank"
                rel="noopener noreferrer"
                className="ml-1 no-underline"
                title={citation.citedText || citation.title}
            >
                <Badge size="sm" className="hover:text-fg transition-colors">
                    <span className="max-w-[150px] truncate">{domain}</span>
                    <span>↗</span>
                </Badge>
            </a>
        );
    }

    // PDF/document citations (page_location or char_location)
    if (
        citation.type === 'page_location' ||
        citation.type === 'char_location'
    ) {
        const docName = citation.title || 'Document';
        const pageInfo =
            citation.type === 'page_location' && citation.startPageNumber
                ? `, p. ${citation.startPageNumber}`
                : '';
        return (
            <Badge
                size="sm"
                className="ml-1 cursor-help"
                title={citation.citedText || 'Document citation'}
            >
                <span className="max-w-[150px] truncate">{docName}</span>
                {pageInfo}
            </Badge>
        );
    }

    return null;
}

/**
 * Renders a group of consecutive text fragments as a single markdown block.
 * This is needed, because sometimes citations can cause e.g bullet point
 * bullets (the *'s) to be in different fragments than the list items' content.
 *
 * Citations are inserted inline using markers that get replaced in rendering.
 * @param props.sources Citations that the model refers to in the text, by id.
 * Citations that provider attached to fragments don't need to be here.
 */
export function TextFragmentGroup({
    fragments,
    sources = NO_SOURCES,
}: {
    fragments: TextFragment[];
    sources?: Map<string, Citation>;
}) {
    // Build combined content with citation markers, and collect citations
    const { combinedContent, citations } = useMemo(() => {
        const allCitations: Citation[] = [];
        let content = '';

        for (const fragment of fragments) {
            content += fragment.data.text.toString();
            const fragCitations = fragment.data.citations;
            if (fragCitations && fragCitations.length > 0) {
                // Insert marker for each citation
                for (const citation of fragCitations) {
                    content += CITE_MARKER + allCitations.length;
                    allCitations.push(citation);
                }
            }
        }

        return { combinedContent: content, citations: allCitations };
    }, [fragments]);

    // Subscribe to newly added fragments
    const [content, setContent] = useState(combinedContent);
    useEffect(() => {
        const observers = fragments.map((fragment) => {
            const observer = () => {
                // Rebuild combined content
                let newContent = '';
                let citationIndex = 0;
                for (const f of fragments) {
                    newContent += f.data.text.toString();
                    const fragCitations = f.data.citations;
                    if (fragCitations && fragCitations.length > 0) {
                        for (const _ of fragCitations) {
                            newContent += CITE_MARKER + citationIndex;
                            citationIndex++;
                        }
                    }
                }
                setContent(newContent);
            };
            fragment.data.text.observe(observer);
            return { fragment, observer };
        });

        return () => {
            for (const { fragment, observer } of observers) {
                fragment.data.text.unobserve(observer);
            }
        };
    }, [fragments]);

    // Custom components that process citation markers in all text-containing elements
    const components: Components = useMemo(() => {
        const process = (children: ReactNode) =>
            processChildren(children, citations);

        // Only block-level elements need custom components - processChildren()
        // recursively handles inline elements (strong, em, a, etc.) via cloneElement
        return {
            ...MARKDOWN_COMPONENTS,
            // Only from remarkCitations; raw HTML in Markdown is not rendered
            cite: ({ id }) => {
                const citation = id ? sources.get(id) : undefined;
                return citation ? <CitationBadge citation={citation} /> : null;
            },
            p: ({ children, ...props }) => (
                <p {...props}>{process(children)}</p>
            ),
            li: ({ children, ...props }) => (
                <li {...props}>{process(children)}</li>
            ),
            td: ({ children, ...props }) => (
                <td {...props}>{process(children)}</td>
            ),
            th: ({ children, ...props }) => (
                <th {...props}>{process(children)}</th>
            ),
            blockquote: ({ children, ...props }) => (
                <blockquote {...props}>{process(children)}</blockquote>
            ),
            h1: ({ children, ...props }) => (
                <h1 {...props}>{process(children)}</h1>
            ),
            h2: ({ children, ...props }) => (
                <h2 {...props}>{process(children)}</h2>
            ),
            h3: ({ children, ...props }) => (
                <h3 {...props}>{process(children)}</h3>
            ),
            h4: ({ children, ...props }) => (
                <h4 {...props}>{process(children)}</h4>
            ),
            h5: ({ children, ...props }) => (
                <h5 {...props}>{process(children)}</h5>
            ),
            h6: ({ children, ...props }) => (
                <h6 {...props}>{process(children)}</h6>
            ),
        };
    }, [citations, sources]);

    return (
        <div className="prose max-w-none break-words [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 prose-headings:text-lg prose-headings:font-semibold prose-h1:text-xl prose-code:before:content-none prose-code:after:content-none">
            <Markdown
                remarkPlugins={[
                    remarkGfm,
                    [
                        remarkCitations,
                        { isKnown: (id: string) => sources.has(id) },
                    ],
                ]}
                rehypePlugins={[rehypeHighlight]}
                components={components}
            >
                {content}
            </Markdown>
        </div>
    );
}

/**
 * Process React children to replace citation markers with actual badges.
 */
function processChildren(
    children: ReactNode,
    citations: Citation[],
): ReactNode {
    if (!children) return children;

    return Children.map(children, (child) => {
        if (typeof child === 'string') {
            // Does this even have citations?
            if (!child.includes(CITE_MARKER)) return child;

            // Split and insert citation badges
            const parts: ReactNode[] = [];
            let lastIndex = 0;
            const markerRegex = new RegExp(`${CITE_MARKER}(\\d+)`, 'g');
            for (const match of child.matchAll(markerRegex)) {
                const matchIndex = match.index ?? 0;
                // Text before marker
                if (matchIndex > lastIndex) {
                    parts.push(child.slice(lastIndex, matchIndex));
                }
                // Citation badge
                const citationIndex = Number.parseInt(match[1] ?? '0', 10);
                const citation = citations[citationIndex];
                if (citation) {
                    parts.push(
                        <CitationBadge
                            key={`cite-${citationIndex}`}
                            citation={citation}
                        />,
                    );
                }
                lastIndex = matchIndex + match[0].length;
            }
            // Remaining text
            if (lastIndex < child.length) {
                parts.push(child.slice(lastIndex));
            }
            // Somehow no matches? Shouldn't happen since we also call includes(), but if it does...
            if (parts.length === 0) return child; // Just return original content
            return <>{parts}</>;
        }

        // For React elements, recursively process their child nodes
        if (
            isValidElement<{ children?: ReactNode }>(child) &&
            child.props.children
        ) {
            return cloneElement(
                child,
                {},
                processChildren(child.props.children, citations),
            );
        }

        return child;
    });
}

function TextFragment({ fragment }: FragmentProps<'text'>) {
    // Single text fragment - delegate to TextFragmentGroup
    return <TextFragmentGroup fragments={[fragment]} />;
}

interface ToolCallFragmentProps extends FragmentProps<'toolCall'> {
    result?: unknown;
}

export function ToolCallFragment({ fragment, result }: ToolCallFragmentProps) {
    const { toolName, input } = fragment.data;
    // Tool names come from models; don't look up e.g. "constructor"
    const SpecialRenderer = Object.hasOwn(toolCallRenderers, toolName)
        ? toolCallRenderers[toolName]
        : undefined;
    const agentPersona = usePersona(toolName);

    if (SpecialRenderer) {
        return <SpecialRenderer input={input} result={result} />;
    }

    if (agentPersona?.type === 'agent' && isAgentCallInput(input)) {
        return (
            <AgentCallRenderer
                input={input}
                result={result}
                agentId={toolName}
                agentTitle={agentPersona.title}
            />
        );
    }

    return (
        <GenericToolCallRenderer
            toolName={toolName}
            input={input}
            result={result}
        />
    );
}

function ToolResultFragment({ fragment }: FragmentProps<'toolResult'>) {
    // Normally, tool results are rendered within calls
    // Something very weird must happen for us to even hit this component
    const { toolName, output } = fragment.data;
    return <GenericToolResultRenderer toolName={toolName} output={output} />;
}

function ErrorFragment({ fragment }: FragmentProps<'error'>) {
    return (
        <Callout tone="danger">
            <span className="font-medium">Error</span>
            <span className="ml-2">{fragment.data.message}</span>
        </Callout>
    );
}

function WarningFragment({ fragment }: FragmentProps<'warning'>) {
    return (
        <Callout tone="warning">
            <span className="font-medium">Warning</span>
            <span className="ml-2">{fragment.data.message}</span>
        </Callout>
    );
}

function FileFragment({ fragment }: FragmentProps<'file'>) {
    const attachmentUrl = useAttachmentUrl();
    // Other images, e.g. SVG, are served as downloads only
    const isImage =
        fragment.data.mediaType.startsWith('image/') &&
        isInlineMediaType(fragment.data.mediaType);
    const src = attachmentUrl(
        fragment.data.attachmentId,
        fragment.data.mediaType,
    );

    if (isImage) {
        return (
            <div className="my-2">
                <img
                    src={src}
                    alt={fragment.data.filename}
                    className="max-w-full max-h-96 rounded-control border border-line"
                />
                <div className="mt-1 text-xs text-fg-muted">
                    {fragment.data.filename}
                </div>
            </div>
        );
    }

    return (
        <div className="inline-flex items-center gap-2 px-3 py-2 rounded-control bg-fill text-fg text-sm">
            <FileIcon className="w-5 h-5 text-fg-muted" aria-hidden="true" />
            <span
                className="max-w-[200px] truncate"
                title={fragment.data.filename}
            >
                {fragment.data.filename}
            </span>
            <a
                href={src}
                download={fragment.data.filename}
                className="text-link hover:underline"
            >
                Download
            </a>
        </div>
    );
}

type FragmentComponent = (props: { fragment: Fragment }) => React.ReactNode;

const fragmentRenderers: Record<
    FragmentData['type'],
    FragmentComponent | null
> = {
    thinking: ThinkingFragment as FragmentComponent,
    text: TextFragment as FragmentComponent,
    toolCall: ToolCallFragment as FragmentComponent,
    toolResult: ToolResultFragment as FragmentComponent,
    file: FileFragment as FragmentComponent,
    citation: null, // Shown where text refers to it
    links: null, // Already in text
    turn_end: null, // Invisible on client
    error: ErrorFragment as FragmentComponent,
    warning: WarningFragment as FragmentComponent,
};

export function FragmentRenderer({ fragment }: { fragment: Fragment }) {
    const Renderer = fragmentRenderers[fragment.data.type];
    if (!Renderer) {
        return null;
    }
    return <Renderer fragment={fragment} />;
}
