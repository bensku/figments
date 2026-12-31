import type z from 'zod';
import type { Sandbox } from '@/sandbox/api';
import type { SourceStore } from '../cite/sources';
import type { WebAccess } from './web/access';

/**
 * Context of a tool call.
 */
export interface ToolContext<C extends z.ZodObject = z.ZodObject> {
    /**
     * Tool configuration, e.g. from persona's tool options.
     */
    config: z.output<C>;

    /**
     * Id of this call.
     */
    callId: string;

    /**
     * Aborted when the call should stop, e.g. because generation was
     * cancelled.
     */
    signal: AbortSignal;

    /**
     * Web pages that the model has retrieved. Tools that give pages to the
     * model should add them here, so that it can cite them.
     */
    sources: SourceStore;

    /**
     * Decides which URLs the model may request. Tools that make requests to
     * URLs from the model must ask this first.
     */
    web: WebAccess;

    /**
     * Sandbox of the code that called the tool. Write large or binary results
     * to a file there instead of returning them. Returned data is copied many
     * times on its way to the code, and sandboxes don't have much memory.
     * When reading files, always set maximum size!
     */
    sandbox: ToolSandbox;
}

/**
 * What tools may do with the sandbox. Everything that comes from it, including
 * output of commands, may have been made up by code running there.
 */
export type ToolSandbox = Pick<
    Sandbox,
    'mkdirs' | 'readFile' | 'runShell' | 'writeFile'
>;

/**
 * Tool that code running in sandbox can call.
 */
export interface ToolDef<
    I extends z.ZodType = z.ZodType,
    O extends z.ZodType = z.ZodType,
    C extends z.ZodObject = z.ZodObject,
> {
    /**
     * Name of tool, which should be a valid JS identifier. Code calls the
     * tool by this name, e.g. `tools.search(input)`.
     */
    name: string;

    /**
     * Tool description. This may be visible inside sandbox.
     */
    description: string;

    /**
     * Schema of input. Input comes from sandbox, so it is always validated.
     */
    input: I;

    /**
     * Schema of output. Validated to protect against bugs!
     */
    output: O;

    /**
     * Schema of tool configuration, i.e. options in persona's tool config.
     * If absent, tool takes no configuration.
     */
    config?: C;

    execute(input: z.output<I>, ctx: ToolContext<C>): Promise<z.input<O>>;
}
