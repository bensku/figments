import { expect, test } from 'bun:test';
import {
    isInlineMediaType,
    normalizeMediaType,
    UNKNOWN_MEDIA_TYPE,
} from './media-type';

test('normalizes media types', () => {
    expect(normalizeMediaType('image/png')).toBe('image/png');
    expect(normalizeMediaType('Text/Plain; charset=utf-8')).toBe('text/plain');
    expect(normalizeMediaType('image/svg+xml')).toBe('image/svg+xml');
    for (const bad of [
        '',
        null,
        'png',
        'a/b/c',
        '../x',
        'a/../../etc',
        'a b/c',
    ]) {
        expect(normalizeMediaType(bad)).toBe(UNKNOWN_MEDIA_TYPE);
    }
});

test('allows only script-free types inline', () => {
    expect(isInlineMediaType('image/png')).toBe(true);
    expect(isInlineMediaType('application/pdf')).toBe(true);
    expect(isInlineMediaType('image/svg+xml')).toBe(false);
    expect(isInlineMediaType('text/html')).toBe(false);
    expect(isInlineMediaType(UNKNOWN_MEDIA_TYPE)).toBe(false);
});
