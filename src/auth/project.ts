import type { UUID } from 'node:crypto';
import { any, getKey, type Row, remove, select, upsert } from '@bensku/y-query';
import * as Y from 'yjs';
import { docBlobPath, isDeleted, openDocServer } from '@/sync/server';
import {
    MemberTable,
    type ProjectRole,
    ShareLinkTable,
} from '@/tables/members';
import { ProjectTable } from '@/tables/user';
import { BLOBS } from '@/utils/blob';
import type { Action } from './acl';
import { InvalidId, type Session, validateId } from './user';

/**
 * Projects contain spaces, which are documents named
 * `{projectId}/{spaceId}`. Besides them, a project has these documents.
 */

/**
 * Document with project's personas and list of its spaces.
 */
export const PROJECT_DOC = 'project';

/**
 * Document that decides who can access the project. Only server writes it.
 */
export const MEMBERS_DOC = 'members';

/**
 * Users have a document `{userId}/config` too; this can't be a space id
 * either, so that names of user and project documents never collide.
 */
export const USER_DOC = 'config';

const RESERVED_DOC_IDS = new Set([PROJECT_DOC, MEMBERS_DOC, USER_DOC]);

/**
 * Validates id of a space. Names of project's other documents are not
 * valid space ids.
 * @returns The space id.
 */
export function validateSpaceId(id: string | null | undefined): string {
    const spaceId = validateId(id, 'space id');
    if (RESERVED_DOC_IDS.has(spaceId)) {
        throw new InvalidId('invalid space id');
    }
    return spaceId;
}

/**
 * What is in project's members document.
 */
export interface ProjectMembers {
    /**
     * Roles of members, by user id.
     */
    members: Map<string, ProjectRole>;

    /**
     * Share links, by token.
     */
    links: Map<string, Row<typeof ShareLinkTable>>;
}

function membersDocName(projectId: string) {
    return `${projectId}/${MEMBERS_DOC}`;
}

function readMembers(doc: Y.Doc): ProjectMembers {
    return {
        members: new Map(
            select(doc, MemberTable, any()).map((row) => [row.key, row.role]),
        ),
        links: new Map(
            select(doc, ShareLinkTable, any()).map((row) => [row.key, row]),
        ),
    };
}

/**
 * Gets members of a project. They are read from storage every time, so that
 * changes to them, e.g. revoked share links, apply right away.
 * @param projectId Project id.
 * @returns Members, or null if the project does not exist.
 */
export async function getMembers(
    projectId: string,
): Promise<ProjectMembers | null> {
    const documentName = membersDocName(validateId(projectId, 'project id'));
    // Not opened through Hocuspocus, which would store it again after reading
    const data = await BLOBS.read(docBlobPath(documentName));
    // After reading, so that deletion during the read is noticed too
    if (!data || (await isDeleted(documentName))) {
        return null;
    }
    const doc = new Y.Doc();
    try {
        Y.applyUpdate(doc, new Uint8Array(data));
        return readMembers(doc);
    } finally {
        doc.destroy();
    }
}

/**
 * Changes members document of a project, creating it if needed.
 * @param projectId Project id.
 * @param change Makes the changes.
 * @returns Members after the change.
 */
async function updateMembers(
    projectId: string,
    change: (doc: Y.Doc) => void,
): Promise<ProjectMembers> {
    const documentName = membersDocName(projectId);
    if (await isDeleted(documentName)) {
        throw new Error('project has been deleted');
    }
    let members: ProjectMembers | undefined;
    await openDocServer(documentName, async (doc) => {
        change(doc);
        members = readMembers(doc);
    });
    if (!members) {
        throw new Error();
    }
    return members;
}

/**
 * Gets owner of a project.
 * @returns User id of owner, or undefined if the project does not exist.
 */
export async function projectOwner(
    projectId: string,
): Promise<string | undefined> {
    const members = await getMembers(projectId);
    for (const [userId, role] of members?.members ?? []) {
        if (role === 'owner') {
            return userId;
        }
    }
    return undefined;
}

/**
 * Share token, as clients give it: `{projectId}.{token}` for projects and
 * `{projectId}.{spaceId}.{token}` for spaces.
 */
export interface ShareToken {
    projectId: string;
    spaceId?: string;
    token: string;
}

export function parseShareToken(value: string): ShareToken {
    const parts = value.split('.');
    if (parts.length === 2) {
        return {
            projectId: validateId(parts[0], 'project id'),
            token: validateId(parts[1], 'share token'),
        };
    }
    if (parts.length === 3) {
        return {
            projectId: validateId(parts[0], 'project id'),
            spaceId: validateSpaceId(parts[1]),
            token: validateId(parts[2], 'share token'),
        };
    }
    throw new Error('invalid share token');
}

/**
 * Makes a session for someone who has a share link. They act as owner of
 * the project, but can only do what the link allows.
 */
export async function shareLinkSession(share: ShareToken): Promise<Session> {
    const members = await getMembers(share.projectId);
    const link = members?.links.get(share.token);
    if (!link || link.space !== share.spaceId) {
        throw new Error('invalid share token');
    }
    const owner = await projectOwner(share.projectId);
    if (!owner) {
        throw new Error('invalid share token');
    }

    const { projectId, spaceId } = share;
    const access: Action[] = spaceId
        ? [
              { type: 'read-space', resource: `${projectId}/${spaceId}` },
              { type: 'read-upload', resource: `${projectId}/${spaceId}/*` },
          ]
        : [
              { type: 'read-project', resource: projectId },
              { type: 'read-space', resource: `${projectId}/*` },
              { type: 'read-upload', resource: `${projectId}/**` },
          ];
    if (link.allowWrites) {
        access.push(
            ...(spaceId
                ? ([
                      {
                          type: 'write-space',
                          resource: `${projectId}/${spaceId}`,
                      },
                      {
                          type: 'write-upload',
                          resource: `${projectId}/${spaceId}`,
                      },
                  ] satisfies Action[])
                : ([
                      { type: 'write-project', resource: projectId },
                      { type: 'write-space', resource: `${projectId}/*` },
                      { type: 'write-upload', resource: `${projectId}/**` },
                  ] satisfies Action[])),
        );
    }
    return {
        user: { id: owner, displayName: 'unknown' },
        access,
        shareLink: share,
    };
}

/**
 * Namespace of default project ids, see defaultProjectId().
 */
const DEFAULT_PROJECT_NAMESPACE: UUID = '0b5e8a52-6d1c-4f0e-9a3b-6f3f2f8e9c41';

/**
 * Gets id of user's default project. It is derived from user id, so that it
 * can be created whenever it is found to be missing, without creating two
 * when that happens twice at once. Clients can't choose project ids, so
 * nobody else can take it first.
 */
export function defaultProjectId(userId: string): string {
    return Bun.randomUUIDv5(userId, DEFAULT_PROJECT_NAMESPACE);
}

/**
 * Creates default project of user, if it does not exist yet.
 * @returns Id of the default project.
 */
export async function ensureDefaultProject(userId: string): Promise<string> {
    const projectId = defaultProjectId(userId);
    if (!(await getMembers(projectId))) {
        // UI shows this as Personal regardless of name
        await createProject(userId, 'Personal', projectId);
    }
    return projectId;
}

/**
 * Creates a project.
 * @param ownerId User who owns the project.
 * @param name Name of project.
 * @param projectId Id of project; random if not given.
 * @returns Id of the project.
 */
export async function createProject(
    ownerId: string,
    name: string,
    projectId: string = crypto.randomUUID(),
): Promise<string> {
    // Before members, so that project never exists without being listed
    await openDocServer(`${ownerId}/${USER_DOC}`, async (doc) => {
        if (!getKey(doc, ProjectTable, projectId)) {
            upsert(doc, ProjectTable, { key: projectId, name });
        }
    });
    await updateMembers(projectId, (doc) => {
        upsert(doc, MemberTable, { key: ownerId, role: 'owner' });
    });
    return projectId;
}

/**
 * Creates a share link.
 * @param projectId Project id.
 * @param spaceId Id of space this link permits. If undefined, whole project!
 * @param allowWrites Whether the link allows changes.
 * @returns The link's token.
 */
export async function createShareLink(
    projectId: string,
    spaceId: string | undefined,
    allowWrites: boolean,
): Promise<string> {
    const token = crypto.randomUUID();
    await updateMembers(projectId, (doc) => {
        upsert(doc, ShareLinkTable, {
            key: token,
            space: spaceId,
            allowWrites,
            createdAt: Date.now(),
        });
    });
    return token;
}

/**
 * Revokes a share link. Connections that already use it are not closed!
 * @param projectId Project id.
 * @param token Token of the link.
 */
export async function revokeShareLink(projectId: string, token: string) {
    await updateMembers(projectId, (doc) => {
        remove(doc, ShareLinkTable, token);
    });
}
