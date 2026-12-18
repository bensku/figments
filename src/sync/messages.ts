import z from 'zod';

export const ClientMessage = z.discriminatedUnion('type', [
    /**
     * Request server to generate node's content.
     */
    z.object({
        type: z.literal('generate'),

        /**
         * Node id.
         */
        node: z.string(),

        /**
         * Fragment role to use. Currently, only main message content is supported.
         */
        role: z.enum(['main']),

        /**
         * If false, the node is only generated if it has no fragments.
         * If true, any existing fragments are deleted, after which the node is
         * generated.
         */
        force: z.boolean(),
    }),

    /**
     * Request server to delete a space of the user, and everything related
     * to it. Must be sent over connection to user's config document.
     */
    z.object({
        type: z.literal('deleteSpace'),

        /**
         * Space id.
         */
        space: z.string(),
    }),

    /**
     * Request server to update digest of a space, if it is missing or stale.
     * Must be sent over connection to user's config document.
     */
    z.object({
        type: z.literal('refreshDigest'),

        /**
         * Space id.
         */
        space: z.string(),

        /**
         * Update immediately even if digest is up to date, and reply with
         * digestReport. Only allowed in development mode.
         */
        force: z.boolean().optional(),
    }),
]);

export const ServerMessage = z.discriminatedUnion('type', [
    /**
     * What happened when digest was updated by force, see refreshDigest.
     */
    z.object({
        type: z.literal('digestReport'),

        /**
         * Space id.
         */
        space: z.string(),

        /**
         * updated: digest was updated.
         * queued: update was already running; another one runs after it.
         * missing: space does not exist.
         * failed: update failed, see error.
         */
        status: z.enum(['updated', 'queued', 'missing', 'failed']),

        /**
         * Why digest was not made by model, or what was wrong with its output.
         */
        note: z.string().optional(),

        /**
         * New title of the space, if it was changed.
         */
        title: z.string().optional(),

        /**
         * Conversation tree as given to model.
         */
        input: z.string().optional(),

        /**
         * Feature configurations given to model, e.g. thinking=true.
         */
        features: z.string().optional(),

        /**
         * Tokens used by model.
         */
        usage: z
            .object({
                input: z.number().optional(),
                output: z.number().optional(),
                reasoning: z.number().optional(),
            })
            .optional(),

        error: z.string().optional(),

        /**
         * How long the update took, in milliseconds.
         */
        duration: z.number(),
    }),
]);
