import { rmSync } from 'node:fs';
import type { UnixSocketListener } from 'bun';
import { RpcSession, type RpcStub } from 'capnweb';
import type { GuestApi } from '../../sandbox-guest/src/api';
import {
    type SocketStream,
    socketStreamHandlers,
} from '../../sandbox-guest/src/transport/socket';
import { StreamTransport } from '../../sandbox-guest/src/transport/stream';

/**
 * Vsock port that sandbox-guest connects to. The sandbox must have a route
 * from it to a Unix socket on host.
 */
export const GUEST_PORT = 1100;

/**
 * How long to wait for sandbox-guest to connect, e.g. while sandbox boots.
 */
const CONNECT_TIMEOUT_MS = 30_000;

/**
 * Longest message accepted from sandbox-guest, in characters. Anything in
 * the sandbox can connect in its place, and messages are buffered in memory.
 * Must fit the largest result of evalJs(), whose output sandbox-guest limits
 * to 16 MiB each for stdout (sent as base64) and stderr.
 */
const MAX_MESSAGE_LENGTH = 64 * 1024 * 1024;

interface Connection {
    stream: SocketStream;
    guest: RpcStub<GuestApi>;
}

/**
 * Client for sandbox-guest, the process through which host talks to a
 * sandbox.
 *
 * Sandbox starts sandbox-guest on boot, and restarts it if it exits. It
 * connects to a Unix socket that this client listens on. A new connection
 * replaces the previous one; state of the guest (e.g. JS variables) is lost
 * when that happens.
 *
 * Whoever connects is NOT trusted: code that runs in the sandbox can connect
 * instead of sandbox-guest, or take it over. The connection can't be used
 * for anything that such code couldn't do through sandbox-guest anyway, but
 * what is received from it must be validated and limited in size.
 */
export class GuestClient {
    private readonly listener: UnixSocketListener<SocketStream>;
    private connection?: Connection;
    private connected = Promise.withResolvers<Connection>();
    private closed = false;

    /**
     * Starts listening for sandbox-guest connections. Should be called
     * before sandbox boots.
     * @param socketPath Host end of sandbox's route to GUEST_PORT.
     * @param maxMessageLength Longest message accepted from guest.
     */
    constructor(
        private readonly socketPath: string,
        private readonly maxMessageLength = MAX_MESSAGE_LENGTH,
    ) {
        rmSync(socketPath, { force: true }); // Stale socket
        this.listener = Bun.listen({
            unix: socketPath,
            socket: socketStreamHandlers((stream) => this.accept(stream)),
        });
    }

    /**
     * Calls guest, once it has connected.
     * @param call Makes the call, e.g. `(guest) => guest.evalJs(code)`.
     * @throws Error If guest doesn't connect, or disconnects during call.
     * Errors thrown by guest are passed through.
     */
    async call<T>(
        call: (guest: RpcStub<GuestApi>) => PromiseLike<T>,
    ): Promise<T> {
        const connection = await this.waitForConnection();
        try {
            return await call(connection.guest);
        } catch (e) {
            if (connection.stream.isClosed) {
                throw new Error('lost connection to sandbox', { cause: e });
            }
            throw e;
        }
    }

    /**
     * Closes current connection, if any, which makes sandbox-guest exit;
     * calls in progress fail. Sandbox starts a new sandbox-guest, which
     * later calls wait for. Use to stop code that guest can't interrupt.
     */
    reset(): void {
        this.disconnect();
    }

    /**
     * Stops listening and closes current connection, if any.
     */
    close(): void {
        if (this.closed) {
            return;
        }
        this.closed = true;
        this.disconnect();
        this.connected.promise.catch(() => {}); // May have no waiters
        this.connected.reject(new Error('sandbox client has been closed'));
        this.listener.stop(true);
        rmSync(this.socketPath, { force: true });
    }

    private accept(stream: SocketStream): void {
        // Previous sandbox-guest, if any, has been replaced
        this.disconnect();
        const session = new RpcSession<GuestApi>(
            new StreamTransport(stream, this.maxMessageLength),
        );
        const connection = { stream, guest: session.getRemoteMain() };
        this.connection = connection;
        this.connected.resolve(connection);
        stream.closed.then(() => {
            if (this.connection === connection) {
                this.disconnect();
            }
        });
    }

    /**
     * Closes current connection, if any. Calls in progress fail.
     */
    private disconnect(): void {
        const connection = this.connection;
        if (!connection) {
            return;
        }
        this.connection = undefined;
        this.connected = Promise.withResolvers();
        connection.stream.close();
    }

    private async waitForConnection(): Promise<Connection> {
        if (this.closed) {
            throw new Error('sandbox client has been closed');
        }
        if (this.connection) {
            return this.connection;
        }
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<never>((_resolve, reject) => {
            timer = setTimeout(
                () =>
                    reject(
                        new Error(
                            `sandbox did not connect in ${CONNECT_TIMEOUT_MS / 1000} seconds`,
                        ),
                    ),
                CONNECT_TIMEOUT_MS,
            );
        });
        try {
            return await Promise.race([this.connected.promise, timeout]);
        } finally {
            clearTimeout(timer);
        }
    }
}
