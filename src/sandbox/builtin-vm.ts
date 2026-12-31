import { chmodSync, lstatSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Checkpoint, Sandbox as MicroSandbox, Snapshot } from 'microsandbox';
import z from 'zod';
import { formatByteCount } from '@/utils/bytes';
import {
    type Sandbox,
    SandboxExecError,
    type SandboxRuntime,
    type SandboxTools,
} from './api';
import { GUEST_PORT, GuestClient } from './guest-client';

/**
 * Image built from sandbox-runtime/Containerfile by `bun sandbox:build`,
 * which loads it to microsandbox's local image cache.
 */
export const DEFAULT_IMAGE = 'localhost/figments-sandbox:latest';

const Options = z.object({
    /**
     * OCI image to create the sandbox from. It must be built from
     * sandbox-runtime/Containerfile, or have the same programs.
     */
    image: z.string().default(DEFAULT_IMAGE),

    /**
     * Number of virtual CPUs. Uses microsandbox's default if not set.
     */
    cpus: z.int().positive().optional(),

    /**
     * Memory in MiB. Uses microsandbox's default if not set.
     */
    memory: z.int().positive().optional(),

    /**
     * Whether the sandbox has network access.
     */
    network: z.boolean().default(false),

    /**
     * How long one runShell() or runJs() call may take, in seconds. Code
     * that runs longer, e.g. because it waits for something forever, is
     * killed.
     */
    execTimeout: z.number().positive().default(300),
});
type Options = z.infer<typeof Options>;

/**
 * Checkpoint label that stores options the sandbox was created with.
 * Restoring from a checkpoint does not preserve all of them (e.g. network
 * is enabled by default), so they must be re-applied when forking.
 */
const OPTIONS_LABEL = 'figments.sandbox-options';

/**
 * Checkpoint label that stores owner of the sandbox, if it had one.
 */
const OWNER_LABEL = 'figments.sandbox-owner';

/**
 * Maximum size of output (stdout and stderr each) of one runShell() call.
 * Output is buffered on host, so it must be bounded. Guest limits output of
 * runJs() calls, see sandbox-guest.
 */
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

/**
 * Exit status reported for code that was killed for exceeding a limit; same
 * as what timeout(1) uses.
 */
const KILLED_EXIT_CODE = 124;

/**
 * How long to wait for output of killed shell code to end. It doesn't, if
 * e.g. a background process that survived still has the output open.
 */
const KILL_GRACE_MS = 5000;

/**
 * What sandbox-guest returns from evalJs(). Whatever is in the sandbox could
 * have replaced it, so the result is not trusted.
 */
const EvalResult = z.object({
    ok: z.boolean(),
    stdout: z.instanceof(Uint8Array),
    stderr: z.string(),
    error: z.string().optional(),
    exitCode: z.number().optional(),
});

/**
 * Sandbox runtime that runs each sandbox in a local microVM, using
 * microsandbox. Requires KVM (Linux) or Apple Silicon (macOS).
 */
export class BuiltinVmRuntime implements SandboxRuntime {
    /**
     * @param socketDir Directory for host ends of sandboxes' host sockets.
     * Unix socket paths are limited to about 100 bytes, so keep it short.
     */
    constructor(
        private readonly socketDir = join(tmpdir(), 'figments-sandboxes'),
    ) {
        mkdirSync(socketDir, { recursive: true, mode: 0o700 });
        // Directory may have existed, e.g. in shared /tmp. Whoever can write
        // to it could replace sockets and impersonate sandboxes.
        const stat = lstatSync(socketDir);
        if (!stat.isDirectory() || stat.uid !== process.getuid?.()) {
            throw new Error(
                `${socketDir} is not a directory owned by current user`,
            );
        }
        chmodSync(socketDir, 0o700);
    }

    async create(
        opts: Record<string, unknown>,
        owner?: string,
    ): Promise<Sandbox> {
        const options = Options.parse(opts);
        const name = sandboxName();
        const socketPath = this.socketPath(name);
        const builder = configure(
            MicroSandbox.builder(name).image(options.image),
            options,
            socketPath,
        );
        return boot(options, owner, socketPath, () => builder.create());
    }

    async fork(checkpointId: string, owner?: string): Promise<Sandbox> {
        const checkpoint = await Checkpoint.open(checkpointId);
        const labels = await checkpoint.labels();
        const label = labels.find(([key]) => key === OPTIONS_LABEL);
        if (!label) {
            throw new Error(
                `checkpoint ${checkpointId} was not created by this runtime`,
            );
        }
        // Callers may get checkpoint ids from untrusted sources, e.g. from
        // documents that clients can edit
        const checkpointOwner = labels.find(([key]) => key === OWNER_LABEL);
        if (checkpointOwner?.[1] !== owner) {
            throw new Error(`checkpoint ${checkpointId} has a different owner`);
        }
        const options = Options.parse(JSON.parse(label[1]));

        const name = sandboxName();
        const socketPath = this.socketPath(name);
        const builder = configure(
            MicroSandbox.restore(checkpoint.reference).name(name),
            options,
            socketPath,
        );
        return boot(options, owner, socketPath, () => builder.restore());
    }

    async deleteCheckpoints(owner: string): Promise<void> {
        const owned = [];
        for (const checkpoint of await Checkpoint.list()) {
            const labels = await checkpoint.labels();
            if (labels.some(([k, v]) => k === OWNER_LABEL && v === owner)) {
                owned.push(checkpoint);
            }
        }
        // Newest first, because forks may depend on what they were forked
        // from. Each checkpoint is in its own group (snapshot history).
        owned.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        const errors: unknown[] = [];
        for (const checkpoint of owned) {
            try {
                if (checkpoint.group) {
                    await (await Snapshot.get(checkpoint.group)).remove();
                } else {
                    await checkpoint.remove();
                }
            } catch (e) {
                errors.push(e); // Others can still be deleted
            }
        }
        if (errors.length > 0) {
            throw new AggregateError(
                errors,
                `failed to delete ${errors.length} of ${owned.length} checkpoints of ${owner}`,
            );
        }
    }

    private socketPath(sandboxName: string): string {
        return join(this.socketDir, `${sandboxName}.sock`);
    }
}

function sandboxName(): string {
    return `figments-${crypto.randomUUID()}`;
}

/**
 * Boots a sandbox.
 * @param start Starts the VM.
 */
async function boot(
    options: Options,
    owner: string | undefined,
    socketPath: string,
    start: () => Promise<MicroSandbox>,
): Promise<Sandbox> {
    // Listen before boot, so that guest can connect as soon as it starts
    const guest = new GuestClient(socketPath);
    try {
        return new BuiltinVmSandbox(await start(), options, owner, guest);
    } catch (e) {
        guest.close();
        throw e;
    }
}

/**
 * Settings shared by sandbox and restore builders.
 */
interface CommonBuilder<T> {
    cpus(count: number): T;
    memory(mib: number): T;
    disableNetwork(): T;
    vsock(hostPath: string, port: number): T;
    init(cmd: string, args?: string[]): T;
}

/**
 * Applies options to a builder. Restoring a checkpoint does not preserve
 * them, so this is needed for both creating and forking sandboxes.
 */
function configure<T extends CommonBuilder<T>>(
    builder: T,
    options: Options,
    socketPath: string,
): T {
    if (options.cpus !== undefined) {
        builder.cpus(options.cpus);
    }
    if (options.memory !== undefined) {
        builder.memory(options.memory);
    }
    if (!options.network) {
        builder.disableNetwork();
    }
    // Host socket for sandbox-guest; works even if network is disabled
    builder.vsock(socketPath, GUEST_PORT);
    // tini is PID 1, so that orphaned processes are reaped. It starts
    // sandbox-boot, which keeps sandbox-guest running. These are in the image
    // built from sandbox-runtime/Containerfile.
    return builder.init('/usr/bin/tini', [
        '--',
        '/usr/local/bin/sandbox-boot',
        String(GUEST_PORT),
    ]);
}

class BuiltinVmSandbox implements Sandbox {
    /**
     * Set when the sandbox has been checkpointed and thus destroyed.
     */
    private closed = false;
    private destroyed = false;

    constructor(
        private readonly vm: MicroSandbox,
        private readonly options: Options,
        private readonly owner: string | undefined,
        private readonly guest: GuestClient,
    ) {}

    async runShell(code: string): Promise<Uint8Array> {
        // Streamed, so that output can be limited. Bash is named explicitly,
        // because shellStream() uses sh, unlike shell().
        const exec = await this.running().execStream('/bin/bash', ['-c', code]);
        const stdout: Uint8Array[] = [];
        const stderr: Uint8Array[] = [];
        let stdoutSize = 0;
        let stderrSize = 0;
        let exitCode: number | undefined;
        // Why the code was killed, if it was
        let killed: string | undefined;
        // Resolves a moment after the code has been killed
        const abandoned = Promise.withResolvers<'abandoned'>();
        let graceTimer: ReturnType<typeof setTimeout> | undefined;
        const kill = (reason: string) => {
            if (killed) {
                return;
            }
            killed = reason;
            exec.kill().catch(() => {}); // Already exited
            // Only the shell is killed. Output stays open for as long as
            // anything it started has it, so it can't be waited for.
            graceTimer = setTimeout(
                () => abandoned.resolve('abandoned'),
                KILL_GRACE_MS,
            );
        };
        const timer = setTimeout(
            () => kill(`timed out after ${this.options.execTimeout} seconds`),
            this.options.execTimeout * 1000,
        );
        const events = exec[Symbol.asyncIterator]();
        try {
            for (;;) {
                const next = await Promise.race([
                    events.next(),
                    abandoned.promise,
                ]);
                if (next === 'abandoned') {
                    // Stop listening; next() above is left pending
                    Promise.resolve(events.return?.()).catch(() => {});
                    break;
                }
                if (next.done) {
                    break;
                }
                const event = next.value;
                if (event.kind === 'exited') {
                    exitCode = event.code;
                } else if (event.kind === 'stdout' && !killed) {
                    stdout.push(event.data);
                    stdoutSize += event.data.length;
                } else if (event.kind === 'stderr' && !killed) {
                    stderr.push(event.data);
                    stderrSize += event.data.length;
                }
                if (Math.max(stdoutSize, stderrSize) > MAX_OUTPUT_BYTES) {
                    kill(`output exceeded ${MAX_OUTPUT_BYTES} bytes`);
                }
            }
        } finally {
            clearTimeout(timer);
            clearTimeout(graceTimer);
        }
        if (killed || exitCode !== 0) {
            const decoder = new TextDecoder();
            const err = decoder.decode(Buffer.concat(stderr));
            throw new SandboxExecError(
                killed ? KILLED_EXIT_CODE : (exitCode ?? 1),
                decoder.decode(Buffer.concat(stdout)),
                killed ? `${err}${err ? '\n' : ''}Killed: ${killed}` : err,
            );
        }
        return Buffer.concat(stdout);
    }

    async runJs(code: string, tools?: SandboxTools): Promise<Uint8Array> {
        this.running();
        // Passed by value, except for call(), which guest gets a stub of.
        // The stub stops working when evalJs() returns.
        const hostTools = tools && {
            names: tools.names,
            call: (name: string, input: unknown) => tools.call(name, input),
        };
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<'timeout'>((resolve) => {
            timer = setTimeout(
                () => resolve('timeout'),
                this.options.execTimeout * 1000,
            );
        });
        const call = this.guest.call((guest) => guest.evalJs(code, hostTools));
        let result: Awaited<typeof call> | 'timeout';
        try {
            result = await Promise.race([call, timeout]);
        } finally {
            clearTimeout(timer);
        }
        if (result !== 'timeout' && !EvalResult.safeParse(result).success) {
            call.catch(() => {});
            this.guest.reset();
            throw new Error('sandbox returned an invalid result');
        }
        if (result === 'timeout') {
            // Code can't be interrupted, e.g. if it is in an infinite loop.
            // Disconnected guest kills JS process and exits; a new one
            // then connects with a fresh JS environment.
            call.catch(() => {}); // Fails due to the disconnect
            this.guest.reset();
            throw new SandboxExecError(
                KILLED_EXIT_CODE,
                '',
                `Killed: timed out after ${this.options.execTimeout} seconds. JS state was lost.`,
            );
        }
        if (!result.ok) {
            throw new SandboxExecError(
                result.exitCode ?? 1,
                new TextDecoder().decode(result.stdout),
                `${result.stderr}${result.error ?? ''}`,
            );
        }
        return result.stdout;
    }

    async readFile(path: string, maxBytes = Infinity): Promise<Uint8Array> {
        // Size is checked while reading; size from stat() could change, and
        // files like /dev/zero don't have one
        const chunks: Uint8Array[] = [];
        let size = 0;
        for await (const chunk of await this.running().fs().readStream(path)) {
            size += chunk.length;
            if (size > maxBytes) {
                throw new Error(
                    `${path} is too large; the limit is ${formatByteCount(maxBytes)}`,
                );
            }
            chunks.push(chunk);
        }
        return Buffer.concat(chunks);
    }

    mkdirs(path: string): Promise<void> {
        // Creates missing parents, like mkdir -p
        return this.running().fs().mkdir(path);
    }

    writeFile(path: string, content: Uint8Array): Promise<void> {
        return this.running().fs().write(path, content);
    }

    async checkpoint(): Promise<string> {
        const vm = this.running();
        // If this fails, destroy() cleans up
        this.closed = true;
        // Let guest exit cleanly; its in-memory state (e.g. JS) is lost anyway
        this.guest.close();
        // Stop before capturing, so that guest has flushed everything to disk
        await vm.stop();
        const builder = Checkpoint.builder('checkpoint')
            .fromSandbox(vm.name)
            .label(OPTIONS_LABEL, JSON.stringify(this.options));
        if (this.owner !== undefined) {
            builder.label(OWNER_LABEL, this.owner);
        }
        const checkpoint = await builder.create();
        // Checkpoint does not depend on the sandbox it was created from
        await vm.destroy();
        this.destroyed = true;
        return checkpoint.reference;
    }

    async destroy(): Promise<void> {
        if (this.destroyed) {
            return;
        }
        this.closed = true;
        this.destroyed = true;
        this.guest.close();
        // Stops the VM, if it is still running
        await this.vm.destroy();
    }

    private running(): MicroSandbox {
        if (this.closed) {
            throw new Error('sandbox has been checkpointed and stopped');
        }
        return this.vm;
    }
}
