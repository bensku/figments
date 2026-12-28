import type { IncomingHttpHeaders } from 'node:http';
import z from 'zod';
import {
    type FetchedPage,
    type FetchProvider,
    UnreadablePageError,
} from '../api';
import { decodeText } from './charset';
import { type GetOptions, getPublic } from './client';

// Fetches pages and files directly from this machine, without external
// services. See address.ts and client.ts for how untrusted URLs are handled.

const MAX_PAGE_BYTES = 8 * 1024 * 1024;
const PAGE_TIMEOUT_MS = 20_000;
const DOWNLOAD_TIMEOUT_MS = 120_000;

const CONVERT_TIMEOUT_MS = 10_000;
const CONVERT_PATH = `${import.meta.dir}/convert.ts`;

/**
 * How many pages and files are fetched at once. Others wait for their turn.
 * They are kept in memory, and converting pages takes CPU time.
 */
const MAX_CONCURRENT = 6;

const ACCEPT_PAGE =
    'text/html,application/xhtml+xml,text/markdown;q=0.9,text/plain;q=0.8,*/*;q=0.5';

/**
 * Overrides for tests. Do not use these for anything else!
 */
type TestOptions = Pick<GetOptions, 'resolve' | 'ca'>;

export function localFetch(testOptions: TestOptions = {}): FetchProvider {
    return {
        fetchPage: (url, signal, checkRedirect) =>
            limited(signal, async () => {
                const page = await getPublic(url, {
                    ...testOptions,
                    accept: ACCEPT_PAGE,
                    maxBytes: MAX_PAGE_BYTES,
                    timeoutMs: PAGE_TIMEOUT_MS,
                    signal,
                    checkRedirect,
                    checkHeaders: (headers) => {
                        const type = mediaType(headers);
                        if (type && !isHtml(type) && !isText(type)) {
                            const message = `this is not a web page, but a file (${type}); use download tool to get it`;
                            throw type === 'application/pdf'
                                ? new UnreadablePageError(message)
                                : new Error(message);
                        }
                    },
                });
                const contentType = page.headers['content-type'] ?? '';
                const type = mediaType(page.headers) || sniffType(page.body);
                if (isHtml(type)) {
                    return convertPage(
                        page.body,
                        page.url,
                        contentType,
                        signal,
                    );
                }
                return { content: decodeText(page.body, contentType) };
            }),
    };
}

/**
 * Downloads a file as-is.
 * @param url URL. This may come from the model, so it is not trusted.
 * @param maxBytes Maximum size of the file.
 * @param signal Aborted when the download should stop.
 * @param options Checks to do while downloading, and overrides for tests.
 * @returns Original content.
 * @throws Error If the file can't be downloaded, including HTTP error
 * statuses, or is too large. Model sees the message.
 */
export function downloadFile(
    url: string,
    maxBytes: number,
    signal: AbortSignal,
    options: TestOptions & Pick<GetOptions, 'checkRedirect' | 'onData'> = {},
): Promise<Uint8Array<ArrayBuffer>> {
    return limited(signal, async () => {
        const { body } = await getPublic(url, {
            ...options,
            maxBytes,
            timeoutMs: DOWNLOAD_TIMEOUT_MS,
            signal,
        });
        return body;
    });
}

const ConvertedPage = z.object({
    title: z.string().optional(),
    content: z.string(),
});

/**
 * Converts a page to Markdown in a separate process.
 */
async function convertPage(
    html: Uint8Array,
    url: string,
    contentType: string,
    signal: AbortSignal,
): Promise<FetchedPage> {
    const process = Bun.spawn(
        [globalThis.process.execPath, CONVERT_PATH, url, contentType],
        {
            stdin: html,
            stdout: 'pipe',
            stderr: 'ignore',
            // It handles untrusted data, so it doesn't get our secrets. Bun
            // would also load them from .env files of working directory.
            env: {},
            cwd: import.meta.dir,
            timeout: CONVERT_TIMEOUT_MS,
            killSignal: 'SIGKILL',
            signal,
        },
    );
    const [output, exitCode] = await Promise.all([
        new Response(process.stdout).text(),
        process.exited,
    ]);
    signal.throwIfAborted();
    if (exitCode !== 0) {
        throw new UnreadablePageError(
            'page is too complex to be converted to markdown',
        );
    }
    const page = ConvertedPage.parse(JSON.parse(output));
    if (!page.content) {
        throw new UnreadablePageError(
            'page has no text; it might only work in a browser with JavaScript',
        );
    }
    return page;
}

function mediaType(headers: IncomingHttpHeaders): string {
    const [type = ''] = (headers['content-type'] ?? '').split(';');
    return type.trim().toLowerCase();
}

function isHtml(type: string): boolean {
    return type === 'text/html' || type === 'application/xhtml+xml';
}

function isText(type: string): boolean {
    return (
        type.startsWith('text/') ||
        /^application\/([\w.-]+\+)?(json|xml|yaml|x-yaml|toml|javascript|x-ndjson)$/.test(
            type,
        )
    );
}

/**
 * Guesses media type of content whose server didn't tell it.
 */
function sniffType(content: Uint8Array): string {
    const start = content.subarray(0, 1024);
    if (start.includes(0)) {
        throw new Error('this is not a web page; use download tool to get it');
    }
    return /^\s*<(!doctype html|html|head|body|!--)/i.test(
        new TextDecoder().decode(start),
    )
        ? 'text/html'
        : 'text/plain';
}

let running = 0;
const waiting: (() => void)[] = [];

/**
 * Runs a function when there are not too many others running.
 */
async function limited<T>(
    signal: AbortSignal,
    run: () => Promise<T>,
): Promise<T> {
    if (running >= MAX_CONCURRENT) {
        // Whoever finishes gives its place to us
        await new Promise<void>((resolve) => waiting.push(resolve));
    } else {
        running++;
    }
    try {
        signal.throwIfAborted();
        return await run();
    } finally {
        const next = waiting.shift();
        if (next) {
            next();
        } else {
            running--;
        }
    }
}
