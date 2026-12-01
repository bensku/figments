/**
 * RPC interface that sandbox-guest exposes to its host, over Cap'n Web.
 *
 * This file is shared by host and sandbox-guest code.
 */

export interface GuestApi {
    /**
     * Evaluates JS/TS code in the persistent JS environment. Evaluations run
     * one at a time, in the order they were requested.
     * @param tools Tools that code can call during this evaluation.
     */
    evalJs(code: string, tools?: HostTools): Promise<EvalResult>;
}

/**
 * Host functions that code can call as e.g. `tools.search(input)`. They can be
 * called only while an evaluation is running; the host decides what each
 * evaluation can call.
 */
export interface HostTools {
    names: string[];
    call(name: string, input: unknown): Promise<unknown>;
}

/**
 * Result of evaluating code.
 */
export interface EvalResult {
    ok: boolean;
    /**
     * Raw bytes, because code may write binary data, e.g. an image.
     */
    stdout: Uint8Array;
    stderr: string;
    /**
     * Error thrown by the code, formatted for display.
     */
    error?: string;
    /**
     * Set if the evaluator process exited during evaluation. Its state was
     * lost, and a new one is started for the next evaluation.
     */
    exitCode?: number;
}
