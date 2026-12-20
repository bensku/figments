import index from './index.html';
import { startServer } from './serve';

const isDev = process.env.NODE_ENV !== 'production';

const server = startServer({ frontend: index, development: isDev });

console.info(
    `Server running at http://localhost:${server.port} (${isDev ? 'development' : 'production'} mode)`,
);
