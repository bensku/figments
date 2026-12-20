import { getKey, update } from '@bensku/y-query';
import { generateText, Output } from 'ai';
import z from 'zod';
import { projectOwner } from '@/auth/project';
import { CONFIG } from '@/config';
import type { ModelPrivacy } from '@/config/schema';
import { isDeleted, openDocServer, userMinPrivacy } from '@/sync/server';
import { isDigestStale, type SpaceDigest, SpaceTable } from '@/tables/project';
import {
    fitTree,
    leafDigest,
    MAX_THREADS,
    readTree,
    type TreeNode,
} from './digest-tree';
import { featureCallOptions } from './feature/adapter';
import { MODEL_MAP } from './model';
import { meetsPrivacy } from './privacy';

/**
 * How long (ms) a space must be idle after a node finishes before its digest
 * is updated. Branches are often explored in bursts, and there is no point
 * summarizing after every reply. Stale digests are also updated when they
 * are shown on home page.
 */
const DIGEST_IDLE_DELAY = 5 * 60_000;

const GeneratedDigest = z.object({
    title: z.string(),
    gist: z.string(),
    threads: z.array(
        z.object({
            title: z.string(),
            summary: z.string(),
            node: z.string(),
        }),
    ),
});

/**
 * Digest made by summarizeSpace, with information for troubleshooting.
 */
interface SummaryResult {
    digest: Omit<SpaceDigest, 'updatedAt'>;
    /**
     * Title for the space, if model made one.
     */
    title?: string;
    /**
     * Why digest was not made by model, or what was wrong with its output.
     */
    note?: string;
    /**
     * Conversation tree as given to model.
     */
    input?: string;
    /**
     * Feature configurations given to model, e.g. thinking=true.
     */
    features?: string;
    /**
     * Tokens used by model.
     */
    usage?: { input?: number; output?: number; reasoning?: number };
}

/**
 * Summarizes content of a space for browsing it from home page.
 *
 * The whole tree is summarized every time, without previous digest:
 * summarizing summaries would gradually lose the point of the space.
 * @param nodes Nodes of the space.
 * @param minPrivacy Least private level of models that the space's owner
 * allows, or undefined for no requirement.
 * @returns Digest, without updatedAt; that is set by caller.
 */
async function summarizeSpace(
    nodes: TreeNode[],
    minPrivacy: ModelPrivacy | undefined,
): Promise<SummaryResult> {
    if (nodes.length === 0) {
        return { digest: { threads: [] }, note: 'Space has no messages' };
    }
    // If summarizer is unavailable, or user has not allowed it
    // digest without model is still better than nothing
    const model = MODEL_MAP.get(CONFIG.summarizer.model);
    if (!model) {
        return {
            digest: leafDigest(nodes),
            note: `Summarizer model ${CONFIG.summarizer.model} not found; used branch titles`,
        };
    }
    if (!meetsPrivacy(model.config.privacy, minPrivacy)) {
        return {
            digest: leafDigest(nodes),
            note: `Summarizer model ${CONFIG.summarizer.model} has privacy ${model.config.privacy ?? 'unknown'}, but owner requires ${minPrivacy}; used branch titles`,
        };
    }

    // Short ids are cheaper for model, and less likely to be mistyped
    const aliases = new Map<string, string>();
    const keys = new Map<string, string>();
    [...nodes]
        .sort((a, b) => a.createdAt - b.createdAt)
        .forEach((node, i) => {
            aliases.set(node.key, `m${i + 1}`);
            keys.set(`m${i + 1}`, node.key);
        });

    const input = fitTree(nodes, aliases);
    const result = await generateText({
        model: model.model,
        ...featureCallOptions(model.config, CONFIG.summarizer.features),
        system: `You write overviews of conversations in an AI chat application. Users fork conversations into branches to explore different directions, and come back to them later, sometimes after months. Your overview should help them remember what the conversation was about and find the branch they want.`,
        messages: [
            {
                role: 'user',
                content: `Below is a conversation tree. Each message has an id, and replies name the message they reply to. A message with several replies is where the conversation branches. Long messages are cut short.

<conversation>
${input}
</conversation>

Write an overview of it:
- title: 2-6 words naming the subject of the conversation as a whole, first word capitalized only. Not a sentence; no quotes or trailing punctuation.
- gist: what the conversation as a whole is about, in at most 25 words. State the subject and any outcome directly, like a subtitle. Do not narrate how the conversation went, and do not start with "This conversation", "The user" or "After".
- threads: up to ${MAX_THREADS} main lines of exploration, most significant first. Treat branches that only retry the same thing (e.g. regenerated replies) as one thread. For each:
  - title: 2-5 words on what sets the thread apart from the others, first word capitalized only. Do not repeat the gist.
  - summary: where the thread got to, e.g. what was concluded or decided, in at most 15 words
  - node: id of the message to open for the thread, usually one marked [BRANCH END]
A conversation with no branches has one thread. Write in the language the conversation is in.`,
            },
        ],
        output: Output.object({ schema: GeneratedDigest }),
    });

    const { title, gist, threads } = result.output;
    const validThreads = threads.flatMap((thread) => {
        const node = keys.get(thread.node.replace(/[[\]]/g, '').trim());
        return node ? [{ ...thread, node }] : [];
    });
    const invalid = threads.length - validThreads.length;
    return {
        title: title.trim() || undefined,
        digest: {
            gist,
            threads:
                validThreads.length > 0
                    ? validThreads.slice(0, MAX_THREADS)
                    : leafDigest(nodes).threads,
        },
        features: CONFIG.summarizer.features
            ?.map(({ feature, value }) =>
                model.config.features.includes(feature)
                    ? `${feature}=${value}`
                    : `${feature}=${value} (not supported by model, ignored)`,
            )
            .join(', '),
        usage: {
            input: result.usage.inputTokens,
            output: result.usage.outputTokens,
            reasoning: result.usage.outputTokenDetails.reasoningTokens,
        },
        note:
            validThreads.length === 0
                ? 'Model gave no threads with valid ids; used branch titles'
                : invalid > 0
                  ? `Model gave ${invalid} thread(s) with invalid ids; they were left out`
                  : undefined,
        input,
    };
}

/**
 * Pending digest updates, by document name.
 */
const SCHEDULED = new Map<string, ReturnType<typeof setTimeout>>();

/**
 * Digest updates that are running, by document name. Each has the update
 * that was requested while it was running, if any.
 */
const RUNNING = new Map<string, boolean>();

/**
 * Records that a space is active now. This also marks it as used; see
 * isSpaceUnused().
 * @param projectId Project that the space is in.
 * @param spaceId Space id.
 */
export async function recordActivity(projectId: string, spaceId: string) {
    await openDocServer(`${projectId}/project`, async (doc) => {
        if (getKey(doc, SpaceTable, spaceId)) {
            update(doc, SpaceTable, { key: spaceId, lastActiveAt: Date.now() });
        }
    });
}

/**
 * Records that a space was active, and updates its digest once it has been
 * idle for a while.
 * @param projectId Project that the space is in.
 * @param spaceId Space id.
 */
export async function spaceActivity(projectId: string, spaceId: string) {
    await recordActivity(projectId, spaceId);
    scheduleDigest(projectId, spaceId, DIGEST_IDLE_DELAY);
}

/**
 * Updates digest of a space after a delay. If an update is already
 * scheduled, it is postponed.
 * @param projectId Project that the space is in.
 * @param spaceId Space id.
 * @param delay Delay in milliseconds.
 */
export function scheduleDigest(projectId: string, spaceId: string, delay = 0) {
    const documentName = `${projectId}/${spaceId}`;
    clearTimeout(SCHEDULED.get(documentName));
    SCHEDULED.set(
        documentName,
        setTimeout(() => {
            SCHEDULED.delete(documentName);
            updateDigest(projectId, spaceId).catch((e) =>
                console.warn('Updating digest of', documentName, 'failed', e),
            );
        }, delay),
    );
}

/**
 * Updates digest of a space soon, if it is missing or stale.
 * @param projectId Project that the space is in.
 * @param spaceId Space id.
 */
export async function refreshDigestIfStale(projectId: string, spaceId: string) {
    let stale = false;
    await openDocServer(`${projectId}/project`, async (doc) => {
        const row = getKey(doc, SpaceTable, spaceId);
        stale = !!row && isDigestStale(row);
    });
    if (stale) {
        scheduleDigest(projectId, spaceId);
    }
}

/**
 * What happened when digest was updated, for troubleshooting.
 */
export type DigestReport = Omit<SummaryResult, 'digest'> & {
    status: 'updated' | 'queued' | 'missing';
};

/**
 * Updates digest of a space immediately, for troubleshooting.
 * @param projectId Project that the space is in.
 * @param spaceId Space id.
 */
export async function summarizeNow(
    projectId: string,
    spaceId: string,
): Promise<DigestReport> {
    clearTimeout(SCHEDULED.get(`${projectId}/${spaceId}`));
    SCHEDULED.delete(`${projectId}/${spaceId}`);
    return await updateDigest(projectId, spaceId);
}

async function updateDigest(
    projectId: string,
    spaceId: string,
): Promise<DigestReport> {
    const documentName = `${projectId}/${spaceId}`;
    if (RUNNING.has(documentName)) {
        RUNNING.set(documentName, true); // Run again once current one is done
        return { status: 'queued' };
    }
    RUNNING.set(documentName, false);
    try {
        if (await isDeleted(documentName)) {
            return { status: 'missing' };
        }
        let exists = false;
        await openDocServer(`${projectId}/project`, async (doc) => {
            exists = !!getKey(doc, SpaceTable, spaceId);
        });
        if (!exists) {
            return { status: 'missing' }; // Deleted, or never fully created
        }

        const owner = await projectOwner(projectId);
        if (!owner) {
            return { status: 'missing' }; // Project was deleted
        }

        // Anything that happens after this makes the digest stale
        const updatedAt = Date.now();
        // Digests are for owner, so their obligations apply
        const minPrivacy = await userMinPrivacy(owner);
        let nodes: TreeNode[] = [];
        await openDocServer(documentName, async (doc) => {
            nodes = readTree(doc);
        });
        const { digest, title, ...report } = await summarizeSpace(
            nodes,
            minPrivacy,
        );
        if (await isDeleted(documentName)) {
            return { status: 'missing' };
        }

        let retitled = false;
        await openDocServer(`${projectId}/project`, async (doc) => {
            // Check title again; user may have renamed space meanwhile
            const row = getKey(doc, SpaceTable, spaceId);
            if (!row) {
                return;
            }
            retitled =
                title !== undefined &&
                title !== row.title &&
                row.titleGenerated;
            update(doc, SpaceTable, {
                key: spaceId,
                digest: { ...digest, updatedAt },
                ...(retitled && { title, titleGenerated: true }),
            });
        });
        return {
            status: 'updated',
            ...report,
            title: retitled ? title : undefined,
        };
    } finally {
        const again = RUNNING.get(documentName);
        RUNNING.delete(documentName);
        if (again) {
            scheduleDigest(projectId, spaceId);
        }
    }
}
