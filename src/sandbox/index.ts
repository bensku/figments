import { SandboxType } from '@/config/schema';
import type { SandboxRuntime } from './api';
import { BuiltinVmRuntime } from './builtin-vm';

// Inside src/sandbox, import from './api'! Otherwise, cyclical imports...
export * from './api';

/**
 * Gets the owner that sandboxes of a space have, for
 * SandboxRuntime.deleteCheckpoints().
 */
export function spaceSandboxOwner(projectId: string, spaceId: string): string {
    return `${projectId}/${spaceId}`;
}

/**
 * Runtimes of sandboxes, by type of sandbox in config.
 */
export const SANDBOX_TYPES: Record<SandboxType, SandboxRuntime> = {
    microvm: new BuiltinVmRuntime(),
};

/**
 * Makes an id for a checkpoint that tells which runtime it belongs to.
 * Sandboxes of a space may come from different runtimes, e.g. when its
 * personas have different sandboxes.
 * @param type Type of runtime that created the checkpoint.
 * @param checkpointId Id returned by Sandbox.checkpoint().
 */
export function typedCheckpointId(
    type: SandboxType,
    checkpointId: string,
): string {
    return `${type}:${checkpointId}`;
}

/**
 * Parses an id made by typedCheckpointId().
 * @param id Id, which may come from untrusted sources.
 * @returns Runtime type and runtime's own checkpoint id, or undefined if
 * the id is malformed or its runtime type is unknown.
 */
export function parseCheckpointId(
    id: string,
): { type: SandboxType; checkpointId: string } | undefined {
    const separator = id.indexOf(':');
    if (separator === -1) {
        return undefined;
    }
    const type = SandboxType.safeParse(id.slice(0, separator));
    if (!type.success) {
        return undefined;
    }
    return { type: type.data, checkpointId: id.slice(separator + 1) };
}
