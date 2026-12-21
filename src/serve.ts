import type { HTMLBundle } from 'bun';
import { attachmentRoutes } from './api/attachment';
import { instanceRoutes } from './api/instance';
import { projectRoutes } from './api/project';
import { allows } from './auth/acl';
import { requireUser } from './auth/hook';
import { ensureDefaultProject } from './auth/project';
import type { UserInfo } from './auth/user';
import { websocket } from './sync/websocket';

interface ServerOptions {
    /**
     * Port to listen on. 0 picks a free one. Defaults to PORT env var, or
     * 3000.
     */
    port?: number;

    /**
     * Address to listen on. Defaults to all interfaces.
     */
    hostname?: string;

    /**
     * Frontend to serve, or undefined to serve only the API, e.g. in tests.
     */
    frontend?: HTMLBundle;

    /**
     * Page that shows UI components in all themes, for developing them.
     * Served at /gallery if given.
     */
    gallery?: HTMLBundle;

    /**
     * Whether to enable development tools, such as hot reloading.
     */
    development?: boolean;
}

/**
 * Starts Figments server.
 * @returns The running server.
 */
export function startServer({
    port,
    hostname,
    frontend,
    gallery,
    development = false,
}: ServerOptions) {
    return Bun.serve({
        port,
        hostname,
        routes: {
            '/*': frontend ?? new Response('not found', { status: 404 }),
            '/gallery': gallery ?? new Response('not found', { status: 404 }),

            // Main sync API - most things use this
            '/ws': (req, server) => websocket.handleUpgrade(req, server),

            // Allow user to query its own details so that they can be shown in frontend
            '/api/user': async (req) => {
                // Login failures are not caught: frontend reloads on 401,
                // which would loop forever with e.g. a wrong demo token
                const session = await requireUser(req);
                // Share links act as owner of project, but must NOT be allowed to read-user them
                if (
                    !allows(session, [
                        { type: 'read-user', resource: session.user.id },
                    ])
                ) {
                    return Response.json(
                        { error: 'access denied' },
                        { status: 403 },
                    );
                }
                const info: UserInfo = {
                    ...session.user,
                    // Frontend opens this first, so it must exist
                    defaultProject: await ensureDefaultProject(session.user.id),
                };
                return Response.json(info);
            },

            ...instanceRoutes,
            ...attachmentRoutes,
            ...projectRoutes,
        },

        websocket: websocket.websocket,

        development: development && {
            // Enable browser hot reloading in development
            hmr: true,

            // Echo console logs from the browser to the server
            console: true,
        },
    });
}
