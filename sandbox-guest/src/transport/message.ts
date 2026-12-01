import type { RpcTransport } from 'capnweb';

/**
 * Cap'n Web transport over a channel that carries whole messages, e.g. IPC
 * between Bun processes. Messages received from the channel must be given to
 * deliver().
 */
export class MessageTransport implements RpcTransport {
    private readonly queue: string[] = [];
    private waiting?: PromiseWithResolvers<string>;
    private error?: Error;

    /**
     * @param post Sends a message over the channel.
     */
    constructor(private readonly post: (message: string) => void) {}

    send(message: string): void {
        this.post(message);
    }

    receive(): Promise<string> {
        const message = this.queue.shift();
        if (message !== undefined) {
            return Promise.resolve(message);
        }
        if (this.error) {
            return Promise.reject(this.error);
        }
        this.waiting = Promise.withResolvers();
        return this.waiting.promise;
    }

    /**
     * Handles a message received from the channel.
     */
    deliver(message: string): void {
        if (this.waiting) {
            this.waiting.resolve(message);
            this.waiting = undefined;
        } else {
            this.queue.push(message);
        }
    }

    /**
     * Handles the channel closing. Calls in progress fail.
     */
    close(error = new Error('connection closed')): void {
        this.error = error;
        this.waiting?.reject(error);
        this.waiting = undefined;
    }
}
