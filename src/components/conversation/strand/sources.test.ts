import { expect, test } from 'bun:test';
import type { Row } from '@bensku/y-query';
import * as Y from 'yjs';
import type { Citation } from '@/llm/citation';
import type { FragmentTable } from '@/tables/node';
import { citedSources, groupBySite } from './sources';

type Data = Row<typeof FragmentTable>['data'];

const doc = new Y.Doc();
let count = 0;

function text(content: string, citations?: Citation[]): Data {
    const text = doc.getText(`text-${count++}`);
    text.insert(0, content);
    return { type: 'text', text, citations };
}

const web = (url: string, citedText: string, title?: string): Citation => ({
    type: 'web_search_result_location',
    url,
    title,
    citedText,
});
const citation = (id: string, citation: Citation): Data => ({
    type: 'citation',
    id,
    citation,
});

const sources = (...data: Data[]) =>
    citedSources(
        data.map((data, i) => ({
            key: `${i}`,
            node: 'node',
            role: 'main',
            offset: i,
            createdAt: 0,
            data,
        })),
    );

test('only cited quotes are listed, by page in order of the text', () => {
    expect(
        sources(
            citation('k7f2', web('https://a.example/1', 'First', 'Page A')),
            citation('m3x8', web('https://a.example/1', 'Second', 'Page A')),
            citation('b2c3', web('https://b.example/', 'Third')),
            citation('z9z9', web('https://unused.example/', 'Unused')),
            text('One[^b2c3] two[^k7f2] three[^m3x8][^k7f2] four[^x1x1].'),
        ),
    ).toEqual([
        {
            key: 'https://b.example/',
            title: 'https://b.example/',
            url: 'https://b.example/',
            quotes: [{ text: 'Third', page: undefined }],
        },
        {
            key: 'https://a.example/1',
            title: 'Page A',
            url: 'https://a.example/1',
            quotes: [
                { text: 'First', page: undefined },
                { text: 'Second', page: undefined },
            ],
        },
    ]);
});

test('pages of same site are grouped', () => {
    const cited = sources(
        text('Text', [
            web('https://www.a.example/1', 'x', 'A1'),
            web('https://b.example/', 'x', 'B'),
            { type: 'page_location', title: 'Report.pdf' },
            web('https://a.example/2', 'x', 'A2'),
        ]),
    );
    expect(
        groupBySite(cited).map(({ site, sources }) => [
            site,
            sources.map(({ title }) => title),
        ]),
    ).toEqual([
        ['a.example', ['A1', 'A2']],
        ['b.example', ['B']],
        [undefined, ['Report.pdf']],
    ]);
});

test('citations from providers are listed', () => {
    const pdf = (citedText: string, startPageNumber: number): Citation => ({
        type: 'page_location',
        title: 'Report.pdf',
        citedText,
        startPageNumber,
    });
    expect(
        sources(
            text('One', [web('https://a.example/', 'Quote', 'Page')]),
            text('Two', [pdf('On page 3', 3), pdf('On page 5', 5)]),
        ).map(({ title, quotes }) => [title, quotes.length]),
    ).toEqual([
        ['Page', 1],
        ['Report.pdf', 2],
    ]);
});

test('unsafe URLs are not links', () => {
    const [source] = sources(
        text('One', [web('javascript:alert(1)', 'Quote', 'Page')]),
    );
    expect(source).toMatchObject({ title: 'Page', url: undefined });
});

test('messages without citations have no sources', () => {
    expect(
        sources(citation('k7f2', web('https://a.example', 'x')), text('Hi')),
    ).toEqual([]);
});
