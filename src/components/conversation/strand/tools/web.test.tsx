import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { toolCallRenderers } from '.';
import {
    CiteResultPanel,
    DownloadResultPanel,
    WebFetchResultPanel,
    WebSearchResultPanel,
} from './web';

function renderCall(tool: string, input: unknown, result?: unknown): string {
    const Renderer = toolCallRenderers[tool];
    if (!Renderer) {
        throw new Error(`no renderer for ${tool}`);
    }
    return text(
        renderToStaticMarkup(<Renderer input={input} result={result} />),
    );
}

function text(html: string): string {
    return html.replace(/<[^>]*>/g, '');
}

const json = (value: unknown) => ({ type: 'json', value });
const error = { type: 'error-text', value: 'it broke' };

const RESULT = {
    title: 'Example',
    url: 'https://www.example.com/page',
    publishedDate: '2026-04-24T10:00:00Z',
    excerpts: ['Some text[... 200 characters omitted ...]'],
};

test('search calls show query and number of results', () => {
    expect(renderCall('webSearch', 'cats')).toBe('Web search“cats”');
    expect(renderCall('webSearch', 'cats', json([RESULT]))).toBe(
        'Web search“cats”· 1 result',
    );
    expect(renderCall('webSearch', 'cats', json([]))).toBe(
        'Web search“cats”· no results',
    );
    expect(renderCall('webSearch', 'cats', error)).toBe(
        'Web search“cats”· failed',
    );
});

test('search results are listed', () => {
    const html = renderToStaticMarkup(
        <WebSearchResultPanel result={[RESULT, RESULT]} />,
    );
    expect(
        html.match(/href="https:\/\/www\.example\.com\/page"/g),
    ).toHaveLength(2);
    expect(text(html)).toStartWith('Exampleexample.com · 2026-04-24Some text…');
    // Too large results are stored as incomplete JSON
    expect(
        text(renderToStaticMarkup(<WebSearchResultPanel result="[{" />)),
    ).toBe('[{');
    expect(
        text(renderToStaticMarkup(<WebSearchResultPanel result={error} />)),
    ).toBe('it broke');
});

test('fetch calls show URL and size of the page', () => {
    const url = 'https://www.example.com/page/';
    expect(renderCall('webFetch', url)).toBe('Web fetchexample.com/page');
    expect(renderCall('webFetch', url, json('# Page'))).toBe(
        'Web fetchexample.com/page· 6 chars',
    );
    expect(
        renderCall(
            'webFetch',
            url,
            json('"# Page\\n\n[... 1992 characters omitted ...]'),
        ),
    ).toBe('Web fetchexample.com/page· 2.0k chars');
    expect(renderCall('webFetch', url, error)).toBe(
        'Web fetchexample.com/page· failed',
    );
});

test('fetched pages are shown without JSON escapes', () => {
    const html = renderToStaticMarkup(
        <WebFetchResultPanel
            url="https://example.com"
            result={'"# Page\\nText\n[... 2000 characters omitted ...]'}
        />,
    );
    expect(html).toContain('# Page\nText</pre>');
    expect(html).toContain('Only the beginning');
});

test('invalid URLs are not shown as links', () => {
    for (const tool of ['webFetch', 'download']) {
        const Renderer = toolCallRenderers[tool];
        if (!Renderer) {
            throw new Error(`no renderer for ${tool}`);
        }
        for (const input of [
            'javascript:alert(1)',
            'nonsense',
            { url: 'x' },
            { url: 'javascript:alert(1)', path: '/tmp/x' },
        ]) {
            expect(
                renderToStaticMarkup(<Renderer input={input} result={error} />),
            ).not.toContain('<a');
        }
    }
    expect(
        renderToStaticMarkup(
            <CiteResultPanel
                quotes={[{ url: 'javascript:alert(1)', quote: 'Quote' }]}
            />,
        ),
    ).not.toContain('<a');
});

test('downloads show URL, size and path of the file', () => {
    const url = 'https://example.com/file.zip';
    const input = { url, path: '/tmp/file.zip' };
    const result = { path: '/tmp/file.zip', size: 1234567 };
    expect(renderCall('download', input)).toBe('Downloadexample.com/file.zip');
    expect(renderCall('download', input, json(result))).toBe(
        'Downloadexample.com/file.zip· 1.2 MiB',
    );
    expect(renderCall('download', input, error)).toBe(
        'Downloadexample.com/file.zip· failed',
    );
    expect(
        text(
            renderToStaticMarkup(
                <DownloadResultPanel url={url} result={result} />,
            ),
        ),
    ).toBe(`${url}Saved to /tmp/file.zip`);
});

test('citations show quotes and why some of them failed', () => {
    const quotes = [
        { url: 'https://www.example.com/page', quote: 'as model wrote it' },
        { url: 'https://other.example', quote: 'made up' },
    ];
    const results = [
        { id: 'k7f2', quote: 'As on the page' },
        { error: 'quote not found' },
    ];
    expect(renderCall('cite', quotes)).toBe(
        'Cite· example.com, other.example· 2 quotes',
    );
    expect(renderCall('cite', quotes.slice(0, 1), json([results[0]]))).toBe(
        'Cite· example.com· 1 quote',
    );
    expect(renderCall('cite', quotes, json(results))).toBe(
        'Cite· example.com, other.example· 2 quotes· 1 failed',
    );
    expect(renderCall('cite', quotes, error)).toBe(
        'Cite· example.com, other.example· 2 quotes· failed',
    );

    const panel = (result: unknown) =>
        text(
            renderToStaticMarkup(
                <CiteResultPanel quotes={quotes} result={result} />,
            ),
        );
    expect(panel(results)).toBe(
        '“As on the page”example.com“made up”other.examplequote not found',
    );
    expect(panel(error)).toBe(
        '“as model wrote it”example.com“made up”other.exampleit broke',
    );
});
