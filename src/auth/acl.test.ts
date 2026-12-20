import { describe, expect, test } from 'bun:test';
import { AccessDenied, type Action, allows, checkAccess } from './acl';
import type { Session } from './user';

function session(access: Action[]): Session {
    return { user: { id: 'user', displayName: 'User' }, access };
}

describe('checkAccess', () => {
    test('allows exact resource', () => {
        const s = session([{ type: 'read-project', resource: 'p1' }]);
        expect(() =>
            checkAccess(s, [{ type: 'read-project', resource: 'p1' }]),
        ).not.toThrow();
    });

    test('denies other action types on same resource', () => {
        const s = session([{ type: 'read-project', resource: 'p1' }]);
        expect(() =>
            checkAccess(s, [{ type: 'write-project', resource: 'p1' }]),
        ).toThrow(AccessDenied);
    });

    test('denies other resources', () => {
        const s = session([{ type: 'read-project', resource: 'p1' }]);
        expect(() =>
            checkAccess(s, [{ type: 'read-project', resource: 'p2' }]),
        ).toThrow(AccessDenied);
    });

    test('* matches one path segment only', () => {
        const s = session([{ type: 'read-space', resource: 'p1/*' }]);
        expect(allows(s, [{ type: 'read-space', resource: 'p1/s1' }])).toBe(
            true,
        );
        expect(allows(s, [{ type: 'read-space', resource: 'p1/s1/x' }])).toBe(
            false,
        );
        expect(allows(s, [{ type: 'read-space', resource: 'p1' }])).toBe(false);
        expect(allows(s, [{ type: 'read-space', resource: 'p2/s1' }])).toBe(
            false,
        );
        // Project ids are not prefixes of each other
        expect(allows(s, [{ type: 'read-space', resource: 'p10/s1' }])).toBe(
            false,
        );
    });

    test('** matches nested paths', () => {
        const s = session([{ type: 'read-upload', resource: 'p1/**' }]);
        expect(allows(s, [{ type: 'read-upload', resource: 'p1/s1/a' }])).toBe(
            true,
        );
        expect(allows(s, [{ type: 'read-upload', resource: 'p2/s1/a' }])).toBe(
            false,
        );
    });

    test('requires all of the actions', () => {
        const s = session([{ type: 'read-project', resource: 'p1' }]);
        expect(
            allows(s, [
                { type: 'read-project', resource: 'p1' },
                { type: 'write-project', resource: 'p1' },
            ]),
        ).toBe(false);
    });

    test('session without access allows nothing', () => {
        expect(
            allows(session([]), [{ type: 'read-user', resource: 'x' }]),
        ).toBe(false);
    });
});
