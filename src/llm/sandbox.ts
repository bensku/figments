import { getKey, type Row } from '@bensku/y-query';
import type * as Y from 'yjs';
import { CONFIG } from '@/config';
import type { SandboxType } from '@/config/schema';
import {
    parseCheckpointId,
    SANDBOX_TYPES,
    type Sandbox,
    spaceSandboxOwner,
    typedCheckpointId,
} from '@/sandbox';
import { NodeTable } from '@/tables/node';

const SANDBOX_CONFIGS = new Map(CONFIG.sandboxes.map((cfg) => [cfg.id, cfg]));

/**
 * Sandbox that a generation runs, and type of its runtime.
 */
export interface ActiveSandbox {
    sandbox: Sandbox;
    type: SandboxType;
}

export async function newSandbox(
    doc: Y.Doc,
    typeId: string,
    node: Row<typeof NodeTable>,
    projectId: string,
    spaceId: string,
): Promise<ActiveSandbox | undefined> {
    // Persona must still have a valid sandbox, even if we fork
    const config = SANDBOX_CONFIGS.get(typeId);
    if (!config) {
        return;
    }

    // Figure out the checkpoint we'll fork from
    // Only LLM nodes have sandboxId, our immediate parent is user node
    let ancestorSandboxId: string | undefined;
    for (
        let ancestor = getKey(doc, NodeTable, node.parentId);
        ancestor && !ancestorSandboxId;
        ancestor = getKey(doc, NodeTable, ancestor.parentId)
    ) {
        ancestorSandboxId = ancestor.sandboxId;
    }

    // Checkpoints are deleted with the space, see deleteSpace()
    const owner = spaceSandboxOwner(projectId, spaceId);

    // Create the sandbox!
    if (ancestorSandboxId) {
        // Sandbox ids come from documents, which clients can edit
        const parsed = parseCheckpointId(ancestorSandboxId);
        if (!parsed) {
            throw new Error(`invalid sandbox id ${ancestorSandboxId}`);
        }
        const runtime = SANDBOX_TYPES[parsed.type];
        return {
            sandbox: await runtime.fork(parsed.checkpointId, owner),
            type: parsed.type,
        };
    }
    const runtime = SANDBOX_TYPES[config.type];
    return {
        sandbox: await runtime.create(config.options ?? {}, owner),
        type: config.type,
    };
}

/**
 * Checkpoints a sandbox started by newSandbox().
 * @returns Id to store as sandboxId of a node.
 */
export async function checkpointSandbox({
    sandbox,
    type,
}: ActiveSandbox): Promise<string> {
    return typedCheckpointId(type, await sandbox.checkpoint());
}
