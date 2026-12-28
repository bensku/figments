import type { WebConfig } from '@/config/schema';
import {
    type FetchProvider,
    type SearchProvider,
    UnreadablePageError,
} from './api';
import { localFetch } from './local';
import { parallelFetch, parallelSearch } from './parallel';
import { staanSearch } from './staan';

// To add a provider, add its id to WebConfig and implementation here
const SEARCH_PROVIDERS: Record<
    WebConfig['searchProvider'],
    () => SearchProvider
> = {
    staan: staanSearch,
    parallel: parallelSearch,
};

const FETCH_PROVIDERS: Record<WebConfig['fetchProvider'], () => FetchProvider> =
    {
        local: localFetch,
        parallel: parallelFetch,
    };

/**
 * Uses another provider for pages that the first one can't read.
 */
export function withFallback(
    primary: FetchProvider,
    fallback: FetchProvider,
): FetchProvider {
    return {
        fetchPage: async (url, signal, checkRedirect) => {
            try {
                return await primary.fetchPage(url, signal, checkRedirect);
            } catch (e) {
                signal.throwIfAborted();
                // Fallback might not be able to check redirects, so it can't
                // be used if they need to be checked
                if (!(e instanceof UnreadablePageError) || checkRedirect) {
                    throw e;
                }
                try {
                    return await fallback.fetchPage(url, signal);
                } catch {
                    signal.throwIfAborted();
                    throw e; // Tells more, e.g. to use download tool
                }
            }
        },
    };
}

/**
 * Creates the web search and fetch providers that are configured.
 * @param config Web configuration of the instance.
 * @throws Error If API key of a provider is missing.
 */
export function webProviders(
    config: Pick<
        WebConfig,
        'searchProvider' | 'fetchProvider' | 'fallbackFetchProvider'
    >,
): {
    search: SearchProvider;
    fetch: FetchProvider;
} {
    const { searchProvider, fetchProvider, fallbackFetchProvider } = config;
    const fetch = FETCH_PROVIDERS[fetchProvider]();
    return {
        search: SEARCH_PROVIDERS[searchProvider](),
        fetch:
            fallbackFetchProvider && fallbackFetchProvider !== fetchProvider
                ? withFallback(fetch, FETCH_PROVIDERS[fallbackFetchProvider]())
                : fetch,
    };
}
