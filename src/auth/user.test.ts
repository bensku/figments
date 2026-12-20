import { describe, expect, test } from 'bun:test';
import { InvalidId, validateId } from './user';

describe('validateId', () => {
    test('accepts ordinary ids', () => {
        expect(validateId('admin', 'id')).toBe('admin');
        const uuid = crypto.randomUUID();
        expect(validateId(uuid, 'id')).toBe(uuid);
    });

    test.each([
        ['empty', ''],
        ['null', null],
        ['undefined', undefined],
        ['current directory', '.'],
        ['parent directory', '..'],
        ['slash', 'a/b'],
        ['backslash', 'a\\b'],
        ['star', 'a*'],
        ['question mark', 'a?'],
        ['brackets', '[a]'],
        ['braces', '{a,b}'],
        ['negation', '!a'],
        ['null byte', 'a\0'],
    ])('rejects %s', (_name, id) => {
        // These could escape ACL globs or blob paths
        expect(() => validateId(id, 'id')).toThrow(InvalidId);
    });
});
