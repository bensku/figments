import type { Case } from './cases';
import type { CitationFormat } from './formats';

/**
 * What was found from an answer. Each fact has a value that can be found from
 * the text, so we know which citation it should have.
 */
export interface Score {
    /** Facts that the answer has. The next four add up to this. */
    facts: number;
    /** Facts whose own citation is right after them. */
    correct: number;
    /**
     * Facts whose own citation is on the same line (paragraph, list item or
     * table row), but not right after them.
     */
    misplaced: number;
    /**
     * Facts that are followed by a citation of something that the text before
     * it doesn't mention, i.e. the model probably mixed up ids.
     */
    wrong: number;
    /**
     * Facts without citations. This includes sentences with several facts,
     * if citations after them support only some of the facts.
     */
    missing: number;

    /** Citations in the answer. */
    citations: number;
    /** Citations with an id that does not exist. */
    invalid: number;
    /**
     * Citations on a line that has none of the values from their quote. Not
     * always errors, e.g. if the model writes a list of sources after a table.
     */
    stray: number;
    /** Failed attempts to write a citation. */
    malformed: number;
    /** Footnote-like definitions, which the model was told not to write. */
    definitions: number;

    /** Facts that the user asked for, but the answer doesn't have. */
    omitted: number;
}

type Outcome = 'correct' | 'misplaced' | 'wrong' | 'missing';
const BEST_FIRST: Outcome[] = ['correct', 'misplaced', 'wrong', 'missing'];

/**
 * Finds numbers from text, without thousands separators.
 */
function findNumbers(text: string): { value: string; start: number }[] {
    return [...text.matchAll(/\d+(?:[,.'\u00a0\u202f]\d+)*/g)].map((match) => ({
        value: normalizeNumber(match[0]),
        start: match.index,
    }));
}

function normalizeNumber(number: string): string {
    return number.replace(/[,'\u00a0\u202f](?=\d{3}(?!\d))/g, '');
}

export function scoreAnswer(
    answer: string,
    testCase: Case,
    ids: string[],
    format: CitationFormat,
): Score {
    const { facts, requested } = testCase;
    // A quote may also mention another fact, e.g. value of previous year
    const supports = new Map(
        facts.map(({ quote }, i) => [
            ids[i] ?? '',
            new Set(findNumbers(quote).map(({ value }) => value)),
        ]),
    );
    const values = facts.map(({ value }) => normalizeNumber(value));

    const score: Score = {
        facts: 0,
        correct: 0,
        misplaced: 0,
        wrong: 0,
        missing: 0,
        citations: 0,
        invalid: 0,
        stray: 0,
        malformed: 0,
        definitions: 0,
        omitted: 0,
    };
    const outcomes = new Map<string, Outcome>();

    for (const line of answer.split('\n')) {
        const markers = format.find(line, ids);
        // Definition, e.g. [^1]: Something
        if (markers[0]?.start === 0 && line[markers[0].end] === ':') {
            score.definitions++;
            continue;
        }

        // Without markers, but with everything else where it was
        let text = line;
        for (const { start, end } of markers) {
            text =
                text.slice(0, start) +
                '\0'.repeat(end - start) +
                text.slice(end);
        }
        score.malformed += format.findMalformed(
            text.replaceAll('\0', ''),
            ids,
        ).length;

        const mentions = findNumbers(text).filter(({ value }) =>
            values.includes(value),
        );
        const lineIds = markers.flatMap((marker) => marker.ids);
        const isSupported = (value: string, by: string[]) =>
            by.some((id) => supports.get(id)?.has(value));

        for (const id of lineIds) {
            score.citations++;
            const supported = supports.get(id);
            if (!supported) {
                score.invalid++;
            } else if (!mentions.some(({ value }) => supported.has(value))) {
                score.stray++;
            }
        }

        for (const { value, start } of mentions) {
            const cited = citationsAfter(text, start, markers);
            const mixedUp = cited.ids.some(
                (id) =>
                    supports.has(id) &&
                    !mentions.some(
                        (other) =>
                            other.start >= cited.textStart &&
                            other.start < cited.textEnd &&
                            isSupported(other.value, [id]),
                    ),
            );
            const outcome: Outcome = isSupported(value, cited.ids)
                ? 'correct'
                : isSupported(value, lineIds)
                  ? 'misplaced'
                  : mixedUp
                    ? 'wrong'
                    : 'missing';
            // If a fact is repeated, it doesn't need a citation every time
            const previous = outcomes.get(value) ?? 'missing';
            outcomes.set(
                value,
                BEST_FIRST.indexOf(outcome) < BEST_FIRST.indexOf(previous)
                    ? outcome
                    : previous,
            );
        }
    }

    for (const outcome of outcomes.values()) {
        score.facts++;
        score[outcome]++;
    }
    score.omitted = requested.filter(
        (i) => !outcomes.has(values[i] ?? ''),
    ).length;
    return score;
}

/**
 * Gets the group of citations that next follows a position on a line, unless
 * a table cell ends before it.
 * @returns Ids of the citations, and location of text between them and the
 * previous citation, i.e. what they are for.
 */
function citationsAfter(
    text: string,
    position: number,
    markers: { ids: string[]; start: number; end: number }[],
): { ids: string[]; textStart: number; textEnd: number } {
    const ids: string[] = [];
    let textStart = 0;
    let textEnd = 0;
    let previousEnd: number | undefined;
    for (const marker of markers) {
        if (marker.start < position) {
            textStart = marker.end;
            continue;
        }
        const between = text.slice(previousEnd ?? position, marker.start);
        if (
            previousEnd === undefined
                ? between.includes('|')
                : /\S/.test(between.replace(/,/g, ''))
        ) {
            break;
        }
        if (previousEnd === undefined) {
            textEnd = marker.start;
        }
        ids.push(...marker.ids);
        previousEnd = marker.end;
    }
    return { ids, textStart, textEnd };
}
