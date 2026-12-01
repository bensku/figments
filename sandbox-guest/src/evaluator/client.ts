import type { Subprocess } from 'bun';
import { RpcSession, type RpcStub } from 'capnweb';
import type { EvalResult, HostTools } from '../api';
import { MessageTransport } from '../transport/message';
import type { EvalOutcome, EvaluatorApi } from './api';

/**
 * Maximum size of output (stdout and stderr each) of one evaluation. Output
 * is buffered here and sent to host as a whole, so it must be bounded.
 */
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

/**
 * Evaluator process, see api.ts for its protocol.
 */
export class EvaluatorProcess {
    private readonly frame: string;
    private readonly frameBytes: Buffer;
    private readonly proc: Subprocess<'ignore', 'pipe', 'pipe'>;
    private readonly evaluator: RpcStub<EvaluatorApi>;
    // Not decoded, because code may write binary data
    private stdout: Buffer = Buffer.alloc(0);
    private stderr = '';
    private exitCode?: number;
    /**
     * Why the process was killed by us, if it was.
     */
    private killReason?: string;
    private wake?: () => void;

    /**
     * Starts the process.
     * @param entry Path to main.ts, or its bundled counterpart.
     */
    constructor(entry: string) {
        const marker = crypto.randomUUID();
        this.frame = `\x1e${marker}\n`;
        this.frameBytes = Buffer.from(this.frame);
        const transport = new MessageTransport((message) =>
            this.proc.send(message),
        );
        this.proc = Bun.spawn({
            cmd: [process.execPath, entry, marker],
            stdin: 'ignore',
            stdout: 'pipe',
            stderr: 'pipe',
            ipc: (message) => transport.deliver(message),
        });
        this.evaluator = new RpcSession<EvaluatorApi>(
            transport,
        ).getRemoteMain();
        const decoder = new TextDecoder();
        // Exit is reported only after all output has been read
        Promise.all([
            this.proc.exited,
            this.pump(this.proc.stdout, (chunk) => {
                this.stdout = Buffer.concat([this.stdout, chunk]);
                this.checkOutputSize(this.stdout.length);
            }),
            this.pump(this.proc.stderr, (chunk) => {
                this.stderr += decoder.decode(chunk, { stream: true });
                this.checkOutputSize(this.stderr.length);
            }),
        ]).then(([code]) => {
            this.exitCode = code;
            transport.close(new Error('evaluator exited'));
            this.wake?.();
        });
    }

    get alive(): boolean {
        return this.exitCode === undefined;
    }

    /**
     * Evaluates code. Must not be called again before this completes.
     */
    async eval(code: string, tools?: HostTools): Promise<EvalResult> {
        let outcome: EvalOutcome | undefined;
        this.evaluator.eval(code, tools).then(
            (result) => {
                outcome = result;
                this.wake?.();
            },
            (e) => {
                // Either evaluator exited, which is handled below, or the
                // call failed without running; markers that we wait for
                // would then never come
                if (this.alive) {
                    this.killReason ??= `JS process failed: ${e}`;
                    this.proc.kill();
                }
            },
        );
        for (;;) {
            if (this.exitCode !== undefined) {
                const result = {
                    ok: false,
                    stdout: this.stdout,
                    stderr: this.stderr,
                    error:
                        this.killReason ??
                        `JS process exited with status ${this.exitCode}`,
                    exitCode: this.exitCode,
                };
                this.stdout = Buffer.alloc(0);
                this.stderr = '';
                return result;
            }
            // Output may arrive after eval() has returned, so wait for both
            const outEnd = this.stdout.indexOf(this.frameBytes);
            const errEnd = this.stderr.indexOf(this.frame);
            if (outcome && outEnd !== -1 && errEnd !== -1) {
                const result = {
                    ...outcome,
                    stdout: this.stdout.subarray(0, outEnd),
                    stderr: this.stderr.slice(0, errEnd),
                };
                this.stdout = this.stdout.subarray(
                    outEnd + this.frameBytes.length,
                );
                this.stderr = this.stderr.slice(errEnd + this.frame.length);
                return result;
            }
            await new Promise<void>((resolve) => {
                this.wake = resolve;
            });
        }
    }

    kill(): void {
        this.proc.kill();
    }

    /**
     * Kills the process if it has output too much. Evaluation in progress
     * then fails, with what was output so far.
     */
    private checkOutputSize(size: number): void {
        if (size > MAX_OUTPUT_BYTES && !this.killReason) {
            this.killReason = `JS process was killed, because its output exceeded ${MAX_OUTPUT_BYTES} bytes`;
            this.proc.kill();
        }
    }

    private async pump(
        stream: ReadableStream<Uint8Array>,
        append: (chunk: Uint8Array) => void,
    ): Promise<void> {
        const reader = stream.getReader();
        for (;;) {
            const { done, value } = await reader.read();
            if (done) {
                return;
            }
            append(value);
            this.wake?.();
        }
    }
}
