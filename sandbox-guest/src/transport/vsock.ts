/**
 * Connecting to host over vsock, which is how VMs (e.g. microsandbox) can
 * talk to their host without network. Bun doesn't support vsock natively,
 * so the socket is created with libc and handed to Bun.
 */
import { dlopen, FFIType, ptr } from 'bun:ffi';
import type { UnixSocketOptions } from 'bun';
import { type SocketStream, socketStreamHandlers } from './socket';

/**
 * Context id of the host.
 */
export const HOST_CID = 2;

/**
 * Connects to a vsock port.
 * @param cid Context id, e.g. HOST_CID.
 */
export async function connectVsock(
    cid: number,
    port: number,
): Promise<SocketStream> {
    const options = {
        fd: openVsock(cid, port),
        socket: socketStreamHandlers(),
    };
    // Bun supports wrapping a connected file descriptor, but its types don't
    const socket = await Bun.connect<SocketStream>(
        options as unknown as UnixSocketOptions<SocketStream>,
    );
    return socket.data;
}

/**
 * Opens a vsock connection.
 * @returns Connected socket's file descriptor.
 */
function openVsock(cid: number, port: number): number {
    const AF_VSOCK = 40;
    const SOCK_STREAM = 1;
    const SOCK_CLOEXEC = 0o2000000;
    const libc = dlopen('libc.so.6', {
        socket: {
            args: [FFIType.i32, FFIType.i32, FFIType.i32],
            returns: FFIType.i32,
        },
        connect: {
            args: [FFIType.i32, FFIType.ptr, FFIType.u32],
            returns: FFIType.i32,
        },
        close: { args: [FFIType.i32], returns: FFIType.i32 },
    });
    try {
        const fd = libc.symbols.socket(AF_VSOCK, SOCK_STREAM | SOCK_CLOEXEC, 0);
        if (fd < 0) {
            throw new Error('failed to create vsock socket');
        }
        // struct sockaddr_vm
        const addr = new Uint8Array(16);
        const view = new DataView(addr.buffer);
        view.setUint16(0, AF_VSOCK, true); // svm_family
        view.setUint32(4, port, true); // svm_port
        view.setUint32(8, cid, true); // svm_cid
        if (libc.symbols.connect(fd, ptr(addr), addr.length) !== 0) {
            libc.symbols.close(fd);
            throw new Error(`failed to connect to vsock port ${port}`);
        }
        return fd;
    } finally {
        libc.close();
    }
}
