import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http, { type RequestListener, type Server } from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { UnreadablePageError } from './api';
import { downloadFile, localFetch } from './local';
import { resolvePublic } from './local/address';
import { getPublic } from './local/client';

const signal = new AbortController().signal;
const MIB = 1024 * 1024;

const requests: string[] = [];
const handler: RequestListener = (req, res) => {
    requests.push(`${req.headers.host}${req.url}`);
    const path = req.url ?? '';
    const send = (type: string, body: string | Uint8Array, headers = {}) => {
        res.writeHead(200, { 'Content-Type': type, ...headers });
        res.end(body);
    };
    const redirect = (Location: string) => {
        res.writeHead(302, { Location });
        res.end();
    };
    switch (path) {
        case '/page':
            return send('text/html', '<title>T</title><p>Hello <b>you</b>');
        case '/latin1':
            return send(
                'text/html; charset=iso-8859-1',
                Buffer.from('<p>Hyvää yötä', 'latin1'),
            );
        case '/untyped':
            return res.end('<!doctype html><p>Untyped');
        case '/empty':
            return send('text/html', '<div id=root></div><script>x</script>');
        case '/text':
            return send('text/plain', '# Not <b>HTML</b>');
        case '/pdf':
            return send('application/pdf', '%PDF');
        case '/gzip':
            return send('text/plain', gzipSync('unpacked'), {
                'Content-Encoding': 'gzip',
            });
        case '/bomb':
            return send('text/plain', gzipSync(Buffer.alloc(20 * MIB)), {
                'Content-Encoding': 'gzip',
            });
        case '/endless': {
            // Without Content-Length, so size is not known beforehand
            const write = () => {
                while (!res.destroyed && res.write(Buffer.alloc(64 * 1024)));
            };
            res.on('drain', write);
            return write();
        }
        case '/slow':
            res.write('a');
            return;
        case '/truncated':
            res.writeHead(200, { 'Content-Length': 100 });
            res.write('a');
            setTimeout(() => res.destroy(), 20);
            return;
        case '/relative':
            return redirect('page');
        case '/loop':
            return redirect('/loop');
        case '/to-internal':
            return redirect('http://internal.test/page');
        case '/to-metadata':
            return redirect('http://169.254.169.254/latest/meta-data/');
        case '/to-file':
            return redirect('file:///etc/passwd');
        default:
            res.writeHead(404);
            res.end('<p>Not found');
    }
};

let server: Server;
let origin: string;

beforeAll(async () => {
    server = http.createServer(handler);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    origin = `http://public.test:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
    server.closeAllConnections();
    server.close();
});

/**
 * Like the actual one, but public.test is this machine.
 */
async function resolve(url: URL): Promise<string[]> {
    if (url.hostname === 'public.test') {
        return ['127.0.0.1'];
    }
    if (url.hostname === 'internal.test') {
        return resolvePublic(new URL('http://10.0.0.1/'));
    }
    return resolvePublic(url);
}

const download = (path: string, maxBytes = MIB) =>
    downloadFile(origin + path, maxBytes, signal, { resolve });
const fetchPage = (path: string) =>
    localFetch({ resolve }).fetchPage(origin + path, signal);

describe('downloadFile', () => {
    test('returns original content', async () => {
        const content = await download('/pdf');
        expect(new TextDecoder().decode(content)).toBe('%PDF');
        expect(requests.at(-1)).toBe(`${new URL(origin).host}/pdf`);
    });

    test('unpacks compressed content', async () => {
        const content = await download('/gzip');
        expect(new TextDecoder().decode(content)).toBe('unpacked');
    });

    test('does not connect to internal servers by default', async () => {
        const count = requests.length;
        const { port } = server.address() as AddressInfo;
        for (const host of ['127.0.0.1', 'localhost', '[::ffff:7f00:1]']) {
            await expect(
                downloadFile(`http://${host}/page`, MIB, signal),
            ).rejects.toThrow('is not public');
        }
        await expect(
            downloadFile(`http://127.0.0.1:${port}/page`, MIB, signal),
        ).rejects.toThrow('is not allowed');
        expect(requests).toHaveLength(count);
    });

    test('checks redirects', async () => {
        await expect(download('/to-internal')).rejects.toThrow('not public');
        await expect(download('/to-metadata')).rejects.toThrow('not public');
        await expect(download('/to-file')).rejects.toThrow('only http');
        await expect(download('/loop')).rejects.toThrow('too many redirects');
        expect((await download('/relative')).length).toBeGreaterThan(0);
    });

    test('lets caller deny redirects before they are followed', async () => {
        const count = requests.length;
        const targets: string[] = [];
        await expect(
            downloadFile(`${origin}/relative`, MIB, signal, {
                resolve,
                checkRedirect: (url) => {
                    targets.push(url.href);
                    throw new Error('denied');
                },
            }),
        ).rejects.toThrow('denied');
        expect(targets).toEqual([`${origin}/page`]);
        expect(requests).toHaveLength(count + 1);
    });

    test('lets caller stop when there is too much data', async () => {
        let total = 0;
        await expect(
            downloadFile(`${origin}/endless`, 100 * MIB, signal, {
                resolve,
                onData: (bytes) => {
                    total += bytes;
                    if (total > MIB) {
                        throw new Error('enough');
                    }
                },
            }),
        ).rejects.toThrow('enough');
        expect(total).toBeLessThan(2 * MIB);
    });

    test('limits size, also when it is not known beforehand', async () => {
        for (const path of ['/bomb', '/endless']) {
            await expect(download(path)).rejects.toThrow('too large');
        }
        await expect(download('/page', 5)).rejects.toThrow('too large');
    });

    test('fails if content is incomplete', async () => {
        await expect(download('/truncated')).rejects.toThrow();
    });

    test('fails on HTTP errors', async () => {
        await expect(download('/missing')).rejects.toThrow('HTTP 404');
    });

    test('can be stopped', async () => {
        const options = { maxBytes: MIB, resolve };
        await expect(
            getPublic(`${origin}/slow`, { ...options, timeoutMs: 100, signal }),
        ).rejects.toThrow('did not respond in 0.1 seconds');

        const controller = new AbortController();
        setTimeout(() => controller.abort(new Error('cancelled')), 50);
        await expect(
            getPublic(`${origin}/slow`, {
                ...options,
                timeoutMs: 5000,
                signal: controller.signal,
            }),
        ).rejects.toThrow('cancelled');
    });

    test('waits if there are many others', async () => {
        const all = await Promise.all(
            Array.from({ length: 20 }, () => download('/text')),
        );
        expect(all).toHaveLength(20);
    });
});

describe.skipIf(!Bun.which('openssl'))('HTTPS', () => {
    test('certificate must be for the hostname', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'figments-tls-'));
        const key = join(dir, 'key.pem');
        const cert = join(dir, 'cert.pem');
        await Bun.$`openssl req -x509 -newkey rsa:2048 -nodes -days 2 -keyout ${key} -out ${cert} -subj /CN=good.test -addext subjectAltName=DNS:good.test`.quiet();
        const ca = readFileSync(cert, 'utf8');
        const tls = https.createServer({ key: readFileSync(key), cert: ca });
        tls.on('request', handler);
        await new Promise<void>((done) => tls.listen(0, '127.0.0.1', done));
        try {
            const { port } = tls.address() as AddressInfo;
            const get = (host: string, trusted?: string) =>
                downloadFile(`https://${host}:${port}/text`, MIB, signal, {
                    resolve: async () => ['127.0.0.1'],
                    ca: trusted,
                });
            expect((await get('good.test', ca)).length).toBeGreaterThan(0);
            await expect(get('bad.test', ca)).rejects.toThrow(/altnames/);
            await expect(get('good.test')).rejects.toThrow(/self.signed/);
        } finally {
            tls.closeAllConnections();
            tls.close();
            rmSync(dir, { recursive: true });
        }
    });
});

describe('localFetch', () => {
    test('converts HTML', async () => {
        expect(await fetchPage('/page')).toEqual({
            title: 'T',
            content: '# T\n\nHello **you**',
        });
        expect((await fetchPage('/latin1')).content).toBe('Hyvää yötä');
        expect((await fetchPage('/untyped')).content).toBe('Untyped');
    });

    test('keeps other text as-is', async () => {
        expect((await fetchPage('/text')).content).toBe('# Not <b>HTML</b>');
    });

    test('tells what to do with files and empty pages', async () => {
        await expect(fetchPage('/pdf')).rejects.toThrow('use download tool');
        await expect(fetchPage('/empty')).rejects.toThrow('JavaScript');
    });

    test('tells if another provider may try to read the page', async () => {
        const isUnreadable = (path: string) =>
            fetchPage(path).then(
                () => undefined,
                (e) => e instanceof UnreadablePageError,
            );
        for (const path of ['/pdf', '/empty', '/missing', '/loop']) {
            expect([path, await isUnreadable(path)]).toEqual([path, true]);
        }
        // These might be secret
        for (const path of ['/to-internal', '/to-metadata', '/to-file']) {
            expect([path, await isUnreadable(path)]).toEqual([path, false]);
        }
    });
});
