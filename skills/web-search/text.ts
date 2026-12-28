/**
 * Finds the parts of a text that match a pattern, for reading them without
 * reading all of the text.
 * @param text Text, e.g. content of a web page.
 * @param pattern What to find on each line. Strings are matched literally,
 * ignoring case.
 * @param context How many lines to show before and after each match.
 * @returns Matching and surrounding lines with their line numbers. Parts
 * that are not next to each other are separated with ---.
 */
export function findText(
    text: string,
    pattern: RegExp | string,
    context = 3,
): string {
    const lines = text.split('\n');
    const matches = lineMatcher(pattern);

    const parts: string[] = [];
    let shownUntil = 0; // Index of first line that has not been shown
    for (const [i, line] of lines.entries()) {
        if (!matches(line)) {
            continue;
        }
        const start = Math.max(shownUntil, i - context);
        const end = Math.min(lines.length, i + context + 1);
        if (parts.length > 0 && start > shownUntil) {
            parts.push('---');
        }
        for (let j = start; j < end; j++) {
            parts.push(`${j + 1}: ${lines[j]}`);
        }
        shownUntil = Math.max(shownUntil, end);
    }
    return parts.length > 0 ? parts.join('\n') : '(no matches)';
}

function lineMatcher(pattern: RegExp | string): (line: string) => boolean {
    if (typeof pattern === 'string') {
        const needle = pattern.toLowerCase();
        return (line) => line.toLowerCase().includes(needle);
    }
    // With g or y flag, test() would continue from the previous match
    const regex = new RegExp(pattern, pattern.flags.replace(/[gy]/g, ''));
    return (line) => regex.test(line);
}
