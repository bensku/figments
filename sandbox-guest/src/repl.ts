import type { EvalResult, HostTools } from './api';
import { EvaluatorProcess } from './evaluator/client';

/**
 * Evaluator entry point; main.ts, or main.js when bundled.
 */
const EVALUATOR = Bun.resolveSync('./evaluator/main', import.meta.dir);

/**
 * Persistent JS environment. Code is evaluated in a separate process (see
 * evaluator/), so that all its output, including that of child processes,
 * can be captured. If the process exits, e.g. due to code calling
 * process.exit(), a new one is started for the next evaluation.
 */
export class JsRepl {
    // Started early, so that first evaluation doesn't need to wait for it
    private evaluator = new EvaluatorProcess(EVALUATOR);
    private queue: Promise<unknown> = Promise.resolve();

    eval(code: string, tools?: HostTools): Promise<EvalResult> {
        const result = this.queue.then(() => this.evalNow(code, tools));
        this.queue = result;
        return result;
    }

    /**
     * Stops the evaluator process.
     */
    close(): void {
        this.evaluator.kill();
    }

    private async evalNow(
        code: string,
        tools?: HostTools,
    ): Promise<EvalResult> {
        try {
            if (!this.evaluator.alive) {
                this.evaluator = new EvaluatorProcess(EVALUATOR);
            }
            return await this.evaluator.eval(code, tools);
        } catch (e) {
            return {
                ok: false,
                stdout: new Uint8Array(),
                stderr: '',
                error: String(e),
            };
        }
    }
}
