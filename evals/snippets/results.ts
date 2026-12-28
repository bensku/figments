import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { SearchResult } from '@/llm/tool/web/api';

export const SEARCH_PROVIDERS = ['staan', 'parallel'] as const;
export type SearchProviderId = (typeof SEARCH_PROVIDERS)[number];

export const FETCH_PROVIDERS = ['local', 'parallel'] as const;
export type FetchProviderId = (typeof FETCH_PROVIDERS)[number];

/** Something that was requested, and how long it took. */
export type Timed<T> = { ms: number } & (
    | { value: T; error?: undefined }
    | { value?: undefined; error: string }
);

export interface Results {
    /** When the run was started, as ISO 8601. */
    date: string;
    searches: {
        provider: SearchProviderId;
        query: string;
        results: Timed<SearchResult[]>;
    }[];
    /** Content of pages by URL and provider that they were fetched with. */
    pages: Record<string, Record<FetchProviderId, Timed<string>>>;
}

export const DEFAULT_RESULTS = `${import.meta.dir}/results/results.json`;

export function readResults(path: string): Results {
    if (!existsSync(path)) {
        throw new Error(`${path} not found; run run.ts first`);
    }
    return JSON.parse(readFileSync(path, 'utf-8')) as Results;
}

export function writeResults(path: string, results: Results): void {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(results));
}
