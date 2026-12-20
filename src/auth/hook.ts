import { CONFIG } from '@/config';
import type { ProjectRole } from '@/tables/members';
import { AccessDenied, type Action } from './acl';
import { getMembers, parseShareToken, shareLinkSession } from './project';
import { type Session, validateUserId } from './user';

/**
 * Thrown when user is not logged in and the requested resource does nopt
 * permit anonymous access.
 */
export class NotAuthenticated extends Error {
    constructor(options?: ErrorOptions) {
        super('not authenticated', options);
        this.name = 'NotAuthenticated';
    }
}

/**
 * Authenticates the user of request, throwing on authn failure.
 * A session is returned on success.
 *
 * Remember to also check that the user is authorized! For example,
 * checkAccess(...)
 * @param req The request.
 * @returns Session of user.
 * @throws AccessDenied on CORS failure.
 * @throws NotAuthenticated if the user could not be authenticated.
 * For example, when user is not logged in.
 */
export async function requireUser(req: Bun.BunRequest): Promise<Session> {
    checkSameOrigin(req);
    try {
        return await identifyUser(req);
    } catch (e) {
        throw new NotAuthenticated({ cause: e });
    }
}

/**
 * Checks that a request comes from our origin. This is used for CSRF protection.
 * @throws AccessDenied if the request comes from another site.
 */
export function checkSameOrigin(req: Request) {
    // Fetch metadata, sent by all current browsers
    const site = req.headers.get('sec-fetch-site');
    if (site !== null) {
        // none: user opened the URL themself, e.g. from bookmarks
        if (site !== 'same-origin' && site !== 'none') {
            throw new AccessDenied('cross-origin request');
        }
        return;
    }

    // Ancient browsers, WebSockets: Origin header
    const origin = req.headers.get('origin');
    if (origin !== null) {
        let originHost: string | null = null;
        try {
            originHost = new URL(origin).host;
        } catch {
            // Invalid or opaque origin, e.g. "null"
        }
        // Reverse proxies may rewrite Host; web pages can't set either header
        // These DO NOT and are not intended to protect API against non-browser clients
        // If user wants to self-CSRF themself, be my guest...
        const hosts = [
            req.headers.get('host'),
            req.headers.get('x-forwarded-host'),
        ];
        if (!originHost || !hosts.includes(originHost)) {
            throw new AccessDenied('cross-origin request');
        }
    }
}

/**
 * Gets share token that a request was made with, if any.
 * @returns The token as client gave it; see parseShareToken().
 */
export function getShareToken(req: Request): string | null {
    // Token can be in header or URL query param (needed for WebSocket connections
    // since browsers don't support custom headers on WS upgrade requests)
    return (
        req.headers.get('figments-share-token') ??
        new URL(req.url, 'http://localhost').searchParams.get('shareToken')
    );
}

async function identifyUser(req: Bun.BunRequest): Promise<Session> {
    const config = CONFIG.auth;

    // Share links override other authentication, see shareLinkSession()
    const shareToken = getShareToken(req);
    if (shareToken) {
        return await shareLinkSession(parseShareToken(shareToken));
    }

    switch (config.type) {
        case 'none': {
            const id = validateUserId(config.userId);
            return {
                user: {
                    id,
                    displayName: config.userName,
                },
                access: selfAccess(id),
            };
        }
        case 'proxy': {
            const id = validateUserId(req.headers.get(config.userIdHeader));
            return {
                user: {
                    id,
                    // Default display name to user id if not found
                    displayName: req.headers.get(config.userNameHeader) ?? id,
                },
                access: selfAccess(id),
            };
        }
        case 'demo': {
            if (!process.env.FIGMENTS_DEMO_TOKEN) {
                throw new Error('missing FIGMENTS_DEMO_TOKEN env var');
            }
            const demoToken = req.cookies.get('demoToken');
            if (demoToken !== process.env.FIGMENTS_DEMO_TOKEN) {
                throw new Error('invalid demo token');
            }
            const id = validateUserId(req.cookies.get('demoUserId'));
            return {
                user: {
                    id,
                    displayName: 'Demo user',
                },
                access: selfAccess(id),
            };
        }
        default:
            throw new Error('unknown auth type');
    }
}

/**
 * Gets what users can do with their own data. Projects might in future change
 * owners, so can't handle them here.
 */
function selfAccess(userId: string): Action[] {
    return [
        { type: 'read-user', resource: userId },
        { type: 'write-user', resource: userId },
    ];
}

/**
 * Gets what a member of a project can do.
 */
function memberAccess(projectId: string, role: ProjectRole): Action[] {
    switch (role) {
        case 'owner':
            return [
                { type: 'read-project', resource: projectId },
                { type: 'write-project', resource: projectId },
                { type: 'admin-project', resource: projectId },
                { type: 'read-space', resource: `${projectId}/*` },
                { type: 'write-space', resource: `${projectId}/*` },
                { type: 'read-upload', resource: `${projectId}/**` },
                { type: 'write-upload', resource: `${projectId}/**` },
            ];
    }
}

/**
 * Loads project ACLs into an existing session from requireUser(...). Without
 * this, checkAccess(...) on project data will fail unless user somehow has
 * access to ALL projects (in future this could be e.g. instance admin).
 *
 * Sessions must not be kept for longer than one request or operation, so
 * that access is always current. Hence, access is only ever added here.
 * @param session Session to mutate.
 * @param projectId Project id.
 */
export async function loadProjectAcls(
    session: Session,
    projectId: string,
): Promise<void> {
    if (session.shareLink) {
        // Already has everything that the link gives, and nothing else
        return;
    }
    const members = await getMembers(projectId);
    const role = members?.members.get(session.user.id);
    if (role) {
        session.access.push(...memberAccess(projectId, role));
    }
}
