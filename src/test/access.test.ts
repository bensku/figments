/**
 * Access control of a running server, over HTTP and WebSocket as frontend
 * uses them. Each test makes users and projects of its own.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { getKey, upsert } from '@bensku/y-query';
import { SpaceTable } from '@/tables/project';
import { ProjectTable } from '@/tables/user';
import {
    type As,
    call,
    connect,
    createProject,
    createShareLink,
    type DocConnection,
    disconnect,
    flush,
    getUser,
    startTestServer,
    type TestServer,
    uniqueUser,
    waitFor,
} from './server';

let server: TestServer;
/**
 * Connections that tests opened, closed after all tests.
 */
const opened: DocConnection[] = [];

beforeAll(() => {
    server = startTestServer();
});

afterAll(() => {
    disconnect(...opened);
    server.server.stop(true);
});

/**
 * Opens a document, and closes it after tests.
 */
async function open(
    name: string,
    as: As,
    headers?: Record<string, string>,
): Promise<DocConnection> {
    const connection = await connect(server, name, as, headers);
    opened.push(connection);
    return connection;
}

/**
 * Creates a project with a space in it, as a new user.
 */
async function projectWithSpace() {
    const owner = uniqueUser('owner');
    const projectId = await createProject(server, owner);
    const spaceId = crypto.randomUUID();
    const project = await open(`${projectId}/project`, { user: owner });
    upsert(project.doc, SpaceTable, {
        key: spaceId,
        title: 'Test space',
        titleGenerated: false,
        createdAt: Date.now(),
        lastActiveAt: Date.now(),
    });
    await flush(project);
    return { owner, projectId, spaceId, project };
}

/**
 * Uploads a text file to a space.
 * @returns Response of upload.
 */
function upload(
    projectId: string,
    spaceId: string,
    headers: Record<string, string>,
) {
    const form = new FormData();
    form.append('file', new File(['hello'], 'a.txt', { type: 'text/plain' }));
    return fetch(
        `${server.url}/api/attachment/${projectId}/${spaceId}/upload`,
        {
            method: 'POST',
            body: form,
            headers,
        },
    );
}

function cookie(user: string) {
    return {
        cookie: `demoToken=${process.env.FIGMENTS_DEMO_TOKEN}; demoUserId=${user}`,
    };
}

describe('users', () => {
    test('default project is created and listed', async () => {
        const alice = uniqueUser('alice');
        const { defaultProject } = await getUser(server, alice);
        expect((await getUser(server, alice)).defaultProject).toBe(
            defaultProject,
        );
        const config = await open(`${alice}/config`, { user: alice });
        expect(config.status).toBe('synced');
        expect(getKey(config.doc, ProjectTable, defaultProject)).toBeTruthy();
        const project = await open(`${defaultProject}/project`, {
            user: alice,
        });
        expect(project.status).toBe('synced');
    });

    test("users can't open each other's config", async () => {
        const alice = uniqueUser('alice');
        await getUser(server, alice);
        const config = await open(`${alice}/config`, {
            user: uniqueUser('bob'),
        });
        expect(config.status).toBe('denied');
    });
});

describe('project documents', () => {
    test('owner can change project and spaces', async () => {
        const { owner, projectId, spaceId, project } = await projectWithSpace();
        expect(project.readOnly).toBe(false);
        const space = await open(`${projectId}/${spaceId}`, { user: owner });
        expect(space.status).toBe('synced');
        expect(space.readOnly).toBe(false);
    });

    test('owner can only read members', async () => {
        const { owner, projectId } = await projectWithSpace();
        const members = await open(`${projectId}/members`, { user: owner });
        expect(members.status).toBe('synced');
        expect(members.readOnly).toBe(true);
    });

    test("others can't open anything in project", async () => {
        const { projectId, spaceId } = await projectWithSpace();
        const bob = { user: uniqueUser('bob') };
        for (const doc of ['project', 'members', spaceId]) {
            expect((await open(`${projectId}/${doc}`, bob)).status).toBe(
                'denied',
            );
        }
    });

    test("project's documents can't be opened as user's", async () => {
        const { owner, projectId } = await projectWithSpace();
        // Would be user document of user named like project
        expect(
            (await open(`${projectId}/config`, { user: owner })).status,
        ).toBe('denied');
    });
});

describe('attachments', () => {
    test('only project members can upload and read them', async () => {
        const { owner, projectId, spaceId } = await projectWithSpace();
        const res = await upload(projectId, spaceId, cookie(owner));
        expect(res.ok).toBe(true);
        const { id } = (await res.json()) as { id: string };
        const path = `/api/attachment/${projectId}/${spaceId}/${id}?type=text/plain`;

        const read = await fetch(`${server.url}${path}`, {
            headers: cookie(owner),
        });
        expect(await read.text()).toBe('hello');

        const bob = cookie(uniqueUser('bob'));
        expect(
            (await fetch(`${server.url}${path}`, { headers: bob })).status,
        ).toBe(403);
        expect((await upload(projectId, spaceId, bob)).status).toBe(403);
    });

    test('are saved as the type that client gives', async () => {
        const { owner, projectId, spaceId } = await projectWithSpace();
        // Bun would guess no type from this name
        const form = new FormData();
        form.append('file', new File(['all:'], 'Makefile'));
        form.append('type', 'text/x-makefile');
        const res = await fetch(
            `${server.url}/api/attachment/${projectId}/${spaceId}/upload`,
            { method: 'POST', body: form, headers: cookie(owner) },
        );
        const { id, mediaType } = (await res.json()) as {
            id: string;
            mediaType: string;
        };
        expect(mediaType).toBe('text/x-makefile');

        const read = await fetch(
            `${server.url}/api/attachment/${projectId}/${spaceId}/${id}?type=${mediaType}`,
            { headers: cookie(owner) },
        );
        expect(await read.text()).toBe('all:');
    });
});

describe('share links', () => {
    test('project link allows viewing whole project', async () => {
        const { owner, projectId, spaceId } = await projectWithSpace();
        const shareToken = await createShareLink(server, owner, projectId);

        const project = await open(`${projectId}/project`, { shareToken });
        expect(project.status).toBe('synced');
        expect(project.readOnly).toBe(true);
        expect(getKey(project.doc, SpaceTable, spaceId)).toBeTruthy();

        const space = await open(`${projectId}/${spaceId}`, { shareToken });
        expect(space.status).toBe('synced');
        expect(space.readOnly).toBe(true);
    });

    test('project link allows nothing else', async () => {
        const { owner, projectId } = await projectWithSpace();
        const other = await createProject(server, uniqueUser('bob'));
        const shareToken = await createShareLink(server, owner, projectId);

        for (const name of [
            `${projectId}/members`,
            `${owner}/config`,
            `${other}/project`,
        ]) {
            expect((await open(name, { shareToken })).status).toBe('denied');
        }
        // Link acts as owner, but must not see their user details
        expect(
            (await call(server, 'GET', '/api/user', { shareToken })).status,
        ).toBe(403);
        expect(
            (
                await call(server, 'POST', '/api/projects', {
                    shareToken,
                    body: { name: 'x' },
                })
            ).status,
        ).toBe(403);
        expect(
            (
                await call(
                    server,
                    'POST',
                    `/api/projects/${projectId}/share-links`,
                    {
                        shareToken,
                        body: { allowWrites: true },
                    },
                )
            ).status,
        ).toBe(403);
    });

    test('project link can read attachments', async () => {
        const { owner, projectId, spaceId } = await projectWithSpace();
        const { id } = (await (
            await upload(projectId, spaceId, cookie(owner))
        ).json()) as { id: string };
        const shareToken = await createShareLink(server, owner, projectId);
        // Browsers load images without headers, so token is in URL
        const res = await fetch(
            `${server.url}/api/attachment/${projectId}/${spaceId}/${id}?type=text/plain&shareToken=${encodeURIComponent(shareToken)}`,
        );
        expect(await res.text()).toBe('hello');
    });

    test('space link allows viewing only that space', async () => {
        const { owner, projectId, spaceId } = await projectWithSpace();
        const shareToken = await createShareLink(
            server,
            owner,
            projectId,
            spaceId,
        );
        const space = await open(`${projectId}/${spaceId}`, { shareToken });
        expect(space.status).toBe('synced');
        expect(space.readOnly).toBe(true);
        expect(
            (await open(`${projectId}/project`, { shareToken })).status,
        ).toBe('denied');
        expect(
            (await open(`${projectId}/${crypto.randomUUID()}`, { shareToken }))
                .status,
        ).toBe('denied');

        // Token of space link doesn't work for project
        const token = shareToken.split('.')[2];
        expect(
            (
                await open(`${projectId}/project`, {
                    shareToken: `${projectId}.${token}`,
                })
            ).status,
        ).not.toBe('synced');
    });

    test("links can't delete spaces", async () => {
        const { owner, projectId, spaceId, project } = await projectWithSpace();
        const shareToken = await createShareLink(server, owner, projectId);
        const res = await call(
            server,
            'DELETE',
            `/api/projects/${projectId}/spaces/${spaceId}`,
            { shareToken },
        );
        expect(res.status).toBe(403);
        expect(getKey(project.doc, SpaceTable, spaceId)).toBeTruthy();
    });

    test("others can't create links", async () => {
        const { projectId } = await projectWithSpace();
        const res = await call(
            server,
            'POST',
            `/api/projects/${projectId}/share-links`,
            { user: uniqueUser('bob'), body: { allowWrites: false } },
        );
        expect(res.status).toBe(403);
    });

    test('links are listed in members document', async () => {
        const { owner, projectId, spaceId } = await projectWithSpace();
        const members = await open(`${projectId}/members`, { user: owner });
        await createShareLink(server, owner, projectId);
        await createShareLink(server, owner, projectId, spaceId);
        await waitFor(() => members.doc.getMap('sharelinks').size === 2);
    });

    test("personal project can't be shared, but its spaces can", async () => {
        const alice = uniqueUser('alice');
        const { defaultProject } = await getUser(server, alice);
        const share = (space?: string) =>
            call(
                server,
                'POST',
                `/api/projects/${defaultProject}/share-links`,
                {
                    user: alice,
                    body: { space, allowWrites: false },
                },
            );
        expect((await share()).status).toBe(409);
        expect((await share(crypto.randomUUID())).status).toBe(201);
    });

    test('revoked links stop working, and are disconnected', async () => {
        const { owner, projectId, spaceId } = await projectWithSpace();
        const shareToken = await createShareLink(server, owner, projectId);
        const space = await open(`${projectId}/${spaceId}`, { shareToken });
        expect(space.status).toBe('synced');

        const token = shareToken.split('.')[1];
        const res = await call(
            server,
            'DELETE',
            `/api/projects/${projectId}/share-links/${token}`,
            { user: owner },
        );
        expect(res.status).toBe(204);
        await space.closed;
        expect(
            (await open(`${projectId}/${spaceId}`, { shareToken })).status,
        ).not.toBe('synced');
    });
});

describe('deleting', () => {
    test('owner can delete spaces', async () => {
        const { owner, projectId, spaceId, project } = await projectWithSpace();
        const path = `/api/projects/${projectId}/spaces/${spaceId}`;
        expect(
            (await call(server, 'DELETE', path, { user: uniqueUser('bob') }))
                .status,
        ).toBe(403);
        expect(
            (await call(server, 'DELETE', path, { user: owner })).status,
        ).toBe(204);
        await waitFor(() => !getKey(project.doc, SpaceTable, spaceId));
        // Can't be brought back by opening it
        expect(
            (await open(`${projectId}/${spaceId}`, { user: owner })).status,
        ).toBe('denied');
    });

    test('owner can delete projects', async () => {
        const { owner, projectId, spaceId } = await projectWithSpace();
        const config = await open(`${owner}/config`, { user: owner });
        const path = `/api/projects/${projectId}`;
        expect(
            (await call(server, 'DELETE', path, { user: uniqueUser('bob') }))
                .status,
        ).toBe(403);
        expect(
            (await call(server, 'DELETE', path, { user: owner })).status,
        ).toBe(204);
        await waitFor(() => !getKey(config.doc, ProjectTable, projectId));
        for (const doc of ['project', 'members', spaceId]) {
            expect(
                (await open(`${projectId}/${doc}`, { user: owner })).status,
            ).toBe('denied');
        }
    });

    test("personal project can't be deleted", async () => {
        const alice = uniqueUser('alice');
        const { defaultProject } = await getUser(server, alice);
        const res = await call(
            server,
            'DELETE',
            `/api/projects/${defaultProject}`,
            {
                user: alice,
            },
        );
        expect(res.status).toBe(409);
        expect(
            (await open(`${defaultProject}/project`, { user: alice })).status,
        ).toBe('synced');
    });
});

describe('requests from other sites', () => {
    const createAs = (user: string, headers: Record<string, string>) =>
        call(server, 'POST', '/api/projects', {
            user,
            body: { name: 'x' },
            headers,
        });

    test.each([
        ['cross-site', { 'sec-fetch-site': 'cross-site' }],
        ['same-site', { 'sec-fetch-site': 'same-site' }],
        ['foreign Origin', { origin: 'https://evil.test' }],
    ])('rejects %s API requests', async (_name, headers) => {
        expect((await createAs(uniqueUser('alice'), headers)).status).toBe(403);
    });

    test('allows same-origin API requests', async () => {
        const res = await createAs(uniqueUser('alice'), {
            'sec-fetch-site': 'same-origin',
        });
        expect(res.status).toBe(201);
    });

    test('allows API requests with own Origin', async () => {
        const res = await createAs(uniqueUser('alice'), { origin: server.url });
        expect(res.status).toBe(201);
    });

    test('rejects bodies that are not JSON', async () => {
        const res = await fetch(`${server.url}/api/projects`, {
            method: 'POST',
            headers: {
                ...cookie(uniqueUser('alice')),
                'content-type': 'text/plain',
            },
            body: '{"name":"x"}',
        });
        expect(res.status).toBe(415);
    });

    test('rejects cross-site uploads and reads', async () => {
        const { owner, projectId, spaceId } = await projectWithSpace();
        const crossSite = { ...cookie(owner), 'sec-fetch-site': 'cross-site' };
        expect((await upload(projectId, spaceId, crossSite)).status).toBe(403);

        const { id } = (await (
            await upload(projectId, spaceId, cookie(owner))
        ).json()) as { id: string };
        const path = `${server.url}/api/attachment/${projectId}/${spaceId}/${id}?type=text/plain`;
        expect((await fetch(path, { headers: crossSite })).status).toBe(403);
        // Opened by user, e.g. from bookmarks
        const direct = { ...cookie(owner), 'sec-fetch-site': 'none' };
        expect((await fetch(path, { headers: direct })).ok).toBe(true);
    });

    test.each([
        ['cross-site', { 'sec-fetch-site': 'cross-site' }],
        ['foreign Origin', { origin: 'https://evil.test' }],
    ])('rejects %s WebSockets', async (_name, headers) => {
        const alice = uniqueUser('alice');
        await getUser(server, alice);
        const config = await open(`${alice}/config`, { user: alice }, headers);
        expect(config.status).toBe('failed');
    });

    test('allows same-origin WebSockets', async () => {
        const alice = uniqueUser('alice');
        await getUser(server, alice);
        const config = await open(
            `${alice}/config`,
            { user: alice },
            { 'sec-fetch-site': 'same-origin' },
        );
        expect(config.status).toBe('synced');
    });
});

describe('API', () => {
    test('requires login', async () => {
        const res = await call(server, 'POST', '/api/projects', {
            body: { name: 'x' },
        });
        expect(res.status).toBe(401);
    });

    test('rejects invalid ids', async () => {
        const res = await call(server, 'DELETE', '/api/projects/a*b', {
            user: uniqueUser('alice'),
        });
        expect(res.status).toBe(400);
    });

    test('refreshes digests for members only', async () => {
        const { owner, projectId, spaceId } = await projectWithSpace();
        const path = `/api/projects/${projectId}/spaces/${spaceId}/digest`;
        expect((await call(server, 'POST', path, { user: owner })).status).toBe(
            202,
        );
        const forced = await call(server, 'POST', path, {
            user: owner,
            body: { force: true },
        });
        expect(forced.ok).toBe(true);
        expect(await forced.json()).toHaveProperty('status');

        // Digests are made by models, which costs owner something
        const shareToken = await createShareLink(server, owner, projectId);
        expect((await call(server, 'POST', path, { shareToken })).status).toBe(
            403,
        );
        expect(
            (await call(server, 'POST', path, { user: uniqueUser('bob') }))
                .status,
        ).toBe(403);
    });
});
