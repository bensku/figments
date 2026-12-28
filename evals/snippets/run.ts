/**
 * Searches the web with each provider, fetches the pages that were found and
 * saves everything. See README.md. This uses paid APIs, which costs money!
 */
import { parseArgs } from 'node:util';
import { webProviders } from '@/llm/tool/web/providers';
import { QUERIES } from './queries';
import {
    DEFAULT_RESULTS,
    FETCH_PROVIDERS,
    type FetchProviderId,
    type Results,
    SEARCH_PROVIDERS,
    type Timed,
    writeResults,
} from './results';

const { values: args } = parseArgs({
    options: {
        queries: { type: 'string', default: String(QUERIES.length) },
        pages: { type: 'string', default: '4' },
        concurrency: { type: 'string', default: '4' },
        results: { type: 'string', default: DEFAULT_RESULTS },
        'dry-run': { type: 'boolean', default: false },
    },
});

const queries = QUERIES.slice(0, Number(args.queries));
const pagesPerSearch = Number(args.pages);

const searchCount = queries.length;
console.log(
    `${searchCount} searches per provider, up to ${searchCount * SEARCH_PROVIDERS.length * pagesPerSearch} pages to fetch with each of: ${FETCH_PROVIDERS.join(', ')}`,
);
if (args['dry-run']) {
    process.exit(0);
}

async function timed<T>(run: () => Promise<T>): Promise<Timed<T>> {
    const start = performance.now();
    const elapsed = () => Math.round(performance.now() - start);
    try {
        const value = await run();
        return { ms: elapsed(), value };
    } catch (e) {
        return {
            ms: elapsed(),
            error: e instanceof Error ? e.message : String(e),
        };
    }
}

const search = {
    staan: webProviders({ searchProvider: 'staan', fetchProvider: 'local' })
        .search,
    parallel: webProviders({
        searchProvider: 'parallel',
        fetchProvider: 'local',
    }).search,
};
const fetchers = {
    local: webProviders({ searchProvider: 'staan', fetchProvider: 'local' })
        .fetch,
    parallel: webProviders({
        searchProvider: 'staan',
        fetchProvider: 'parallel',
    }).fetch,
};
const { signal } = new AbortController();

const fetchWith = (provider: FetchProviderId, url: string) =>
    timed(
        async () => (await fetchers[provider].fetchPage(url, signal)).content,
    );

const output: Results = {
    date: new Date().toISOString(),
    searches: [],
    pages: {},
};

let done = 0;
async function run(query: string) {
    for (const provider of SEARCH_PROVIDERS) {
        const results = await timed(() =>
            search[provider].search(query, signal),
        );
        output.searches.push({ provider, query, results });
        if (results.error !== undefined) {
            console.warn(`${provider} "${query}" failed:`, results.error);
            continue;
        }
        const urls = results.value
            .slice(0, pagesPerSearch)
            .map(({ url }) => url)
            .filter((url) => !output.pages[url]);
        await Promise.all(
            urls.map(async (url) => {
                const [local, parallel] = await Promise.all([
                    fetchWith('local', url),
                    fetchWith('parallel', url),
                ]);
                output.pages[url] = { local, parallel };
            }),
        );
    }
    writeResults(args.results, output);
    done++;
    console.log(`${done}/${queries.length} ${query}`);
}

const queue = [...queries];
const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
        await run(next.query);
    }
};
await Promise.all(Array.from({ length: Number(args.concurrency) }, worker));
process.exit(0);
