import { describe, expect, test } from 'bun:test';
import { AccessDenied } from './acl';
import { checkSameOrigin, getShareToken } from './hook';

function request(
    headers: Record<string, string>,
    url = 'http://figments.test/api',
) {
    return new Request(url, { headers: { host: 'figments.test', ...headers } });
}

describe('checkSameOrigin', () => {
    test.each([
        ['requests not from browsers', {}],
        ['same-origin fetch metadata', { 'sec-fetch-site': 'same-origin' }],
        ['URLs opened by user', { 'sec-fetch-site': 'none' }],
        ['Origin matching Host', { origin: 'http://figments.test' }],
        [
            'Origin matching forwarded host',
            {
                host: 'backend:3000',
                'x-forwarded-host': 'figments.test',
                origin: 'https://figments.test',
            },
        ],
    ])('allows %s', (_name, headers) => {
        expect(() => checkSameOrigin(request(headers))).not.toThrow();
    });

    test.each([
        ['cross-site requests', { 'sec-fetch-site': 'cross-site' }],
        // e.g. another app on a subdomain
        ['same-site requests', { 'sec-fetch-site': 'same-site' }],
        ['foreign Origin', { origin: 'https://evil.test' }],
        ['opaque Origin', { origin: 'null' }],
        ['Origin with other port', { origin: 'http://figments.test:8080' }],
    ])('rejects %s', (_name, headers) => {
        expect(() => checkSameOrigin(request(headers))).toThrow(AccessDenied);
    });

    test('fetch metadata takes precedence over Origin', () => {
        // Browsers that send fetch metadata are trusted with it
        expect(() =>
            checkSameOrigin(
                request({
                    'sec-fetch-site': 'cross-site',
                    origin: 'http://figments.test',
                }),
            ),
        ).toThrow(AccessDenied);
    });
});

describe('getShareToken', () => {
    test('reads header', () => {
        expect(getShareToken(request({ 'figments-share-token': 'p.t' }))).toBe(
            'p.t',
        );
    });

    test('reads query parameter, for WebSockets', () => {
        expect(
            getShareToken(
                request({}, 'http://figments.test/ws?shareToken=p.t'),
            ),
        ).toBe('p.t');
    });

    test('returns null without token', () => {
        expect(getShareToken(request({}))).toBeNull();
    });
});
