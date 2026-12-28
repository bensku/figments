// Format of citations in text that models write, e.g. `[^k7f2]`
// Used by both server and client!
//
// Syntax is same as Markdown footnotes, with random non-numeric ids.
// Models know the syntax and are significantly less likely to miss-cite than with citation numbers
// (source: evals/citations data)
// The shape is also unlikely to exist for real footnotes

const LETTERS = 'bcdfghjkmnpqrstvwxz'; // Can't form words or look like digits
const DIGITS = '23456789';

const ID = String.raw`[a-z]\d[a-z]\d`;
const IDS = String.raw`\^?${ID}(?:[, ]+\^?${ID})*`;

/**
 * Markers written exactly like we tell models to.
 */
const STRICT_MARKER = new RegExp(String.raw`\[\^${ID}\]`, 'g');

/**
 * Markers with mistakes that models often (source evals/citations data) make.
 *
 * Since these could in theory refer to something that is not a citation, we
 * only accept those that actually DO contain a citation id.
 */
const LENIENT_MARKER = new RegExp(
    String.raw`\[\^${IDS}\]|\[${IDS}\](?!\()|\(${IDS}\)`,
    'g',
);

/**
 * Creates a random citation id.
 * @param isUsed Checks if an id is already in use.
 * @param random Source of randomness, like Math.random().
 */
export function newCitationId(
    isUsed: (id: string) => boolean,
    random: () => number = Math.random,
): string {
    const pick = (chars: string) =>
        chars.charAt(Math.floor(random() * chars.length));
    for (;;) {
        const id = pick(LETTERS) + pick(DIGITS) + pick(LETTERS) + pick(DIGITS);
        if (!isUsed(id)) {
            return id;
        }
    }
}

/**
 * Finds markers of citations from text. Common mistakes in how they are
 * written are accepted, but the ids extracted must be exactly right.
 * @param isKnown Checks if a citation exists. Markers that have ids of any
 * that don't are left out.
 * @returns Ids that each marker has, and where in the text it is.
 */
export function findCitationMarkers(
    text: string,
    isKnown: (id: string) => boolean,
): { ids: string[]; start: number; end: number }[] {
    return [...text.matchAll(LENIENT_MARKER)]
        .map((match) => ({
            ids: match[0].match(new RegExp(ID, 'g')) ?? [],
            start: match.index,
            end: match.index + match[0].length,
        }))
        .filter(({ ids }) => ids.every(isKnown));
}

/**
 * Removes citation markers from text. This is useful for e.g. summarization.
 * @param isKnown Checks if a citation exists. Correctly written markers are
 * removed even if it does not.
 */
export function stripCitationMarkers(
    text: string,
    isKnown: (id: string) => boolean,
): string {
    let stripped = '';
    let last = 0;
    for (const { start, end } of findCitationMarkers(text, isKnown)) {
        stripped += text.slice(last, start);
        last = end;
    }
    return (stripped + text.slice(last)).replace(STRICT_MARKER, '');
}
