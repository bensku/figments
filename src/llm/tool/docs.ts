import type { Sandbox } from '@/sandbox/api';
import type { ToolDef } from './define';
import { toolSignature } from './signature';

/**
 * Directory inside sandbox that has documentation of each available tool.
 */
const TOOL_DOCS_DIR = '/tools';

/**
 * Gets path of a tool's documentation inside sandbox.
 * @param name Tool name.
 */
export function toolDocPath(name: string): string {
    return `${TOOL_DOCS_DIR}/${name}.md`;
}

/**
 * Documents a tool for the model: how code in sandbox calls it, what it
 * takes and what it returns.
 * @param tool Tool definition.
 * @returns Markdown document.
 */
export function toolDoc(tool: ToolDef): string {
    return `# ${tool.name}\n\n\`\`\`ts\n${toolSignature(tool)}\n\`\`\`\n`;
}

/**
 * Writes documentation of tools to sandbox, replacing documentation of
 * tools that were available earlier.
 * @param sandbox Sandbox.
 * @param tools Tools that are available to code in the sandbox.
 */
export async function installToolDocs(sandbox: Sandbox, tools: ToolDef[]) {
    // Sandbox may be forked from a checkpoint that had different tools
    await sandbox.runShell(`rm -rf ${TOOL_DOCS_DIR}`);
    await sandbox.mkdirs(TOOL_DOCS_DIR);

    const encoder = new TextEncoder();
    await Promise.all(
        tools.map((tool) =>
            sandbox.writeFile(
                toolDocPath(tool.name),
                encoder.encode(toolDoc(tool)),
            ),
        ),
    );
}
