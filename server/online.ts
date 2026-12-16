import { createServer, type RequestListener } from 'node:http';
import { raceServer } from './lan';

// Only expose race endpoints. Vite, local network addresses and game assets stay private.
const origin = new URL(process.env.GAME_ORIGIN!).origin;
const routes = new Map<string, RequestListener>();
const httpServer = createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, {
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    });
    return res.end('ok');
  }
  const handle = routes.get(req.url ?? '');
  if (handle) return handle(req, res);
  res.writeHead(404, { 'X-Content-Type-Options': 'nosniff' }).end();
});
httpServer.headersTimeout = 10_000;
httpServer.keepAliveTimeout = 65_000;
raceServer(origin)({
  httpServer,
  middlewares: { use: (path, handle) => routes.set(path, handle) },
});
httpServer.listen(Number(process.env.PORT ?? 8080), '0.0.0.0');
