import type { WebSocketLike } from '@hocuspocus/server';
import type { Peer } from 'crossws';
import crossws from 'crossws/adapters/bun';
import { requireUser } from '@/auth/hook';
import type { Session } from '@/auth/user';
import { hocuspocus } from './server';

const connections = new WeakMap<
    Peer,
    ReturnType<typeof hocuspocus.handleConnection>
>();

/**
 * Bridges Bun's WebSockets to Hocuspocus using crossws.
 */
export const websocket = crossws({
    hooks: {
        async upgrade(request) {
            // ACLs are checked when spaces are opened, just check that user is logged in
            // Bun's router hands us a BunRequest, and crossws passes it through unchanged
            const session = await requireUser(request as Bun.BunRequest);
            return { context: { session } };
        },

        open(peer) {
            // Use peer methods instead of peer.websocket directly to avoid
            // issues with this-binding of Bun's ServerWebSocket
            const wsLike: WebSocketLike = {
                get readyState() {
                    return peer.websocket.readyState ?? 3; // CLOSED
                },
                send: (data) => peer.send(data),
                close: (code, reason) => peer.close(code, reason),
            };
            const session = peer.context.session as Session;
            connections.set(
                peer,
                hocuspocus.handleConnection(wsLike, peer.request, { session }),
            );
        },

        message(peer, message) {
            connections.get(peer)?.handleMessage(message.uint8Array());
        },

        close(peer, event) {
            connections.get(peer)?.handleClose({
                code: event.code ?? 1005, // No status received
                reason: event.reason ?? '',
            });
            connections.delete(peer);
        },

        error(peer, error) {
            console.error('WebSocket error', peer.id, error);
        },
    },
});
