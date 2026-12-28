import { describe, expect, test } from 'bun:test';
import { findQuote } from './quote';

describe('findQuote', () => {
    test('returns the quote as it is on the page', () => {
        const page = 'Before. Consumer Prices rose 1.8% in November. After.';
        expect(findQuote(page, 'consumer prices rose 1.8%')).toBe(
            'Consumer Prices rose 1.8%',
        );
        expect(findQuote(page, 'consumer prices rose 1.9%')).toBeUndefined();
        expect(findQuote(page, '')).toBeUndefined();
    });

    test('ignores formatting, on either side', () => {
        const plain = 'The new model is 20% faster than before, they said.';
        const pages = [
            'The **new model** is _20% faster_ than\nbefore, they said.',
            'The [new model](https://example.com/a_(b) "Title") is 20% faster than before, they said.',
            'The new model[1] is 20% faster[[2]](https://example.com#cite-2) than before,\\[3\\] they said.',
            '> The new model is 20% faster than before, they said.',
            'The new model ![icon](x.png)is `20%` faster than before, they said\\.',
        ];
        for (const page of pages) {
            const found = findQuote(`# Title\n\n${page}\n\nMore`, plain);
            expect(found?.replaceAll('_', '')).toBe(plain);
            expect(findQuote(plain, page)).toBe(plain);
        }
    });

    test('ignores typographic differences', () => {
        expect(
            findQuote('It’s “fine” – mostly…', 'It\'s "fine" - mostly...'),
        ).toBe('It’s “fine” – mostly…');
        expect(
            findQuote('soft\u00adware is\u00a0good', 'software is good'),
        ).toBe('soft\u00adware is\u00a0good'.replace('\u00a0', ' '));
    });

    test('ignores how tables are formatted', () => {
        const table =
            '| Company | 2022 | 2023 |\n|---|:--:|---|\n| Velmora | 6,804 | **6,464** |';
        const flat = 'Company\n\n2022\n\n2023\n\nVelmora\n\n6,804\n\n6,464';
        for (const quote of [
            '| Velmora | 6,804 | 6,464 |',
            '|Velmora|6,804|6,464|',
            'Velmora 6,804 6,464',
        ]) {
            expect(findQuote(table, quote)).toBe('Velmora | 6,804 | 6,464');
            expect(findQuote(flat, quote)).toBe('Velmora 6,804 6,464');
        }
        expect(findQuote(flat, table)).toBe(
            'Company 2022 2023 Velmora 6,804 6,464',
        );
        // Cells must still be next to each other
        expect(findQuote(table, '| Velmora | 6,464 |')).toBeUndefined();
    });

    test('includes entire words and numbers', () => {
        expect(findQuote('Prices rose 1.85% today', 'prices rose 1.8')).toBe(
            'Prices rose 1.85',
        );
        expect(findQuote('Prices rose 1.85% today', 'prices rose 1')).toBe(
            'Prices rose 1.85',
        );
        expect(findQuote('It cost 12,500 euros', '500 euros')).toBe(
            '12,500 euros',
        );
        expect(findQuote('It is unlikely to work.', 'likely to work')).toBe(
            'unlikely to work',
        );
        // But not more than that
        expect(findQuote('It rose by 5. 6 did not.', 'rose by 5')).toBe(
            'rose by 5',
        );
    });

    test('includes minus sign of a number', () => {
        for (const [page, quote, expected] of [
            ['Growth was -1.8% in May', '1.8% in May', '-1.8% in May'],
            ['Growth was −1.8% in May', '8% in May', '−1.8% in May'],
            ['-1.8% in May', '1.8% in May', '-1.8% in May'],
            ['Profit (-$5 million)', '$5 million', '-$5 million'],
            ['| Growth | **-1.8%** |', '1.8%', '-1.8%'],
            // These are not negative
            ['Growth of 1.5-1.8% in May', '1.8% in May', '1.8% in May'],
            ['Growth of 5%–10% in May', '10% in May', '10% in May'],
            ['Cases of COVID-19 in May', '19 in May', '19 in May'],
            ['- 1.8% in May', '1.8% in May', '1.8% in May'],
        ] as const) {
            expect(findQuote(page, quote)).toBe(expected);
        }
    });

    test('keeps characters that affect meaning', () => {
        expect(findQuote('a rate of ~5 * 3 > 10 [sic]', 'rate of ~5 * 3')).toBe(
            'rate of ~5 * 3',
        );
        expect(findQuote('x > 10 [sic] here', 'x > 10 [sic]')).toBe(
            'x > 10 [sic]',
        );
    });

    test('handles hostile pages in reasonable time', () => {
        const n = 100_000;
        const start = performance.now();
        for (const part of [
            '[',
            '[a](',
            '![',
            '[a](b "',
            '*a ',
            '[[1',
            '\n ',
            '((',
            '\\[1',
            '|-',
            '| ',
        ]) {
            findQuote(part.repeat(n), 'not on this page');
        }
        expect(performance.now() - start).toBeLessThan(2000);
    });
});
