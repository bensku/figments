/**
 * Maximum size of a downloaded file. It is held in memory of the host until it
 * has been written to sandbox, so it must be bounded.
 */
export const MAX_DOWNLOAD_BYTES = 100 * 1024 * 1024;

/**
 * Web page found by a search.
 */
export interface SearchResult {
    title: string;
    url: string;

    /**
     * When the page was published, as ISO 8601 date with or without time.
     * Absent if unknown. For some search providers, always absent.
     */
    publishedDate?: string;

    /**
     * Preview of the page from the search engine, if it has one. This might
     * not be what the page says, so it can't be cited.
     */
    snippet?: string;

    /**
     * Parts of the page that are relevant to the query, as they are on the
     * page. Empty if the provider could not read the page, or found nothing
     * relevant from it.
     */
    excerpts: string[];
}

/**
 * Web page that was fetched by its URL.
 */
export interface FetchedPage {
    title?: string;

    /**
     * Full page content in markdown, or plain text if e.g. a PDF file can't be
     * converted to markdown.
     */
    content: string;
}

/**
 * Searches the web, usually with an external API.
 *
 * Searches return only relevant parts of the pages. They should not get full
 * content, even if the API could: the model reads only a few of the pages, and
 * gets better content for those with {@link FetchProvider}.
 */
export interface SearchProvider {
    /**
     * @param query Search query, as written by the model.
     * @param signal Aborted when the search should stop.
     * @returns Results, best first. Empty if nothing was found.
     * @throws Error If the search failed. Model sees the message.
     */
    search(query: string, signal: AbortSignal): Promise<SearchResult[]>;
}

/**
 * A page could not be read, but another {@link FetchProvider} may be able to
 * do that. Do not use this if the URL is not allowed or might be internal,
 * because then it must not be sent to anyone else!
 */
export class UnreadablePageError extends Error {}

/**
 * Fetches individual web pages.
 *
 * URLs come from the model, so they must not be trusted. Callers only check
 * that they are http(s) and can't leak user's data, see access.ts.
 *
 * Providers that connect to them from this machine
 * must refuse private and other internal addresses, including via redirects!
 */
export interface FetchProvider {
    /**
     * Fetches a page for reading.
     * @param url HTTP(S) URL.
     * @param signal Aborted when the fetch should stop.
     * @param checkRedirect Throws if a redirect must not be followed.
     * Providers that use external services can't usually call this.
     * @returns The page with its full content.
     * @throws Error If the page can't be fetched, including HTTP error
     * statuses, or converted to markdown. Model sees the message.
     */
    fetchPage(
        url: string,
        signal: AbortSignal,
        checkRedirect?: (url: URL) => void,
    ): Promise<FetchedPage>;
}
