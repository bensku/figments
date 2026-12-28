import type { FragmentWriter } from '../writer';
import type { ToolCallEvent, ToolCallStart } from './runner';

/**
 * Maximum size of tool input or output that is stored for display, as
 * characters of JSON. Fragments are synced to all clients, so keep it small.
 */
const MAX_DISPLAY_CHARS = 10_000;

/**
 * Logs calls of guest tools as fragments, which are only for display. Large
 * values are shortened; code that called the tool still gets them in full.
 * @param writer Writer of the node that is being generated.
 * @returns Event handler for ToolRunner.
 */
export function toolCallLogger(
    writer: FragmentWriter,
): (event: ToolCallEvent) => void {
    // Pair tool results to their calls
    const calls = new Map<string, ToolCallStart>();
    return (event) => {
        if (event.type === 'start') {
            // Tool call
            calls.set(event.callId, event);
            writer.fragment({
                type: 'toolCall',
                callId: event.callId,
                toolName: event.toolName,
                input: displayValue(event.input),
                parent: event.parentId,
            });
            return;
        }
        // Tool result... ?
        const call = calls.get(event.callId);
        calls.delete(event.callId);
        if (!call) {
            return; // ???
        }
        writer.fragment({
            type: 'toolResult',
            callId: event.callId,
            toolName: call.toolName,
            // Same shapes as results of model's calls have
            output:
                event.error === undefined
                    ? {
                          type: 'json',
                          value: displayValue(event.output) ?? null,
                      }
                    : { type: 'error-text', value: event.error },
            parent: call.parentId,
        });
    };
}

/**
 * Prepares a value that a tool called from sandbox took or returned for
 * storing in a fragment. Such values are only displayed, and may be large,
 * e.g. whole web pages that code then filters.
 * @returns The value. If it is large, long strings in it are shortened, or if
 * that is not enough, only the beginning of it as JSON text.
 */
function displayValue(value: unknown): unknown {
    // As JSON, binary data would be many times larger and still unreadable
    if (value instanceof Uint8Array) {
        return `(${value.length} bytes of binary data)`;
    }
    let json: string;
    try {
        json = JSON.stringify(value) ?? '';
    } catch {
        return String(value);
    }
    if (json.length <= MAX_DISPLAY_CHARS) {
        return value;
    }
    // Keep the structure if possible. Later replies may need it, e.g. URLs of
    // all search results
    if (typeof value === 'object') {
        const parsed: unknown = JSON.parse(json);
        for (const maxChars of [1000, 300, 100]) {
            const short = shortenStrings(parsed, maxChars);
            if (JSON.stringify(short).length <= MAX_DISPLAY_CHARS) {
                return short;
            }
        }
    }
    return `${json.slice(0, MAX_DISPLAY_CHARS)}\n[... ${json.length - MAX_DISPLAY_CHARS} characters omitted ...]`;
}

/**
 * Shortens long strings in a JSON value, except for URLs.
 */
function shortenStrings(value: unknown, maxChars: number): unknown {
    if (typeof value === 'string') {
        return value.length <= maxChars || /^https?:\/\/\S+$/.test(value)
            ? value
            : `${value.slice(0, maxChars)}[... ${value.length - maxChars} characters omitted ...]`;
    }
    if (Array.isArray(value)) {
        return value.map((item) => shortenStrings(item, maxChars));
    }
    if (typeof value === 'object' && value !== null) {
        return Object.fromEntries(
            Object.entries(value).map(([key, item]) => [
                key,
                shortenStrings(item, maxChars),
            ]),
        );
    }
    return value;
}

/**
 * Reads a string that a tool returned from what was stored for display.
 * @param stored Stored value. If the string was too long, this has only its
 * beginning as JSON text.
 * @returns Text without JSON escapes, and how many characters were omitted
 * after it. The latter is approximate, because it includes the escapes.
 */
export function readStoredText(stored: string): {
    text: string;
    omittedChars: number;
} {
    const match = stored.match(
        /^(".*)\n\[\.\.\. (\d+) characters omitted \.\.\.\]$/s,
    );
    const json = match?.[1];
    if (json) {
        // It may have been cut in the middle of an escape, e.g. \u00e4
        for (let cut = 0; cut < 6; cut++) {
            try {
                return {
                    text: JSON.parse(`${json.slice(0, json.length - cut)}"`),
                    omittedChars: Number(match[2]),
                };
            } catch {
                // Try without the last character
            }
        }
    }
    return { text: stored, omittedChars: 0 };
}
