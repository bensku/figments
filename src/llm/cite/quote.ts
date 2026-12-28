// Finds quotes from web pages that have been converted to Markdown. Models
// rarely copy formatting exactly, so it is ignored. Pages are untrusted and
// may be large; make sure that regexes here can't backtrack much.

const URL_PART = String.raw`\((?:[^()\s]|\([^()\s]*\))*(?:\s"[^"\n]*")?\)`;
const IMAGE = new RegExp(String.raw`!\[[^\[\]]*\]${URL_PART}`, 'g');
// Reference numbers, e.g. [1], [[1]](https://...) or [\[1\]](https://...)
const LINKED_REFERENCE = new RegExp(
    String.raw`\[\\?\[\d{1,3}\\?\]\]${URL_PART}`,
    'g',
);
const REFERENCE = /\\?\[\d{1,3}\\?\](?!\()/g;
const LINK = new RegExp(String.raw`\[([^\[\]]*)\]${URL_PART}`, 'g');
const LINE_PREFIX = /^[ \t]*(?:#{1,6}|>)[ \t]+/gm;
// Between header and rows of a table, e.g. |---|:---:|
const TABLE_SEPARATOR = /^[ \t|:-]+$/gm;
const EMPHASIS = /\*\*|__|~~|`/g;
const ESCAPE = /\\([\\`*_{}[\]()#+.!|~<>$-])/g;

/**
 * Removes Markdown formatting that a reader of the page would not see.
 */
function toPlainText(markdown: string): string {
    return markdown
        .replace(IMAGE, '')
        .replace(LINKED_REFERENCE, '')
        .replace(REFERENCE, '')
        .replace(LINK, '$1')
        .replace(LINE_PREFIX, '')
        .replace(TABLE_SEPARATOR, '')
        .replace(EMPHASIS, '')
        .replace(ESCAPE, '$1')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Characters that are considered equal to others, or ignored if empty.
 */
const EQUIVALENTS: Record<string, string> = {
    '‘': "'",
    '’': "'",
    '‚': "'",
    '′': "'",
    '“': '"',
    '”': '"',
    '„': '"',
    '«': '"',
    '»': '"',
    '‐': '-',
    '‑': '-',
    '–': '-',
    '—': '-',
    '−': '-',
    '…': '...',
    // Might be emphasis, or not; it stays in the quote that is returned
    '*': '',
    _: '',
    // Models rebuild markdown tables that were broken when page was converted
    '|': ' ',
    // Invisible: soft hyphen, zero-width space, (non-)joiners and BOM
    '\u00ad': '',
    '\u200b': '',
    '\u200c': '',
    '\u200d': '',
    '\ufeff': '',
};

/**
 * Converts plain text to a form where texts that look about the same are equal.
 * @returns The form, and for each character of it, index of the character in
 * the original text that it is from.
 */
function toComparable(text: string): { chars: string; origins: number[] } {
    let chars = '';
    const origins: number[] = [];
    for (let i = 0; i < text.length; i++) {
        const char = text.charAt(i);
        const equivalent = EQUIVALENTS[char] ?? char.toLowerCase();
        if (equivalent === ' ' && chars.endsWith(' ')) {
            continue; // E.g. spaces around something that is ignored
        }
        chars += equivalent;
        for (let j = 0; j < equivalent.length; j++) {
            origins.push(i);
        }
    }
    return { chars, origins };
}

/**
 * How many characters a quote may be extended by at each end. Some languages
 * don't have spaces, and pages may contain anything.
 */
const MAX_EXTEND = 40;

const WORD_CHAR = /[\p{L}\p{M}\p{N}]/u;

/**
 * Checks if a word or number continues from one character to the next one.
 * Quoting only a part of them could change the meaning, e.g. 1.85 to 1.8.
 */
function continuesAt(text: string, index: number): boolean {
    if (index <= 0 || index >= text.length) {
        return false;
    }
    const before = text.charAt(index - 1);
    const after = text.charAt(index);
    if (WORD_CHAR.test(before) && WORD_CHAR.test(after)) {
        return true;
    }
    // Decimal or thousands separator, on either side of index
    return (
        /^\d[.,]\d/.test(text.slice(index - 1, index + 2)) ||
        /^\d[.,]\d/.test(text.slice(Math.max(0, index - 2), index + 1))
    );
}

/**
 * Minus sign right before a number, but not e.g. a range (1-2), a hyphen
 * (COVID-19) or a list item (- 1).
 */
const MINUS_BEFORE = /(?:^|[\s([|*_"'“‘=<>~≈/:])[-‐‑–−]$/;
const NUMBER_START = /^[$€£¥]?[.,]?\d/;

/**
 * Checks if a number starts at given index and has a minus sign before it.
 */
function isNegativeAt(text: string, index: number): boolean {
    return (
        NUMBER_START.test(text.slice(index, index + 3)) &&
        MINUS_BEFORE.test(text.slice(Math.max(0, index - 2), index))
    );
}

/**
 * Finds a quote from a page. Differences in formatting, whitespace, case and
 * typographic characters are ignored, but words must be the same.
 * @param page Content of the page in Markdown.
 * @param quote Quote to find.
 * @returns The quote as it is on the page, without formatting. If the quote
 * started or ended in middle of a word or number, all of it is included, and
 * so is minus sign of a number that the quote starts with.
 * Undefined if the page doesn't have the quote.
 */
export function findQuote(page: string, quote: string): string | undefined {
    const needle = toComparable(toPlainText(quote)).chars.trim();
    if (!needle) {
        return undefined;
    }
    const text = toPlainText(page);
    const { chars, origins } = toComparable(text);
    const index = chars.indexOf(needle);
    if (index === -1) {
        return undefined;
    }
    let start = origins[index] ?? 0;
    let end = (origins[index + needle.length - 1] ?? 0) + 1;
    for (let i = 0; i < MAX_EXTEND && continuesAt(text, start); i++) {
        start--;
    }
    if (isNegativeAt(text, start)) {
        start--;
    }
    for (let i = 0; i < MAX_EXTEND && continuesAt(text, end); i++) {
        end++;
    }
    return text.slice(start, end);
}
