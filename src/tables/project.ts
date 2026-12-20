import { type Row, table } from '@bensku/y-query';
import z from 'zod';

/**
 * Overview of a space's content, for browsing spaces without opening them.
 * Server generates these in background; see src/llm/digest.ts.
 */
export const SpaceDigest = z.object({
    /**
     * What the space is about as a whole, in a sentence or two.
     */
    gist: z.string().optional(),

    /**
     * Main branches of the space, most interesting first.
     */
    threads: z.array(
        z.object({
            /**
             * Few words about what the branch is about.
             */
            title: z.string(),

            /**
             * Where the branch got to, in a sentence.
             */
            summary: z.string().optional(),

            /**
             * Id of node to open when the thread is selected, usually a leaf.
             */
            node: z.string(),
        }),
    ),

    /**
     * Timestamp of when the space was read to make this digest. If space
     * has been active since, the digest is stale.
     */
    updatedAt: z.number(),
});

export type SpaceDigest = z.infer<typeof SpaceDigest>;

/**
 * Spaces of a particular project.
 */
export const SpaceTable = table(
    'spaces',
    z.object({
        /**
         * Space id.
         */
        key: z.string(),

        /**
         * Title of space to show on UI.
         */
        title: z.string(),

        /**
         * Whether title was made by model or manually typed by user.
         * Auto-generated titles may be also replaced automatically by digest
         * generation.
         */
        titleGenerated: z.boolean(),

        /**
         * Timestamp when the space was created.
         */
        createdAt: z.number(),

        /**
         * Timestamp of when a node in the space last finished generating.
         * Used for consistent ordering in the sidebar and home.
         */
        lastActiveAt: z.number(),

        /**
         * Overview of the space's content, if one has been made.
         * Replaced as a whole, so it is not synced as a nested Y.Map.
         */
        digest: SpaceDigest.optional().meta({ shallow: true }),
    }),
);

/**
 * Gets when a space was last active, or created if it has not been active
 * since that was tracked. Spaces are sorted by this.
 * @param space Space row.
 */
export function spaceActiveAt(space: Row<typeof SpaceTable>): number {
    return space.lastActiveAt ?? space.createdAt;
}

/**
 * Checks whether a space's digest is missing or older than its content.
 * @param space Space row.
 */
export function isDigestStale(space: Row<typeof SpaceTable>): boolean {
    return !space.digest || space.digest.updatedAt < spaceActiveAt(space);
}

/**
 * Checks whether a space looks like it has never been used: nothing has
 * been generated in it, it has not title and its digest (if any)
 * seems empty.
 * @param space Space row.
 */
export function isSpaceUnused(space: Row<typeof SpaceTable>): boolean {
    return (
        space.title === '' &&
        !space.digest?.gist &&
        !space.digest?.threads.length
    );
}
