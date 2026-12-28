// Responses here are made up; actual APIs are not called, because web and
// search engines change all the time
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { type FetchProvider, UnreadablePageError } from './api';
import { webProviders, withFallback } from './providers';

type Json = Record<string, unknown>;

const ENV = { ...process.env };
const fetchSpy = spyOn(globalThis, 'fetch');
let requests: { url: string; body: Json }[] = [];

/**
 * Responds to requests in order.
 */
function respond(...responses: [status: number, body: unknown][]) {
    fetchSpy.mockImplementation((async (url: string, init: RequestInit) => {
        requests.push({ url, body: JSON.parse(init.body as string) });
        const [status, body] = responses.shift() ?? [500, {}];
        return Response.json(body, { status });
    }) as unknown as typeof fetch);
}

beforeEach(() => {
    requests = [];
    process.env.STAAN_API_KEY = 'staan-key';
    process.env.PARALLEL_API_KEY = 'parallel-key';
});

afterEach(() => {
    fetchSpy.mockReset();
    for (const name of ['STAAN_API_KEY', 'PARALLEL_API_KEY']) {
        if (ENV[name] === undefined) {
            delete process.env[name];
        } else {
            process.env[name] = ENV[name];
        }
    }
});

const signal = new AbortController().signal;
const staan = () =>
    webProviders({ searchProvider: 'staan', fetchProvider: 'local' });
const parallel = () =>
    webProviders({ searchProvider: 'parallel', fetchProvider: 'parallel' });

test('missing API key is noticed before any requests', () => {
    delete process.env.STAAN_API_KEY;
    expect(staan).toThrow('STAAN_API_KEY is not set');
});

describe('staan', () => {
    test('searches with excerpts but without full content', async () => {
        const page = { title: 'T', url: 'https://a.example/', snippet: 'S' };
        const chunks = ['one', 'two'].map((chunk) => ({ chunk, score: 0.5 }));
        respond([
            201,
            {
                web: {
                    results: [
                        {
                            ...page,
                            extra_snippets: chunks,
                            published_date: '2026-12-14T00:00:00.000Z',
                        },
                        { ...page, extra_snippets: [] },
                        page,
                    ],
                },
            },
        ]);
        expect(await staan().search.search('query', signal)).toEqual([
            { ...page, excerpts: ['one', 'two'] }, // Date is unreliable
            { ...page, excerpts: [] },
            { ...page, excerpts: [] },
        ]);
        expect(requests.map(({ body }) => body)).toEqual([
            {
                q: 'query',
                market: 'en-us',
                extra_snippets: true,
                max_snippets: 3,
            },
        ]);
    });

    test('tells why a request failed', async () => {
        respond([
            400,
            { message: ['q is too long', 'q is bad'], error: 'Bad' },
        ]);
        await expect(staan().search.search('query', signal)).rejects.toThrow(
            'Staan Search API failed with HTTP 400: q is too long; q is bad',
        );
    });
});

describe('parallel', () => {
    test('searches without getting full content', async () => {
        respond([
            200,
            {
                results: ['a', 'b'].map((name) => ({
                    url: `https://${name}.example/`,
                    title: name === 'a' ? null : `\n ${name}`,
                    publish_date: name === 'a' ? '2026-12-14' : null,
                    excerpts: ['one', 'two'],
                })),
            },
        ]);
        const excerpts = ['one', 'two'];
        expect(await parallel().search.search('query', signal)).toEqual([
            {
                title: 'https://a.example/',
                url: 'https://a.example/',
                publishedDate: '2026-12-14',
                excerpts,
            },
            {
                title: 'b',
                url: 'https://b.example/',
                publishedDate: undefined,
                excerpts,
            },
        ]);
        expect(requests).toHaveLength(1); // Extracting pages costs extra
    });

    test('fetches full content of a page', async () => {
        const page = { title: '\n T', excerpts: ['x'], full_content: 'Full' };
        respond([200, { results: [page], errors: [] }]);
        expect(
            await parallel().fetch.fetchPage('https://a.example/', signal),
        ).toEqual({ title: 'T', content: '# T\n\nFull' });
        expect(requests[0]?.body).toMatchObject({
            urls: ['https://a.example/'],
            advanced_settings: { full_content: true },
        });
    });

    test('does not repeat title that content already has', async () => {
        const content = 'Menu\n\n# Heading\n\nText';
        respond([
            200,
            { results: [{ title: 'T', full_content: content }], errors: [] },
        ]);
        const { fetch } = parallel();
        expect(await fetch.fetchPage('https://a.example/', signal)).toEqual({
            title: 'T',
            content,
        });
    });

    test('rejects queries that would be cut', async () => {
        await expect(
            parallel().search.search('a'.repeat(201), signal),
        ).rejects.toThrow('query is too long');
    });

    test('tells why a page or request failed', async () => {
        respond(
            [
                200,
                {
                    results: [],
                    errors: [
                        { error_type: 'http_error', http_status_code: 404 },
                    ],
                },
            ],
            [422, { type: 'error', error: { message: 'Bad request' } }],
        );
        const { search, fetch } = parallel();
        await expect(
            fetch.fetchPage('https://a.example/', signal),
        ).rejects.toThrow("can't fetch page: HTTP 404");
        await expect(search.search('query', signal)).rejects.toThrow(
            'Parallel Search API failed with HTTP 422: Bad request',
        );
    });
});

describe('withFallback', () => {
    const URL = 'https://a.example/';
    let fallbackUrls: string[] = [];

    /**
     * Fetches a page when the primary provider, and optionally the fallback
     * too, fail with given errors.
     */
    function fetchPage(
        error: Error | undefined,
        options: {
            fallbackError?: Error;
            signal?: AbortSignal;
            checkRedirect?: () => void;
        } = {},
    ) {
        fallbackUrls = [];
        const provider = (content: string, e?: Error): FetchProvider => ({
            fetchPage: async (url) => {
                if (content === 'fallback') {
                    fallbackUrls.push(url);
                }
                if (e) {
                    throw e;
                }
                return { content };
            },
        });
        return withFallback(
            provider('primary', error),
            provider('fallback', options.fallbackError),
        ).fetchPage(URL, options.signal ?? signal, options.checkRedirect);
    }
    const unreadable = new UnreadablePageError('HTTP 403');

    test('is used only for unreadable pages', async () => {
        expect(await fetchPage(undefined)).toEqual({ content: 'primary' });
        expect(fallbackUrls).toEqual([]);
        expect(await fetchPage(unreadable)).toEqual({ content: 'fallback' });
        expect(fallbackUrls).toEqual([URL]);
    });

    test('does not get URLs that might not be allowed', async () => {
        await expect(
            fetchPage(new Error('host a.example is not public')),
        ).rejects.toThrow('not public');
        expect(fallbackUrls).toEqual([]);
        // It could follow redirects that are not allowed
        await expect(
            fetchPage(unreadable, { checkRedirect: () => undefined }),
        ).rejects.toThrow('HTTP 403');
        expect(fallbackUrls).toEqual([]);
        await expect(
            fetchPage(unreadable, { signal: AbortSignal.abort() }),
        ).rejects.toThrow('aborted');
        expect(fallbackUrls).toEqual([]);
    });

    test('shows the first error if both fail', async () => {
        await expect(
            fetchPage(unreadable, { fallbackError: new Error('other') }),
        ).rejects.toThrow('HTTP 403');
    });

    test('is not set up without configuration for it', () => {
        delete process.env.PARALLEL_API_KEY;
        expect(staan).not.toThrow();
        expect(() =>
            webProviders({
                searchProvider: 'staan',
                fetchProvider: 'local',
                fallbackFetchProvider: 'parallel',
            }),
        ).toThrow('PARALLEL_API_KEY is not set');
    });
});
