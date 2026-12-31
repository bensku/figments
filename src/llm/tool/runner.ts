import z from 'zod';
import type { SandboxTools } from '@/sandbox/api';
import { SourceStore } from '../cite/sources';
import type { ToolDef, ToolSandbox } from './define';
import { toolDocPath } from './docs';
import { WebAccess } from './web/access';

/**
 * Tool call that has started.
 */
export interface ToolCallStart {
    type: 'start';
    callId: string;
    /**
     * Call that caused this call, e.g. runJs call of the code that called
     * this tool.
     */
    parentId?: string;
    toolName: string;
    input: unknown;
    time: number;
}

/**
 * Tool call that has completed, with output or error.
 */
export interface ToolCallEnd {
    type: 'end';
    callId: string;
    output?: unknown;
    error?: string;
    time: number;
}

export type ToolCallEvent = ToolCallStart | ToolCallEnd;

const NO_SANDBOX: ToolSandbox = {
    mkdirs: () => Promise.reject(new Error('there is no sandbox')),
    readFile: () => Promise.reject(new Error('there is no sandbox')),
    runShell: () => Promise.reject(new Error('there is no sandbox')),
    writeFile: () => Promise.reject(new Error('there is no sandbox')),
};

/**
 * Runs tools, validating their input and output, and logging all calls.
 */
export class ToolRunner {
    private readonly tools: Map<string, ToolDef>;

    /**
     * @param tools Tools that can be called.
     * @param log Receives events of all calls.
     * @param signal Aborts all calls, e.g. when generation is cancelled.
     * @param configs Unvalidated tool configurations, by tool name. Tools
     * without configuration get empty one, which may be fine if their config
     * schema has defaults.
     * @param sources Web pages and citations of the reply that the tools are
     * used for.
     * @param web Decides which URLs can be requested. By default, none.
     * @param sandbox Where tools can access files and run commands. By default,
     * nowhere.
     */
    constructor(
        tools: ToolDef[],
        private readonly log: (event: ToolCallEvent) => void,
        private readonly signal: AbortSignal,
        private readonly configs: Record<string, unknown> = {},
        private readonly sources: SourceStore = new SourceStore(),
        private readonly web: WebAccess = new WebAccess(),
        private readonly sandbox: ToolSandbox = NO_SANDBOX,
    ) {
        this.tools = new Map(tools.map((tool) => [tool.name, tool]));
    }

    /**
     * Calls a tool.
     * @param input Unvalidated input.
     * @param parentId Id of call that caused this call, if any.
     * @returns Validated output.
     * @throws Error If tool doesn't exist, input is invalid or tool fails.
     */
    async call(
        name: string,
        input: unknown,
        parentId?: string,
    ): Promise<unknown> {
        const tool = this.tools.get(name);
        if (!tool) {
            throw new Error(`tool ${name} does not exist`);
        }
        const callId = crypto.randomUUID();
        this.log({
            type: 'start',
            callId,
            parentId,
            toolName: name,
            input,
            time: Date.now(),
        });
        try {
            this.signal.throwIfAborted();
            // TODO validate configs earlier, so that model doesn't see config errors
            const config = validate(
                tool.config ?? z.object({}),
                this.configs[name] ?? {},
                `config of ${name}`,
            );
            const parsed = validate(
                tool.input,
                input,
                `input of ${name}`,
                // Callers that guessed the input can correct themselves
                `See ${toolDocPath(name)} for the signature.`,
            );
            const output = validate(
                tool.output,
                await tool.execute(parsed, {
                    callId,
                    signal: this.signal,
                    config,
                    sources: this.sources,
                    web: this.web,
                    sandbox: this.sandbox,
                }),
                `output of ${name}`,
            );
            this.log({ type: 'end', callId, output, time: Date.now() });
            return output;
        } catch (e) {
            const error = e instanceof Error ? e.message : String(e);
            this.log({ type: 'end', callId, error, time: Date.now() });
            throw e;
        }
    }

    /**
     * Gives tools to code running in a sandbox.
     * @param parentId Id of call that runs the code, e.g. runJs.
     */
    forSandbox(parentId: string): SandboxTools {
        return {
            names: [...this.tools.keys()],
            call: (name, input) => this.call(name, input, parentId),
        };
    }
}

function validate<T extends z.ZodType>(
    schema: T,
    value: unknown,
    what: string,
    hint?: string,
): z.output<T> {
    const result = schema.safeParse(value);
    if (!result.success) {
        const message = `invalid ${what}:\n${z.prettifyError(result.error)}`;
        throw new Error(hint ? `${message}\n${hint}` : message);
    }
    return result.data;
}
