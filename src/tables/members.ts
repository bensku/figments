import { table } from '@bensku/y-query';
import z from 'zod';

// Tables of members doc, projectId/members
// These are used for authz and must NOT be writable from client-side!

/**
 * Role of a member in project.
 *
 * owner: everything, including deleting the project and managing sharing.
 */
export const ProjectRole = z.enum(['owner']);
export type ProjectRole = z.infer<typeof ProjectRole>;

/**
 * Users who can access the project.
 */
export const MemberTable = table(
    'members',
    z.object({
        /**
         * User id.
         */
        key: z.string(),

        role: ProjectRole,
    }),
);

/**
 * Links that give access to the project, or one of its spaces.
 * This may allow (depending on instance config) unauthenticated users
 * access the resources.
 */
export const ShareLinkTable = table(
    'sharelinks',
    z.object({
        /**
         * The secret token.
         */
        key: z.string(),

        /**
         * Space that the link is for, or undefined for whole project.
         */
        space: z.string().optional(),

        /**
         * Whether the link allows changes, not just viewing.
         */
        allowWrites: z.boolean(),

        /**
         * Timestamp of when the link was created.
         */
        createdAt: z.number(),
    }),
);
