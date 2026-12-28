import { dirname } from 'node:path/posix';
import z from 'zod';
import { CONFIG } from '@/config';
import { registerTool } from '../api';
import { MAX_DOWNLOAD_BYTES } from './api';
import { downloadFile } from './local';
import { webProviders } from './providers';

// Tools for accessing the web. See skills/web-search.
// Only available if web providers have been configured.
//
// These don't need approval from user, because access.ts limits what they can
// request.

// Other protocols, e.g. file:, could give access to this machine
const WebUrl = z.url({ protocol: /^https?$/ });

const SearchResult = z.object({
    title: z.string(),
    url: z.string(),
    publishedDate: z
        .string()
        .optional()
        .describe('ISO 8601; omitted if not known'),
    snippet: z
        .string()
        .optional()
        .describe('Preview from the search engine; can not be cited'),
    excerpts: z
        .array(z.string())
        .describe('Relevant parts of the page; may be empty'),
});

if (CONFIG.tools.web) {
    const { search, fetch } = webProviders(CONFIG.tools.web);

    registerTool({
        name: 'webSearch',
        description:
            'Performs a web search with given query. Returns pages with excerpts from them.',
        input: z.string(),
        output: z.array(SearchResult),
        execute: async (query, { signal, sources, web }) => {
            web.countRequest();
            const results = await search.search(query, signal);
            web.addUrls(results.map(({ url }) => url));
            for (const { url, title, excerpts } of results) {
                for (const content of excerpts) {
                    sources.addPage({ url, title, content, isExcerpt: true });
                }
            }
            return results;
        },
    });

    registerTool({
        name: 'webFetch',
        description:
            'Fetches a web page from given URL. Returns its full content in markdown. URL must be from the user, search results or a page that you have fetched.',
        input: WebUrl,
        output: z.string(),
        execute: async (input, { signal, sources, web }) => {
            const { url, canLearn, checkRedirect } = web.request(input);
            const page = await fetch.fetchPage(url, signal, checkRedirect);
            sources.addPage({ url, ...page });
            if (canLearn) {
                web.addLinks(page.content);
            }
            return page.content;
        },
    });

    registerTool({
        name: 'download',
        description: `Downloads a file from given URL to a file in the sandbox. Size limit is ${MAX_DOWNLOAD_BYTES / 1024 / 1024} MiB. URL must be from the user, search results or a page that you have fetched.`,
        input: z.object({
            url: WebUrl,
            path: z
                .string()
                .regex(/^\/.*[^/]$/, 'must be an absolute path to a file')
                .describe(
                    'Absolute path to save to. Missing directories are created, and existing file is replaced',
                ),
        }),
        output: z.object({
            path: z.string(),
            size: z.number().describe('In bytes'),
        }),
        execute: async ({ url: input, path }, { signal, web, sandbox }) => {
            const { url, checkRedirect } = web.request(input);
            const content = await downloadFile(
                url,
                MAX_DOWNLOAD_BYTES,
                signal,
                {
                    checkRedirect,
                    onData: (bytes) => web.countDownload(bytes),
                },
            );
            await sandbox.mkdirs(dirname(path));
            await sandbox.writeFile(path, content);
            return { path, size: content.length };
        },
    });

    // TODO support PDFs; needs text extraction here, not just in sandbox
    registerTool({
        name: 'cite',
        description:
            'Registers quotes from excerpts that webSearch returned or pages that webFetch returned, so that you can cite them. Results are in the same order as the quotes; those that could not be found have an error.',
        input: z.array(
            z.object({
                url: z.string(),
                quote: z.string().describe('Verbatim text from the page'),
            }),
        ),
        output: z.array(
            z.union([
                z.object({
                    id: z.string().describe('Cite with [^id]'),
                    quote: z.string().describe('Quote as it is on the page'),
                }),
                z.object({ error: z.string() }),
            ]),
        ),
        execute: async (quotes, { sources }) =>
            quotes.map(({ url, quote }) => {
                try {
                    return sources.cite(url, quote);
                } catch (e) {
                    return {
                        error: e instanceof Error ? e.message : String(e),
                    };
                }
            }),
    });
}
