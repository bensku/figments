/**
 * Integration tests of sandboxes running in microVMs. They need KVM, and an
 * image built from current code, so they run only if one is given. To build
 * one and run these tests with it, use `bun test:vm`. Otherwise:
 *
 *   FIGMENTS_TEST_SANDBOX_IMAGE=<image> bun test
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Checkpoint, Snapshot } from 'microsandbox';
import z from 'zod';
import { installSkills } from '@/llm/skill/install';
import type { ToolDef } from '@/llm/tool/define';
import { type ToolCallEvent, ToolRunner } from '@/llm/tool/runner';
import { MAX_DOWNLOAD_BYTES } from '@/llm/tool/web/api';
import { type Sandbox, SandboxExecError } from './api';
import { BuiltinVmRuntime } from './builtin-vm';

const IMAGE = process.env.FIGMENTS_TEST_SANDBOX_IMAGE;
const TIMEOUT_MS = 60_000;

async function text(stdout: Promise<Uint8Array>): Promise<string> {
    return new TextDecoder().decode(await stdout);
}

describe.skipIf(!IMAGE)('builtin VM sandbox', () => {
    const runtime = new BuiltinVmRuntime();
    const checkpoints: string[] = [];
    let sandbox: Sandbox;

    beforeAll(async () => {
        sandbox = await runtime.create({ image: IMAGE });
    }, TIMEOUT_MS);

    afterAll(async () => {
        // Newest first, in case later ones depend on earlier ones. Each
        // checkpoint is in its own group (snapshot history), named after
        // the sandbox it was taken from.
        for (const id of checkpoints.reverse()) {
            const checkpoint = await Checkpoint.open(id);
            if (checkpoint.group) {
                await (await Snapshot.get(checkpoint.group)).remove();
            } else {
                await checkpoint.remove();
            }
        }
    }, TIMEOUT_MS);

    async function checkpoint(sandbox: Sandbox): Promise<string> {
        const id = await sandbox.checkpoint();
        checkpoints.push(id);
        return id;
    }

    test('runs shell commands', async () => {
        expect(await text(sandbox.runShell('echo hello; whoami'))).toBe(
            'hello\nroot\n',
        );
        const error = await sandbox
            .runShell('echo out; echo err >&2; exit 4')
            .catch((e) => e);
        expect(error).toBeInstanceOf(SandboxExecError);
        // Binary output is not decoded
        expect([...(await sandbox.runShell("printf '\\x89P\\xff'"))]).toEqual([
            0x89, 0x50, 0xff,
        ]);
        expect(error).toMatchObject({
            exitCode: 4,
            stdout: 'out\n',
            stderr: 'err\n',
        });
    });

    test('runs JS in persistent environment', async () => {
        await sandbox.runJs('const value: number = 41');
        expect(await text(sandbox.runJs('value + 1'))).toBe('42\n');
        const error = await sandbox
            .runJs('throw new Error("boom")')
            .catch((e) => e);
        expect(error).toBeInstanceOf(SandboxExecError);
        expect(error.stderr).toContain('boom');
    });

    test('has libraries installed for agent', async () => {
        const code = `import * as d3 from 'd3';
            import { sum } from 'lodash-es';
            [typeof d3.scaleLinear, sum([1, 2])].join()`;
        expect(await text(sandbox.runJs(code))).toBe('function,3\n');
    });

    test('reads and writes files', async () => {
        await sandbox.mkdirs('/work/nested');
        await sandbox.writeFile(
            '/work/nested/in.txt',
            new TextEncoder().encode('data'),
        );
        await sandbox.runShell(
            'tr a-z A-Z < /work/nested/in.txt > /work/out.txt',
        );
        expect(
            new TextDecoder().decode(await sandbox.readFile('/work/out.txt')),
        ).toBe('DATA');
        expect(await sandbox.readFile('/work/out.txt', 4)).toHaveLength(4);
        for (const path of ['/work/out.txt', '/dev/zero']) {
            await expect(sandbox.readFile(path, 3)).rejects.toThrow(
                'is too large',
            );
        }
    });

    test('has no network by default', async () => {
        const result = await sandbox
            .runShell('curl -sS --max-time 5 https://example.com')
            .catch((e) => e);
        expect(result).toBeInstanceOf(SandboxExecError);
    });

    test('lets JS call tools', async () => {
        const events: ToolCallEvent[] = [];
        const search: ToolDef = {
            name: 'search',
            description: 'Fake search',
            input: z.object({ query: z.string() }),
            output: z.array(z.object({ title: z.string(), score: z.number() })),
            execute: async ({ query }: { query: string }) =>
                [1, 50, 99].map((score) => ({
                    title: `${query} ${score}`,
                    score,
                })),
        };
        const runner = new ToolRunner(
            [search],
            (event) => events.push(event),
            new AbortController().signal,
        );
        const code = `const queries = ['cats', 'dogs'];
            const results = (await Promise.all(queries.map((query) => tools.search({ query })))).flat();
            results.filter((r) => r.score > 90).map((r) => r.title).join()`;
        expect(
            await text(sandbox.runJs(code, runner.forSandbox('run-js'))),
        ).toBe('cats 99,dogs 99\n');
        expect(
            events.filter((e) => e.type === 'start').map((e) => e.parentId),
        ).toEqual(['run-js', 'run-js']);
    });

    test(
        'has enough memory for the largest downloads',
        async () => {
            // Written while code waits, like download tool does
            const content = new Uint8Array(MAX_DOWNLOAD_BYTES).fill(0xff);
            const save: ToolDef = {
                name: 'save',
                description: 'Saves a file',
                input: z.string(),
                output: z.null(),
                execute: async (path: string, { sandbox }) => {
                    await sandbox.writeFile(path, content);
                    return null;
                },
            };
            const runner = new ToolRunner(
                [save],
                () => {},
                new AbortController().signal,
                undefined,
                undefined,
                undefined,
                sandbox,
            );
            const code = `const paths = ['/tmp/large1', '/tmp/large2'];
                await Promise.all(paths.map((path) => tools.save(path)));
                paths.map((path) => Bun.file(path).size).join()`;
            expect(
                await text(sandbox.runJs(code, runner.forSandbox('run-js'))),
            ).toBe(`${content.length},${content.length}\n`);
            await sandbox.runShell('rm /tmp/large1 /tmp/large2');
        },
        TIMEOUT_MS,
    );

    test(
        'forks from checkpoint',
        async () => {
            await sandbox.writeFile(
                '/work/kept.txt',
                new TextEncoder().encode('kept'),
            );
            await sandbox.runJs('const lost = 1');
            const id = await checkpoint(sandbox);
            expect(() => sandbox.runShell('true')).toThrow();

            const fork = await runtime.fork(id);
            try {
                expect(await text(fork.runShell('cat /work/kept.txt'))).toBe(
                    'kept',
                );
                // JS state is not part of checkpoints
                expect(await text(fork.runJs('typeof lost'))).toBe(
                    'undefined\n',
                );
                // Network stays disabled, although restore would enable it
                expect(
                    await fork
                        .runShell('curl -sS --max-time 5 https://example.com')
                        .catch((e) => e),
                ).toBeInstanceOf(SandboxExecError);
            } finally {
                await checkpoint(fork);
            }
        },
        TIMEOUT_MS,
    );

    test(
        'installs skills, replacing earlier ones',
        async () => {
            const file = new TextEncoder().encode('content');
            const skill = (name: string) => ({
                name,
                description: '',
                allowedTools: [],
                files: {
                    'SKILL.md': file,
                    'scripts/deep/run.sh': file,
                },
            });
            const fresh = await runtime.create({ image: IMAGE });
            try {
                await installSkills(fresh, [skill('old')], []);
                await installSkills(fresh, [skill('new')], []);
                expect(
                    await text(
                        fresh.runShell('cd /skills && find . -type f | sort'),
                    ),
                ).toBe('./new/SKILL.md\n./new/scripts/deep/run.sh\n');
            } finally {
                await fresh.destroy();
            }
            // Destroying again, or after use, is harmless
            await fresh.destroy();
            expect(() => fresh.runShell('true')).toThrow();
        },
        TIMEOUT_MS,
    );

    test(
        'kills code that runs for too long or outputs too much',
        async () => {
            const limited = await runtime.create({
                image: IMAGE,
                execTimeout: 3,
            });
            try {
                const shell = await limited
                    .runShell('echo started; sleep 60')
                    .catch((e) => e);
                expect(shell).toBeInstanceOf(SandboxExecError);
                expect(shell.stdout).toBe('started\n');
                expect(shell.stderr).toContain('timed out');

                // Background process survives the shell and keeps output open
                const orphan = await limited
                    .runShell('sleep 600 & echo started; wait')
                    .catch((e) => e);
                expect(orphan).toBeInstanceOf(SandboxExecError);
                expect(orphan.stderr).toContain('timed out');

                const flood = await limited.runShell('yes').catch((e) => e);
                expect(flood).toBeInstanceOf(SandboxExecError);
                expect(flood.stderr).toContain('output exceeded');

                await limited.runJs('const lost = 1');
                const js = await limited.runJs('for (;;) {}').catch((e) => e);
                expect(js).toBeInstanceOf(SandboxExecError);
                expect(js.stderr).toContain('timed out');
                // A new JS environment replaces the stuck one
                expect(await text(limited.runJs('typeof lost'))).toBe(
                    'undefined\n',
                );

                const jsFlood = await limited
                    .runJs(
                        "for (;;) await Bun.write(Bun.stdout, 'x'.repeat(65536))",
                    )
                    .catch((e) => e);
                expect(jsFlood).toBeInstanceOf(SandboxExecError);
                expect(jsFlood.stderr).toContain('output exceeded');
                expect(await text(limited.runJs('1 + 1'))).toBe('2\n');
            } finally {
                await limited.destroy();
            }
        },
        TIMEOUT_MS,
    );

    test(
        'deletes checkpoints of an owner',
        async () => {
            const owner = `test-${crypto.randomUUID()}`;
            const first = await runtime.create({ image: IMAGE }, owner);
            const firstId = await first.checkpoint();
            // Forks depend on what they were forked from
            const second = await runtime.fork(firstId, owner);
            const secondId = await second.checkpoint();
            const other = await runtime.create(
                { image: IMAGE },
                `${owner}-other`,
            );
            const otherId = await checkpoint(other);

            // Checkpoints can't be forked by others
            expect(runtime.fork(otherId, owner)).rejects.toThrow(
                'different owner',
            );
            expect(runtime.fork(otherId)).rejects.toThrow('different owner');

            await runtime.deleteCheckpoints(owner);
            expect(runtime.fork(firstId)).rejects.toThrow();
            expect(runtime.fork(secondId)).rejects.toThrow();
            // Other owners keep theirs
            const fork = await runtime.fork(otherId, `${owner}-other`);
            await fork.destroy();
        },
        TIMEOUT_MS,
    );
});
