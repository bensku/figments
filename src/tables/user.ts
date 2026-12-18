import { getKey, type Row, table, update, upsert } from '@bensku/y-query';
import type * as Y from 'yjs';
import z from 'zod';
import { ModelPrivacy } from '@/config/schema';
import { DEFAULT_MIN_PRIVACY } from '@/llm/privacy';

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
 * Spaces of a particular user.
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
         * Whether title was made by model, so that it can be replaced by a
         * better one. False once user has renamed the space.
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

/**
 * Table with one row that contains user's personal settings.
 */
export const UserSettingsTable = table(
    'settings',
    z.object({
        key: z.literal('settings'),

        /**
         * Whether or not to show reply suggestions (internally known as choices).
         */
        showReplySuggestions: z.boolean().default(true).optional(),

        /**
         * Whether or not to show code that models run in their sandboxes.
         * Tools that the code calls are shown regardless.
         */
        showCodeExecution: z.boolean().default(false).optional(),

        /**
         * When typing message, by default Enter adds a new line, while
         * Ctrl+Enter sends. User can change Enter to send, in which case
         * Shift+Enter is used to type new lines.
         */
        sendMessageOn: z
            .enum(['enter', 'ctrl+enter'])
            .default('ctrl+enter')
            .optional(),

        /**
         * Favorite models (NOT personas).
         */
        favoriteModels: z.array(z.string()).default([]).optional(),

        /**
         * Least private level that models may have, or any for no
         * requirement. Server refuses to send prompts to models that don't
         * meet this, including models with unknown privacy. If not set,
         * DEFAULT_MIN_PRIVACY is used; see resolveMinPrivacy().
         */
        minPrivacy: z
            .union([ModelPrivacy, z.literal('any')])
            .default(DEFAULT_MIN_PRIVACY)
            .optional(),
    }),
);

type UserSettings = Omit<Row<typeof UserSettingsTable>, 'key'>;

/**
 * Changes some of user's settings, leaving the others as they are.
 *
 * Use this instead of upserting the settings row: upsert fills in defaults
 * of all settings that are not given, overwriting what user has chosen.
 * @param doc User's config document.
 * @param changes Settings to change. Undefined values are not written, so
 * pass default values explicitly to reset settings.
 */
export function updateUserSettings(doc: Y.Doc, changes: Partial<UserSettings>) {
    doc.transact(() => {
        if (!getKey(doc, UserSettingsTable, 'settings')) {
            // Nothing has been chosen yet, so all defaults can be written
            upsert(doc, UserSettingsTable, { key: 'settings' });
        }
        update(doc, UserSettingsTable, { key: 'settings', ...changes });
    });
}
