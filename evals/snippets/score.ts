import { findQuote } from '@/llm/cite/quote';

// Shorter ones could be found from almost any page
const MIN_PASSAGE_CHARS = 30;
// Limit of SourceStore
const MAX_PASSAGE_CHARS = 600;

/**
 * Splits a snippet or an excerpt to passages that a model could quote, i.e. sentences and
 * lines. Ellipses are where the search engine has left something out.
 */
export function passages(text: string): string[] {
    return text
        .split(/\n+|\s*(?:\.{3,}|…)\s*|(?<=[.!?])\s+(?=[\p{Lu}\d"“])/u)
        .map((passage) => passage.trim())
        .filter(
            (passage) =>
                passage.length >= MIN_PASSAGE_CHARS &&
                passage.length <= MAX_PASSAGE_CHARS &&
                /\p{L}{2}/u.test(passage),
        );
}

/**
 * - `verbatim`: `cite` would find it from the page.
 * - `formatting`: has the same letters and digits as the page, but `cite`
 *   would not find it, e.g. because of spaces or HTML tags.
 * - `similar`: most of it is on the page, but not as one passage, e.g. because the
 *   text is stitched together.
 * - `absent`: the page doesn't have it. It might have changed.
 */
export type Match = 'verbatim' | 'formatting' | 'similar' | 'absent';

const SIMILAR_SHARE = 0.6;

/**
 * Removes everything but letters and digits, and also HTML tags, link targets
 * and reference numbers.
 */
function lettersOf(text: string): string {
    return text
        .replace(/<\/?[a-z][^<>]{0,200}>/gi, '')
        .replace(/\]\([^()\s]*(?:\([^()\s]*\)[^()\s]*)*\)/g, ']')
        .replace(/\[[\s\\[]*\d{1,3}[\s\\\]]*\]/g, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
}

function wordTrigrams(text: string): string[] {
    const words = text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
    return words.slice(2).map((_, i) => words.slice(i, i + 3).join(' '));
}

/**
 * Finds a passage from versions of the same page, and returns the best match.
 */
export function matchPassage(passage: string, pages: string[]): Match {
    if (pages.some((page) => findQuote(page, passage) !== undefined)) {
        return 'verbatim';
    }
    const letters = lettersOf(passage);
    if (letters && pages.some((page) => lettersOf(page).includes(letters))) {
        return 'formatting';
    }
    const wanted = wordTrigrams(passage);
    const similar = pages.some((page) => {
        const found = new Set(wordTrigrams(page));
        const count = wanted.filter((trigram) => found.has(trigram)).length;
        return wanted.length > 0 && count / wanted.length >= SIMILAR_SHARE;
    });
    return similar ? 'similar' : 'absent';
}

export function median(values: number[]): number | undefined {
    return percentile(values, 0.5);
}

/**
 * @param share Between 0 and 1, e.g. 0.9 for 90th percentile.
 */
export function percentile(
    values: number[],
    share: number,
): number | undefined {
    const sorted = values.toSorted((a, b) => a - b);
    return sorted[Math.max(0, Math.ceil(sorted.length * share) - 1)];
}
