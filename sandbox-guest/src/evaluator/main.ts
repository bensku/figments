/**
 * Evaluator process of JsRepl (see ../repl.ts), which runs the code. See api.ts for how it
 * is used. Top-level variables, functions, classes and imports persist
 * between evaluations, like in Node's REPL. Top-level await is supported.
 */
import { writeSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { RpcSession, RpcTarget } from 'capnweb';
import type { HostTools } from '../api';
import { MessageTransport } from '../transport/message';
import type { EvalOutcome, EvaluatorApi } from './api';
import { rewrite } from './rewrite';

const marker = process.argv[2];
if (!marker || !process.send) {
    console.error('evaluator must be started by sandbox-guest');
    process.exit(1);
}
const frame = `\x1e${marker}\n`;

const transpiler = new Bun.Transpiler({
    loader: 'ts',
    // Imports and side effect free statements are needed for REPL
    // semantics, e.g. a trailing expression is the result value
    trimUnusedImports: false,
    deadCodeElimination: false,
});

/**
 * Tools of evaluation that is running, if any.
 */
let currentTools: HostTools | undefined;

/**
 * Sets global `tools` object to have functions for tools of evaluation that
 * is about to run. Functions call host through tools of the evaluation that
 * is running at time of the call, so code can keep references to them
 * between evaluations, as long as later evaluations have the same tools.
 */
function setGlobalTools(names: string[]): void {
    const tools: Record<string, (input: unknown) => Promise<unknown>> = {};
    for (const name of names) {
        tools[name] = async (input) => {
            if (!currentTools) {
                throw new Error(
                    `${name}: tools can only be called while code given to runJs is running`,
                );
            }
            const output = await currentTools.call(name, input);
            // RPC results are disposable, but this is just data
            if (output && typeof output === 'object') {
                delete (output as Partial<Disposable>)[Symbol.dispose];
            }
            return output;
        };
    }
    // Replaced on each evaluation, even if code reassigned it
    Object.defineProperty(globalThis, 'tools', {
        value: tools,
        writable: true,
        configurable: true,
    });
}

/**
 * Helpers that rewritten code uses. Not meant for user code.
 */
const helpers = {
    async import(
        specifier: string,
        options?: ImportCallOptions,
    ): Promise<unknown> {
        // Relative to current working directory, not this file
        if (specifier.startsWith('./') || specifier.startsWith('../')) {
            specifier = resolve(specifier);
        }
        return import(specifier, options);
    },
};
Object.defineProperty(globalThis, '__repl', { value: helpers });

// Normally, require() is only available in CommonJS modules and ES modules,
// but neither of those applies to code we evaluate
Object.defineProperty(globalThis, 'require', {
    get: () => createRequire(`${process.cwd()}/`),
    set: (value) => {
        // Allow user code to declare its own require
        Object.defineProperty(globalThis, 'require', {
            value,
            writable: true,
            configurable: true,
        });
    },
    configurable: true,
});

// Indirect eval runs in global scope, which is what makes state persist.
// Running untrusted code is the purpose of this sandbox.
// biome-ignore lint/security/noGlobalEval: see above
const globalEval = eval;

async function evaluate(code: string): Promise<void> {
    const script = rewrite(transpiler.transformSync(code));
    const result = await globalEval(script);
    if (result !== undefined) {
        console.log(typeof result === 'string' ? result : Bun.inspect(result));
    }
}

class Evaluator extends RpcTarget implements EvaluatorApi {
    async eval(code: string, tools?: HostTools): Promise<EvalOutcome> {
        let outcome: EvalOutcome;
        currentTools = tools;
        setGlobalTools(tools?.names ?? []);
        try {
            await evaluate(code);
            outcome = { ok: true };
        } catch (e) {
            // Stack frames of this file are just noise to the user
            const error = Bun.inspect(e)
                .split('\n')
                .filter((line) => !line.includes(import.meta.path))
                .join('\n');
            outcome = { ok: false, error };
        } finally {
            // Host can't be called after this returns, see HostTools
            currentTools = undefined;
        }
        // Synchronous writes keep markers ordered after code's own output
        writeSync(1, frame);
        writeSync(2, frame);
        return outcome;
    }
}

// Errors from e.g. timers would otherwise kill the process and lose state
process.on('uncaughtException', (e) => console.error(e));
process.on('unhandledRejection', (e) => console.error(e));

const transport = new MessageTransport((message) => process.send?.(message));
process.on('message', (message: string) => transport.deliver(message));
// sandbox-guest has exited
process.on('disconnect', () => process.exit());
new RpcSession(transport, new Evaluator());
