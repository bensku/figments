import gallery from './gallery/index.html';
import index from './index.html';
import { startServer } from './serve';

const isDev = process.env.NODE_ENV !== 'production';

const server = startServer({
    frontend: index,
    // Gallery of UI components is a development tool
    gallery: isDev ? gallery : undefined,
    development: isDev,
});

console.info(
    `Server running at http://localhost:${server.port} (${isDev ? 'development' : 'production'} mode)`,
);
