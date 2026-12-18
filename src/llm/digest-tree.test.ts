import { expect, test } from 'bun:test';
import {
    fitTree,
    leafDigest,
    MAX_INPUT_CHARS,
    type TreeNode,
} from './digest-tree';

function node(
    key: string,
    parentId: string,
    createdAt: number,
    text = `Text of ${key}`,
): TreeNode {
    return {
        key,
        parentId,
        role: createdAt % 2 ? 'user' : 'llm',
        createdAt,
        summary: `Summary of ${key}`,
        text,
        extras: [],
    };
}

function aliasesOf(nodes: TreeNode[]) {
    return new Map(nodes.map((n, i) => [n.key, `m${i + 1}`]));
}

test('Branches are rendered after their parents and marked', () => {
    const nodes = [
        node('a', 'root', 1),
        node('b', 'a', 2),
        node('c', 'b', 3),
        node('d', 'a', 4),
    ];
    const rendered = fitTree(nodes, aliasesOf(nodes));
    expect(rendered).toBe(
        [
            '[m1] User - "Summary of a"',
            'Text of a',
            '',
            '[m2] reply to m1, Assistant - "Summary of b"',
            'Text of b',
            '',
            '[m3] reply to m2, User - "Summary of c" [BRANCH END]',
            'Text of c',
            '',
            '[m4] reply to m1, Assistant - "Summary of d" [BRANCH END]',
            'Text of d',
            '',
        ].join('\n'),
    );
});

test('Long messages are shortened to fit', () => {
    const nodes = Array.from({ length: 40 }, (_, i) =>
        node(`n${i}`, i === 0 ? 'root' : `n${i - 1}`, i, 'x'.repeat(5000)),
    );
    const rendered = fitTree(nodes, aliasesOf(nodes));
    expect(rendered.length).toBeLessThanOrEqual(MAX_INPUT_CHARS);
    // All messages are still there
    expect(rendered).toContain('[m1]');
    expect(rendered).toContain('[m40]');
});

test('Older branches are left out of huge trees', () => {
    // Many branches from root, too many to fit even without content
    const nodes = Array.from({ length: 2000 }, (_, i) =>
        node(`n${i}`, 'root', i),
    );
    const rendered = fitTree(nodes, aliasesOf(nodes));
    expect(rendered.length).toBeLessThanOrEqual(MAX_INPUT_CHARS);
    expect(rendered).toContain('[m2000]');
    expect(rendered).not.toContain('[m1]');
});

test('Leaf digest falls back to nearest summary', () => {
    const nodes = [node('a', 'root', 1), { ...node('b', 'a', 2), summary: '' }];
    expect(leafDigest(nodes)).toEqual({
        threads: [{ title: 'Summary of a', node: 'b' }],
    });
});
