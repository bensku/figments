import { eq, getKey, remove, select, update } from '@bensku/y-query';
import { Database } from '@hocuspocus/extension-database';
import { Hocuspocus } from '@hocuspocus/server';
import type * as Y from 'yjs';
import type z from 'zod';
import { checkAccess } from '@/auth/acl';
import { type Session, validateId } from '@/auth/user';
import type { ModelPrivacy } from '@/config/schema';
import { deleteAttachments } from '@/llm/attachment';
import {
    recordActivity,
    scheduleDigest,
    spaceActivity,
    summarizeNow,
} from '@/llm/digest';
import { generateFragments } from '@/llm/generate';
import { resolveMinPrivacy, strictestPrivacy } from '@/llm/privacy';
import { SANDBOX_TYPES, spaceSandboxOwner } from '@/sandbox';
import {
    ChoiceTable,
    EventTable,
    FragmentTable,
    NodeTable,
} from '@/tables/node';
import { isDigestStale, SpaceTable, UserSettingsTable } from '@/tables/user';
import { BLOBS } from '@/utils/blob';
import { ClientMessage, type ServerMessage } from './messages';

/**
 * Whether documents are known to have been deleted, by name. Deleted
 * documents can't be opened or stored again, e.g. by clients that had them
 * open. Blobs under DELETED_DOCS_DIR keep this over restarts.
 */
const DELETED_DOCS = new Map<string, boolean>();

const DELETED_DOCS_DIR = 'deleted-docs';

export async function isDeleted(documentName: string): Promise<boolean> {
    let deleted = DELETED_DOCS.get(documentName);
    if (deleted === undefined) {
        const marker = await BLOBS.read(`${DELETED_DOCS_DIR}/${documentName}`);
        // Deletion may have been requested while the marker was read
        deleted = DELETED_DOCS.get(documentName) ?? marker !== null;
        DELETED_DOCS.set(documentName, deleted);
    }
    return deleted;
}

/**
 * Generations in progress, by document name. They are stopped if the
 * document is deleted.
 */
const GENERATIONS = new Map<string, Set<AbortController>>();

const s3Db = new Database({
    async fetch({ documentName }) {
        try {
            const data = await BLOBS.read(`docs/${documentName}`);
            if (data === null) {
                // Document does not yet exist. This is completely normal
                return null;
            }
            return new Uint8Array(data);
        } catch (e) {
            console.error(e);
            throw e;
        }
    },

    async store({ documentName, state }) {
        if (DELETED_DOCS.get(documentName)) {
            return; // Someone still had it open; don't bring it back
        }
        try {
            await BLOBS.write(`docs/${documentName}`, state);
        } catch (e) {
            console.error(e);
            throw e;
        }
    },
});

export const hocuspocus = new Hocuspocus({
    extensions: [s3Db],

    async onAuthenticate(data) {
        // Validate that document name follows expected pattern
        const parts = data.documentName.split('/');
        if (parts.length !== 2) {
            console.warn('Invalid document name', data.documentName);
            throw new Error();
        }
        const userId = validateId(parts[0], 'user id');
        const docId = validateId(parts[1], 'doc id');

        // Session is set as default context during WebSocket upgrade
        const session = data.context.session as Session;

        // Access control
        if (docId === 'config') {
            // User config
            // TODO try to separate spaces of user better from other user data
            checkAccess(session, [
                { type: 'read-user', resource: userId },
                { type: 'write-user', resource: userId },
            ]);
        } else {
            // Access space nodes and other data
            if (await isDeleted(data.documentName)) {
                // Client that had the space open when it was deleted
                throw new Error('space has been deleted');
            }
            checkAccess(session, [
                {
                    type: 'read-space',
                    resource: `${userId}/${docId}`,
                },
            ]);
            try {
                checkAccess(session, [
                    {
                        type: 'write-space',
                        resource: `${userId}/${docId}`,
                    },
                ]);
            } catch (_e) {
                // No write access
                data.connectionConfig.readOnly = true;
            }
        }

        return {
            session,
            userId,
            docId,
        };
    },

    async onStateless({ payload, connection }) {
        const message = ClientMessage.parse(JSON.parse(payload));
        const session = connection.context.session as Session;
        const userId = connection.context.userId as string;

        switch (message.type) {
            case 'generate': {
                checkAccess(session, [
                    {
                        type: 'write-space',
                        resource: `${userId}/${connection.context.docId}`,
                    },
                ]);
                // Open local connection to the doc
                // We're creating fragments async, and don't want them to be only partially saved if
                // the client happens to e.g. reconnect due to page refresh
                const documentName = `${userId}/${connection.context.docId}`;
                if (DELETED_DOCS.get(documentName)) {
                    throw new Error('space has been deleted');
                }
                // Both space's owner and whoever requested this may have
                // obligations about where its content goes
                const minPrivacy = strictestPrivacy(
                    await Promise.all(
                        [...new Set([userId, session.user.id])].map(
                            userMinPrivacy,
                        ),
                    ),
                );
                // Space is in use from now on, even if this fails
                recordActivity(userId, connection.context.docId).catch((e) =>
                    console.warn(
                        'Recording activity of',
                        documentName,
                        'failed',
                        e,
                    ),
                );
                const abort = new AbortController();
                const generations = GENERATIONS.get(documentName) ?? new Set();
                GENERATIONS.set(documentName, generations.add(abort));
                try {
                    await openDocServer(documentName, async (doc) => {
                        const node = getKey(doc, NodeTable, message.node);
                        if (node) {
                            if (message.force) {
                                // If requested, DELETE all previous content
                                const fragments = select(
                                    doc,
                                    FragmentTable,
                                    eq('node', node.key),
                                );
                                for (const fragment of fragments) {
                                    remove(doc, FragmentTable, fragment.key);
                                }
                                // Wipe stale timing events from prior generation
                                const events = select(
                                    doc,
                                    EventTable,
                                    eq('node', node.key),
                                );
                                for (const event of events) {
                                    remove(doc, EventTable, event.key);
                                }
                                // Wipe stale generated reply choices
                                const choices = select(
                                    doc,
                                    ChoiceTable,
                                    eq('node', node.key),
                                );
                                for (const choice of choices) {
                                    remove(doc, ChoiceTable, choice.key);
                                }
                                // Clear stale token counts so they're not displayed
                                // until the new generation reports fresh ones
                                // Not completed again until checkpointed;
                                // replies must not continue from old sandbox
                                update(doc, NodeTable, {
                                    key: node.key,
                                    completed: false,
                                    inputTokens: undefined,
                                    cachedInputTokens: undefined,
                                    outputTokens: undefined,
                                });
                            }
                            // Generate content fragments
                            await generateFragments(
                                userId,
                                doc,
                                node,
                                message.role,
                                connection.context.docId,
                                minPrivacy,
                                abort.signal,
                            );
                        } else {
                            console.warn(
                                'Missing node',
                                message.node,
                                'in doc',
                                documentName,
                                ', cannot generate it',
                            );
                        }
                    });
                } finally {
                    generations.delete(abort);
                    if (generations.size === 0) {
                        GENERATIONS.delete(documentName);
                    }
                    if (DELETED_DOCS.get(documentName)) {
                        // Deleted meanwhile; generation may have stored more
                        await deleteSpaceData(userId, connection.context.docId);
                    } else {
                        spaceActivity(userId, connection.context.docId).catch(
                            (e) =>
                                console.warn(
                                    'Recording activity of',
                                    documentName,
                                    'failed',
                                    e,
                                ),
                        );
                    }
                }
                break;
            }
            case 'deleteSpace': {
                // Spaces are listed in user's config, so that is where
                // deleting them is requested
                if (connection.context.docId !== 'config') {
                    throw new Error('spaces are deleted through user config');
                }
                checkAccess(session, [
                    { type: 'write-user', resource: userId },
                ]);
                await deleteSpace(userId, message.space);
                break;
            }
            case 'refreshDigest': {
                if (connection.context.docId !== 'config') {
                    throw new Error(
                        'digests are refreshed through user config',
                    );
                }
                checkAccess(session, [
                    { type: 'write-user', resource: userId },
                ]);
                validateId(message.space, 'space id');
                if (message.force) {
                    if (process.env.NODE_ENV === 'production') {
                        throw new Error('forced digests are for development');
                    }
                    const start = Date.now();
                    let reply: z.infer<typeof ServerMessage>;
                    try {
                        const report = await summarizeNow(
                            userId,
                            message.space,
                        );
                        reply = {
                            type: 'digestReport',
                            space: message.space,
                            ...report,
                            duration: Date.now() - start,
                        };
                    } catch (e) {
                        console.warn('Forced digest failed', e);
                        reply = {
                            type: 'digestReport',
                            space: message.space,
                            status: 'failed',
                            error: String(e),
                            duration: Date.now() - start,
                        };
                    }
                    connection.sendStateless(JSON.stringify(reply));
                    break;
                }
                let stale = false;
                await openDocServer(`${userId}/config`, async (doc) => {
                    const row = getKey(doc, SpaceTable, message.space);
                    stale = !!row && isDigestStale(row);
                });
                if (stale) {
                    scheduleDigest(userId, message.space);
                }
                break;
            }
        }
    },
});

/**
 * Gets least private level of models that a user allows.
 * @param userId User id.
 * @returns Minimum privacy level, or undefined if there is no requirement.
 */
export async function userMinPrivacy(
    userId: string,
): Promise<ModelPrivacy | undefined> {
    let minPrivacy: ModelPrivacy | undefined;
    await openDocServer(
        `${validateId(userId, 'user id')}/config`,
        async (doc) => {
            minPrivacy = resolveMinPrivacy(
                getKey(doc, UserSettingsTable, 'settings')?.minPrivacy,
            );
        },
    );
    return minPrivacy;
}

/**
 * Deletes a space and everything related to it: its document, attachments
 * and sandbox checkpoints.
 * @param userId Owner of the space.
 * @param spaceId Space id.
 */
async function deleteSpace(userId: string, spaceId: string) {
    validateId(spaceId, 'space id');
    if (spaceId === 'config') {
        throw new Error('invalid space id'); // That is user's config document
    }
    const documentName = `${userId}/${spaceId}`;

    // Space disappears from UI first; if the rest fails, deleting can't be
    // retried from there, but nothing that user can see is left behind
    await openDocServer(`${userId}/config`, async (doc) => {
        remove(doc, SpaceTable, spaceId);
    });

    // Clients that have the space open try to reconnect, and would otherwise
    // bring it back
    DELETED_DOCS.set(documentName, true);
    await BLOBS.write(
        `${DELETED_DOCS_DIR}/${documentName}`,
        new TextEncoder().encode(new Date().toISOString()),
    );
    hocuspocus.closeConnections(documentName);
    // Generations clean up after themselves once they have stopped
    for (const generation of GENERATIONS.get(documentName) ?? []) {
        generation.abort();
    }
    await deleteSpaceData(userId, spaceId);
}

/**
 * Deletes what is stored for a space, other than its entry in user's config.
 */
async function deleteSpaceData(userId: string, spaceId: string) {
    const documentName = `${userId}/${spaceId}`;
    const results = await Promise.allSettled([
        // Personas of the space may have used different sandbox runtimes
        ...Object.values(SANDBOX_TYPES).map((runtime) =>
            runtime.deleteCheckpoints(spaceSandboxOwner(userId, spaceId)),
        ),
        deleteAttachments(userId, spaceId),
        BLOBS.delete(`docs/${documentName}`),
    ]);
    for (const result of results) {
        if (result.status === 'rejected') {
            console.error(
                'Deleting space',
                documentName,
                'failed',
                result.reason,
            );
        }
    }
}

/**
 * Open a document on server, do things on it, then close it.
 */
export async function openDocServer(
    documentName: string,
    callback: (doc: Y.Doc) => Promise<void>,
) {
    const conn = await hocuspocus.openDirectConnection(documentName);
    if (!conn.document) {
        throw new Error();
    }
    try {
        await callback(conn.document);
    } finally {
        await conn.disconnect();
    }
}
