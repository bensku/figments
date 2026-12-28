import { beforeEach, describe, expect, test } from 'bun:test';
import { eq, getKey, select, upsert } from '@bensku/y-query';
import * as Y from 'yjs';
import { FragmentTable, NodeTable } from '@/tables/node';
import type { Citation } from '../citation';
import { loadContext } from '../context';
import type { Model } from '../model';
import { FragmentWriter } from '../writer';
import {
    findCitationMarkers,
    newCitationId,
    stripCitationMarkers,
} from './marker';
import { earlierCitations, SourceStore } from './sources';

const PAGE_URL = 'https://example.com/page';
const PAGE = {
    url: PAGE_URL,
    title: 'Page',
    content: 'Prices **rose 1.8%** in November. Nobody knows why.',
};
const QUOTE = 'prices rose 1.8% in November';

test('new ids are recognized as markers and are not in use', () => {
    const used = new Set<string>();
    for (let i = 0; i < 1000; i++) {
        const id = newCitationId((id) => used.has(id));
        expect(used.has(id)).toBe(false);
        used.add(id);
        expect(findCitationMarkers(`a[^${id}]`, (i) => i === id)).toEqual([
            { ids: [id], start: 1, end: 8 },
        ]);
    }
});

test('markers with common mistakes are accepted, if their ids exist', () => {
    const isKnown = (id: string) => ['k7f2', 'm3x8'].includes(id);
    const find = (text: string) =>
        findCitationMarkers(text, isKnown).map(({ ids }) => ids.join());
    expect(find('a[k7f2] b (m3x8), c[^k7f2, ^m3x8] d[^k7f2,m3x8]')).toEqual([
        'k7f2',
        'm3x8',
        'k7f2,m3x8',
        'k7f2,m3x8',
    ]);
    // Unknown or misspelled ids, links, and ids without brackets
    expect(
        find(
            '[b2b4] (h2h4) [^k7f3] [^k7f2, ^k7f3] [k7f2](https://a.b) k7f2 [K7F2] (see k7f2) [^k7f22]',
        ),
    ).toEqual([]);
    expect(
        stripCitationMarkers('a[^k7f2] b (m3x8) c[^z9z9] d (b2b4)', isKnown),
    ).toBe('a b  c d (b2b4)');
});

describe('SourceStore', () => {
    let stored: Map<string, Citation>;
    let sources: SourceStore;

    beforeEach(() => {
        stored = new Map();
        sources = new SourceStore((id, citation) => stored.set(id, citation));
        sources.addPage(PAGE);
    });

    test('stores quotes that are on the page', () => {
        const { id, quote } = sources.cite(PAGE_URL, QUOTE);
        expect(quote).toBe('Prices rose 1.8% in November');
        expect([...stored]).toEqual([
            [
                id,
                {
                    type: 'web_search_result_location',
                    url: PAGE_URL,
                    title: 'Page',
                    citedText: quote,
                },
            ],
        ]);
        // Same quote is not stored twice
        expect(sources.cite(`${PAGE_URL}#section`, QUOTE).id).toBe(id);
        expect(stored.size).toBe(1);
    });

    test('rejects everything else', () => {
        expect(() => sources.cite(PAGE_URL, 'prices fell 1.8%')).toThrow(
            'not found on this page',
        );
        expect(() => sources.cite('https://example.com/2', QUOTE)).toThrow(
            'not been retrieved',
        );
        expect(() => sources.cite('nonsense', QUOTE)).toThrow(
            'not been retrieved',
        );
        expect(() => sources.cite(PAGE_URL, 'rose 1.8%')).toThrow('too short');
        expect(() => sources.cite(PAGE_URL, 'x'.repeat(1000))).toThrow(
            'too long',
        );
        expect(stored.size).toBe(0);
    });

    test('finds quotes from any version of the page', () => {
        sources.addPage({
            url: PAGE_URL,
            content: 'A different version of it.',
        });
        expect(sources.cite(PAGE_URL, QUOTE).quote).toStartWith('Prices');
        expect(sources.cite(PAGE_URL, 'different version').quote).toBe(
            'different version',
        );
    });

    test('finds quotes from excerpts', () => {
        const url = 'https://example.com/found';
        for (const content of ['Sales grew 5% in May.', 'They fell in June.']) {
            sources.addPage({ url, content, isExcerpt: true });
        }
        expect(sources.cite(url, 'sales grew 5%').quote).toBe('Sales grew 5%');
        expect(sources.cite(url, 'they fell in June').id).toBeString();
        // Excerpts might not be next to each other on the page
        expect(() =>
            sources.cite(url, 'Sales grew 5% in May. They fell in June.'),
        ).toThrow('get the page with webFetch');
        sources.addPage({ url, content: 'Entire page is here.' });
        expect(() => sources.cite(url, 'sales grew 6%')).toThrow(
            'not found on this page',
        );
    });

    test('ignores pages that are not on the web', () => {
        const url = 'javascript:alert(1)';
        sources.addPage({ ...PAGE, url });
        expect(() => sources.cite(url, QUOTE)).toThrow('not been retrieved');
    });

    test('forgets old pages when there are too many', () => {
        for (const i of [1, 2]) {
            sources.addPage({
                url: `${PAGE_URL}/${i}`,
                content: `Large page ${i}`.padEnd(20_000_000, '.'),
            });
        }
        expect(() => sources.cite(PAGE_URL, QUOTE)).toThrow(
            'not been retrieved',
        );
        expect(sources.cite(`${PAGE_URL}/2`, 'large page 2..').id).toBeString();
    });
});

test('citations of earlier replies can be used again', async () => {
    const doc = new Y.Doc();
    const addNode = (key: string, parentId: string) => {
        upsert(doc, NodeTable, {
            key,
            parentId,
            role: 'llm',
            createdAt: 0,
            author: 'default',
            summary: '',
            completed: true,
        });
        // biome-ignore lint/style/noNonNullAssertion: we just created this
        const node = getKey(doc, NodeTable, key)!;
        return { node, writer: new FragmentWriter(doc, node, 'main') };
    };
    const citation: Citation = {
        type: 'web_search_result_location',
        url: PAGE_URL,
        citedText: 'Quote',
    };
    const first = addNode('first', 'root');
    first.writer.fragment({ type: 'citation', id: 'k7f2', citation });
    const second = addNode('second', 'first');
    const sibling = addNode('sibling', 'root');
    sibling.writer.fragment({ type: 'citation', id: 'b2b2', citation });

    const earlier = earlierCitations(doc, second.node);
    expect([...earlier.keys()]).toEqual(['k7f2']);
    const sources = new SourceStore(
        (id, citation) =>
            second.writer.fragment({ type: 'citation', id, citation }),
        earlier,
    );
    const content = 'Again.[k7f2] And again.[^k7f2] Wrong.[^b2b2]';
    sources.keepCitedIn(content);
    const own = select(doc, FragmentTable, eq('node', 'second'));
    expect(own.map((f) => f.data)).toEqual([
        { type: 'citation', id: 'k7f2', citation },
    ]);

    // Citations are not sent to models, and markers only to the main one
    const { data } = second.writer.fragment({
        type: 'text',
        text: new Y.Text(),
    });
    if (data.type === 'text') {
        data.text.insert(0, content);
    }
    const load = async (filterToolUse: boolean) =>
        (
            await loadContext('p', 's', doc, second.node, {} as Model, {
                includeTarget: true,
                filterToolUse,
            })
        ).at(-1)?.content;
    expect(await load(false)).toMatchObject([{ type: 'text', text: content }]);
    expect(await load(true)).toMatchObject([
        { type: 'text', text: 'Again. And again. Wrong.' },
    ]);
});
