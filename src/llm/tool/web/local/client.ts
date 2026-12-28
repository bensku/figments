import http, {
    type IncomingHttpHeaders,
    type IncomingMessage,
} from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import type { Readable, Transform } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import { formatByteCount } from '@/utils/bytes';
import { UnreadablePageError } from '../api';
import { resolvePublic } from './address';

// HTTP client for untrusted URLs. fetch() is not suitable for them, because it
// resolves the hostname by itself, possibly to a different address than what
// was checked (DNS rebinding).

const MAX_REDIRECTS = 5;

/**
 * How many addresses of a server to try, if it can't be connected to.
 */
const MAX_ADDRESSES = 3;

const HEADERS = {
    'User-Agent': 'Mozilla/5.0 (compatible; WebFetch/1.0)',
    'Accept-Language': 'en,*;q=0.5',
    // Compressed content is supported, but not worth asking for
    'Accept-Encoding': 'identity',
    Connection: 'close',
};

export interface GetOptions {
    /**
     * Value of Accept header.
     */
    accept?: string;

    /**
     * Maximum size of response body, after decompression.
     */
    maxBytes: number;

    /**
     * How long everything may take, including redirects.
     */
    timeoutMs: number;

    /**
     * Aborted when the request should stop.
     */
    signal: AbortSignal;

    /**
     * Called before body is downloaded. May throw to not download it.
     */
    checkHeaders?: (headers: IncomingHttpHeaders) => void;

    /**
     * Called before a redirect is followed. May throw to not follow it.
     */
    checkRedirect?: (url: URL) => void;

    /**
     * Called when a part of body has been received, with its size after
     * decompression. May throw to stop downloading.
     */
    onData?: (bytes: number) => void;

    /**
     * Checks a URL and resolves it to IP addresses. Only for tests; everything
     * else must use the default, which only allows public servers.
     */
    resolve?: (url: URL) => Promise<string[]>;

    /**
     * Certificate authority to trust instead of the usual ones, for tests.
     */
    ca?: string;
}

export interface GetResult {
    /**
     * URL that the content is from, after redirects.
     */
    url: string;
    headers: IncomingHttpHeaders;
    body: Uint8Array<ArrayBuffer>;
}

/**
 * Downloads content of an untrusted URL. Only connects to public servers.
 * @throws Error If the URL is not allowed, or downloading fails for any
 * reason, including HTTP error statuses. Message is for the model.
 */
export async function getPublic(
    url: string,
    options: GetOptions,
): Promise<GetResult> {
    const timeout = AbortSignal.timeout(options.timeoutMs);
    const signal = AbortSignal.any([options.signal, timeout]);
    try {
        return await followRedirects(new URL(url), { ...options, signal });
    } catch (e) {
        // What is thrown after an abort depends on what was being done
        options.signal.throwIfAborted();
        if (timeout.aborted) {
            throw new UnreadablePageError(
                `server did not respond in ${options.timeoutMs / 1000} seconds`,
            );
        }
        throw e;
    }
}

async function followRedirects(
    start: URL,
    options: GetOptions,
): Promise<GetResult> {
    const resolve = options.resolve ?? resolvePublic;
    let url = start;
    for (let i = 0; i <= MAX_REDIRECTS; i++) {
        // Every URL must be checked, not only the first one
        const addresses = await abortable(resolve(url), options.signal);
        const response = await connect(url, addresses, options);
        try {
            const { statusCode = 0, headers } = response;
            if (statusCode >= 300 && statusCode < 400 && headers.location) {
                const next = URL.parse(headers.location, url);
                if (!next) {
                    throw new Error('server redirected to an invalid URL');
                }
                options.checkRedirect?.(next);
                url = next;
                continue;
            }
            if (statusCode < 200 || statusCode >= 300) {
                throw new UnreadablePageError(
                    `server responded with HTTP ${statusCode}`,
                );
            }
            options.checkHeaders?.(headers);
            const body = await readBody(response, options);
            return { url: url.href, headers, body };
        } finally {
            response.destroy(); // Don't download the rest, if any
        }
    }
    throw new UnreadablePageError('too many redirects');
}

async function connect(
    url: URL,
    addresses: string[],
    options: GetOptions,
): Promise<IncomingMessage> {
    let error: unknown;
    for (const address of addresses.slice(0, MAX_ADDRESSES)) {
        try {
            return await request(url, address, options);
        } catch (e) {
            options.signal.throwIfAborted();
            error = e; // E.g. no IPv6 connectivity
        }
    }
    throw error;
}

/**
 * Sends a request to given address, no matter what the hostname resolves to.
 * @returns Response, as soon as its headers have been received.
 */
function request(
    url: URL,
    address: string,
    { accept = '*/*', signal, ca }: GetOptions,
): Promise<IncomingMessage> {
    const isHttps = url.protocol === 'https:';
    return new Promise((resolve, reject) => {
        const req = (isHttps ? https : http).request(
            {
                host: address,
                port: url.port || (isHttps ? 443 : 80),
                path: url.pathname + url.search,
                headers: { ...HEADERS, Accept: accept, Host: url.host },
                // Certificate must be for the hostname, not for the address
                servername:
                    isHttps && !isIP(url.hostname) ? url.hostname : undefined,
                rejectUnauthorized: true,
                ca,
                // Connections must not be shared between hosts
                agent: false,
                signal,
            },
            resolve,
        );
        req.on('error', reject);
        req.end();
    });
}

async function readBody(
    response: IncomingMessage,
    { maxBytes, onData, signal }: GetOptions,
): Promise<Uint8Array<ArrayBuffer>> {
    const tooLarge = () =>
        new Error(
            `content is too large; the limit is ${formatByteCount(maxBytes)}`,
        );
    const encoding = response.headers['content-encoding']?.trim().toLowerCase();
    const isEncoded = !!encoding && encoding !== 'identity';
    const length = Number(response.headers['content-length'] ?? Number.NaN);
    if (length > maxBytes) {
        throw tooLarge();
    }

    let stream: Readable = response;
    if (isEncoded) {
        const decoder = createDecoder(encoding);
        response.on('error', (e) => decoder.destroy(e));
        stream = response.pipe(decoder);
    }
    const onAbort = () => stream.destroy(new Error('aborted'));
    signal.addEventListener('abort', onAbort);
    try {
        const chunks: Uint8Array[] = [];
        let size = 0;
        for await (const chunk of stream as AsyncIterable<Uint8Array>) {
            size += chunk.length;
            if (size > maxBytes) {
                throw tooLarge();
            }
            onData?.(chunk.length);
            chunks.push(chunk);
        }
        signal.throwIfAborted();
        if (!isEncoded && size < length) {
            throw new Error('connection was closed before all was downloaded');
        }
        const body = new Uint8Array(size);
        let offset = 0;
        for (const chunk of chunks) {
            body.set(chunk, offset);
            offset += chunk.length;
        }
        return body;
    } finally {
        signal.removeEventListener('abort', onAbort);
        stream.destroy();
    }
}

function createDecoder(encoding: string): Transform {
    switch (encoding) {
        case 'gzip':
        case 'x-gzip':
            return createGunzip();
        case 'deflate':
            return createInflate();
        case 'br':
            return createBrotliDecompress();
        default:
            throw new Error('server used an unsupported content encoding');
    }
}

/**
 * Stops waiting for a promise when a signal is aborted.
 */
function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
    return new Promise((resolve, reject) => {
        const onAbort = () => reject(signal.reason);
        if (signal.aborted) {
            onAbort();
        }
        signal.addEventListener('abort', onAbort);
        promise
            .then(resolve, reject)
            .finally(() => signal.removeEventListener('abort', onAbort));
    });
}
