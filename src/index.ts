import { attachmentRoutes } from './api/attachment';
import { instanceRoutes } from './api/instance';
import { checkAccess } from './auth/acl';
import { requireUser } from './auth/hook';
import index from './index.html';
import { websocket } from './sync/websocket';

const isDev = process.env.NODE_ENV !== 'production';

const server = Bun.serve({
    routes: {
        '/*': index,

        // Main sync API - most things use this
        '/ws': (req, server) => websocket.handleUpgrade(req, server),

        // Allow user to query its own details so that they can be shown in frontend
        '/api/user': async (req) => {
            const session = await requireUser(req);
            // Sharing a space leads to assume-user tokens that should NOT be allowed to read-user their creator
            checkAccess(session, [
                { type: 'read-user', resource: session.user.id },
            ]);
            return Response.json(session.user);
        },

        ...instanceRoutes,
        ...attachmentRoutes,
    },

    websocket: websocket.websocket,

    development: isDev && {
        // Enable browser hot reloading in development
        hmr: true,

        // Echo console logs from the browser to the server
        console: true,
    },
});

console.info(
    `Server running at http://localhost:${server.port} (${isDev ? 'development' : 'production'} mode)`,
);
