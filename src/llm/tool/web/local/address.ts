import { lookup } from 'node:dns/promises';
import { BlockList, isIP, isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';

// Decides what may be connected to when URLs come from the model, or from web
// pages that it reads. Those must not get access to this machine or its
// network, only to what everyone in the Internet can access anyway.

// Everything that is not for public servers, see
// https://www.iana.org/assignments/iana-ipv4-special-registry
const SPECIAL_IPV4 = blockList('ipv4', [
    '0.0.0.0/8', // This host
    '10.0.0.0/8', // Private
    '100.64.0.0/10', // Carrier-grade NAT, also used by e.g. Tailscale
    '127.0.0.0/8', // Loopback
    '169.254.0.0/16', // Link-local, including metadata services of clouds
    '172.16.0.0/12', // Private
    '192.0.0.0/24', // Protocol assignments
    '192.0.2.0/24', // Documentation
    '192.88.99.0/24', // 6to4 relays
    '192.168.0.0/16', // Private
    '198.18.0.0/15', // Benchmarking
    '198.51.100.0/24', // Documentation
    '203.0.113.0/24', // Documentation
    '224.0.0.0/4', // Multicast
    '240.0.0.0/4', // Reserved and broadcast
]);

// In IPv6, only this has public addresses. Anything else, e.g. IPv4-mapped
// addresses, NAT64 and unique local addresses, is not allowed.
const GLOBAL_IPV6 = blockList('ipv6', ['2000::/3']);

// See https://www.iana.org/assignments/iana-ipv6-special-registry
const SPECIAL_IPV6 = blockList('ipv6', [
    '2001::/23', // Protocol assignments, including Teredo (contains IPv4)
    '2001:db8::/32', // Documentation
    '2002::/16', // 6to4 (contains IPv4)
    '3fff::/20', // Documentation
]);

function blockList(family: 'ipv4' | 'ipv6', subnets: string[]): BlockList {
    const list = new BlockList();
    for (const subnet of subnets) {
        const [address = '', prefix] = subnet.split('/');
        list.addSubnet(address, Number(prefix), family);
    }
    return list;
}

/**
 * Gets networks that this machine is directly connected to.
 *
 * Even if their prefixes are publicly routable, they're not likely reachable
 * from Internet! This is rather common with IPv6 (no NAT, stateful firewall).
 */
function ownNetworks(): { ipv4: BlockList; ipv6: BlockList } {
    const cidrs = Object.values(networkInterfaces()).flatMap((addresses) =>
        (addresses ?? []).flatMap(({ cidr }) => (cidr ? [cidr] : [])),
    );
    const isV4 = (cidr: string) => !cidr.includes(':');
    return {
        ipv4: blockList('ipv4', cidrs.filter(isV4)),
        ipv6: blockList(
            'ipv6',
            cidrs.filter((cidr) => !isV4(cidr)),
        ),
    };
}

/**
 * Checks if an IP address belongs to a public server.
 * @param address IPv4 or IPv6 address.
 */
export function isPublicAddress(address: string): boolean {
    const own = ownNetworks();
    if (isIPv4(address)) {
        return !SPECIAL_IPV4.check(address) && !own.ipv4.check(address);
    }
    return (
        isIP(address) === 6 &&
        GLOBAL_IPV6.check(address, 'ipv6') &&
        !SPECIAL_IPV6.check(address, 'ipv6') &&
        !own.ipv6.check(address, 'ipv6')
    );
}

/**
 * Ports that web servers use. Others may have services that are not meant for
 * browsers, and could misbehave when they receive a HTTP request.
 */
const WEB_PORTS = new Set(['', '80', '443', '8080', '8443']);

/**
 * Finds out where to connect to for a URL.
 * @returns IP addresses of the server. Connect to these and not to the
 * hostname, because it could resolve to something else the next time!
 * @throws Error If the URL is not allowed, or its host doesn't exist.
 */
export async function resolvePublic(url: URL): Promise<string[]> {
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        throw new Error('only http and https URLs are allowed');
    }
    if (url.username || url.password) {
        throw new Error('URLs with credentials are not allowed');
    }
    if (!WEB_PORTS.has(url.port)) {
        throw new Error(`port ${url.port} is not allowed`);
    }

    // URL has already normalized unusual forms of IPv4, e.g. 0x7f.1
    const host = url.hostname.replace(/^\[(.*)\]$/, '$1');
    let addresses = [host];
    if (!isIP(host)) {
        try {
            addresses = (await lookup(host, { all: true })).map(
                ({ address }) => address,
            );
        } catch {
            throw new Error(`host ${host} was not found`);
        }
    }
    // Public sites don't have any internal addresses, so don't try the others
    if (addresses.length === 0 || !addresses.every(isPublicAddress)) {
        throw new Error(`host ${host} is not public`);
    }
    return addresses;
}
