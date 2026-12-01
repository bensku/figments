import { type ToolSet, tool } from 'ai';
import z from 'zod';
import { toolDocPath } from '@/llm/tool/docs';
import {
    type FileToolOutput,
    fileOutputToModel,
    sniffMediaType,
} from '@/llm/tool/files';
import type { ToolRunner } from '@/llm/tool/runner';
import { type Sandbox, SandboxExecError } from './api';

/**
 * Maximum length of output (stdout and stderr each) shown to the model.
 * Longer output is truncated from the middle, so that both the beginning and
 * the end (where errors usually are) remain visible.
 */
const MAX_OUTPUT_CHARS = 30_000;

/**
 * Maximum size of a file shown to the model. Providers reject requests with
 * too large files, and a rejected file would break the rest of conversation.
 */
const MAX_VIEW_BYTES = 4 * 1024 * 1024;

/**
 * Lets the model view files that are in its sandbox.
 */
export interface FileViewer {
    /**
     * Media types that the model can view, see viewableMediaTypes().
     */
    mediaTypes: string[];

    /**
     * Saves a file that is shown to the model, so that it can be shown
     * again when the conversation continues.
     * @returns Attachment id.
     */
    save(mediaType: string, data: Uint8Array): Promise<string>;
}

/**
 * How to call guest tools. System prompt lists at most their names, and
 * tools that only skills enable are not listed even there.
 */
const TOOLS_HELP = `
Your tools are async functions of the global \`tools\` object, e.g. \`await tools.example(input)\`. Each tool's exact signature is in \`${toolDocPath('<name>')}\`; read it before you call a tool you haven't been shown how to call. Run independent calls in parallel with \`Promise.all()\`. Tool outputs go to your code, not to you, so filter large outputs in code and print only what you need.`;

/**
 * Creates tools that the LLM uses to access the sandbox directly: running
 * shell commands, and running JS that can call guest tools ("code mode").
 * @param sandbox Sandbox to run code in.
 * @param runner Runs guest tools that JS code calls.
 * @param hasTools Whether there are any guest tools; if not, the model isn't
 * told how to call them.
 * @param viewer If the model can view files, e.g. images, how they are
 * shown to it. The model views a file by writing it to stdout.
 * @returns AI SDK tools.
 */
export function sandboxAccessTools(
    sandbox: Sandbox,
    runner: ToolRunner,
    hasTools: boolean,
    viewer?: FileViewer,
): ToolSet {
    // Without viewer, the model is not told about viewing files at all
    const viewHelp = (example: string) =>
        viewer
            ? `\nTo look at a file that isn't text, write it alone to stdout, e.g. ${example}. Supported types: ${viewer.mediaTypes.join(', ')}.`
            : '';

    // Content of files viewed during this generation, by attachment id
    const viewed = new Map<string, Uint8Array>();
    const run = (code: () => Promise<Uint8Array>) =>
        runInSandbox(code, viewer, viewed);
    const toModelOutput = ({ output }: { output: string | FileToolOutput }) =>
        typeof output === 'string'
            ? { type: 'text' as const, value: output }
            : fileOutputToModel(
                  output,
                  viewer?.mediaTypes ?? [],
                  async (file) => viewed.get(file.attachmentId) ?? null,
              );

    return {
        bash: tool({
            description: `Runs Bash commands in your sandbox. Returns stdout. If the commands exit with non-zero status, the call fails and you see the exit status, stdout and stderr.${viewHelp('`cat plot.png`')}`,
            inputSchema: z.object({
                command: z.string().describe('Bash commands to run.'),
            }),
            execute: ({ command }) => run(() => sandbox.runShell(command)),
            toModelOutput,
        }),
        js: tool({
            description: `Runs JavaScript or TypeScript in your sandbox's Bun REPL. Top-level await works.${hasTools ? TOOLS_HELP : ''}
Top-level variables, functions and imports remain available to later \`js\` calls until you finish replying to the current user message.
Returns stdout. If the last statement is an expression, its value is printed unless it is undefined. Uncaught errors fail the call, and you see stdout, stderr and the error.${viewHelp('`await Bun.write(Bun.stdout, Bun.file(path)); undefined`')}`,
            inputSchema: z.object({
                code: z.string().describe('JavaScript or TypeScript to run.'),
            }),
            execute: ({ code }, { toolCallId }) =>
                run(() =>
                    // Guest tool calls are logged as children of this call
                    sandbox.runJs(code, runner.forSandbox(toolCallId)),
                ),
            toModelOutput,
        }),
    };
}

/**
 * Runs code in sandbox and formats its output for the model.
 * @param run Runs the code and returns its stdout.
 * @param viewer How files are shown to the model, if it can view them.
 * @param viewed If stdout is a file that is shown to the model, its content
 * is added here, by attachment id.
 * @returns Truncated stdout, or the file that stdout is.
 * @throws Error If the code failed. Its message is shown to the model.
 */
async function runInSandbox(
    run: () => Promise<Uint8Array>,
    viewer: FileViewer | undefined,
    viewed: Map<string, Uint8Array>,
): Promise<string | FileToolOutput> {
    let stdout: Uint8Array;
    try {
        stdout = await run();
    } catch (e) {
        if (e instanceof SandboxExecError) {
            const parts = [`Exit status ${e.exitCode}`];
            if (e.stdout) {
                parts.push(`stdout:\n${truncate(e.stdout)}`);
            }
            if (e.stderr) {
                parts.push(`stderr:\n${truncate(e.stderr)}`);
            }
            throw new Error(parts.join('\n\n'), { cause: e });
        }
        throw e;
    }
    if (stdout.length === 0) {
        return '(no output)';
    }

    // Stdout that is a file, e.g. from cat, is shown as that file. As text,
    // it would be a lot of garbage.
    const mediaType = sniffMediaType(stdout);
    if (!mediaType) {
        return truncate(new TextDecoder().decode(stdout));
    }
    const what = `${mediaType} file (${stdout.length} bytes)`;
    if (!viewer?.mediaTypes.includes(mediaType)) {
        return `(output is a ${what}, which can't be directly shown to you)`;
    }
    if (stdout.length > MAX_VIEW_BYTES) {
        return `(output is a ${what}, which is too large to show you; the limit is ${MAX_VIEW_BYTES} bytes)`;
    }
    const attachmentId = await viewer.save(mediaType, stdout);
    viewed.set(attachmentId, stdout);
    return {
        type: 'files',
        text: `(output is a ${what}, shown below)`,
        files: [
            {
                attachmentId,
                mediaType,
                // Stdout has no name; extension helps whoever downloads it
                filename: `output.${mediaType.slice(mediaType.indexOf('/') + 1)}`,
            },
        ],
    };
}

function truncate(text: string): string {
    if (text.length <= MAX_OUTPUT_CHARS) {
        return text;
    }
    const half = MAX_OUTPUT_CHARS / 2;
    const omitted = text.length - MAX_OUTPUT_CHARS;
    return `${text.slice(0, half)}\n[... ${omitted} characters omitted ...]\n${text.slice(-half)}`;
}
