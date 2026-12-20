import z from 'zod';
import { checkAccess } from '@/auth/acl';
import { loadProjectAcls, requireUser } from '@/auth/hook';
import {
    createProject,
    createShareLink,
    defaultProjectId,
    projectOwner,
    revokeShareLink,
    validateSpaceId,
} from '@/auth/project';
import { validateId } from '@/auth/user';
import {
    type DigestReport,
    refreshDigestIfStale,
    summarizeNow,
} from '@/llm/digest';
import {
    closeShareLinkConnections,
    deleteProject,
    deleteSpace,
} from '@/sync/server';
import { api, HttpError, readJson } from './http';
import { router } from './router';

export const CreateProjectRequest = z.object({
    /**
     * Name of the project.
     */
    name: z.string().trim().min(1).max(200),
});

export type CreateProjectRequest = z.input<typeof CreateProjectRequest>;

export interface CreateProjectResponse {
    /**
     * Id of the created project.
     */
    id: string;
}

export const RefreshDigestRequest = z.object({
    /**
     * Update immediately even if digest is up to date, and respond with
     * what happened. Only allowed in development mode.
     */
    force: z.boolean().optional(),
});

export type RefreshDigestRequest = z.input<typeof RefreshDigestRequest>;

/**
 * What happened when digest was updated by force.
 */
export type DigestReportResponse = Omit<DigestReport, 'status'> & {
    /**
     * As in DigestReport, or failed if updating threw.
     */
    status: DigestReport['status'] | 'failed';

    /**
     * What went wrong, if updating failed.
     */
    error?: string;

    /**
     * How long the update took, in milliseconds.
     */
    duration: number;
};

export const CreateShareLinkRequest = z.object({
    /**
     * Space id, or undefined to share the whole project.
     */
    space: z.string().optional(),

    /**
     * Whether the link allows changes, not just viewing.
     */
    allowWrites: z.boolean(),
});

export type CreateShareLinkRequest = z.input<typeof CreateShareLinkRequest>;

export interface CreateShareLinkResponse {
    /**
     * Token of the link.
     */
    token: string;
}

/**
 * Managing projects and their spaces. Changing their content happens
 * through their documents instead.
 */
export const projectRoutes = router({
    '/api/projects': {
        POST: api(async (req) => {
            const session = await requireUser(req);
            // Share links don't allow this; make sure they never will or this would be unsafe!
            checkAccess(session, [
                { type: 'write-user', resource: session.user.id },
            ]);
            const { name } = await readJson(req, CreateProjectRequest);
            const id = await createProject(session.user.id, name);
            return Response.json({ id } satisfies CreateProjectResponse, {
                status: 201,
            });
        }),
    },

    '/api/projects/:projectId': {
        DELETE: api(async (req) => {
            const projectId = validateId(req.params.projectId, 'project id');
            const session = await requireUser(req);
            await loadProjectAcls(session, projectId);
            checkAccess(session, [
                { type: 'admin-project', resource: projectId },
            ]);
            const owner = await projectOwner(projectId);
            if (owner && projectId === defaultProjectId(owner)) {
                // This is almost never what user would want, as the project would just get recreated anyway
                // TODO support user deletion to purge all user data
                throw new HttpError(409, 'default project cannot be deleted');
            }
            await deleteProject(projectId);
            return new Response(null, { status: 204 });
        }),
    },

    '/api/projects/:projectId/spaces/:spaceId': {
        DELETE: api(async (req) => {
            const projectId = validateId(req.params.projectId, 'project id');
            const session = await requireUser(req);
            await loadProjectAcls(session, projectId);
            checkAccess(session, [
                { type: 'admin-project', resource: projectId },
            ]);
            await deleteSpace(projectId, validateSpaceId(req.params.spaceId));
            return new Response(null, { status: 204 });
        }),
    },

    '/api/projects/:projectId/spaces/:spaceId/digest': {
        POST: api(async (req) => {
            const projectId = validateId(req.params.projectId, 'project id');
            const session = await requireUser(req);
            await loadProjectAcls(session, projectId);
            // Digests are made by models, which costs something
            checkAccess(session, [
                { type: 'write-project', resource: projectId },
            ]);
            const spaceId = validateSpaceId(req.params.spaceId);
            const { force } = await readJson(req, RefreshDigestRequest);
            if (!force) {
                await refreshDigestIfStale(projectId, spaceId);
                return new Response(null, { status: 202 });
            }

            if (process.env.NODE_ENV === 'production') {
                throw new HttpError(403, 'forced digests are for development');
            }
            const start = Date.now();
            let report: DigestReportResponse;
            try {
                report = {
                    ...(await summarizeNow(projectId, spaceId)),
                    duration: Date.now() - start,
                };
            } catch (e) {
                console.warn('Forced digest failed', e);
                report = {
                    status: 'failed',
                    error: String(e),
                    duration: Date.now() - start,
                };
            }
            return Response.json(report);
        }),
    },

    '/api/projects/:projectId/share-links': {
        POST: api(async (req) => {
            const projectId = validateId(req.params.projectId, 'project id');
            const session = await requireUser(req);
            await loadProjectAcls(session, projectId);
            checkAccess(session, [
                { type: 'admin-project', resource: projectId },
            ]);
            const { space, allowWrites } = await readJson(
                req,
                CreateShareLinkRequest,
            );
            if (space === undefined) {
                const owner = await projectOwner(projectId);
                if (owner && projectId === defaultProjectId(owner)) {
                    // Personal project collects everything; share spaces of it
                    throw new HttpError(
                        409,
                        'personal project cannot be shared',
                    );
                }
            }
            const token = await createShareLink(
                projectId,
                space === undefined ? undefined : validateSpaceId(space),
                allowWrites,
            );
            return Response.json({ token } satisfies CreateShareLinkResponse, {
                status: 201,
            });
        }),
    },

    '/api/projects/:projectId/share-links/:token': {
        DELETE: api(async (req) => {
            const projectId = validateId(req.params.projectId, 'project id');
            const session = await requireUser(req);
            await loadProjectAcls(session, projectId);
            checkAccess(session, [
                { type: 'admin-project', resource: projectId },
            ]);
            const token = validateId(req.params.token, 'share token');
            await revokeShareLink(projectId, token);
            // Those who used the link can't continue
            closeShareLinkConnections(projectId, token);
            return new Response(null, { status: 204 });
        }),
    },
});
