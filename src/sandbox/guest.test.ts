/**
 * Integration tests of host <-> sandbox-guest communication, including the
 * JS REPL and tools. sandbox-guest runs locally and connects to host over a
 * Unix socket, so no VM is needed; see builtin-vm.test.ts for that.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Subprocess } from 'bun';
import z from 'zod';
import type { ToolDef } from '@/llm/tool/define';
import { type ToolCallEvent, ToolRunner } from '@/llm/tool/runner';
import type { EvalResult } from '../../sandbox-guest/src/api';
import type { SandboxTools } from './api';
import { GuestClient } from './guest-client';

const GUEST_MAIN = join(import.meta.dir, '../../sandbox-guest/src/main.ts');

let dir: string;
let socketPath: string;
let client: GuestClient;
let guest: Subprocess;

function startGuest(): Subprocess {
    return Bun.spawn(['bun', GUEST_MAIN, 'unix', socketPath], {
        stdout: 'inherit',
        stderr: 'inherit',
    });
}

beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'figments-guest-test-'));
    socketPath = join(dir, 'guest.sock');
    client = new GuestClient(socketPath);
    guest = startGuest();
});

afterAll(async () => {
    client.close();
    guest.kill();
    await guest.exited;
    rmSync(dir, { recursive: true, force: true });
});

function evalJs(code: string, tools?: SandboxTools): Promise<EvalResult> {
    // Like BuiltinVmSandbox.runJs()
    const hostTools = tools && {
        names: tools.names,
        call: (name: string, input: unknown) => tools.call(name, input),
    };
    return client.call((g) => g.evalJs(code, hostTools));
}

/**
 * Evaluates code that must succeed.
 * @returns stdout
 */
async function run(code: string, tools?: SandboxTools): Promise<string> {
    const result = await evalJs(code, tools);
    if (!result.ok) {
        throw new Error(`evaluation failed: ${result.stderr}${result.error}`);
    }
    return text(result.stdout);
}

function text(bytes: Uint8Array): string {
    return new TextDecoder().decode(bytes);
}

describe('JS REPL', () => {
    test('prints value of last expression', async () => {
        expect(await run('1 + 1')).toBe('2\n');
        expect(await run('"text"')).toBe('text\n');
        expect(await run('undefined')).toBe('');
    });

    test('keeps declarations between evaluations', async () => {
        await run('const a = 1; let b = 2; function f() { return a + b }');
        await run('class C { value = 3 }');
        expect(await run('f() + new C().value')).toBe('6\n');
        // Redeclaring is fine, unlike in normal JS
        await run('const a = 10');
        expect(await run('a')).toBe('10\n');
    });

    test('supports TypeScript, imports and top-level await', async () => {
        const code = `import { join } from 'node:path';
            const parts: string[] = await Promise.resolve(['a', 'b']);
            join(...parts)`;
        expect(await run(code)).toBe('a/b\n');
    });

    test('captures stdout and stderr, including child processes', async () => {
        const result = await evalJs(
            'console.log("out"); console.error("err"); await Bun.$`echo child`; undefined',
        );
        expect(result.ok).toBe(true);
        expect(text(result.stdout)).toBe('out\nchild\n');
        expect(result.stderr).toBe('err\n');
    });

    test('captures large output', async () => {
        const stdout = await run('console.log("x".repeat(4_000_000))');
        expect(stdout.length).toBe(4_000_001);
    });

    test('captures binary output', async () => {
        // Not valid UTF-8, and has a newline
        const result = await evalJs(
            'process.stdout.write(new Uint8Array([0x89, 0x50, 0xff, 0x0a, 0x00])); undefined',
        );
        expect([...result.stdout]).toEqual([0x89, 0x50, 0xff, 0x0a, 0x00]);
        // Later output is not mixed with it
        expect(await run('1')).toBe('1\n');
    });

    test('reports thrown errors', async () => {
        const result = await evalJs(
            'console.log("before"); throw new TypeError("boom")',
        );
        expect(result.ok).toBe(false);
        expect(text(result.stdout)).toBe('before\n');
        expect(result.error).toContain('TypeError: boom');
        // Environment still works
        expect(await run('1')).toBe('1\n');
    });

    test('starts new environment if process exits', async () => {
        await run('const survivor = 1');
        const result = await evalJs('console.log("bye"); process.exit(3)');
        expect(result).toMatchObject({ ok: false, exitCode: 3 });
        expect(text(result.stdout)).toBe('bye\n');
        expect(await run('typeof survivor')).toBe('undefined\n');
    });

    test('runs evaluations one at a time, in order', async () => {
        const results = await Promise.all(
            [30, 20, 10].map((ms) =>
                run(
                    `globalThis.order = [...(globalThis.order ?? []), ${ms}]; await Bun.sleep(${ms}); order.join()`,
                ),
            ),
        );
        expect(results).toEqual(['30\n', '30,20\n', '30,20,10\n']);
    });
});

describe('tools', () => {
    const echo: ToolDef = {
        name: 'echo',
        description: 'Uppercases text',
        input: z.object({ text: z.string() }),
        output: z.object({ text: z.string() }),
        execute: async ({ text }: { text: string }) => ({
            text: text.toUpperCase(),
        }),
    };
    const fail: ToolDef = {
        name: 'fail',
        description: 'Always fails',
        input: z.object({}),
        output: z.object({}),
        execute: async () => {
            throw new Error('upstream is down');
        },
    };
    const sleep: ToolDef = {
        name: 'sleep',
        description: 'Sleeps, then returns how long it slept',
        input: z.object({ ms: z.number() }),
        output: z.number(),
        execute: async ({ ms }: { ms: number }) => {
            await Bun.sleep(ms);
            return ms;
        },
    };

    const bytes: ToolDef = {
        name: 'bytes',
        description: 'Returns binary data',
        input: z.object({ size: z.number() }),
        output: z.instanceof(Uint8Array),
        execute: async ({ size }: { size: number }) =>
            new Uint8Array(size).fill(0xff),
    };

    let events: ToolCallEvent[];
    let runner: ToolRunner;

    beforeAll(() => {
        events = [];
        runner = new ToolRunner(
            [echo, fail, sleep, bytes],
            (event) => events.push(event),
            new AbortController().signal,
        );
    });

    test('can return binary data that code saves to a file', async () => {
        // Much more than this would exceed message size limit of Cap'n Web, or
        // memory of the sandbox; tools should write large files by themselves
        const size = 16 * 1024 * 1024;
        const path = join(dir, 'download.bin');
        const code = `await Bun.write(${JSON.stringify(path)}, await tools.bytes({ size: ${size} }))`;
        expect(await run(code, runner.forSandbox('call-1'))).toBe(`${size}\n`);
        const saved = await Bun.file(path).bytes();
        expect(saved.length).toBe(size);
        expect(saved.every((byte) => byte === 0xff)).toBe(true);
    });

    test('are available in global tools object', async () => {
        const code = `const result = await tools.echo({ text: 'hi' });
            JSON.stringify([result, Object.getOwnPropertySymbols(result).length])`;
        expect(await run(code, runner.forSandbox('call-1'))).toBe(
            '[{"text":"HI"},0]\n',
        );
    });

    test('can be listed', async () => {
        expect(
            await run('Object.keys(tools).join()', runner.forSandbox('call-2')),
        ).toBe('echo,fail,sleep,bytes\n');
        // Each evaluation has only tools given to it
        expect(await run('Object.keys(tools).length')).toBe('0\n');
    });

    test('kept from earlier evaluation still work', async () => {
        await run('const savedEcho = tools.echo', runner.forSandbox('call-3'));
        const code = `(await savedEcho({ text: 'again' })).text`;
        expect(await run(code, runner.forSandbox('call-4'))).toBe('AGAIN\n');
    });

    test('are restored if code replaces them', async () => {
        await run('tools = null', runner.forSandbox('call-5'));
        expect(
            await run('typeof tools.echo', runner.forSandbox('call-6')),
        ).toBe('function\n');
    });

    test('reject invalid input', async () => {
        const code = 'await tools.echo({ text: 5 }).catch((e) => e.message)';
        const stdout = await run(code, runner.forSandbox('call-7'));
        expect(stdout).toContain('invalid input of echo');
        expect(stdout).toContain('expected string');
    });

    test('pass errors to code', async () => {
        const code = 'await tools.fail({}).catch((e) => e.message)';
        expect(await run(code, runner.forSandbox('call-8'))).toBe(
            'upstream is down\n',
        );
    });

    test('can be called concurrently', async () => {
        const code = `const start = Date.now();
            const results = await Promise.all([200, 200, 200].map((ms) => tools.sleep({ ms })));
            JSON.stringify([results, Date.now() - start < 500])`;
        expect(await run(code, runner.forSandbox('call-9'))).toBe(
            '[[200,200,200],true]\n',
        );
    });

    test('can only be called during evaluation', async () => {
        await run(
            `const { echo } = tools;
            globalThis.late = new Promise((resolve) => setTimeout(
                () => echo({ text: 'late' }).then(resolve, (e) => resolve(e.message)), 100));
            // Promise as last value would be awaited
            'scheduled'`,
            runner.forSandbox('call-10'),
        );
        await Bun.sleep(200);
        expect(await run('await late')).toContain(
            'tools can only be called while code given to runJs is running',
        );
        // Without tools given to it, evaluation can't call any
        expect(
            await run(`await echo({ text: 'x' }).catch((e) => e.message)`),
        ).toContain('tools can only be called');
    });

    test('calls are logged under call that ran the code', async () => {
        const before = events.length;
        await run(
            `await tools.echo({ text: 'logged' }); await tools.fail({}).catch(() => {});`,
            runner.forSandbox('parent-call'),
        );
        const logged = events.slice(before);
        expect(logged).toHaveLength(4);
        const starts = logged.filter((e) => e.type === 'start');
        expect(starts.map((e) => [e.toolName, e.parentId, e.input])).toEqual([
            ['echo', 'parent-call', { text: 'logged' }],
            ['fail', 'parent-call', {}],
        ]);
        const ends = logged.filter((e) => e.type === 'end');
        expect(ends.map((e) => [e.output, e.error])).toEqual([
            [{ text: 'LOGGED' }, undefined],
            [undefined, 'upstream is down'],
        ]);
    });
});

describe('connection', () => {
    test('fails calls in progress if guest disconnects, and accepts new guest', async () => {
        await run('const lost = true');
        const call = evalJs('await Bun.sleep(5000)');
        await Bun.sleep(200);
        guest.kill();
        await expect(call).rejects.toThrow('lost connection to sandbox');

        guest = startGuest();
        // New guest has new environment
        expect(await run('typeof lost')).toBe('undefined\n');
    });

    test('disconnects a peer that sends too long messages', async () => {
        const path = join(dir, 'limited.sock');
        const limited = new GuestClient(path, 1000);
        try {
            const closed = Promise.withResolvers<void>();
            const socket = await Bun.connect({
                unix: path,
                socket: { data() {}, close: () => closed.resolve() },
            });
            // No line break, so the message never ends
            socket.write('x'.repeat(5000));
            socket.flush();
            await closed.promise;
        } finally {
            limited.close();
        }
    });
});
