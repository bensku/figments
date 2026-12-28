import { describe, expect, test } from 'bun:test';
import { matchPassage, passages, percentile } from './score';

describe('passages', () => {
    test('splits sentences, lines and omissions', () => {
        expect(
            passages(
                'The first sentence is about metros. The second one tells about trains.\nA line that has no punctuation at all ... and what comes after an omission',
            ),
        ).toEqual([
            'The first sentence is about metros.',
            'The second one tells about trains.',
            'A line that has no punctuation at all',
            'and what comes after an omission',
        ]);
    });

    test('leaves out what is too short or has no words', () => {
        expect(
            passages('Read more\n|------------------|----------------|'),
        ).toEqual([]);
    });
});

describe('matchPassage', () => {
    const page =
        'The **metro** was opened on 2 August 1982 by the president. It has two lines and thirty stations.';

    test('finds verbatim passages despite formatting', () => {
        expect(
            matchPassage('The metro was opened on 2 August 1982', [page]),
        ).toBe('verbatim');
    });

    test('uses the best version of the page', () => {
        expect(
            matchPassage('The metro was opened on 2 August 1982', ['', page]),
        ).toBe('verbatim');
    });

    test('recognizes different formatting', () => {
        expect(
            matchPassage('Limited to 281 terabytes (2<sup>48</sup> bytes)', [
                'It is limited to 281 terabytes (2 <sup>48</sup> bytes).',
            ]),
        ).toBe('formatting');
    });

    test('recognizes stitched passages', () => {
        expect(
            matchPassage(
                'The metro was opened on 2 August 1982, it has two lines and thirty stations',
                [page],
            ),
        ).toBe('similar');
    });

    test('recognizes absent passages', () => {
        expect(
            matchPassage('Tickets can be bought from machines or the app', [
                page,
            ]),
        ).toBe('absent');
    });
});

test('percentile', () => {
    expect(percentile([4, 1, 3, 2], 0.5)).toBe(2);
    expect(percentile([4, 1, 3, 2], 1)).toBe(4);
    expect(percentile([], 0.5)).toBeUndefined();
});
