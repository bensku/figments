import type { Socket, SocketHandler } from 'bun';
import type { ByteStream } from './stream';

/**
 * Bun socket as web streams. Bun's sockets are callback-based, so the
 * socket must be opened with socketStreamHandlers(), which creates this.
 *
 * This file is shared by host and sandbox-guest code.
 */
export class SocketStream implements ByteStream {
    readonly readable: ReadableStream<Uint8Array>;
    readonly writable: WritableStream<Uint8Array>;
    /**
     * Resolves when socket has closed, for any reason.
     */
    readonly closed: Promise<void>;
    /**
     * Whether socket has closed. Set before streams are closed.
     */
    isClosed = false;

    private readController!: ReadableStreamDefaultController<Uint8Array>;
    private drained?: PromiseWithResolvers<void>;
    private readonly closedResolvers = Promise.withResolvers<void>();

    constructor(private readonly socket: Socket<SocketStream>) {
        this.closed = this.closedResolvers.promise;
        this.readable = new ReadableStream({
            start: (controller) => {
                this.readController = controller;
            },
            cancel: () => {
                socket.end();
            },
        });
        this.writable = new WritableStream({
            write: (chunk) => this.write(chunk),
            close: () => {
                socket.end();
            },
            abort: () => {
                socket.terminate();
            },
        });
    }

    /**
     * Closes the socket gracefully.
     */
    close(): void {
        this.socket.end();
    }

    private async write(chunk: Uint8Array): Promise<void> {
        for (;;) {
            const written = this.socket.write(chunk);
            if (written < 0) {
                throw new Error('socket is closed');
            }
            if (written === chunk.length) {
                return;
            }
            // Rest is written when socket drains
            chunk = chunk.subarray(written);
            this.drained = Promise.withResolvers();
            await this.drained.promise;
        }
    }

    /** @internal */
    onData(data: Uint8Array): void {
        this.readController.enqueue(data);
    }

    /** @internal */
    onDrain(): void {
        this.drained?.resolve();
    }

    /** @internal */
    onClose(error?: Error): void {
        this.isClosed = true;
        if (error) {
            this.readController.error(error);
        } else {
            try {
                this.readController.close();
            } catch {
                // Reader cancelled the stream
            }
        }
        this.drained?.reject(error ?? new Error('socket is closed'));
        this.closedResolvers.resolve();
    }
}

/**
 * Handlers for Bun.listen() and Bun.connect() that expose sockets as
 * SocketStreams, in socket.data.
 * @param onOpen Called when a socket opens.
 */
export function socketStreamHandlers(
    onOpen?: (stream: SocketStream) => void,
): SocketHandler<SocketStream> {
    return {
        open(socket) {
            socket.data = new SocketStream(socket);
            onOpen?.(socket.data);
        },
        data(socket, data) {
            socket.data.onData(data);
        },
        drain(socket) {
            socket.data.onDrain();
        },
        close(socket, error) {
            socket.data.onClose(error);
        },
    };
}

/**
 * Connects to a Unix socket.
 */
export async function connectUnix(path: string): Promise<SocketStream> {
    const socket = await Bun.connect({
        unix: path,
        socket: socketStreamHandlers(),
    });
    return socket.data;
}
