import type { Row } from '@bensku/y-query';
import { useState } from 'react';
import * as Y from 'yjs';
import { TreeEdge } from '@/components/conversation/graph/edge';
import { TreeNode } from '@/components/conversation/graph/node';
import { groupFragments } from '@/components/conversation/strand/activity';
import { ActivityRun } from '@/components/conversation/strand/activity-run';
import { FragmentRenderer } from '@/components/conversation/strand/fragment';
import { SourceList } from '@/components/conversation/strand/source-list';
import { TimelineMarker } from '@/components/conversation/strand/timeline';
import {
    ToolExpandButton,
    ToolExpandPanel,
    UrlResultList,
    useToolExpand,
} from '@/components/conversation/strand/tools/shared';
import type { ConversationNode } from '@/components/conversation/types';
import { PersonaDot } from '@/components/ui/persona-dot';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { SpaceContext } from '@/context/space';
import type { FragmentTable } from '@/tables/node';
import type { ToolActivity } from '@/tables/user';
import { Sample, Section } from './layout';

type Fragment = Row<typeof FragmentTable>;

const MARKDOWN = `# Heading 1

## Heading 2

Text with **bold**, *italic* and \`inline code\`, and a [link](https://example.com).

- First item
- Second item
    - Nested item

1. Numbered item
2. Another one

> A quote from somewhere

| Column | Another |
|---|---|
| Cell | 42 |

---

\`\`\`ts
// Greets someone
export function greet(name: string, times = 2): string {
    const message = \`Hello, \${name}!\`;
    console.log(message.repeat(times), /hello/i.test(message), null);
    return message;
}
\`\`\`

\`\`\`diff
- removed line
+ added line
\`\`\`

Citations come after the text they belong to.
`;

const THINKING = 'The user wants to see how *thinking* looks. Let me think.';

// Message content is collaboratively edited text, which needs a document
const doc = new Y.Doc();

function text(name: string, content: string) {
    const shared = doc.getText(name);
    shared.insert(0, content);
    return shared;
}

function fragment(key: string, data: Fragment['data']): Fragment {
    return {
        key,
        node: 'gallery',
        role: 'main',
        offset: 0,
        createdAt: 0,
        data,
    };
}

const FRAGMENTS: Fragment[] = [
    fragment('thinking', {
        type: 'thinking',
        text: text('thinking', THINKING),
        providerOptions: undefined,
    }),
    fragment('text', {
        type: 'text',
        text: text('text', MARKDOWN),
        citations: [
            {
                type: 'web_search_result_location',
                url: 'https://example.com/page',
                title: 'Example page',
                citedText: 'Text that was cited',
            },
            {
                type: 'page_location',
                title: 'Document.pdf',
                startPageNumber: 3,
            },
        ],
    }),
    fragment('warning', {
        type: 'warning',
        message: 'Something might be wrong',
    }),
    fragment('error', {
        type: 'error',
        kind: 'internal',
        message: 'Something went wrong',
    }),
];

/**
 * Authors of example messages; personas get their colors from their ids.
 */
const AUTHORS = ['', 'writer', 'reviewer', 'mistral', 'claude'];

function node(
    role: 'user' | 'llm',
    author: string,
    summary: string,
): ConversationNode {
    return {
        key: `${author}-${summary}`,
        parentId: '',
        role,
        createdAt: 0,
        author,
        summary,
        completed: true,
        children: [],
        depth: 0,
    };
}

/**
 * Nodes of an example graph: position in its grid, and state.
 */
const GRAPH: {
    node: ConversationNode;
    title?: string;
    column: number;
    row: number;
    onPath?: boolean;
    selected?: boolean;
}[] = [
    {
        node: node('user', '', 'On path message of the user'),
        column: 0,
        row: 0,
        onPath: true,
    },
    {
        node: node('llm', 'writer', 'On path reply of a persona'),
        title: 'Writer',
        column: 1,
        row: 0,
        onPath: true,
    },
    {
        node: node('llm', 'reviewer', 'Reply that is not on the path'),
        title: 'Reviewer',
        column: 1,
        row: 1,
    },
    {
        node: node('user', '', 'Selected message of the user'),
        column: 2,
        row: 0,
        onPath: true,
        selected: true,
    },
    {
        node: node('user', '', 'Message that is not on the path'),
        column: 2,
        row: 1,
    },
    {
        node: node('llm', 'mistral', 'Selected reply of a persona'),
        title: 'Mistral',
        column: 3,
        row: 0,
        onPath: true,
        selected: true,
    },
    {
        node: node('llm', 'claude', 'Selected reply of another persona'),
        title: 'Claude',
        column: 3,
        row: 1,
        onPath: true,
        selected: true,
    },
];

const NODE_WIDTH = 160;
const NODE_HEIGHT = 70;
const COLUMN_WIDTH = NODE_WIDTH + 60;
const ROW_HEIGHT = NODE_HEIGHT + 16;

function ToolCalls() {
    const call = useToolExpand();
    const muted = useToolExpand();
    return (
        <div className="text-sm space-y-1">
            <div>
                <ToolExpandButton
                    expanded={call.expanded}
                    onToggle={call.toggle}
                >
                    Web search:
                    <code className="ml-1">design tokens</code>
                </ToolExpandButton>
                {call.expanded && (
                    <ToolExpandPanel>
                        <UrlResultList
                            items={[
                                {
                                    url: 'https://example.com/tokens',
                                    title: 'About design tokens',
                                    date: '2026-12-20',
                                },
                                { url: 'https://example.com/without-title' },
                            ]}
                        />
                    </ToolExpandPanel>
                )}
            </div>
            <div>
                <ToolExpandButton
                    expanded={muted.expanded}
                    onToggle={muted.toggle}
                    muted
                >
                    Muted
                </ToolExpandButton>
                {muted.expanded && (
                    <ToolExpandPanel>
                        <pre className="text-xs font-mono bg-code-surface rounded-control p-2 text-fg-muted">
                            Output of a tool
                        </pre>
                    </ToolExpandPanel>
                )}
            </div>
            <ToolExpandButton
                expanded={false}
                onToggle={() => {}}
                canExpand={false}
            >
                Can't be expanded
            </ToolExpandButton>
            <div>
                <ToolExpandButton expanded={false} onToggle={() => {}}>
                    <PersonaDot
                        persona="reviewer"
                        className="self-center mr-1.5"
                    />
                    <span>Call to an agent</span>
                    <span className="ml-1 text-fg-muted">&middot; 1.2s</span>
                </ToolExpandButton>
            </div>
        </div>
    );
}

/**
 * Example of what a model does before it answers.
 */
const ACTIVITY: Fragment[] = [];

function addActivity(data: Fragment['data']) {
    const time = ACTIVITY.length * 1500;
    ACTIVITY.push({
        ...fragment(`activity-${ACTIVITY.length}`, data),
        createdAt: time,
    });
}

function addCall(
    toolName: string,
    input: unknown,
    output?: unknown,
    parent?: string,
): string {
    const callId = `call-${ACTIVITY.length}`;
    addActivity({ type: 'toolCall', callId, toolName, input, parent });
    if (output !== undefined) {
        addActivity({ type: 'toolResult', callId, toolName, output, parent });
    }
    return callId;
}

const json = (value: unknown) => ({ type: 'json', value });
const failure = { type: 'error-text', value: 'the page could not be loaded' };

addCall('load_skill', { name: 'web-search' }, json('How to search the web'));
addCall('bash', { command: 'ls /skills' }, json('web-search'));
const searchCode = addCall(
    'js',
    { code: 'await Promise.all(queries.map((q) => tools.webSearch(q)));' },
    json('3 results'),
);
for (const query of ['design tokens', 'theming', 'css variables']) {
    addCall(
        'webSearch',
        query,
        json([
            {
                title: `About ${query}`,
                url: 'https://example.com/page',
                publishedDate: '2026-12-20',
                excerpts: ['Relevant part of the page.'],
            },
        ]),
        searchCode,
    );
}
addActivity({
    type: 'thinking',
    text: text('activity-thinking', THINKING),
    providerOptions: undefined,
});
const fetchCode = addCall(
    'js',
    { code: 'await Promise.allSettled(urls.map((u) => tools.webFetch(u)));' },
    json('2 pages'),
);
for (const [url, result] of [
    ['https://example.com/tokens', json('# Tokens')],
    ['https://example.org/a/very/long/path/to/a/page/about/themes', failure],
    ['https://www.example.net/', json('# Themes')],
] as const) {
    addCall('webFetch', url, result, fetchCode);
}
const citeCode = addCall(
    'js',
    { code: 'await tools.cite(quotes);' },
    json('2 quotes'),
);
const QUOTES = [
    {
        url: 'https://example.com/tokens',
        quote: 'Tokens are names for design decisions',
    },
    {
        url: 'https://www.example.net/',
        quote: 'A theme gives every token a value',
    },
];
addCall(
    'cite',
    QUOTES,
    json(QUOTES.map(({ quote }, i) => ({ id: `cit${i}`, quote }))),
    citeCode,
);
addCall(
    'extract',
    { path: '/uploads/report.pdf', pages: [1, 2] },
    json('--- Page 1 ---\n# Report\n--- Page 2 ---\nText'),
);
const RUNNING = ACTIVITY.length;
addCall('webFetch', 'https://example.com/still-loading');

const ACTIVITY_SAMPLES: {
    label: string;
    fragments: Fragment[];
    live?: boolean;
}[] = [
    { label: 'Finished', fragments: ACTIVITY.slice(0, RUNNING) },
    { label: 'Still going', fragments: ACTIVITY, live: true },
    { label: 'One kind of calls', fragments: ACTIVITY.slice(4, 12) },
    { label: 'One call', fragments: ACTIVITY.slice(4, 8) },
];

function Activities() {
    const [level, setLevel] = useState<ToolActivity>('summary');
    return (
        <SpaceContext.Provider
            value={{
                projectId: 'gallery',
                spaceId: null,
                spaceDoc: doc,
                provider: null,
                readOnly: true,
                denied: false,
            }}
        >
            <SegmentedControl
                name="gallery-tool-activity"
                aria-label="Tool activity"
                value={level}
                onChange={setLevel}
                options={[
                    { value: 'summary', label: 'Summary' },
                    { value: 'steps', label: 'Steps' },
                    { value: 'everything', label: 'Everything' },
                ]}
            />
            {ACTIVITY_SAMPLES.map(({ label, fragments, live = false }) => (
                <Sample key={label} label={label} className="space-y-2">
                    {groupFragments(fragments).map(
                        (group) =>
                            group.type === 'activity' && (
                                <ActivityRun
                                    key={label}
                                    activity={group.activity}
                                    live={live}
                                    level={level}
                                />
                            ),
                    )}
                </Sample>
            ))}
        </SpaceContext.Provider>
    );
}

const SOURCES = [
    {
        key: 'tokens',
        title: 'About design tokens',
        url: 'https://example.com/tokens',
        quotes: QUOTES.map(({ quote }) => ({ text: quote })),
    },
    {
        key: 'long',
        title: 'Page with a title so long that it does not fit on one line next to its site and number of quotes, no matter how wide the message is',
        url: 'https://www.example.net/',
        quotes: [{ text: 'A theme gives every token a value' }],
    },
    {
        key: 'document',
        title: 'Document.pdf',
        quotes: [{ text: 'Text of the document', page: 3 }],
    },
    ...Array.from({ length: 2 }, (_, i) => ({
        key: `${i}`,
        title: `Another page ${i + 1}`,
        url: `https://example.org/${i + 1}`,
        quotes: [{ text: 'Text of the page' }],
    })),
];

export function ContentGallery() {
    return (
        <Section title="Content">
            <Sample
                label="Message content: thinking, Markdown with citations, warning and error"
                className="max-w-3xl space-y-3"
            >
                {FRAGMENTS.map((f) => (
                    <FragmentRenderer key={f.key} fragment={f} />
                ))}
            </Sample>
            <Sample
                label="Thinking and tool calls of a message"
                className="max-w-3xl space-y-3"
            >
                <Activities />
            </Sample>
            <Sample label="Sources of a message" className="max-w-3xl">
                <SourceList sources={SOURCES} />
            </Sample>
            <Sample label="Tool calls" className="">
                <ToolCalls />
            </Sample>
            <Sample
                label="Timeline markers: plain, with siblings, and both selected"
                className="flex gap-6 h-10"
            >
                {AUTHORS.flatMap((author) =>
                    [false, true].flatMap((hasSiblings) =>
                        [false, true].map((isSelected) => (
                            <div
                                key={`${author}-${hasSiblings}-${isSelected}`}
                                className="w-4"
                            >
                                <TimelineMarker
                                    node={{
                                        ...node(
                                            author ? 'llm' : 'user',
                                            author,
                                            '',
                                        ),
                                    }}
                                    hasSiblings={hasSiblings}
                                    isLast={false}
                                    isSelected={isSelected}
                                />
                            </div>
                        )),
                    ),
                )}
            </Sample>
            <Sample label="Graph nodes and edges" className="overflow-x-auto">
                <svg
                    width={4 * COLUMN_WIDTH}
                    height={2 * ROW_HEIGHT + 20}
                    className="bg-surface-sunken rounded-container"
                    role="img"
                    aria-label="Example graph"
                >
                    {[0, 1, 2].flatMap((column) =>
                        [0, 1].map((row) => (
                            <TreeEdge
                                key={`${column}-${row}`}
                                fromX={10 + column * COLUMN_WIDTH + NODE_WIDTH}
                                fromY={10 + NODE_HEIGHT / 2}
                                toX={10 + (column + 1) * COLUMN_WIDTH}
                                toY={10 + row * ROW_HEIGHT + NODE_HEIGHT / 2}
                                highlighted={row === 0}
                            />
                        )),
                    )}
                    {GRAPH.map((item) => (
                        <TreeNode
                            key={item.node.key}
                            node={item.node}
                            personaTitle={item.title}
                            x={10 + item.column * COLUMN_WIDTH}
                            y={10 + item.row * ROW_HEIGHT}
                            width={NODE_WIDTH}
                            height={NODE_HEIGHT}
                            isOnPath={item.onPath ?? false}
                            isSelected={item.selected ?? false}
                            onClick={() => {}}
                            onDoubleClick={() => {}}
                            onGoTo={() => {}}
                        />
                    ))}
                </svg>
            </Sample>
        </Section>
    );
}
