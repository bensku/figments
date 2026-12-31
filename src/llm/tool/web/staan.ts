import z from 'zod';
import { postJson, requireApiKey } from '../http';
import type { SearchProvider } from './api';

// See https://docs.staan.ai

const SEARCH_URL = 'https://api.staan.ai/v2/search/web';

/**
 * Language and region of results. Default would be fr-fr. There are only a few
 * of these, but queries in other languages, e.g. Finnish, work with this too.
 */
const MARKET = 'en-us';

/**
 * How many excerpts to get from each page. They have up to about 1800
 * characters each.
 */
const MAX_EXCERPTS = 3;

const SearchResponse = z.object({
    web: z.object({
        results: z.array(
            z.object({
                title: z.string(),
                url: z.string(),
                snippet: z.string(),
                extra_snippets: z
                    .array(z.object({ chunk: z.string() }))
                    .nullish(),
            }),
        ),
    }),
});

function authHeaders(): Record<string, string> {
    return {
        Authorization: `Bearer ${requireApiKey('STAAN_API_KEY', '[tools.web]')}`,
    };
}

export function staanSearch(): SearchProvider {
    const headers = authHeaders();
    return {
        search: async (query, signal) => {
            const { web } = await postJson({
                api: 'Staan Search API',
                url: SEARCH_URL,
                headers,
                body: {
                    q: query,
                    market: MARKET,
                    // Costs twice as much as a plain search and is slower,
                    // but often there is no need to fetch pages after this
                    extra_snippets: true,
                    max_snippets: MAX_EXCERPTS,
                },
                response: SearchResponse,
                signal,
                timeoutMs: 15_000,
            });
            return web.results.map((result) => ({
                title: result.title,
                url: result.url,
                // There is also published_date, but it is unreliable
                snippet: result.snippet,
                excerpts: (result.extra_snippets ?? []).map(
                    ({ chunk }) => chunk,
                ),
            }));
        },
    };
}
