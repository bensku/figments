import z from 'zod';
import { registerTool } from './api';

// Tools for checking that tool calls from sandbox work. See skills/demo.
// Not available in production.

if (process.env.NODE_ENV !== 'production') {
    registerTool({
        name: 'noop',
        description: 'Does nothing.',
        input: z.unknown(),
        output: z.undefined(),
        execute: async () => undefined,
    });

    registerTool({
        name: 'echo',
        description: 'Returns the given string.',
        input: z.string(),
        output: z.string(),
        execute: async (input) => input,
    });

    registerTool({
        name: 'configValue',
        description: 'Returns a value from the tool configuration.',
        config: z.object({
            value: z
                .string()
                .default('default value')
                .describe('Value to return'),
        }),
        input: z.unknown(),
        output: z.string(),
        execute: async (_input, ctx) => ctx.config.value,
    });
}
