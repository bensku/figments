import { expect, test } from 'bun:test';
import { formatByteCount } from './bytes';

test('sizes are shown in units of 1024', () => {
    for (const [count, expected] of [
        [0, '0 bytes'],
        [1023, '1023 bytes'],
        [1024, '1 KiB'],
        [1536, '1.5 KiB'],
        [1024 * 1024 - 1, '1 MiB'],
        [1234567, '1.2 MiB'],
        [100 * 1024 * 1024, '100 MiB'],
    ] as const) {
        expect(formatByteCount(count)).toBe(expected);
    }
});
