import { describe, expect, test } from 'bun:test';
import { type Case, createCase, LEVELS } from './cases';
import {
    BASELINE,
    convertInstructions,
    FORMATS,
    LENIENT_FORMATS,
} from './formats';
import { createPrompt } from './prompt';
import { type Score, scoreAnswer } from './score';

const CASE: Case = {
    id: 'normal-0',
    level: 'normal',
    style: 'prose',
    seed: 0,
    facts: [
        ['2022', '100.5', 'A had 100.5 in 2022.'],
        ['2023', '200.5', 'A had 200.5 in 2023, compared to 100.5.'],
        ['2023', '3,418', 'B had 3,418 in 2023.'],
    ].map(([year, value, quote]) => ({
        company: 'A',
        metric: 'revenue',
        year: Number(year),
        value: value as string,
        quote: quote as string,
    })),
    earlier: 0,
    requested: [0, 1, 2],
    question: '',
};
const IDS = ['a2a2', 'b2b2', 'c2c2'];

function score(answer: string): Partial<Score> {
    const all = scoreAnswer(answer, CASE, IDS, BASELINE);
    return Object.fromEntries(
        Object.entries(all).filter(([, count]) => count > 0),
    );
}

describe('scoreAnswer', () => {
    test('accepts correct citations', () => {
        const correct = { facts: 3, correct: 3, citations: 3 };
        expect(
            score('It had 100.5[^a2a2], then 200.5.[^b2b2] B: 3418 [^c2c2]'),
        ).toEqual(correct);
        expect(
            score('From 100.5 to 200.5.[^a2a2][^b2b2]\n- B: 3,418[^c2c2]'),
        ).toEqual(correct);
        expect(
            score('| 100.5[^a2a2] | 200.5[^b2b2] |\n| **3,418**[^c2c2] |'),
        ).toEqual(correct);
    });

    test('accepts quotes that mention several facts', () => {
        expect(score('From 100.5 to 200.5.[^b2b2]')).toEqual({
            facts: 2,
            correct: 2,
            citations: 1,
            omitted: 1,
        });
    });

    test('repeated facts need a citation only once', () => {
        expect(score('200.5[^b2b2]\n\nAs said, 200.5.')).toEqual({
            facts: 1,
            correct: 1,
            citations: 1,
            omitted: 2,
        });
    });

    test('finds wrong citations', () => {
        expect(score('100.5[^c2c2], 200.5[^b2b2], 3,418[^a2a2]')).toMatchObject(
            // Own citations of the wrong ones are on the same line
            { correct: 1, misplaced: 2 },
        );
        expect(score('B had 3,418.[^b2b2]')).toEqual({
            facts: 1,
            wrong: 1,
            citations: 1,
            stray: 1,
            omitted: 2,
        });
        expect(score('B had 3,418.[^d2d2]')).toMatchObject({
            missing: 1,
            invalid: 1,
        });
    });

    test('tells incomplete citations from wrong ones', () => {
        expect(score('B had 3,418, and A 200.5.[^b2b2]')).toMatchObject({
            correct: 1,
            missing: 1,
        });
        expect(score('B had 3,418, and A 200.5.[^a2a2]')).toMatchObject({
            wrong: 2,
        });
    });

    test('finds missing and misplaced citations', () => {
        expect(score('A[^a2a2] had 100.5')).toMatchObject({ misplaced: 1 });
        expect(score('| 100.5 | 200.5[^b2b2] |')).toMatchObject({
            // Quote of 200.5 mentions the other one, too
            misplaced: 1,
            correct: 1,
        });
        expect(score('| 3,418 | 200.5[^b2b2] |')).toMatchObject({
            missing: 1,
            correct: 1,
        });
    });

    test('finds malformed citations and definitions', () => {
        expect(score('100.5[a2a2] 200.5[^b2b2, ^a2a2]')).toMatchObject({
            malformed: 2,
            missing: 2,
        });
        expect(
            score('100.5 (a2a2), 200.5 (quote b2b2) (or not)'),
        ).toMatchObject({ malformed: 2, missing: 2 });
        expect(score('100.5[^a2a2]\n\n[^a2a2]: 200.5')).toMatchObject({
            facts: 1,
            correct: 1,
            definitions: 1,
        });
    });
});

test('formats find what they write, and nothing else', () => {
    for (const format of FORMATS) {
        const ids = format.ids(60, 1);
        expect(new Set(ids).size).toBe(60);
        const text = `x${ids.map((id) => format.marker(id)).join(' ')}`;
        const found = format.find(text, ids);
        expect(found.flatMap((marker) => marker.ids)).toEqual(ids);
        expect(format.findMalformed('In [2023](x), it [did] 1.', ids)).toEqual(
            [],
        );
        // Marker that lost its last character
        const broken = format.marker(ids[0] ?? '').slice(0, -1);
        expect(format.find(broken, ids)).toEqual([]);
        expect(format.findMalformed(broken, ids)).toHaveLength(1);
    }
});

test('lenient formats accept common mistakes', () => {
    const known = ['k7f2', 'm3x8', 'b2b2', 'c2c2', 'd2d2', 'e2e2'];
    known.push('1', '2', '3', '4', '5', '6');
    const find = (name: string, text: string) =>
        LENIENT_FORMATS.get(name)
            ?.find(text, known)
            .flatMap((marker) => marker.ids);
    const mistakes =
        'a[^k7f2] b[m3x8] c(b2b2) d[^c2c2, ^d2d2] (e2e2) [^z9z9] [z9z9]';
    expect(find('random-footnote', mistakes)).toEqual([
        ...['k7f2', 'm3x8', 'b2b2', 'c2c2', 'd2d2', 'e2e2', 'z9z9'],
    ]);
    expect(
        find('number-footnote', '[^1] [2] [3, 4] (5) [2023] [6](x)'),
    ).toEqual(['1', '2', '3', '4']);
});

test('perfect answers to all cases get a perfect score', () => {
    for (const level of LEVELS) {
        for (let i = 0; i < 40; i++) {
            const testCase = createCase(level, i);
            expect(createCase(level, i)).toEqual(testCase);
            const { facts, requested, earlier } = testCase;
            expect(new Set(facts.map((fact) => fact.value)).size).toBe(
                facts.length,
            );
            expect(earlier > 0).toBe(testCase.earlierQuestion !== undefined);
            for (const format of FORMATS) {
                const { ids, quotes } = createPrompt(testCase, format);
                for (const { quote } of facts.slice(earlier)) {
                    expect(quotes).toContain(quote);
                }
                const answer = requested
                    .map(
                        (j) =>
                            `- ${facts[j]?.year}: ${facts[j]?.value}${format.marker(ids[j] ?? '')}`,
                    )
                    .join('\n');
                const n = requested.length;
                expect(scoreAnswer(answer, testCase, ids, format)).toEqual({
                    facts: n,
                    correct: n,
                    misplaced: 0,
                    wrong: 0,
                    missing: 0,
                    citations: n,
                    invalid: 0,
                    stray: 0,
                    malformed: 0,
                    definitions: 0,
                    omitted: 0,
                });
            }
        }
    }
});

test('instructions are converted to other formats', () => {
    const text = 'One.[^k7f2] Two.[^m3x8]';
    expect(convertInstructions(text, BASELINE)).toBe(text);
    expect(
        FORMATS.slice(1).map((format) => {
            const converted = convertInstructions(text, format);
            return [
                converted.includes('[^k7f2]'),
                format.find(converted, []).length,
            ];
        }),
    ).toEqual([
        [false, 2],
        [false, 2],
        [false, 2],
    ]);
});
