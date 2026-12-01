import type { SandboxRuntime } from './api';
import { BuiltinVmRuntime } from './builtin-vm';

/**
 * Runtime of sandboxes that models use.
 */
export const SANDBOX_RUNTIME: SandboxRuntime = new BuiltinVmRuntime();

/**
 * Gets the owner that sandboxes of a space have, for
 * SandboxRuntime.deleteCheckpoints().
 */
export function spaceSandboxOwner(userId: string, spaceId: string): string {
    return `${userId}/${spaceId}`;
}
