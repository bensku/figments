import { and, eq, getKey, type Row, select } from '@bensku/y-query';
import type * as Y from 'yjs';
import { FragmentTable, NodeTable } from '@/tables/node';

// Decides which URLs the model may request
// Web pages are untrusted and might contain prompt injection attacks,
// potentially leading to code execution inside sandbox
//
// We cannot prevent the attacker from getting in, so we must prevent them
// from getting out! In addition to the sandbox itself, this means we must
// be VERY careful about everything that could be used as a communication channel
//
// For example, web fetches. Below complicated code tries to prevent model
// from fetching URLs it has not seen, since that is a known vulnerability.

/**
 * Longer URLs are not remembered, i.e. they can only be fetched if their
 * domain is trusted.
 */
const MAX_URL_CHARS = 4096;

/**
 * Maximum total length of URLs that are remembered from the web. The user's
 * URLs are always remembered.
 */
const MAX_LEARNED_CHARS = 16_000_000;

/**
 * Maximum total size of files downloaded for one reply.
 */
const MAX_TOTAL_DOWNLOAD_BYTES = 300 * 1024 * 1024;

export interface WebAccessOptions {
    /**
     * Hosts whose all URLs are allowed; see trustedHosts in WebConfig.
     */
    trustedHosts: string[];

    /**
     * How many searches, fetches and downloads one reply may do in total.
     * Even a choice between known URLs tells something to their servers, so
     * there must be a limit.
     */
    maxRequests: number;
}

/**
 * Permission to request a URL.
 */
export interface AllowedUrl {
    /**
     * What to request. Always use this instead of the original URL! Fragment
     * has been removed, since scripts of the page could read it.
     */
    url: string;

    /**
     * Whether links on the page may be followed. If the model could write
     * the URL freely, the page might just repeat what the URL says, e.g.
     * search terms that contain another URL.
     */
    canLearn: boolean;

    /**
     * If set, throws if a redirect to given URL is not allowed.
     */
    checkRedirect?: (url: URL) => void;
}

/**
 * Keeps track of URLs that the model has been given, and what it has requested
 * while writing a reply.
 */
export class WebAccess {
    /**
     * Paths with queries, by origin. See originOf() and pathOf().
     */
    private readonly given = new Map<string, Set<string>>();
    private learnedChars = 0;
    private requests = 0;
    private downloadedBytes = 0;

    constructor(
        private readonly options: WebAccessOptions = {
            trustedHosts: [],
            maxRequests: 0,
        },
    ) {}

    /**
     * Allows URLs in text that is from the user. They may lack https://.
     */
    addUserText(text: string): void {
        for (const url of [...findUrls(text), ...findBareUrls(text)]) {
            this.add(url);
        }
    }

    /**
     * Allows URLs that a search found, or that were kept from an earlier
     * reply; see mentionedLinks().
     */
    addUrls(urls: string[]): void {
        for (const url of urls) {
            this.learn(url);
        }
    }

    /**
     * Allows links of a page. Only for pages whose {@link AllowedUrl} says
     * that this can be done!
     * @param content Content in Markdown or as other text.
     */
    addLinks(content: string): void {
        for (const url of findUrls(content)) {
            this.learn(url);
        }
    }

    /**
     * Finds links that text of a reply mentions, so that later replies can be
     * allowed to open them. Pages may have thousands of links, so only these
     * are kept. Users are most likely to ask about them.
     * @param text Text that the model has written.
     * @returns URLs that had been given to the model. Those that it wrote by
     * itself are left out, since they could contain anything.
     */
    mentionedLinks(text: string): string[] {
        if (this.requests === 0) {
            return []; // Everything is from earlier messages, which are kept
        }
        const links = new Set<string>();
        for (const url of [...findUrls(text), ...findBareUrls(text)]) {
            const parsed = parseUrl(url);
            if (parsed && this.isGiven(parsed)) {
                links.add(parsed.href);
            }
        }
        return [...links];
    }

    /**
     * Checks if a URL can be requested, and counts it as a request.
     * @param url URL from the model.
     * @throws Error If the URL is not allowed, or there have been too many
     * requests. Message is for the model.
     */
    request(url: string): AllowedUrl {
        const parsed = parseUrl(url);
        if (!parsed) {
            throw new Error(
                'only http and https URLs without credentials are allowed',
            );
        }
        const canLearn = this.isGiven(parsed);
        if (!canLearn && !this.isTrusted(parsed)) {
            throw new Error(
                'this URL is not allowed, because it is not from the user, search results or links of a page that you have fetched. Find the page with webSearch or by following links, or ask the user to send you the URL.',
            );
        }
        this.countRequest();
        return {
            url: parsed.href,
            canLearn,
            // Whoever made a URL that was given to the model already chose
            // where it redirects to. But if the model wrote the URL, it could
            // also have written the target, if the host has open redirects.
            checkRedirect: canLearn
                ? undefined
                : (target) => {
                      if (!this.isTrusted(target) && !this.isGiven(target)) {
                          throw new Error(
                              `redirect to ${target.host} is not allowed`,
                          );
                      }
                  },
        };
    }

    /**
     * Counts a request, e.g. a search, against the limit.
     * @throws Error If there have been too many.
     */
    countRequest(): void {
        if (this.requests >= this.options.maxRequests) {
            throw new Error(
                `limit of ${this.options.maxRequests} web requests per reply has been reached. Continue with what you have, and tell the user if something is missing.`,
            );
        }
        this.requests++;
    }

    /**
     * Counts downloaded data against the limit.
     * @throws Error If there is too much.
     */
    countDownload(bytes: number): void {
        this.downloadedBytes += bytes;
        if (this.downloadedBytes > MAX_TOTAL_DOWNLOAD_BYTES) {
            throw new Error(
                `limit of ${MAX_TOTAL_DOWNLOAD_BYTES / 1024 / 1024} MiB of downloads per reply has been reached`,
            );
        }
    }

    /**
     * Checks if the model has been given a URL, or one that it is a simple
     * variation of: without query, or a parent directory. There are so few of
     * those that they can't be used for leaking much.
     */
    isGiven(url: URL): boolean {
        const paths = this.given.get(originOf(url));
        if (!paths) {
            return false;
        }
        const path = pathOf(url);
        if (paths.has(path)) {
            return true;
        }
        return (
            !url.search &&
            paths
                .values()
                .some(
                    (p) => p.startsWith(`${path}/`) || p.startsWith(`${path}?`),
                )
        );
    }

    private isTrusted(url: URL): boolean {
        return (
            url.protocol === 'https:' &&
            !url.port &&
            this.options.trustedHosts.some((host) =>
                host.startsWith('*.')
                    ? url.hostname.endsWith(host.slice(1))
                    : url.hostname === host,
            )
        );
    }

    private learn(url: string): void {
        if (this.learnedChars + url.length <= MAX_LEARNED_CHARS) {
            this.learnedChars += url.length;
            this.add(url);
        }
    }

    private add(url: string): void {
        const parsed = url.length <= MAX_URL_CHARS ? parseUrl(url) : undefined;
        if (!parsed) {
            return;
        }
        this.addPath(parsed);
        if (parsed.protocol === 'http:') {
            // Models like to "fix" these
            parsed.protocol = 'https:';
            this.addPath(parsed);
        }
    }

    private addPath(url: URL): void {
        const origin = originOf(url);
        const paths = this.given.get(origin) ?? new Set();
        paths.add(pathOf(url));
        this.given.set(origin, paths);
    }
}

/**
 * Creates access to URLs that a conversation has before a node.
 * @param node Node that is being generated.
 * @param options Options.
 * @param prompts Prompts that are not part of the conversation. Like messages
 * of the user, they are trusted. For example, the system prompt of persona.
 */
export function conversationWebAccess(
    doc: Y.Doc,
    node: Row<typeof NodeTable>,
    options: WebAccessOptions | undefined,
    prompts: string[],
): WebAccess {
    const access = new WebAccess(options);
    for (const prompt of prompts) {
        access.addUserText(prompt);
    }

    const ancestors = [];
    for (
        let ancestor = getKey(doc, NodeTable, node.parentId);
        ancestor;
        ancestor = getKey(doc, NodeTable, ancestor.parentId)
    ) {
        ancestors.push(ancestor);
    }
    // Oldest first, because what was given earlier affects what pages gave
    for (const { key, role } of ancestors.reverse()) {
        const fragments = select(
            doc,
            FragmentTable,
            and(eq('node', key), eq('role', 'main')),
        ).sort((a, b) => a.offset - b.offset);
        const inputs = new Map<string, unknown>();
        for (const { data } of fragments) {
            if (role === 'user') {
                if (data.type === 'text') {
                    access.addUserText(data.text.toString());
                }
            } else if (data.type === 'links') {
                access.addUrls(data.urls);
            } else if (data.type === 'toolCall' && data.parent !== undefined) {
                inputs.set(data.callId, data.input);
            } else if (
                data.type === 'toolResult' &&
                data.parent !== undefined &&
                data.output?.type === 'json'
            ) {
                addEarlierResult(
                    access,
                    data.toolName,
                    inputs.get(data.callId),
                    data.output.value,
                );
            }
        }
    }
    return access;
}

/**
 * Allows URLs that a tool call of an earlier reply gave. What the model wrote,
 * or its code output, must not be used for this!
 * @param output Output of the tool. If it was long, this has only its
 * beginning as JSON text; see log.ts.
 */
function addEarlierResult(
    access: WebAccess,
    toolName: string,
    input: unknown,
    output: unknown,
): void {
    if (toolName === 'webSearch') {
        if (Array.isArray(output)) {
            access.addUrls(output.map((result) => `${result?.url}`));
        } else {
            access.addLinks(unescapeJson(String(output)));
        }
    } else if (toolName === 'webFetch') {
        const url = parseUrl(String(input));
        if (url && access.isGiven(url)) {
            access.addLinks(unescapeJson(String(output)));
        }
    }
}

/**
 * Removes escapes of JSON strings from text that may be incomplete JSON, or
 * not JSON at all.
 */
function unescapeJson(text: string): string {
    return text.replace(/\\(["\\nrt])/g, (_, char) =>
        char === '"' || char === '\\' ? char : ' ',
    );
}

function parseUrl(url: string): URL | undefined {
    const parsed = URL.parse(url);
    if (
        !parsed ||
        !/^https?:$/.test(parsed.protocol) ||
        parsed.username ||
        parsed.password
    ) {
        return undefined;
    }
    parsed.hash = '';
    return parsed;
}

function originOf(url: URL): string {
    return `${url.protocol}//${url.host.replace(/^www\./, '')}`;
}

function pathOf(url: URL): string {
    // Only one slash; number of them could be used for leaking data
    return url.pathname.replace(/\/$/, '') + url.search;
}

// Ends to where a Markdown link ends and another could start, e.g. [a](url)[b]
const URLS =
    /https?:\/\/(?:(?!\]\(|\)!?\[)(?:\\[!-/:-@[-`{-~]|[^\s<>"`|\\]))+/gi;

/**
 * Finds URLs from Markdown or other text. It is not always clear where they
 * end, so there may be several alternatives for one URL.
 */
function* findUrls(text: string): Generator<string> {
    for (const [match] of text.matchAll(URLS)) {
        if (match.length <= MAX_URL_CHARS) {
            yield* withoutPunctuation(match.replace(/\\(.)/g, '$1'));
        }
    }
}

const BARE_URLS =
    /(?<![\p{L}\p{N}_@/.-])(?:[\p{L}\p{N}][\p{L}\p{N}-]{0,62}\.)+\p{L}{2,63}(?::\d+)?(?:[/?][^\s<>"`|]*)?/giu;

/**
 * Finds URLs without https://, e.g. example.com/page.
 */
function* findBareUrls(text: string): Generator<string> {
    for (const [match] of text.matchAll(BARE_URLS)) {
        if (match.length <= MAX_URL_CHARS) {
            yield* withoutPunctuation(`https://${match}`);
        }
    }
}

function* withoutPunctuation(url: string): Generator<string> {
    yield url;
    // Parentheses in pairs are part of the URL, e.g. /wiki/Name_(film)
    let depth = 0;
    let end = 0;
    for (; end < url.length; end++) {
        const char = url.charAt(end);
        if (char === '(') {
            depth++;
        } else if (char === ')' && --depth < 0) {
            break;
        }
    }
    while (end > 0 && /[.,;:!?'*_~\]}”’»…]/.test(url.charAt(end - 1))) {
        end--;
    }
    if (end < url.length) {
        yield url.slice(0, end);
    }
}
