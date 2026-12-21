import { CONFIG } from './config';
import gallery from './gallery/index.html';
import index from './index.html';
import { startServer } from './serve';

const isDev = process.env.NODE_ENV !== 'production';

/**
 * Gets address to listen on. Without authentication, anyone who can connect
 * is the configured user, so only this computer can by default.
 */
function listenAddress(): string | undefined {
    const hostname = process.env.FIGMENTS_HOSTNAME;
    if (hostname) {
        return hostname;
    }
    if (CONFIG.auth.type === 'none') {
        console.info(
            'Authentication is disabled, listening to localhost only. Set FIGMENTS_HOSTNAME to change this.',
        );
        return '127.0.0.1';
    }
    return undefined; // All interfaces
}

const server = startServer({
    hostname: listenAddress(),
    frontend: index,
    // Gallery of UI components is a development tool
    gallery: isDev ? gallery : undefined,
    development: isDev,
});

console.info(
    `Server running at ${server.url} (${isDev ? 'development' : 'production'} mode)`,
);
