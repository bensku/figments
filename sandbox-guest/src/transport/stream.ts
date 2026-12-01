import type { RpcTransport } from 'capnweb';

/**
 * Bidirectional byte stream, e.g. a socket. See SocketStream for Bun
 * sockets; Node streams can be converted with Duplex.toWeb().
 */
export type ByteStream = ReadableWritablePair<Uint8Array, Uint8Array>;

/**
 * Cap'n Web transport over a byte stream. Messages are JSON, which never
 * contains raw line breaks, so they are sent one per line.
 *
 * This file is shared by host and sandbox-guest code.
 */
export class StreamTransport implements RpcTransport {
    private readonly reader: ReadableStreamDefaultReader<Uint8Array>;
    private readonly writer: WritableStreamDefaultWriter<Uint8Array>;
    private readonly decoder = new TextDecoder();
    private readonly encoder = new TextEncoder();
    private buffer = '';

    /**
     * @param maxMessageLength Longest message that is received, in
     * characters. Receiving fails if peer sends a longer one; use when the
     * peer is not trusted, since messages are buffered in memory.
     */
    constructor(
        stream: ByteStream,
        private readonly maxMessageLength = Number.POSITIVE_INFINITY,
    ) {
        this.reader = stream.readable.getReader();
        this.writer = stream.writable.getWriter();
    }

    send(message: string): Promise<void> {
        return this.writer.write(this.encoder.encode(`${message}\n`));
    }

    async receive(): Promise<string> {
        // Only newly read data needs to be searched for line breaks
        let searchFrom = 0;
        for (;;) {
            const end = this.buffer.indexOf('\n', searchFrom);
            if (
                (end === -1 ? this.buffer.length : end) > this.maxMessageLength
            ) {
                this.buffer = '';
                throw new Error('received message is too long');
            }
            if (end !== -1) {
                const line = this.buffer.slice(0, end);
                this.buffer = this.buffer.slice(end + 1);
                return line;
            }
            searchFrom = this.buffer.length;
            const { done, value } = await this.reader.read();
            if (done) {
                throw new Error('connection closed');
            }
            this.buffer += this.decoder.decode(value, { stream: true });
        }
    }

    abort(reason: unknown): void {
        // Closing sends queued messages first, which tell peer what happened
        this.writer.close().catch(() => {});
        this.reader.cancel(reason).catch(() => {});
    }
}
