import { findCitationMarkers, newCitationId } from '@/llm/cite/marker';
import { seededRandom } from './random';

/**
 * Citation marker in text that a model wrote.
 */
export interface Marker {
    ids: string[];
    start: number;
    end: number;
}

/**
 * How citations are written. Formats are combinations of what ids look like
 * and what is around them, so that effects of the two can be told apart.
 */
export interface CitationFormat {
    name: string;

    /**
     * Creates ids of a case.
     * @param count How many are needed.
     * @param seed Seed of the case.
     */
    ids(count: number, seed: number): string[];

    /**
     * Writes a citation like a model should.
     */
    marker(id: string): string;

    /**
     * Finds markers. Those that are correctly written are included even if
     * their ids don't exist.
     * @param known Ids that exist.
     */
    find(text: string, known: string[]): Marker[];

    /**
     * Finds failed attempts to write a marker, from text that correctly
     * written markers have been removed from.
     * @param ids Ids that exist.
     */
    findMalformed(text: string, ids: string[]): string[];
}

type Ids = Pick<CitationFormat, 'ids'> & { pattern: string };

const RANDOM_IDS: Ids = {
    ids(count, seed) {
        const random = seededRandom(seed);
        const used = new Set<string>();
        while (used.size < count) {
            used.add(newCitationId((id) => used.has(id), random));
        }
        return [...used];
    },
    pattern: String.raw`[a-z]\d[a-z]\d`,
};

const NUMBER_IDS: Ids = {
    ids: (count) => Array.from({ length: count }, (_, i) => String(i + 1)),
    pattern: String.raw`\d{1,3}`,
};

// Markers that OpenAI recommends, because their models are trained on similar
// https://developers.openai.com/api/docs/guides/citation-formatting
const START = '\ue200';
const DELIMITER = '\ue202';
const STOP = '\ue201';

function matches(text: string, regex: RegExp): string[] {
    return [...text.matchAll(regex)].map((match) => match[0]);
}

function footnoteFormat(name: string, ids: Ids): CitationFormat {
    const regex = new RegExp(String.raw`\[\^(${ids.pattern})\]`, 'g');
    return {
        name,
        ids: ids.ids,
        marker: (id) => `[^${id}]`,
        find: (text) =>
            [...text.matchAll(regex)].map((match) => ({
                ids: [match[1] ?? ''],
                start: match.index,
                end: match.index + match[0].length,
            })),
        findMalformed: (text, known) => [
            ...matches(text, /\[\^[^\]\n]{0,60}\]?/g),
            // Without ^, e.g. [k7f2], (1, 2) or (quote 3)
            ...matches(
                text,
                /\[[a-z\d][a-z\d, ]{0,60}\](?!\()|\([a-z\d][a-z\d, ]{0,60}\)/g,
            ).filter((m) =>
                m
                    .slice(1, -1)
                    .replace(/\b(?:quote|source)s? /g, '')
                    .split(/[, ]+/)
                    .every((id) => known.includes(id)),
            ),
        ],
    };
}

/**
 * Creates a variant of a format that also accepts common mistakes. It is not
 * for models; it is another way to score answers in the original format.
 * @param find Finds markers with ids that exist, with or without mistakes.
 */
function lenientFormat(
    format: CitationFormat,
    find: CitationFormat['find'],
): CitationFormat {
    return {
        ...format,
        name: `${format.name} (lenient)`,
        find: (text, known) =>
            [
                // Correctly written markers with ids that don't exist are still
                // errors by the model
                ...format
                    .find(text, known)
                    .filter(
                        ({ ids }) => !ids.every((id) => known.includes(id)),
                    ),
                ...find(text, known),
            ].sort((a, b) => a.start - b.start),
    };
}

/**
 * Finds numeric ids like Figments finds random ones. Numbers in parentheses
 * are not accepted, because they could be anything.
 */
function findNumbers(text: string, known: string[]): Marker[] {
    const regex =
        /\[\^\d{1,3}(?:[, ]+\^?\d{1,3})*\]|\[\d{1,3}(?:[, ]+\^?\d{1,3})*\](?!\()/g;
    return [...text.matchAll(regex)]
        .map((match) => ({
            ids: match[0].match(/\d+/g) ?? [],
            start: match.index,
            end: match.index + match[0].length,
        }))
        .filter(({ ids }) => ids.every((id) => known.includes(id)));
}

function openAiFormat(name: string, ids: Ids): CitationFormat {
    const regex = new RegExp(
        `${START}cite((?:${DELIMITER}${ids.pattern})+)${STOP}`,
        'g',
    );
    return {
        name,
        ids: ids.ids,
        marker: (id) => `${START}cite${DELIMITER}${id}${STOP}`,
        find: (text) =>
            [...text.matchAll(regex)].map((match) => ({
                ids: (match[1] ?? '').split(DELIMITER).filter(Boolean),
                start: match.index,
                end: match.index + match[0].length,
            })),
        findMalformed: (text, known) => {
            // Any of the special characters left...
            const partial =
                /[\ue200-\ue202][^\ue200-\ue202\n]{0,20}(?:[\ue201\ue202][^\ue200-\ue202\n]{0,8})*/g;
            // ... or lost altogether, e.g. citek7f2 or cite 7
            const bare =
                /(?:cite[\W_]?)?[a-z]\d[a-z]\d(?![a-z\d])|cite[\W_]?\d{1,3}(?!\d)/g;
            return [
                ...matches(text, partial),
                ...matches(text.replace(partial, ''), bare).filter((m) =>
                    known.includes(m.replace(/^cite[\W_]?/, '')),
                ),
            ];
        },
    };
}

/**
 * Format that Figments tells models to use. Figments reads it leniently.
 */
export const BASELINE = footnoteFormat('random-footnote', RANDOM_IDS);

const NUMBER_FOOTNOTE = footnoteFormat('number-footnote', NUMBER_IDS);

export const FORMATS: CitationFormat[] = [
    BASELINE,
    NUMBER_FOOTNOTE,
    openAiFormat('random-openai', RANDOM_IDS),
    openAiFormat('number-openai', NUMBER_IDS),
];

/**
 * Formats that are only for scoring, by name of the format that the model was
 * told to use.
 */
export const LENIENT_FORMATS: Map<string, CitationFormat> = new Map([
    [
        BASELINE.name,
        lenientFormat(BASELINE, (text, known) =>
            findCitationMarkers(text, (id) => known.includes(id)),
        ),
    ],
    [NUMBER_FOOTNOTE.name, lenientFormat(NUMBER_FOOTNOTE, findNumbers)],
]);

/**
 * Converts markers in instructions of Figments to another format.
 */
export function convertInstructions(
    text: string,
    format: CitationFormat,
): string {
    const markers = findCitationMarkers(text, () => true);
    const ids = format.ids(markers.length, 0);
    let converted = '';
    let last = 0;
    markers.forEach(({ start, end, ids: [id = ''] }, i) => {
        converted += text.slice(last, start);
        converted += format.marker(format === BASELINE ? id : (ids[i] ?? ''));
        last = end;
    });
    return converted + text.slice(last);
}
