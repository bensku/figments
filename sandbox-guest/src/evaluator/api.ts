/**
 * Protocol between JsRepl (see ../repl.ts) and its evaluator process.
 *
 * Evaluator is started as `bun main.ts <marker>`, with stdout and stderr
 * pipes, and an IPC channel over which it serves EvaluatorApi with Cap'n
 * Web. Output of evaluated code, including that of its child processes, goes
 * to stdout and stderr as-is.
 *
 * After each evaluation, but before its eval() call returns, evaluator
 * writes \x1e<marker>\n to both stdout and stderr. All output before the
 * markers belongs to the evaluation. Marker should be random, so that output
 * of code can't accidentally contain it.
 */

export interface EvalOutcome {
    ok: boolean;
    /**
     * Error thrown by the code, formatted for display.
     */
    error?: string;
}

import type { HostTools } from '../api';

export interface EvaluatorApi {
    /**
     * Evaluates JS/TS code. Top-level variables, functions, classes and
     * imports persist between evaluations. If the last statement is an
     * expression whose value is not undefined, the value is printed to
     * stdout.
     * @param tools Tools that code can call through global `tools`.
     */
    eval(code: string, tools?: HostTools): Promise<EvalOutcome>;
}
