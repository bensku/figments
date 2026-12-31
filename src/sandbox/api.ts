export interface SandboxRuntime {
    /**
     * Creates a new sandbox from scratch.
     * @param owner Whatever the sandbox belongs to, e.g. a space. Its
     * checkpoints can be deleted with deleteCheckpoints().
     */
    create(opts: Record<string, unknown>, owner?: string): Promise<Sandbox>;

    /**
     * Forks a new sandbox from a previously checkpointed sandbox.
     * @param checkpointId Id returned by a previous checkpoint() call.
     * @param owner Owner of the new sandbox, see create(). Must be the same
     * as owner of the checkpointed sandbox.
     * @returns A new, forked, sandbox.
     * @throws Error If the checkpoint does not exist or has another owner.
     */
    fork(checkpointId: string, owner?: string): Promise<Sandbox>;

    /**
     * Deletes all checkpoints of sandboxes that have the given owner.
     * Sandboxes can no longer be forked from them.
     */
    deleteCheckpoints(owner: string): Promise<void>;
}

export interface Sandbox {
    /**
     * Runs shell (e.g. Bash) code inside the sandbox.
     * @param code Commands to run.
     * @returns stdout as raw bytes; it may be binary data, e.g. an image.
     * @throws SandboxExecError If the code exits with non-zero status, runs
     * for too long or outputs too much.
     */
    runShell(code: string): Promise<Uint8Array>;

    /**
     * Runs code in sandbox's Javascript environment. The environment is
     * a persistent process, so top-level variables, functions and imports
     * remain available to later calls. They are not preserved by
     * checkpoints. If the last statement is an expression, its value is
     * printed to stdout unless it is undefined.
     * @param code JS/TS code to run.
     * @param tools Tools that the code can call while it runs.
     * @returns stdout as raw bytes; it may be binary data, e.g. an image.
     * @throws SandboxExecError If the code exits with non-zero status, runs
     * for too long or outputs too much. JS environment may be reset then.
     */
    runJs(code: string, tools?: SandboxTools): Promise<Uint8Array>;

    /**
     * Reads a file from the sandbox.
     * @param path Absolute path to the file.
     * @param maxBytes Maximum size of the file. Set this if the path is not
     * trusted, because the file is read to memory of the host.
     * @throws Error If the file can't be read or is too large.
     */
    readFile(path: string, maxBytes?: number): Promise<Uint8Array>;

    /**
     * Creates a directory and its parents, if any were missing.
     * @param path Path to directory.
     */
    mkdirs(path: string): Promise<void>;

    /**
     * Writes a file to the sandbox.
     * @param path Path to file. Its parent directory must exist.
     * @param content File content.
     */
    writeFile(path: string, content: Uint8Array): Promise<void>;

    /**
     * Checkpoints this sandbox to persistent storage and stops it.
     * @returns Checkpoint id that new sandboxes can be forked from.
     */
    checkpoint(): Promise<string>;

    /**
     * Stops this sandbox and discards its state. Does nothing if it has
     * already been checkpointed or destroyed; safe to call after a failed
     * checkpoint().
     */
    destroy(): Promise<void>;
}

/**
 * Host functions (tools) that code in sandbox can call. They are available
 * through global `tools` object, e.g. `await tools.search({ query })`. Each
 * tool takes one argument and returns a promise.
 */
export interface SandboxTools {
    names: string[];

    /**
     * Calls a tool.
     * @param input Input from sandbox, which must not be trusted.
     */
    call(name: string, input: unknown): Promise<unknown>;
}

/**
 * Code run inside a sandbox exited with non-zero status.
 */
export class SandboxExecError extends Error {
    constructor(
        readonly exitCode: number,
        readonly stdout: string,
        readonly stderr: string,
    ) {
        super(
            `sandbox command exited with status ${exitCode}${stderr ? `: ${stderr.trim()}` : ''}`,
        );
        this.name = 'SandboxExecError';
    }
}
