import { any, eq, getKey, remove, select, update } from '@bensku/y-query';
import { Database } from '@hocuspocus/extension-database';
import { Hocuspocus } from '@hocuspocus/server';
import type * as Y from 'yjs';
import { allows, checkAccess } from '@/auth/acl';
import { getShareToken, loadProjectAcls, requireUser } from '@/auth/hook';
import {
    getMembers,
    MEMBERS_DOC,
    PROJECT_DOC,
    parseShareToken,
    projectOwner,
    USER_DOC,
    validateSpaceId,
} from '@/auth/project';
import { type Session, validateId } from '@/auth/user';
import type { ModelPrivacy } from '@/config/schema';
import { deleteAttachments } from '@/llm/attachment';
import { recordActivity, spaceActivity } from '@/llm/digest';
import { generateFragments } from '@/llm/generate';
import { resolveMinPrivacy, strictestPrivacy } from '@/llm/privacy';
import { SANDBOX_TYPES, spaceSandboxOwner } from '@/sandbox';
import {
    ChoiceTable,
    EventTable,
    FragmentTable,
    NodeTable,
} from '@/tables/node';
import { SpaceTable } from '@/tables/project';
import { ProjectTable, UserSettingsTable } from '@/tables/user';
import { BLOBS } from '@/utils/blob';
import { ClientMessage } from './messages';

/**
 * Where tombstones of deleted documents are stored. Deleted documents can't
 * be opened or stored again, e.g. by clients that had them open.
 */
const DELETED_DOCS_DIR = 'deleted-docs';

/**
 * Checks whether a document has been deleted. This reads its tombstone from
 * storage every time; results are not cached.
 * @param documentName Name of document.
 */
export async function isDeleted(documentName: string): Promise<boolean> {
    return (await BLOBS.read(`${DELETED_DOCS_DIR}/${documentName}`)) !== null;
}

/**
 * Gets where a document is stored.
 * @param documentName Name of document, as Hocuspocus has it.
 */
export function docBlobPath(documentName: string): string {
    return `docs/${documentName}`;
}

/**
 * Marks a document deleted, so that it can't be opened or stored again,
 * and disconnects everyone who has it open.
 * @param documentName Name of document.
 */
async function tombstone(documentName: string) {
    // Before disconnecting, so that nobody can open it again meanwhile
    await BLOBS.write(
        `${DELETED_DOCS_DIR}/${documentName}`,
        new TextEncoder().encode(new Date().toISOString()),
    );
    hocuspocus.closeConnections(documentName);
}

/**
 * What connections to documents have in their context. Sessions are not
 * kept here: each operation makes one from the request that opened the
 * WebSocket, so that it has current access; see sessionOf().
 */
interface ConnectionContext {
    /**
     * Id of user for user documents, otherwise id of project.
     */
    parentId: string;

    /**
     * Id of document within its parent: config, project, members or space id.
     */
    docId: string;
}

/**
 * Generations in progress, by document name. They are stopped if the
 * document is deleted.
 */
const GENERATIONS = new Map<string, Set<AbortController>>();

const s3Db = new Database({
    async fetch({ documentName }) {
        try {
            const data = await BLOBS.read(docBlobPath(documentName));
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
        if (await isDeleted(documentName)) {
            return; // Someone still had it open; don't bring it back
        }
        try {
            await BLOBS.write(docBlobPath(documentName), state);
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
        // Parent is user for user documents, otherwise project
        const parentId = validateId(parts[0], 'parent id');
        const docId = validateId(parts[1], 'doc id');

        // Prevent recreation of deleted docs by other clients with tombstones
        if (await isDeleted(data.documentName)) {
            throw new Error('doc has been deleted');
        }

        // Access control
        const session = await sessionOf(data.request);
        if (docId === USER_DOC) {
            // User's settings and list of projects
            checkAccess(session, [
                { type: 'read-user', resource: parentId },
                { type: 'write-user', resource: parentId },
            ]);
        } else {
            // Everything else belongs to a project
            await loadProjectAcls(session, parentId);
            if (docId === MEMBERS_DOC) {
                // Who can access the project
                checkAccess(session, [
                    { type: 'admin-project', resource: parentId },
                ]);
                data.connectionConfig.readOnly = true; // NEVER allow writes by client
            } else if (docId === PROJECT_DOC) {
                // Project's personas, spaces and their digests
                checkAccess(session, [
                    { type: 'read-project', resource: parentId },
                ]);
                if (
                    !allows(session, [
                        { type: 'write-project', resource: parentId },
                    ])
                ) {
                    data.connectionConfig.readOnly = true;
                }
            } else {
                // Space nodes and other data
                const resource = `${parentId}/${docId}`;
                checkAccess(session, [{ type: 'read-space', resource }]);
                if (!allows(session, [{ type: 'write-space', resource }])) {
                    data.connectionConfig.readOnly = true;
                }
            }
        }

        return { parentId, docId } satisfies ConnectionContext;
    },

    async onStateless({ payload, connection }) {
        const context = connection.context as ConnectionContext;
        try {
            await handleMessage(
                payload,
                await sessionOf(connection.request),
                context,
            );
        } catch (e) {
            // Thrown errors would be unhandled, and stop the whole server
            console.warn(
                'Handling message to',
                `${context.parentId}/${context.docId}`,
                'failed',
                e,
            );
        }
    },
});

/**
 * Makes a session for an operation on a WebSocket connection. Sessions are
 * not kept between operations, so that their access is always current.
 * @param request Request that opened the WebSocket.
 * @returns Session, without access to projects; see loadProjectAccess().
 */
function sessionOf(request: Request): Promise<Session> {
    // Bun's router gave this to crossws, which passed it on unchanged
    return requireUser(request as Bun.BunRequest);
}

/**
 * Handles a stateless message that client sent over connection to a
 * document. Requests that don't need the connection are HTTP endpoints
 * instead; see src/api.
 * @param payload The message.
 * @param session Session of client.
 * @param context Context of the connection.
 */
async function handleMessage(
    payload: string,
    session: Session,
    context: ConnectionContext,
) {
    const message = ClientMessage.parse(JSON.parse(payload));
    const { parentId, docId } = context;

    switch (message.type) {
        case 'generate': {
            const projectId = parentId;
            const spaceId = validateSpaceId(docId);
            await loadProjectAcls(session, projectId);
            checkAccess(session, [
                {
                    type: 'write-space',
                    resource: `${projectId}/${spaceId}`,
                },
            ]);
            // Open local connection to the doc
            // We're creating fragments async, and don't want them to be only partially saved if
            // the client happens to e.g. reconnect due to page refresh
            const documentName = `${projectId}/${spaceId}`;
            if (await isDeleted(documentName)) {
                throw new Error('space has been deleted');
            }
            const owner = await projectOwner(projectId);
            if (!owner) {
                throw new Error('project has been deleted');
            }
            // Both project's owner and whoever requested this may have
            // obligations about where its content goes
            const minPrivacy = strictestPrivacy(
                await Promise.all(
                    [...new Set([owner, session.user.id])].map(userMinPrivacy),
                ),
            );
            // Space is in use from now on, even if this fails
            recordActivity(projectId, spaceId).catch((e) =>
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
                            projectId,
                            doc,
                            node,
                            message.role,
                            spaceId,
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
                if (await isDeleted(documentName)) {
                    // Deleted meanwhile; generation may have stored more
                    await deleteSpaceData(projectId, spaceId);
                } else {
                    spaceActivity(projectId, spaceId).catch((e) =>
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
    }
}

/**
 * Gets token of a share link, or null if it is malformed.
 * @param shareToken Share token, as client gave it.
 */
function sharedWith(shareToken: string): string | null {
    try {
        return parseShareToken(shareToken).token;
    } catch {
        return null;
    }
}

/**
 * Disconnects everyone who uses a share link in a project.
 * @param projectId Project id.
 * @param token Token of the link.
 */
export function closeShareLinkConnections(projectId: string, token: string) {
    for (const document of hocuspocus.documents.values()) {
        if (!document.name.startsWith(`${projectId}/`)) {
            continue;
        }
        for (const conn of document.getConnections()) {
            const shareToken = getShareToken(conn.request);
            if (shareToken && sharedWith(shareToken) === token) {
                conn.close();
            }
        }
    }
}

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
        `${validateId(userId, 'user id')}/${USER_DOC}`,
        async (doc) => {
            minPrivacy = resolveMinPrivacy(
                getKey(doc, UserSettingsTable, 'settings')?.minPrivacy,
            );
        },
    );
    return minPrivacy;
}

/**
 * Deletes a space and everything related to it: its entry in project,
 * document, attachments and sandbox checkpoints.
 * @param projectId Project that the space is in.
 * @param spaceId Space id.
 */
export async function deleteSpace(projectId: string, spaceId: string) {
    validateSpaceId(spaceId);

    // Space disappears from UI first; if the rest fails, deleting can't be
    // retried from there, but nothing that user can see is left behind
    await openDocServer(`${projectId}/${PROJECT_DOC}`, async (doc) => {
        remove(doc, SpaceTable, spaceId);
    });
    await deleteSpaceContent(projectId, spaceId);
}

/**
 * Deletes a space, other than its entry in project.
 */
async function deleteSpaceContent(projectId: string, spaceId: string) {
    const documentName = `${projectId}/${spaceId}`;
    await tombstone(documentName);
    // Generations clean up after themselves once they have stopped
    for (const generation of GENERATIONS.get(documentName) ?? []) {
        generation.abort();
    }
    await deleteSpaceData(projectId, spaceId);
}

/**
 * Deletes what is stored for a space, other than its entry in project.
 */
async function deleteSpaceData(projectId: string, spaceId: string) {
    const documentName = `${projectId}/${spaceId}`;
    const results = await Promise.allSettled([
        // Personas of the space may have used different sandbox runtimes
        ...Object.values(SANDBOX_TYPES).map((runtime) =>
            runtime.deleteCheckpoints(spaceSandboxOwner(projectId, spaceId)),
        ),
        deleteAttachments(projectId, spaceId),
        BLOBS.delete(docBlobPath(documentName)),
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
 * Deletes a project and everything in it.
 * @param projectId Project id.
 */
export async function deleteProject(projectId: string) {
    const members = await getMembers(projectId);
    if (!members) {
        return; // Already deleted
    }

    // Project disappears from UI first, like spaces do
    for (const userId of members.members.keys()) {
        await openDocServer(`${userId}/${USER_DOC}`, async (doc) => {
            remove(doc, ProjectTable, projectId);
        });
    }

    // Nobody can access the project after this
    await tombstone(`${projectId}/${MEMBERS_DOC}`);

    const spaceIds = new Set<string>();
    await openDocServer(`${projectId}/${PROJECT_DOC}`, async (doc) => {
        for (const space of select(doc, SpaceTable, any())) {
            spaceIds.add(space.key);
        }
    });
    // Spaces that are open, but not listed, e.g. because deleting them
    // failed halfway; otherwise they'd be stored again once closed
    for (const name of hocuspocus.documents.keys()) {
        const [parent, docId] = name.split('/');
        if (
            parent === projectId &&
            docId !== PROJECT_DOC &&
            docId !== MEMBERS_DOC
        ) {
            spaceIds.add(docId as string);
        }
    }
    await tombstone(`${projectId}/${PROJECT_DOC}`);

    const results = await Promise.allSettled([
        ...[...spaceIds].map((spaceId) =>
            deleteSpaceContent(projectId, spaceId),
        ),
        BLOBS.delete(docBlobPath(`${projectId}/${PROJECT_DOC}`)),
        BLOBS.delete(docBlobPath(`${projectId}/${MEMBERS_DOC}`)),
    ]);
    for (const result of results) {
        if (result.status === 'rejected') {
            console.error(
                'Deleting project',
                projectId,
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
