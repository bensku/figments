import { describe, expect, test } from 'bun:test';
import { uniqueUser } from '@/test/server';
import { type Action, allows } from './acl';
import { loadProjectAcls } from './hook';
import {
    createProject,
    createShareLink,
    defaultProjectId,
    ensureDefaultProject,
    getMembers,
    parseShareToken,
    projectOwner,
    revokeShareLink,
    shareLinkSession,
    validateSpaceId,
} from './project';
import { InvalidId, type Session } from './user';

/**
 * Makes a session like requireUser() would for a logged in user.
 */
function userSession(id: string): Session {
    return {
        user: { id, displayName: id },
        access: [
            { type: 'read-user', resource: id },
            { type: 'write-user', resource: id },
        ],
    };
}

/**
 * Every project action on a project or its spaces, for checking that only
 * expected ones are allowed.
 */
function projectActions(projectId: string, spaceId = 'space'): Action[] {
    return [
        { type: 'read-project', resource: projectId },
        { type: 'write-project', resource: projectId },
        { type: 'admin-project', resource: projectId },
        { type: 'read-space', resource: `${projectId}/${spaceId}` },
        { type: 'write-space', resource: `${projectId}/${spaceId}` },
        { type: 'read-upload', resource: `${projectId}/${spaceId}/file` },
        { type: 'write-upload', resource: `${projectId}/${spaceId}` },
    ];
}

/**
 * Types of actions that a session allows on a project and its space.
 */
function allowedTypes(session: Session, projectId: string, spaceId?: string) {
    return projectActions(projectId, spaceId)
        .filter((action) => allows(session, [action]))
        .map((action) => action.type);
}

describe('validateSpaceId', () => {
    test.each([
        'config',
        'project',
        'members',
    ])('rejects name of other document: %s', (id) => {
        expect(() => validateSpaceId(id)).toThrow(InvalidId);
    });

    test('accepts ordinary space ids', () => {
        const id = crypto.randomUUID();
        expect(validateSpaceId(id)).toBe(id);
    });
});

describe('parseShareToken', () => {
    test('parses project tokens', () => {
        expect(parseShareToken('p.t')).toEqual({ projectId: 'p', token: 't' });
    });

    test('parses space tokens', () => {
        expect(parseShareToken('p.s.t')).toEqual({
            projectId: 'p',
            spaceId: 's',
            token: 't',
        });
    });

    test.each([
        '',
        'p',
        'p.s.t.x',
        'p.members.t',
        'p*.t',
        'p.',
    ])('rejects %p', (value) => {
        expect(() => parseShareToken(value)).toThrow();
    });
});

describe('projects', () => {
    test('creator is owner', async () => {
        const alice = uniqueUser('alice');
        const projectId = await createProject(alice, 'Test');
        expect(await projectOwner(projectId)).toBe(alice);
        expect((await getMembers(projectId))?.members.get(alice)).toBe('owner');
    });

    test('unknown projects have no members', async () => {
        expect(await getMembers(crypto.randomUUID())).toBeNull();
        expect(await projectOwner(crypto.randomUUID())).toBeUndefined();
    });

    test('default project id is stable and per user', () => {
        const alice = uniqueUser('alice');
        expect(defaultProjectId(alice)).toBe(defaultProjectId(alice));
        expect(defaultProjectId(alice)).not.toBe(
            defaultProjectId(uniqueUser('bob')),
        );
    });

    test('default project is created once', async () => {
        const alice = uniqueUser('alice');
        const [first, second] = await Promise.all([
            ensureDefaultProject(alice),
            ensureDefaultProject(alice),
        ]);
        expect(first).toBe(second);
        expect(await projectOwner(first)).toBe(alice);
    });
});

describe('loadProjectAcls', () => {
    test('gives owner everything in project', async () => {
        const alice = uniqueUser('alice');
        const projectId = await createProject(alice, 'Test');
        const session = userSession(alice);
        await loadProjectAcls(session, projectId);
        expect(allowedTypes(session, projectId)).toEqual(
            projectActions(projectId).map((action) => action.type),
        );
    });

    test('gives nothing to others', async () => {
        const projectId = await createProject(uniqueUser('alice'), 'Test');
        const session = userSession(uniqueUser('bob'));
        await loadProjectAcls(session, projectId);
        expect(allowedTypes(session, projectId)).toEqual([]);
    });

    test('gives nothing in other projects', async () => {
        const alice = uniqueUser('alice');
        const own = await createProject(alice, 'Own');
        const other = await createProject(uniqueUser('bob'), 'Other');
        const session = userSession(alice);
        await loadProjectAcls(session, own);
        expect(allowedTypes(session, other)).toEqual([]);
    });

    test('keeps access that session already had', async () => {
        const alice = uniqueUser('alice');
        const projectId = await createProject(alice, 'Test');
        const session = userSession(alice);
        await loadProjectAcls(session, projectId);
        expect(allows(session, [{ type: 'write-user', resource: alice }])).toBe(
            true,
        );
    });

    test('does not change share link sessions', async () => {
        const alice = uniqueUser('alice');
        const projectId = await createProject(alice, 'Test');
        const token = await createShareLink(projectId, undefined, false);
        const session = await shareLinkSession({ projectId, token });
        const before = [...session.access];
        // Share sessions act as owner, who is a member
        await loadProjectAcls(session, projectId);
        expect(session.access).toEqual(before);
    });
});

describe('shareLinkSession', () => {
    test('project link allows viewing whole project', async () => {
        const alice = uniqueUser('alice');
        const projectId = await createProject(alice, 'Test');
        const token = await createShareLink(projectId, undefined, false);
        const session = await shareLinkSession({ projectId, token });
        expect(session.user.id).toBe(alice);
        expect(allowedTypes(session, projectId)).toEqual([
            'read-project',
            'read-space',
            'read-upload',
        ]);
        // Not owner's own data
        expect(allows(session, [{ type: 'read-user', resource: alice }])).toBe(
            false,
        );
    });

    test('space link allows viewing only that space', async () => {
        const projectId = await createProject(uniqueUser('alice'), 'Test');
        const token = await createShareLink(projectId, 'shared', false);
        const session = await shareLinkSession({
            projectId,
            spaceId: 'shared',
            token,
        });
        expect(allowedTypes(session, projectId, 'shared')).toEqual([
            'read-space',
            'read-upload',
        ]);
        expect(allowedTypes(session, projectId, 'other')).toEqual([]);
    });

    test('writable link allows changes too', async () => {
        const projectId = await createProject(uniqueUser('alice'), 'Test');
        const token = await createShareLink(projectId, undefined, true);
        const session = await shareLinkSession({ projectId, token });
        // Never admin, e.g. managing links or deleting
        expect(allowedTypes(session, projectId)).toEqual(
            projectActions(projectId)
                .map((action) => action.type)
                .filter((type) => type !== 'admin-project'),
        );
    });

    test('rejects space link used for project', async () => {
        const projectId = await createProject(uniqueUser('alice'), 'Test');
        const token = await createShareLink(projectId, 'shared', false);
        await expect(shareLinkSession({ projectId, token })).rejects.toThrow();
        await expect(
            shareLinkSession({ projectId, spaceId: 'other', token }),
        ).rejects.toThrow();
    });

    test('rejects link of another project', async () => {
        const projectId = await createProject(uniqueUser('alice'), 'Test');
        const other = await createProject(uniqueUser('bob'), 'Other');
        const token = await createShareLink(projectId, undefined, false);
        await expect(
            shareLinkSession({ projectId: other, token }),
        ).rejects.toThrow();
    });

    test('rejects revoked links', async () => {
        const projectId = await createProject(uniqueUser('alice'), 'Test');
        const token = await createShareLink(projectId, undefined, false);
        await revokeShareLink(projectId, token);
        await expect(shareLinkSession({ projectId, token })).rejects.toThrow();
    });

    test('rejects made-up tokens', async () => {
        const projectId = await createProject(uniqueUser('alice'), 'Test');
        await expect(
            shareLinkSession({ projectId, token: crypto.randomUUID() }),
        ).rejects.toThrow();
        await expect(
            shareLinkSession({
                projectId: crypto.randomUUID(),
                token: crypto.randomUUID(),
            }),
        ).rejects.toThrow();
    });
});
