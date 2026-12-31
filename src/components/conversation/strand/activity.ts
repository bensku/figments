import type { Row } from '@bensku/y-query';
import type { FragmentTable } from '@/tables/node';
import { fileName } from './tools/document';
import { CODE_EXECUTION_TOOLS } from './tools/sandbox';
import {
    extractHostname,
    isErrorResult,
    shortList,
    unwrapToolResult,
} from './tools/shared';
import { CiteInputSchema, CiteResults } from './tools/web';

/**
 * Groups fragments of a message for display, and describes what the model
 * did in them. See activity-run.tsx for how these are shown.
 */

type Fragment = Row<typeof FragmentTable>;
type FragmentOf<T extends Fragment['data']['type']> = Fragment & {
    data: Extract<Fragment['data'], { type: T }>;
};

export interface ThinkingItem {
    type: 'thinking';
    fragment: FragmentOf<'thinking'>;
    /**
     * When something else came after this. Not set if nothing has (yet).
     */
    endedAt?: number;
}

export interface CallItem {
    type: 'call';
    fragment: FragmentOf<'toolCall'>;
    /**
     * Not set if the call has not completed.
     */
    result?: FragmentOf<'toolResult'>;
}

export type ActivityItem = ThinkingItem | CallItem;

/**
 * Uninterrupted run of thinking and tool calls.
 */
export interface Activity {
    items: ActivityItem[];
    startedAt: number;
    endedAt: number;
}

export type FragmentGroup =
    | { type: 'text'; fragments: FragmentOf<'text'>[] }
    | { type: 'activity'; activity: Activity }
    | { type: 'other'; fragment: Fragment };

function isType<T extends Fragment['data']['type']>(
    fragment: Fragment,
    type: T,
): fragment is FragmentOf<T> {
    return fragment.data.type === type;
}

/**
 * Groups consecutive text fragments for proper Markdown rendering, and
 * thinking and tool calls between them to activities. Everything else, e.g.
 * errors and files, is kept separate.
 * @param fragments Fragments of a node, in order.
 */
export function groupFragments(fragments: Fragment[]): FragmentGroup[] {
    const results = new Map<string, FragmentOf<'toolResult'>>();
    const callIds = new Set<string>();
    for (const fragment of fragments) {
        if (isType(fragment, 'toolResult')) {
            results.set(fragment.data.callId, fragment);
        } else if (isType(fragment, 'toolCall')) {
            callIds.add(fragment.data.callId);
        }
    }

    const groups: FragmentGroup[] = [];
    let activity: Activity | null = null;

    const addItem = (item: ActivityItem) => {
        const time = item.fragment.createdAt;
        if (!activity) {
            activity = { items: [], startedAt: time, endedAt: time };
            groups.push({ type: 'activity', activity });
        }
        activity.items.push(item);
        activity.endedAt = Math.max(activity.endedAt, time);
    };
    const endActivity = (time: number) => {
        if (activity) {
            // Not maximum: results that providers left out of the stream were
            // added only after the entire message
            activity.endedAt = time;
            activity = null;
        }
    };

    for (const [i, fragment] of fragments.entries()) {
        const current = activity as Activity | null;
        const previous = current?.items.at(-1);
        if (previous?.type === 'thinking') {
            previous.endedAt ??= fragment.createdAt;
        }

        if (isType(fragment, 'text')) {
            // Some models write empty text between tool calls. The last text
            // may be empty because it is only starting
            if (
                i < fragments.length - 1 &&
                !fragment.data.citations?.length &&
                fragment.data.text.toString().trim() === ''
            ) {
                continue;
            }
            endActivity(fragment.createdAt);
            const last = groups.at(-1);
            if (last?.type === 'text') {
                last.fragments.push(fragment);
            } else {
                groups.push({ type: 'text', fragments: [fragment] });
            }
        } else if (isType(fragment, 'thinking')) {
            addItem({ type: 'thinking', fragment });
        } else if (isType(fragment, 'toolCall')) {
            addItem({
                type: 'call',
                fragment,
                result: results.get(fragment.data.callId),
            });
        } else if (
            fragment.data.type === 'turn_end' ||
            (fragment.data.type === 'toolResult' &&
                callIds.has(fragment.data.callId))
        ) {
            // Not shown by themselves
            if (current) {
                current.endedAt = Math.max(current.endedAt, fragment.createdAt);
            }
        } else if (
            fragment.data.type === 'citation' ||
            fragment.data.type === 'links'
        ) {
            // Shown by the text that has them; must not split groups
        } else {
            endActivity(fragment.createdAt);
            groups.push({ type: 'other', fragment });
        }
    }
    return groups;
}

/**
 * What a tool does, from user's point of view.
 */
type CallKind =
    | 'search'
    | 'read'
    | 'download'
    | 'document'
    | 'agent'
    | 'other'
    | 'cite'
    | 'skill'
    | 'code';

const TOOL_KINDS = new Map<string, CallKind>([
    ['webSearch', 'search'],
    ['web_search', 'search'],
    ['webFetch', 'read'],
    ['web_fetch', 'read'],
    ['download', 'download'],
    ['extract', 'document'],
    ['cite', 'cite'],
    ['load_skill', 'skill'],
    ...CODE_EXECUTION_TOOLS.map((name) => [name, 'code'] as const),
]);

/**
 * Means to an end; summaries have these only if there is nothing else.
 */
const MINOR_KINDS: CallKind[] = ['cite', 'skill', 'code'];

/**
 * Gets title of the agent that a tool calls, or undefined if the tool is
 * not an agent.
 */
export type AgentTitles = (toolName: string) => string | undefined;

function callKind(call: CallItem, agents: AgentTitles): CallKind {
    const { toolName } = call.fragment.data;
    return (
        TOOL_KINDS.get(toolName) ??
        (agents(toolName) !== undefined ? 'agent' : 'other')
    );
}

/**
 * Gets a string from input of a call. It may be the entire input. Models can
 * write anything as the input, so it is not necessarily there.
 */
function inputText(call: CallItem, key: string): string {
    const { input } = call.fragment.data;
    const value = typeof input === 'string' ? input : input?.[key];
    return typeof value === 'string' ? value : '';
}

export function hasFailed(call: CallItem): boolean {
    return isErrorResult(call.result?.data.output);
}

/**
 * Counts what failed in a call. One call to the cite tool may have many
 * quotes, of which only some were not found.
 */
function countFailed(call: CallItem): number {
    if (hasFailed(call)) {
        return 1;
    }
    if (call.fragment.data.toolName !== 'cite') {
        return 0;
    }
    const results = CiteResults.safeParse(
        unwrapToolResult(call.result?.data.output),
    ).data;
    return results?.filter((result) => 'error' in result).length ?? 0;
}

function codeWithCalls(items: ActivityItem[]): Map<string, CallItem> {
    const parents = new Set<string>();
    for (const item of items) {
        if (item.type === 'call' && item.fragment.data.parent !== undefined) {
            parents.add(item.fragment.data.parent);
        }
    }
    const codes = new Map<string, CallItem>();
    for (const item of items) {
        if (
            item.type === 'call' &&
            parents.has(item.fragment.data.callId) &&
            CODE_EXECUTION_TOOLS.includes(item.fragment.data.toolName)
        ) {
            codes.set(item.fragment.data.callId, item);
        }
    }
    return codes;
}

export type ActivityStep =
    | ThinkingItem
    | {
          type: 'calls';
          kind: CallKind;
          calls: CallItem[];
          /**
           * Code that made the calls, if they were not made by the model.
           */
          codes: CallItem[];
      };

/**
 * Groups neighbouring calls of the same kind. Code that called tools is not
 * a step of its own, but attached to steps that have the calls.
 */
export function activitySteps(
    items: ActivityItem[],
    agents: AgentTitles,
): ActivityStep[] {
    const codes = codeWithCalls(items);
    const steps: ActivityStep[] = [];
    for (const item of items) {
        if (item.type === 'thinking') {
            steps.push(item);
            continue;
        }
        const { callId, toolName, parent } = item.fragment.data;
        if (codes.has(callId)) {
            continue;
        }
        const kind = callKind(item, agents);
        let step = steps.at(-1);
        if (
            step?.type !== 'calls' ||
            step.kind !== kind ||
            // Nothing is known about these, so different tools are different
            (kind === 'other' &&
                step.calls[0]?.fragment.data.toolName !== toolName)
        ) {
            step = { type: 'calls', kind, calls: [], codes: [] };
            steps.push(step);
        }
        step.calls.push(item);
        const code = parent !== undefined ? codes.get(parent) : undefined;
        if (code && !step.codes.includes(code)) {
            step.codes.push(code);
        }
    }
    return steps;
}

function plural(count: number, noun: string): string {
    return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function times(count: number): string {
    return count === 1 ? '' : ` ${count} times`;
}

function capitalize(text: string): string {
    return text.charAt(0).toUpperCase() + text.slice(1);
}

function quotesOf(calls: CallItem[]) {
    return calls.flatMap(
        (call) =>
            CiteInputSchema.safeParse(call.fragment.data.input).data ?? [],
    );
}

/**
 * Describes calls of the same kind, e.g. "read 3 pages".
 */
function describeCalls(
    kind: CallKind,
    calls: CallItem[],
    agents: AgentTitles,
): string {
    const names = new Set(calls.map((call) => call.fragment.data.toolName));
    const [name = ''] = names;
    // Don't claim that something was read if it wasn't (yet)
    const files = (done: string, verb: string, noun: string, key = 'url') => {
        const finished = new Set(
            calls
                .filter((call) => call.result && !hasFailed(call))
                .map((call) => inputText(call, key)),
        );
        if (finished.size > 0) {
            return `${done} ${plural(finished.size, noun)}`;
        }
        return calls.every(hasFailed)
            ? `couldn't ${verb} ${plural(calls.length, noun)}`
            : `${verb}ing ${plural(calls.length, noun)}`;
    };
    switch (kind) {
        case 'search':
            return `searched the web${times(calls.length)}`;
        case 'read':
            return files('read', 'read', 'page');
        case 'download':
            return files('downloaded', 'download', 'file');
        case 'document':
            return files('read', 'read', 'document', 'path');
        case 'agent':
            return names.size === 1
                ? `asked ${agents(name)}${times(calls.length)}`
                : `asked ${names.size} agents`;
        case 'cite':
            return `checked ${plural(quotesOf(calls).length, 'quote')}`;
        case 'skill': {
            const skills = new Set(calls.map((c) => inputText(c, 'name')));
            return skills.size === 1
                ? `loaded skill ${[...skills][0]}`
                : `loaded ${skills.size} skills`;
        }
        case 'code':
            return `ran code${times(calls.length)}`;
        case 'other':
            return names.size === 1
                ? `used ${name}${times(calls.length)}`
                : `used ${names.size} tools`;
    }
}

/**
 * Describes a step that has many calls.
 */
export function describeStep(
    step: Extract<ActivityStep, { type: 'calls' }>,
    agents: AgentTitles,
): { title: string; detail: string; failed: number } {
    const { kind, calls } = step;
    let title = capitalize(describeCalls(kind, calls, agents));
    let detail = '';
    if (kind === 'search') {
        title = 'Searched the web';
        detail = `${calls.length} ${calls.length === 1 ? 'query' : 'queries'}`;
    } else if (kind === 'read' || kind === 'download') {
        detail = shortList(
            calls.map((call) => extractHostname(inputText(call, 'url'))),
        );
    } else if (kind === 'document') {
        detail = shortList(
            calls.map((call) => fileName(inputText(call, 'path'))),
        );
    } else if (kind === 'cite') {
        // Same as what one call looks like
        const quotes = quotesOf(calls);
        title = 'Cite';
        detail = `${shortList(quotes.map(({ url }) => extractHostname(url)))} · ${plural(quotes.length, 'quote')}`;
    } else if (kind === 'agent') {
        const titles = calls.map((c) => agents(c.fragment.data.toolName) ?? '');
        // Otherwise, it is already in the title
        detail = new Set(titles).size > 1 ? shortList(titles) : '';
    }
    const failed = calls.reduce((sum, call) => sum + countFailed(call), 0);
    return { title, detail, failed };
}

/**
 * Describes everything that was done, e.g. "Searched the web 2 times, read
 * 3 pages".
 */
export function describeActivity(
    { items, startedAt, endedAt }: Activity,
    agents: AgentTitles,
): { title: string; duration?: string } {
    // In order of first appearance
    const byKind = new Map<CallKind, CallItem[]>();
    for (const item of items) {
        if (item.type === 'call') {
            const kind = callKind(item, agents);
            const calls = byKind.get(kind) ?? [];
            calls.push(item);
            byKind.set(kind, calls);
        }
    }
    const kinds = [...byKind];
    const major = kinds.filter(([kind]) => !MINOR_KINDS.includes(kind));
    const duration = formatDuration(endedAt - startedAt);
    if (kinds.length === 0) {
        return { title: duration ? `Thought for ${duration}` : 'Thinking' };
    }
    const parts = (major.length > 0 ? major : kinds).map(([kind, calls]) =>
        describeCalls(kind, calls, agents),
    );
    return { title: capitalize(parts.join(', ')), duration };
}

/**
 * Describes what is being done right now, e.g. "Reading example.com/page".
 */
export function describeCurrent(
    { items }: Activity,
    agents: AgentTitles,
): { title: string; calls: number } {
    const codes = codeWithCalls(items);
    const calls = items.filter((item) => item.type === 'call');
    // Code comes before the calls it makes, so this prefers the calls
    const running = calls.findLast((call) => !call.result);
    let title = items.at(-1)?.type === 'thinking' ? 'Thinking' : 'Working';
    if (running) {
        const { toolName } = running.fragment.data;
        const url = inputText(running, 'url')
            .replace(/^https?:\/\/(www\.)?/i, '')
            .replace(/\/$/, '');
        switch (callKind(running, agents)) {
            case 'search':
                title = `Searching “${inputText(running, 'query')}”`;
                break;
            case 'read':
                title = `Reading ${url}`;
                break;
            case 'download':
                title = `Downloading ${url}`;
                break;
            case 'document':
                title = `Reading ${fileName(inputText(running, 'path'))}`;
                break;
            case 'agent':
                title = `Asking ${agents(toolName)}`;
                break;
            case 'cite':
                title = 'Checking quotes';
                break;
            case 'skill':
                title = `Loading skill ${inputText(running, 'name')}`;
                break;
            case 'code':
                title = 'Running code';
                break;
            case 'other':
                title = `Using ${toolName}`;
                break;
        }
    }
    return { title, calls: calls.length - codes.size };
}

/**
 * Formats a duration, e.g. "1m 12s".
 * @returns Undefined if it is too short to be interesting.
 */
export function formatDuration(ms: number): string | undefined {
    const seconds = Math.round(ms / 1000);
    if (!(seconds >= 1)) {
        return undefined;
    }
    if (seconds < 60) {
        return `${seconds}s`;
    }
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) {
        return `${minutes}m ${seconds % 60}s`;
    }
    return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}
