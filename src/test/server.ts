/**
 * Helpers for tests that run against a real Figments server, in the same
 * process. See preload.ts for how its config and storage are set up.
 */
import {
    HocuspocusProvider,
    HocuspocusProviderWebsocket,
} from '@hocuspocus/provider';
import * as Y from 'yjs';
import type { UserInfo } from '@/auth/user';
import { startServer } from '@/serve';

/**
 * Starts a server on a free port for tests.
 * @returns The server, and its base URLs.
 */
export function startTestServer() {
    const server = startServer({ port: 0 });
    return {
        server,
        url: `http://localhost:${server.port}`,
        wsUrl: `ws://localhost:${server.port}/ws`,
    };
}

export type TestServer = ReturnType<typeof startTestServer>;

/**
 * Makes a user id that no other test uses, so that tests don't affect each
 * other.
 */
export function uniqueUser(name: string): string {
    return `${name}-${crypto.randomUUID()}`;
}

/**
 * Who a request is made as.
 */
export interface As {
    /**
     * User to log in as, with demo auth cookies.
     */
    user?: string;

    /**
     * Share token to use, as client gives it; see parseShareToken().
     */
    shareToken?: string;
}

function authHeaders({ user, shareToken }: As): Record<string, string> {
    const headers: Record<string, string> = {};
    if (user) {
        headers.cookie = `demoToken=${process.env.FIGMENTS_DEMO_TOKEN}; demoUserId=${user}`;
    }
    if (shareToken) {
        headers['figments-share-token'] = shareToken;
    }
    return headers;
}

/**
 * Makes a request to API, as frontend would. Bodies are JSON.
 * @param server Test server.
 * @param method HTTP method.
 * @param path Path of endpoint.
 * @param options Who to make the request as, request body and other headers.
 */
export async function call(
    { url }: TestServer,
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    options: As & {
        body?: unknown;
        headers?: Record<string, string>;
    } = {},
): Promise<Response> {
    return await fetch(`${url}${path}`, {
        method,
        headers: {
            'content-type': 'application/json',
            ...authHeaders(options),
            ...options.headers,
        },
        body:
            method === 'POST' ? JSON.stringify(options.body ?? {}) : undefined,
    });
}

/**
 * Gets details of a user, which also creates their default project.
 */
export async function getUser(
    server: TestServer,
    user: string,
): Promise<UserInfo> {
    const res = await call(server, 'GET', '/api/user', { user });
    if (!res.ok) {
        throw new Error(`getting user failed: ${res.status}`);
    }
    return (await res.json()) as UserInfo;
}

/**
 * Creates a project as a user.
 * @returns Id of the project.
 */
export async function createProject(
    server: TestServer,
    user: string,
    name = 'Test project',
): Promise<string> {
    const res = await call(server, 'POST', '/api/projects', {
        user,
        body: { name },
    });
    if (res.status !== 201) {
        throw new Error(`creating project failed: ${res.status}`);
    }
    return ((await res.json()) as { id: string }).id;
}

/**
 * Creates a share link as a user.
 * @returns Share token, as client gives it.
 */
export async function createShareLink(
    server: TestServer,
    user: string,
    projectId: string,
    space?: string,
): Promise<string> {
    const res = await call(
        server,
        'POST',
        `/api/projects/${projectId}/share-links`,
        {
            user,
            body: { space, allowWrites: false },
        },
    );
    if (res.status !== 201) {
        throw new Error(`creating share link failed: ${res.status}`);
    }
    const { token } = (await res.json()) as { token: string };
    return space ? `${projectId}.${space}.${token}` : `${projectId}.${token}`;
}

/**
 * Connection to a document.
 */
export interface DocConnection {
    /**
     * synced: access was given, and the document loaded.
     * denied: access was denied when the document was opened.
     * failed: connection could not be made at all, e.g. because WebSocket
     * upgrade was refused.
     */
    status: 'synced' | 'denied' | 'failed';

    /**
     * Whether the document can be changed, if it was opened.
     */
    readOnly: boolean;

    doc: Y.Doc;
    provider: HocuspocusProvider;

    /**
     * Resolves once the connection has been closed by server.
     */
    closed: Promise<void>;
}

/**
 * Opens a document over WebSocket, as frontend would.
 * @param server Test server.
 * @param name Document name.
 * @param as Who to open it as.
 * @param headers Other headers of the WebSocket upgrade request.
 */
export function connect(
    { wsUrl }: TestServer,
    name: string,
    as: As,
    headers: Record<string, string> = {},
): Promise<DocConnection> {
    const doc = new Y.Doc();
    // Browsers can't set headers on WebSockets, so share tokens go in URL
    const url = as.shareToken
        ? `${wsUrl}?shareToken=${encodeURIComponent(as.shareToken)}`
        : wsUrl;
    const allHeaders = { ...authHeaders({ user: as.user }), ...headers };
    // Bun's WebSocket takes headers, unlike browsers'
    class TestWebSocket extends WebSocket {
        constructor(url: string | URL) {
            super(url, { headers: allHeaders } as unknown as string[]);
        }
    }

    return new Promise((resolve) => {
        let readOnly = false;
        let resolveClosed: () => void = () => {};
        const closed = new Promise<void>((r) => {
            resolveClosed = r;
        });
        const done = (status: DocConnection['status']) => {
            resolve({ status, readOnly, doc, provider, closed });
        };
        const socket = new HocuspocusProviderWebsocket({
            url,
            WebSocketPolyfill: TestWebSocket,
            // Retrying would hide failures; tests close connections themselves
            maxAttempts: 1,
        });
        const provider = new HocuspocusProvider({
            websocketProvider: socket,
            name,
            document: doc,
            onAuthenticated: ({ scope }) => {
                readOnly = scope === 'readonly';
            },
            onSynced: () => done('synced'),
            onAuthenticationFailed: () => done('denied'),
            onClose: () => {
                done('failed');
                resolveClosed();
            },
        });
        provider.attach();
    });
}

/**
 * Closes connections made with connect().
 */
export function disconnect(...connections: DocConnection[]) {
    for (const connection of connections) {
        connection.provider.destroy();
        connection.provider.configuration.websocketProvider.destroy();
        connection.doc.destroy();
    }
}

/**
 * Waits until a condition holds.
 * @param condition Checked repeatedly.
 * @param timeout How long to wait, in milliseconds, before failing.
 */
export async function waitFor(
    condition: () => boolean | Promise<boolean>,
    timeout = 3000,
): Promise<void> {
    const deadline = Date.now() + timeout;
    while (!(await condition())) {
        if (Date.now() > deadline) {
            throw new Error('timed out waiting for condition');
        }
        await Bun.sleep(20);
    }
}

/**
 * Waits until server has received all changes made to a document.
 */
export async function flush(connection: DocConnection): Promise<void> {
    await waitFor(() => !connection.provider.hasUnsyncedChanges);
}
