import { expect, test } from 'bun:test';
import type { Row } from '@bensku/y-query';
import * as Y from 'yjs';
import type { FragmentTable } from '@/tables/node';
import {
    type Activity,
    activitySteps,
    describeActivity,
    describeCurrent,
    describeStep,
    formatDuration,
    groupFragments,
} from './activity';

type Fragment = Row<typeof FragmentTable>;

const doc = new Y.Doc();
let count = 0;

function yText(content: string) {
    const text = doc.getText(`text-${count++}`);
    text.insert(0, content);
    return text;
}

const text = (content: string): Fragment['data'] => ({
    type: 'text',
    text: yText(content),
});
const thinking = (): Fragment['data'] => ({
    type: 'thinking',
    text: yText('hmm'),
    providerOptions: undefined,
});
const call = (
    callId: string,
    toolName: string,
    input: unknown,
    parent?: string,
): Fragment['data'] => ({ type: 'toolCall', callId, toolName, input, parent });
const result = (callId: string, output: unknown = 'ok'): Fragment['data'] => ({
    type: 'toolResult',
    callId,
    toolName: '',
    output,
});
const error = { type: 'error-text', value: 'it broke' };

/**
 * Makes fragments that were created one second after another.
 */
function fragments(...data: Fragment['data'][]): Fragment[] {
    return data.map((data, i) => ({
        key: `${i}`,
        node: 'node',
        role: 'main',
        offset: i * 100,
        createdAt: i * 1000,
        data,
    }));
}

function activity(...data: Fragment['data'][]): Activity {
    const [group, ...others] = groupFragments(fragments(...data));
    if (group?.type !== 'activity' || others.length > 0) {
        throw new Error('not one activity');
    }
    return group.activity;
}

const AGENTS = new Map([
    ['writer', 'Writer'],
    ['reviewer', 'Reviewer'],
]);
const agents = (toolName: string) => AGENTS.get(toolName);

const title = (...data: Fragment['data'][]) =>
    describeActivity(activity(...data), agents).title;

const steps = (...data: Fragment['data'][]) =>
    activitySteps(activity(...data).items, agents).map((step) => {
        if (step.type === 'thinking') {
            return 'thinking';
        }
        const { title, detail, failed } = describeStep(step, agents);
        return [title, detail, failed && `${failed} failed`]
            .filter(Boolean)
            .join(' · ');
    });

test('text and errors split activities, other fragments do not', () => {
    const groups = groupFragments(
        fragments(
            thinking(),
            call('a', 'webSearch', 'cats'),
            { type: 'turn_end' },
            result('a'),
            text(' \n'), // Some models write these between calls
            call('b', 'webSearch', 'dogs'),
            result('b'),
            text('Hello'),
            { type: 'citation', id: 'x', citation: {} as never },
            text(' world'),
            call('c', 'webSearch', 'birds'),
            { type: 'error', kind: 'internal', message: 'oops' },
        ),
    );
    expect(groups.map((group) => group.type)).toEqual([
        'activity',
        'text',
        'activity',
        'other',
    ]);
    const [first, second] = groups;
    expect(first?.type === 'activity' && first.activity.items).toHaveLength(3);
    expect(second?.type === 'text' && second.fragments).toHaveLength(2);
});

test('text that is only starting is kept', () => {
    const groups = groupFragments(fragments(thinking(), text('')));
    expect(groups.map((group) => group.type)).toEqual(['activity', 'text']);
});

test('activities last until what comes after them', () => {
    const all = fragments(
        thinking(),
        call('a', 'web_search', { query: 'cats' }),
        result('a'),
        text('Hello'),
    );
    // Results missing from the stream are added after everything else
    for (const fragment of all) {
        if (fragment.data.type === 'toolResult') {
            fragment.createdAt = 60_000;
        }
    }
    const [group] = groupFragments(all);
    if (group?.type !== 'activity') {
        throw new Error('no activity');
    }
    expect(describeActivity(group.activity, agents)).toEqual({
        title: 'Searched the web',
        duration: '3s',
    });
});

test('neighbouring calls are grouped, and code is attached to its calls', () => {
    const data = [
        call('skill', 'load_skill', { name: 'web-search' }),
        call('ls', 'bash', { command: 'ls' }),
        call('js1', 'js', { code: '1' }),
        call('s1', 'webSearch', 'cats', 'js1'),
        call('s2', 'webSearch', 'dogs', 'js1'),
        thinking(),
        call('js2', 'js', { code: '2' }),
        call('s3', 'webSearch', 'birds', 'js2'),
        call('f1', 'webFetch', 'https://www.a.example/1', 'js2'),
        call('f2', 'webFetch', 'https://a.example/2', 'js2'),
        call('f3', 'webFetch', 'https://b.example', 'js2'),
        result('f1'),
        result('f2'),
        result('f3', error),
    ];
    expect(steps(...data)).toEqual([
        'Loaded skill web-search',
        'Ran code',
        'Searched the web · 2 queries',
        'thinking',
        'Searched the web · 1 query',
        'Read 2 pages · a.example, b.example · 1 failed',
    ]);
    const codes = activitySteps(activity(...data).items, agents).map((step) =>
        step.type === 'calls'
            ? step.codes.map((code) => code.fragment.data.callId)
            : [],
    );
    expect(codes).toEqual([[], [], ['js1'], [], ['js2'], ['js2']]);
    expect(title(...data)).toBe('Searched the web 3 times, read 2 pages');
});

test('different unknown tools are not grouped', () => {
    expect(
        steps(
            call('a', 'foo', {}),
            call('b', 'foo', {}),
            call('c', 'bar', {}),
            call('d', 'constructor', {}),
        ),
    ).toEqual(['Used foo 2 times', 'Used bar', 'Used constructor']);
});

test('summaries tell what matters', () => {
    expect(title(call('a', 'js', {}), call('b', 'bash', {}))).toBe(
        'Ran code 2 times',
    );
    expect(title(call('a', 'js', {}), call('b', 'writer', {}))).toBe(
        'Asked Writer',
    );
    expect(title(call('a', 'writer', {}), call('b', 'reviewer', {}))).toBe(
        'Asked 2 agents',
    );
    expect(title(thinking(), { type: 'turn_end' })).toBe('Thought for 1s');
    // Pages that couldn't be read were not read
    expect(
        title(call('a', 'webFetch', 'https://a.example'), result('a', error)),
    ).toBe("Couldn't read 1 page");
    // Same page twice is still one page
    expect(
        title(
            call('a', 'web_fetch', { url: 'https://a.example' }),
            call('b', 'web_fetch', { url: 'https://a.example' }),
            result('a'),
            result('b'),
        ),
    ).toBe('Read 1 page');
    // Only what has been read so far is counted
    const pages = [
        call('a', 'webFetch', 'https://a.example'),
        call('b', 'webFetch', 'https://b.example'),
    ];
    expect(title(...pages)).toBe('Reading 2 pages');
    expect(title(...pages, result('b'))).toBe('Read 1 page');
});

test('documents are described by their names', () => {
    const calls = activity(
        call('1', 'extract', { path: '/uploads/a.pdf', pages: [1] }),
        result('1'),
        call('2', 'extract', { path: '/uploads/a.pdf', pages: [2] }),
        result('2'),
        call('3', 'extract', { path: '/tmp/b.docx' }),
    );
    expect(describeActivity(calls, agents).title).toBe('Read 1 document');
    expect(describeCurrent(calls, agents).title).toBe('Reading b.docx');
    const [step] = activitySteps(calls.items, agents);
    expect(step?.type === 'calls' && describeStep(step, agents)).toEqual({
        title: 'Read 1 document',
        detail: 'a.pdf, b.docx',
        failed: 0,
    });
});

test('invalid inputs do not break descriptions', () => {
    for (const input of [undefined, null, 1, [], { url: 1 }]) {
        for (const tool of ['webFetch', 'webSearch', 'load_skill', 'cite']) {
            const broken = activity(
                call('a', tool, input),
                call('b', tool, input),
            );
            describeActivity(broken, agents);
            describeCurrent(broken, agents);
            for (const step of activitySteps(broken.items, agents)) {
                if (step.type === 'calls') {
                    describeStep(step, agents);
                }
            }
        }
    }
});

test('current activity is the innermost call that is running', () => {
    const code = call('js', 'js', { code: '1' });
    const search = call('s', 'webSearch', 'cats', 'js');
    const current = (...data: Fragment['data'][]) =>
        describeCurrent(activity(...data), agents);
    expect(current(code)).toEqual({ title: 'Running code', calls: 1 });
    expect(current(code, search)).toEqual({
        title: 'Searching “cats”',
        calls: 1,
    });
    expect(current(code, search, result('s')).title).toBe('Running code');
    expect(current(code, search, result('s'), result('js')).title).toBe(
        'Working',
    );
    expect(current(code, result('js'), thinking()).title).toBe('Thinking');
});

test('quotes that were not found are counted as failed', () => {
    const quotes = [
        { url: 'https://www.a.example/1', quote: 'on the page' },
        { url: 'https://b.example', quote: 'made up' },
    ];
    const results = [{ id: 'k7f2', quote: 'On the page' }, { error: 'x' }];
    expect(
        steps(
            call('a', 'cite', quotes),
            result('a', { type: 'json', value: results }),
            call('b', 'cite', quotes.slice(1)),
            result('b', error),
        ),
    ).toEqual(['Cite · a.example, b.example · 3 quotes · 2 failed']);
});

test('durations are short', () => {
    expect(formatDuration(400)).toBeUndefined();
    expect(formatDuration(-1000)).toBeUndefined();
    expect(formatDuration(59_600)).toBe('1m 0s');
    expect(formatDuration(72_000)).toBe('1m 12s');
    expect(formatDuration(3_720_000)).toBe('1h 2m');
});
