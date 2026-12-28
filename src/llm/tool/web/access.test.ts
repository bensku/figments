import { describe, expect, test } from 'bun:test';
import { getKey, upsert } from '@bensku/y-query';
import * as Y from 'yjs';
import { NodeTable } from '@/tables/node';
import { SourceStore } from '../../cite/sources';
import { keepReferences } from '../../references';
import { FragmentWriter } from '../../writer';
import { toolCallLogger } from '../log';
import { conversationWebAccess, WebAccess } from './access';

const OPTIONS = {
    trustedHosts: ['trusted.example', '*.wiki.example'],
    maxRequests: 100,
};

function isAllowed(access: WebAccess, url: string): boolean {
    try {
        access.request(url);
        return true;
    } catch (e) {
        expect(String(e)).toContain('allowed');
        return false;
    }
}

function givenByUser(text: string): WebAccess {
    const access = new WebAccess(OPTIONS);
    access.addUserText(text);
    return access;
}

function givenByPage(content: string): WebAccess {
    const access = new WebAccess(OPTIONS);
    access.addLinks(content);
    return access;
}

describe('given URLs', () => {
    test('are allowed, but not others from the same host', () => {
        const access = givenByUser('See https://a.example/b/c?d=1#e');
        expect(isAllowed(access, 'https://a.example/b/c?d=1')).toBe(true);
        for (const url of [
            'https://a.example/b/c?d=secret',
            'https://a.example/b/c?d=1&e=secret',
            'https://a.example/b/c/secret',
            'https://a.example/b/secret',
            'https://a.example/secret',
            'https://a.example/b/%63?d=1',
            'https://secret.a.example/b/c?d=1',
            'https://a.example:8443/b/c?d=1',
            'https://other.example/',
        ]) {
            expect([url, isAllowed(access, url)]).toEqual([url, false]);
        }
    });

    test('can have simple variations', () => {
        const access = givenByUser('http://www.a.example/b/c/?d=1');
        for (const url of [
            'https://www.a.example/b/c/?d=1',
            'http://a.example/b/c?d=1',
            'https://a.example/b/c',
            'https://a.example/b/',
            'https://a.example',
        ]) {
            expect([url, isAllowed(access, url)]).toEqual([url, true]);
        }
        // Not from https to http, and not so that data could be hidden
        const secure = givenByUser('https://a.example/bcd');
        expect(isAllowed(secure, 'http://a.example/bcd')).toBe(false);
        expect(isAllowed(secure, 'https://a.example/bc')).toBe(false);
        expect(isAllowed(secure, 'https://a.example/bcd////')).toBe(false);
    });

    test('are requested without parts that are not checked', () => {
        const access = givenByUser('https://a.example/b');
        expect(access.request('https://a.example/b#secret').url).toBe(
            'https://a.example/b',
        );
        expect(isAllowed(access, 'https://secret@a.example/b')).toBe(false);
        expect(isAllowed(access, 'https://x:secret@a.example/b')).toBe(false);
    });

    test('are found from Markdown', () => {
        const access = givenByPage(
            [
                '[a](https://a.example/1)[b](https://a.example/2), https://a.example/3.',
                '[![img](https://a.example/4)](https://a.example/5)',
                '[https://a.example/6](https://a.example/7)',
                '(see https://a.example/8_(film)) **https://a.example/9**',
                'https://a.example/10\\_x | <https://a.example/11>',
                '[a](https://a.example/14)\\[21] [a](https://a.example/15),b',
                '`https://a.example/12` "https://a.example/13?a=1&b=2"',
            ].join('\n'),
        );
        for (const path of [
            ...['1', '2', '3', '4', '5', '6', '7', '8_(film)', '9'],
            ...['10_x', '11', '12', '13?a=1&b=2', '14', '15'],
        ]) {
            const url = `https://a.example/${path}`;
            expect([url, isAllowed(access, url)]).toEqual([url, true]);
        }
    });

    test('may lack https:// only if they are from the user', () => {
        const text = 'Compare a.example/b, www.c.example and me@mail.example.';
        const access = givenByUser(text);
        expect(isAllowed(access, 'https://a.example/b')).toBe(true);
        expect(isAllowed(access, 'https://www.c.example/')).toBe(true);
        expect(isAllowed(access, 'https://mail.example/')).toBe(false);
        expect(isAllowed(givenByPage(text), 'https://a.example/b')).toBe(false);
    });

    test('are found quickly even from hostile text', () => {
        const start = performance.now();
        for (const text of [
            `https://a.example/${')'.repeat(1_000_000)}`,
            'https://'.repeat(200_000),
            'a.'.repeat(500_000),
            'a'.repeat(1_000_000),
            `https://a.example/${'('.repeat(2000)}${')'.repeat(2000)} `.repeat(
                20,
            ),
        ]) {
            givenByUser(text);
        }
        expect(performance.now() - start).toBeLessThan(3000);
    });
});

describe('trusted hosts', () => {
    const access = new WebAccess(OPTIONS);

    test('allow all URLs', () => {
        expect(isAllowed(access, 'https://trusted.example/any?q=1')).toBe(true);
        expect(isAllowed(access, 'https://en.wiki.example/any')).toBe(true);
        for (const url of [
            'http://trusted.example/',
            'https://trusted.example:8443/',
            'https://sub.trusted.example/',
            'https://trusted.example.evil.example/',
            'https://eviltrusted.example/',
            'https://evilwiki.example/',
        ]) {
            expect([url, isAllowed(access, url)]).toEqual([url, false]);
        }
    });

    test('are not a way to get other URLs allowed', () => {
        const url =
            'https://trusted.example/search?q=https://evil.example/secret';
        const { canLearn, checkRedirect } = access.request(url);
        expect(canLearn).toBe(false);
        const redirect = (to: string) => () => checkRedirect?.(new URL(to));
        expect(redirect('https://evil.example/secret')).toThrow('not allowed');
        expect(redirect('https://en.wiki.example/')).not.toThrow();
    });

    test('are like others if URL was given', () => {
        const access = givenByUser('https://trusted.example/a');
        const allowed = access.request('https://trusted.example/a');
        expect(allowed.canLearn).toBe(true);
        expect(allowed.checkRedirect).toBeUndefined();
    });
});

test('requests and downloads are limited', () => {
    const access = new WebAccess({ ...OPTIONS, maxRequests: 2 });
    // Requests that are not made are not counted
    expect(isAllowed(access, 'https://a.example/')).toBe(false);
    access.countRequest();
    access.request('https://trusted.example/');
    expect(() => access.countRequest()).toThrow('limit of 2 web requests');
    expect(() => access.request('https://trusted.example/')).toThrow('limit');

    access.countDownload(300 * 1024 * 1024);
    expect(() => access.countDownload(1)).toThrow('limit of 300 MiB');
});

function writeText(writer: FragmentWriter, text: string): void {
    const { data } = writer.fragment({ type: 'text', text: new Y.Text() });
    if (data.type === 'text') {
        data.text.insert(0, text);
    }
}

test('links that a reply mentions are found', () => {
    const access = givenByPage(
        '[a](https://a.example/1) [b](https://b.example/2?x=1) [c](https://c.example/3)',
    );
    const text =
        '1. [A](https://a.example/1#top)\n2. b.example/2?x=1, [made up](https://a.example/secret) or https://trusted.example/secret';
    // Nothing new could have been found without requests
    expect(access.mentionedLinks(text)).toEqual([]);
    access.countRequest();
    expect(access.mentionedLinks(text)).toEqual([
        'https://a.example/1',
        'https://b.example/2?x=1',
    ]);
});

test('URLs are remembered from earlier replies', () => {
    const doc = new Y.Doc();
    const addNode = (key: string, parentId: string, role: 'user' | 'llm') => {
        upsert(doc, NodeTable, {
            key,
            parentId,
            role,
            createdAt: 0,
            author: 'default',
            summary: '',
            completed: true,
        });
        // biome-ignore lint/style/noNonNullAssertion: we just created this
        return getKey(doc, NodeTable, key)!;
    };
    const user = new FragmentWriter(doc, addNode('1', 'root', 'user'), 'main');
    writeText(user, 'Read https://user.example/page');

    const replyNode = addNode('2', '1', 'llm');
    const reply = new FragmentWriter(doc, replyNode, 'main');
    const log = toolCallLogger(reply);
    const call = (
        toolName: string,
        input: string,
        output: unknown,
        parentId?: string,
    ) => {
        const callId = crypto.randomUUID();
        log({ type: 'start', callId, toolName, input, parentId, time: 0 });
        log({ type: 'end', callId, output, time: 0 });
    };
    const result = { title: 'T', url: 'https://found.example/', excerpts: [] };
    call('webSearch', 'q', [result], 'js');
    const long = 'x'.repeat(20_000);
    // These are not stored with the page
    const lateLinks = '[c](https://link.example/c) [d](https://link.example/d)';
    const longResults = [
        { ...result, url: 'https://long.example/', excerpts: [long] },
    ];
    call('webSearch', 'q', longResults, 'js');
    call(
        'webFetch',
        'https://user.example/page',
        `[a](https://link.example/a)\nhttps://link.example/b\n${long}\n${lateLinks}`,
        'js',
    );
    call(
        'webFetch',
        'https://trusted.example/?q=1',
        'https://echo.example/secret',
        'js',
    );
    // Written by the model or its code
    call('js', 'code', 'https://output.example/secret');
    call('echo', 'x', 'https://tool.example/secret', 'js');
    writeText(reply, 'https://model.example/secret');
    writeText(reply, '1. https://link.example/c[^k7f2]');
    const replyAccess = givenByPage(lateLinks);
    replyAccess.countRequest();
    keepReferences(doc, replyNode, reply, new SourceStore(), replyAccess);

    addNode('3', '2', 'user');
    const access = conversationWebAccess(
        doc,
        addNode('4', '3', 'llm'),
        OPTIONS,
        ['Use prompt.example'],
    );
    const allowed = (url: string) => isAllowed(access, `https://${url}`);
    for (const url of [
        'user.example/page',
        'found.example',
        'long.example',
        'link.example/a',
        'link.example/b',
        'link.example/c',
        'prompt.example',
    ]) {
        expect([url, allowed(url)]).toEqual([url, true]);
    }
    expect(allowed('link.example/d')).toBe(false); // Not mentioned
    for (const url of ['echo', 'output', 'tool', 'model']) {
        expect([url, allowed(`${url}.example/secret`)]).toEqual([url, false]);
    }
});
