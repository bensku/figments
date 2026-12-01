import type z from 'zod';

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
}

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
