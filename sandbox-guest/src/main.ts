#!/usr/bin/env bun
/**
 * Sandbox's side of host<->sandbox communication.
 *
 * Usage: sandbox-guest vsock <port>   Connect to host over vsock
 *        sandbox-guest unix <path>    Connect to a Unix socket
 *
 * Connects to host, and serves GuestApi (see api.ts) to it with Cap'n Web
 * RPC. Exits when host closes the connection, or if it can't be reached;
 * whoever started sandbox-guest should restart it to reconnect.
 */
import { RpcSession } from 'capnweb';
import { Guest } from './guest';
import { connectUnix, type SocketStream } from './transport/socket';
import { StreamTransport } from './transport/stream';
import { connectVsock, HOST_CID } from './transport/vsock';

const USAGE = 'Usage: sandbox-guest vsock <port> | sandbox-guest unix <path>';

function connect(kind?: string, address?: string): Promise<SocketStream> {
    if (kind === 'vsock' && Number.isInteger(Number(address))) {
        return connectVsock(HOST_CID, Number(address));
    } else if (kind === 'unix' && address) {
        return connectUnix(address);
    }
    console.error(USAGE);
    process.exit(1);
}

let stream: SocketStream;
try {
    stream = await connect(process.argv[2], process.argv[3]);
} catch (e) {
    // Host is not listening; we'll be restarted to try again
    console.error(`sandbox-guest: ${e instanceof Error ? e.message : e}`);
    process.exit(1);
}

const guest = new Guest();
new RpcSession(new StreamTransport(stream), guest);

await stream.closed;
// Host is done with us
guest.close();
process.exit(0);
