import { getKey, type Row, table, update, upsert } from '@bensku/y-query';
import type * as Y from 'yjs';
import z from 'zod';
import { ModelPrivacy } from '@/config/schema';
import { DEFAULT_MIN_PRIVACY } from '@/llm/privacy';

/**
 * User's projects (in user doc). Projects are added here when created.
 *
 * This MUST NOT be used for authz, it is user-modifiable! Using it for UI
 * display is fine. See src/auth/project.ts
 */
export const ProjectTable = table(
    'projects',
    z.object({
        /**
         * Project UUID. This is used in the URL.
         */
        key: z.string(),

        /**
         * User-facing name of project.
         */
        name: z.string(),
    }),
);

/**
 * How much of thinking and tool calls is shown without opening anything:
 * one line about all of them, steps where similar calls are grouped, or
 * every call, including code that models run.
 */
export const ToolActivity = z.enum(['summary', 'steps', 'everything']);

export type ToolActivity = z.output<typeof ToolActivity>;

/**
 * Table with one row that contains user's personal settings.
 * These apply in ALL projects.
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
         * How much of thinking and tool calls is shown.
         */
        toolActivity: ToolActivity.default('summary').optional(),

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

        /**
         * Id of the theme that the UI is shown in, or system for light or
         * dark theme, whichever user's device asks for. This is not limited
         * to themes that exist, so that removing a theme doesn't make
         * settings of those who used it invalid; they get system instead.
         */
        theme: z.string().default('system').optional(),

        /**
         * How much room things in the UI take.
         */
        density: z
            .enum(['comfortable', 'compact'])
            .default('comfortable')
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
