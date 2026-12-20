import { describe, expect, spyOn, test } from 'bun:test';
import z from 'zod';
import { AccessDenied } from '@/auth/acl';
import { NotAuthenticated } from '@/auth/hook';
import { InvalidId } from '@/auth/user';
import { api, HttpError, readJson } from './http';

describe('api', () => {
    const respond = async (error: unknown) => {
        // Expected failures are logged as warnings
        const warn = spyOn(console, 'warn').mockImplementation(() => {});
        try {
            return await api(async () => {
                throw error;
            })(new Request('http://figments.test/api/test'));
        } finally {
            warn.mockRestore();
        }
    };

    test.each([
        ['HttpError', new HttpError(409, 'conflict'), 409],
        ['NotAuthenticated', new NotAuthenticated(), 401],
        ['AccessDenied', new AccessDenied(), 403],
        ['InvalidId', new InvalidId('invalid id'), 400],
        ['invalid body', z.object({ a: z.string() }).safeParse({}).error, 400],
        ['invalid JSON', new SyntaxError('bad JSON'), 400],
    ])('maps %s to status', async (_name, error, status) => {
        const res = await respond(error);
        expect(res.status).toBe(status);
        expect(await res.json()).toHaveProperty('error');
    });

    test('hides details of unexpected errors', async () => {
        const log = spyOn(console, 'error').mockImplementation(() => {});
        try {
            const res = await respond(new Error('secret details'));
            expect(res.status).toBe(500);
            expect(await res.text()).not.toContain('secret details');
        } finally {
            log.mockRestore();
        }
    });

    test('passes successful responses through', async () => {
        const res = await api(async () => new Response('ok'))(
            new Request('http://figments.test/api/test'),
        );
        expect(await res.text()).toBe('ok');
    });
});

describe('readJson', () => {
    const schema = z.object({ name: z.string() });
    const post = (contentType: string, body: string) =>
        new Request('http://figments.test/api/test', {
            method: 'POST',
            headers: { 'content-type': contentType },
            body,
        });

    test('parses JSON body', async () => {
        expect(
            await readJson(
                post('application/json; charset=utf-8', '{"name":"x"}'),
                schema,
            ),
        ).toEqual({ name: 'x' });
    });

    test.each([
        'text/plain',
        'application/x-www-form-urlencoded',
        'multipart/form-data',
    ])('rejects %s, which other sites can send', async (type) => {
        // Browsers send these cross-origin without CORS preflight
        const promise = readJson(post(type, '{"name":"x"}'), schema);
        await expect(promise).rejects.toBeInstanceOf(HttpError);
        await expect(promise).rejects.toHaveProperty('status', 415);
    });
});
