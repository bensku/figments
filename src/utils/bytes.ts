const KIB = 1024;
const MIB = 1024 * 1024;

/**
 * Formats a size of data for display, e.g. "1.2 MiB". Units are the same that
 * our limits are defined in, so that sizes can be compared to them.
 */
export function formatByteCount(count: number): string {
    // Rounded first, so that this never returns 1024 KiB
    const kib = Math.round((count / KIB) * 10) / 10;
    if (kib >= KIB) {
        return `${Math.round((count / MIB) * 10) / 10} MiB`;
    }
    return count >= KIB ? `${kib} KiB` : `${count} bytes`;
}
