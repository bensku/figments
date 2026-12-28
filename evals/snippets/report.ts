/**
 * Prints how well search results match the pages they are from. See README.md.
 */
import { parseArgs } from 'node:util';
import type { SearchResult } from '@/llm/tool/web/api';
import { QUERIES } from './queries';
import {
    DEFAULT_RESULTS,
    FETCH_PROVIDERS,
    readResults,
    SEARCH_PROVIDERS,
} from './results';
import {
    type Match,
    matchPassage,
    median,
    passages,
    percentile,
} from './score';

const { values: args } = parseArgs({
    options: {
        results: { type: 'string', default: DEFAULT_RESULTS },
        problems: { type: 'boolean', default: false },
        reference: { type: 'string', multiple: true, default: [] },
    },
});

const { date, searches, pages } = readResults(args.results);

function share(count: number, total: number): string {
    return total === 0
        ? '-'
        : `${Math.round((count / total) * 100)}% (${count}/${total})`;
}

const references = FETCH_PROVIDERS.filter(
    (provider) =>
        args.reference.length === 0 || args.reference.includes(provider),
);

/** Contents of a page that could be fetched. */
function contents(url: string): string[] {
    return references.flatMap((provider) => pages[url]?.[provider].value ?? []);
}

type Kind = 'excerpts' | 'snippet';

/** Texts of given kind that a search returned for a page. */
function textsOf(result: SearchResult, kind: Kind): string[] {
    return kind === 'excerpts'
        ? result.excerpts
        : [result.snippet ?? ''].filter(Boolean);
}

console.log(`Results from ${date}\n\nTexts by search provider`);
const problems: string[] = [];
const textRows: Record<string, Record<string, unknown>> = {};
for (const provider of SEARCH_PROVIDERS) {
    const found = searches
        .filter((s) => s.provider === provider)
        .flatMap(({ results }) => results.value ?? []);
    for (const kind of ['snippet', 'excerpts'] as const) {
        const having = found.filter((r) => textsOf(r, kind).length > 0);
        if (having.length === 0) {
            continue; // Not all providers have both
        }
        const matches: Record<Match, number> = {
            verbatim: 0,
            formatting: 0,
            similar: 0,
            absent: 0,
        };
        for (const result of having) {
            const versions = contents(result.url);
            if (versions.length === 0) {
                continue; // Nothing to compare to
            }
            for (const part of textsOf(result, kind).flatMap(passages)) {
                const match = matchPassage(part, versions);
                matches[match]++;
                if (match !== 'verbatim') {
                    problems.push(
                        `${provider} ${kind} ${match} ${result.url}\n    ${part}`,
                    );
                }
            }
        }
        const total = Object.values(matches).reduce((a, b) => a + b);
        textRows[`${provider} ${kind}`] = {
            'results with it': share(having.length, found.length),
            'median chars': median(
                having.map((r) => textsOf(r, kind).join('').length),
            ),
            verbatim: share(matches.verbatim, total),
            formatting: share(matches.formatting, total),
            similar: share(matches.similar, total),
            absent: share(matches.absent, total),
        };
    }
}
console.table(textRows);

console.log('Results that have the answer, of those whose pages were fetched');
console.table(
    Object.fromEntries(
        SEARCH_PROVIDERS.map((provider) => {
            const rows = QUERIES.flatMap(({ query, answer }) => {
                const search = searches.find(
                    (s) => s.provider === provider && s.query === query,
                );
                if (!answer) {
                    return [];
                }
                return (search?.results.value ?? [])
                    .filter(({ url }) => pages[url])
                    .map((result) => ({
                        query,
                        snippet: textsOf(result, 'snippet').some((text) =>
                            answer.test(text),
                        ),
                        excerpts: result.excerpts.some((text) =>
                            answer.test(text),
                        ),
                        page: contents(result.url).some((text) =>
                            answer.test(text),
                        ),
                    }));
            });
            const count = (key: 'snippet' | 'excerpts' | 'page') =>
                share(rows.filter((row) => row[key]).length, rows.length);
            const queries = new Set(rows.map((row) => row.query));
            const answered = new Set(
                rows.filter((row) => row.excerpts).map((row) => row.query),
            );
            return [
                provider,
                {
                    'in snippet': count('snippet'),
                    'in excerpts': count('excerpts'),
                    'on page': count('page'),
                    'queries with it in excerpts': share(
                        answered.size,
                        queries.size,
                    ),
                },
            ];
        }),
    ),
);

const latency = (times: number[]) => ({
    'median ms': median(times),
    'p90 ms': percentile(times, 0.9),
});
const allPages = Object.values(pages);
console.log('Latency and failures');
console.table({
    ...Object.fromEntries(
        SEARCH_PROVIDERS.map((provider) => {
            const own = searches
                .filter((s) => s.provider === provider)
                .map(({ results }) => results);
            return [
                `search ${provider}`,
                {
                    ...latency(own.map(({ ms }) => ms)),
                    failed: share(
                        own.filter(({ error }) => error).length,
                        own.length,
                    ),
                },
            ];
        }),
    ),
    ...Object.fromEntries(
        FETCH_PROVIDERS.map((provider) => {
            const own = allPages.map((page) => page[provider]);
            return [
                `fetch ${provider}`,
                {
                    ...latency(own.map(({ ms }) => ms)),
                    failed: share(
                        own.filter(({ error }) => error).length,
                        own.length,
                    ),
                },
            ];
        }),
    ),
});

const errors = new Map<string, number>();
for (const page of allPages) {
    for (const provider of FETCH_PROVIDERS) {
        const { error } = page[provider];
        if (error !== undefined) {
            const key = `${provider}: ${error}`;
            errors.set(key, (errors.get(key) ?? 0) + 1);
        }
    }
}
for (const [error, count] of errors) {
    console.log(`${count}x ${error}`);
}

if (args.problems) {
    console.log(`Passages that are not verbatim\n${problems.join('\n')}`);
}
