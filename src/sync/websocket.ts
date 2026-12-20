import type { WebSocketLike } from '@hocuspocus/server';
import type { Peer } from 'crossws';
import crossws from 'crossws/adapters/bun';
import { AccessDenied } from '@/auth/acl';
import { NotAuthenticated, requireUser } from '@/auth/hook';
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
            // Reject early if user can't be authenticated at all
            // Sessions are made again for each operation on the connection,
            // so that their access is current; see sessionOf() in server.ts
            // Bun's router hands us a BunRequest, and crossws passes it through unchanged
            try {
                await requireUser(request as Bun.BunRequest);
            } catch (e) {
                if (e instanceof NotAuthenticated) {
                    return new Response(e.message, { status: 401 });
                }
                if (e instanceof AccessDenied) {
                    // e.g. another site trying to use our cookies
                    return new Response(e.message, { status: 403 });
                }
                throw e;
            }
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
            connections.set(
                peer,
                hocuspocus.handleConnection(wsLike, peer.request),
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
