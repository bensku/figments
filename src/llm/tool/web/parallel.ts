import z from 'zod';
import { postJson, requireApiKey } from '../http';
import type { FetchProvider, SearchProvider } from './api';
import { UnreadablePageError } from './api';

// See https://docs.parallel.ai

const SEARCH_URL = 'https://api.parallel.ai/v1/search';
const EXTRACT_URL = 'https://api.parallel.ai/v1/extract';

/**
 * Maximum length of a search query. Parallel would cut longer ones silently.
 */
const MAX_QUERY_CHARS = 200;

const SearchResponse = z.object({
    results: z.array(
        z.object({
            url: z.string(),
            title: z.string().nullish(),
            publish_date: z.string().nullish(),
            excerpts: z.array(z.string()),
        }),
    ),
});

const ExtractResponse = z.object({
    results: z.array(
        z.object({
            title: z.string().nullish(),
            full_content: z.string().nullish(),
        }),
    ),
    errors: z.array(
        z.object({
            error_type: z.string(),
            http_status_code: z.number().nullish(),
        }),
    ),
});

function authHeaders(): Record<string, string> {
    return { 'x-api-key': requireApiKey('PARALLEL_API_KEY', '[tools.web]') };
}

export function parallelSearch(): SearchProvider {
    const headers = authHeaders();
    return {
        search: async (query, signal) => {
            if (query.length > MAX_QUERY_CHARS) {
                throw new Error(
                    `query is too long; the limit is ${MAX_QUERY_CHARS} characters`,
                );
            }
            const { results } = await postJson({
                api: 'Parallel Search API',
                url: SEARCH_URL,
                headers,
                body: { search_queries: [query], mode: 'fast' },
                response: SearchResponse,
                signal,
                timeoutMs: 30_000,
            });
            return results.map((result) => ({
                title: result.title?.trim() || result.url,
                url: result.url,
                publishedDate: result.publish_date ?? undefined,
                excerpts: result.excerpts,
            }));
        },
    };
}

export function parallelFetch(): FetchProvider {
    const headers = authHeaders();
    return {
        fetchPage: async (url, signal) => {
            const { results, errors } = await postJson({
                api: 'Parallel Extract API',
                url: EXTRACT_URL,
                headers,
                body: {
                    urls: [url],
                    advanced_settings: {
                        full_content: true,
                        // Can't be disabled, and would by default repeat entire page
                        excerpt_settings: { max_chars_per_result: 1 },
                    },
                },
                response: ExtractResponse,
                signal,
                // Pages that are not in Parallel's cache may take a minute
                timeoutMs: 90_000,
            });
            const page = results[0];
            if (!page?.full_content) {
                const error = errors[0];
                const reason = error?.http_status_code
                    ? `HTTP ${error.http_status_code}`
                    : (error?.error_type ?? 'it has no content');
                throw new UnreadablePageError(`can't fetch page: ${reason}`);
            }
            const title = page.title?.replace(/\s+/g, ' ').trim() || undefined;
            const content = page.full_content;
            return {
                title,
                // Title is often missing from content
                content:
                    title && !/^# /m.test(content)
                        ? `# ${title}\n\n${content}`
                        : content,
            };
        },
    };
}
