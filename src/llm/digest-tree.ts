import { and, any, eq, select } from '@bensku/y-query';
import type * as Y from 'yjs';
import { FragmentTable, NodeTable } from '@/tables/node';
import type { SpaceDigest } from '@/tables/project';
import { stripCitationMarkers } from './cite/marker';
import { citationIds } from './cite/sources';

/*
 * Conversation tree of a space, as input for its digest.
 */

/**
 * Maximum number of threads in a digest.
 */
export const MAX_THREADS = 5;

/**
 * Maximum size of conversation tree given to summarizer, in characters.
 */
export const MAX_INPUT_CHARS = 40_000;

/**
 * How many characters of each message to try including, from most to least.
 * The longest that keeps the tree under MAX_INPUT_CHARS is used.
 */
const EXCERPT_LIMITS = [4000, 2000, 1000, 600, 400, 250, 150, 80, 0];

/**
 * How many most recent branches to include, if not all of them fit even
 * without message content.
 */
const BRANCH_LIMITS = [Number.POSITIVE_INFINITY, 40, 20, 10, 5];

/**
 * Node of a space, with what summarizer needs to know about it.
 */
export interface TreeNode {
    key: string;
    parentId: string;
    role: 'user' | 'llm';
    createdAt: number;
    summary: string;
    /**
     * Text content of the node, without reasoning or tool use.
     */
    text: string;
    /**
     * Names of tools used and files attached.
     */
    extras: string[];
}

/**
 * Reads nodes of a space into plain data, so that the space's document can
 * be closed while summarizing.
 */
export function readTree(doc: Y.Doc): TreeNode[] {
    // Incomplete user nodes are drafts, incomplete model nodes still generating - avoid them!
    const nodes = select(doc, NodeTable, any()).filter(
        (node) => node.completed,
    );
    return nodes.map((node) => {
        const fragments = select(
            doc,
            FragmentTable,
            and(eq('node', node.key), eq('role', 'main')),
        ).sort((a, b) => a.offset - b.offset);
        const citations = citationIds(fragments);
        const texts: string[] = [];
        const extras = new Set<string>();
        for (const { data } of fragments) {
            if (data.type === 'text') {
                texts.push(
                    stripCitationMarkers(data.text.toString(), (id) =>
                        citations.has(id),
                    ),
                );
            } else if (data.type === 'toolCall' && data.parent === undefined) {
                extras.add(`used tool ${data.toolName}`);
            } else if (data.type === 'file') {
                extras.add(`file ${data.filename}`);
            }
        }
        return {
            key: node.key,
            parentId: node.parentId,
            role: node.role,
            createdAt: node.createdAt,
            summary: node.summary,
            text: texts.join('').trim(),
            extras: [...extras],
        };
    });
}

/**
 * Finds nodes that have no children, most recent first.
 */
export function findLeaves(nodes: TreeNode[]): TreeNode[] {
    const parents = new Set(nodes.map((node) => node.parentId));
    return nodes
        .filter((node) => !parents.has(node.key))
        .sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * Makes a digest without models: most recent branches, titled with
 * summaries of their leaf nodes.
 */
export function leafDigest(nodes: TreeNode[]): Omit<SpaceDigest, 'updatedAt'> {
    const byKey = new Map(nodes.map((node) => [node.key, node]));
    return {
        threads: findLeaves(nodes)
            .slice(0, MAX_THREADS)
            .map((leaf) => {
                // Use nearest summary towards root, in case leaf has none yet
                let node: TreeNode | undefined = leaf;
                while (node && !node.summary) {
                    node = byKey.get(node.parentId);
                }
                return { title: node?.summary ?? '', node: leaf.key };
            }),
    };
}

/**
 * Renders conversation tree as text for summarizer. Parents come before
 * their children, and siblings in order of creation.
 * @param nodes Nodes to render. Their ancestors must be included.
 * @param leaves Keys of nodes that end branches.
 * @param aliases Short ids of nodes, to save tokens.
 * @param excerptLimit How many characters of each message to include.
 */
export function renderTree(
    nodes: TreeNode[],
    leaves: Set<string>,
    aliases: Map<string, string>,
    excerptLimit: number,
): string {
    const children = new Map<string, TreeNode[]>();
    for (const node of nodes) {
        const siblings = children.get(node.parentId) ?? [];
        children.set(node.parentId, [...siblings, node]);
    }
    for (const siblings of children.values()) {
        siblings.sort((a, b) => a.createdAt - b.createdAt);
    }

    const parts: string[] = [];
    // Iterative depth-first walk; conversations can be very deep
    const stack = [...(children.get('root') ?? [])].reverse();
    while (true) {
        const node = stack.pop();
        if (!node) break;

        const header = [`[${aliases.get(node.key)}]`];
        if (node.parentId !== 'root') {
            header.push(`reply to ${aliases.get(node.parentId)},`);
        }
        header.push(node.role === 'user' ? 'User' : 'Assistant');
        if (node.summary) {
            header.push(`- "${node.summary}"`);
        }
        if (node.extras.length > 0) {
            header.push(`(${node.extras.join(', ')})`);
        }
        if (leaves.has(node.key)) {
            header.push('[BRANCH END]');
        }
        parts.push(header.join(' '));

        if (excerptLimit > 0 && node.text) {
            parts.push(
                node.text.length > excerptLimit
                    ? `${node.text.slice(0, excerptLimit)}...`
                    : node.text,
            );
        }
        parts.push('');

        stack.push(...[...(children.get(node.key) ?? [])].reverse());
    }
    return parts.join('\n');
}

/**
 * Renders as much of the tree as fits in MAX_INPUT_CHARS. Message content is
 * shortened first, and if that is not enough, older branches are left out.
 */
export function fitTree(
    nodes: TreeNode[],
    aliases: Map<string, string>,
): string {
    const byKey = new Map(nodes.map((node) => [node.key, node]));
    const leaves = findLeaves(nodes);
    let rendered = '';
    for (const branchLimit of BRANCH_LIMITS) {
        if (branchLimit !== BRANCH_LIMITS[0] && branchLimit >= leaves.length) {
            continue; // Would include everything again
        }
        // Included branches, with everything from their roots
        const included = new Map<string, TreeNode>();
        for (const leaf of leaves.slice(0, branchLimit)) {
            let node: TreeNode | undefined = leaf;
            while (node && !included.has(node.key)) {
                included.set(node.key, node);
                node = byKey.get(node.parentId);
            }
        }
        const includedLeaves = new Set(
            leaves.slice(0, branchLimit).map((leaf) => leaf.key),
        );
        for (const excerptLimit of EXCERPT_LIMITS) {
            rendered = renderTree(
                [...included.values()],
                includedLeaves,
                aliases,
                excerptLimit,
            );
            if (rendered.length <= MAX_INPUT_CHARS) {
                return rendered;
            }
        }
    }
    // Huge tree, and even its most recent branches do not fit
    return rendered.slice(0, MAX_INPUT_CHARS);
}
