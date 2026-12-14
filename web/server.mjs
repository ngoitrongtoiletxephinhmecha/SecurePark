import { readFile } from 'node:fs/promises';
import { createServer, request as requestHttp } from 'node:http';
import { request as requestHttps } from 'node:https';

const host = process.env.WEB_HOST || '127.0.0.1';
const port = Number(process.env.WEB_PORT || 5173);
const backend = new URL(process.env.SECUREPARK_API_URL || 'http://127.0.0.1:3000');
if (!['http:', 'https:'].includes(backend.protocol) ||
    backend.href !== backend.origin + '/') {
  throw new Error('SECUREPARK_API_URL phải là địa chỉ gốc HTTP hoặc HTTPS của backend.');
}
const requestBackend = backend.protocol === 'https:' ? requestHttps : requestHttp;

const files = new Map([
  ['/', ['public/index.html', 'text/html']],
  ['/app.js', ['public/app.js', 'text/javascript']],
  ['/guide.js', ['public/guide.js', 'text/javascript']],
  ['/ui.js', ['public/ui.js', 'text/javascript']],
  ['/qr-camera.js', ['public/qr-camera.js', 'text/javascript']],
  ['/jsqr.js', ['node_modules/jsqr/dist/jsQR.js', 'text/javascript']],
  ['/styles.css', ['public/styles.css', 'text/css']],
]);

function sendError(response, status, code, message) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify({ error: { code, message } }));
}

function forwardApi(request, response, url) {
  const target = new URL(backend);
  target.pathname = url.pathname.slice('/api'.length);
  target.search = url.search;

  const headers = {};
  for (const name of ['accept', 'authorization', 'content-type', 'content-length', 'x-device-label', 'x-request-id']) {
    if (request.headers[name] !== undefined) headers[name] = request.headers[name];
  }
  if (request.socket.remoteAddress) headers['x-forwarded-for'] = request.socket.remoteAddress;

  const upstream = requestBackend(target, { method: request.method, headers }, (reply) => {
    const replyHeaders = {};
    for (const name of ['cache-control', 'content-type', 'content-length', 'content-encoding', 'retry-after', 'x-request-id']) {
      if (reply.headers[name] !== undefined) replyHeaders[name] = reply.headers[name];
    }
    response.writeHead(reply.statusCode ?? 502, replyHeaders);
    reply.on('error', () => response.destroy());
    reply.pipe(response);
  });

  upstream.setTimeout(15_000, () => upstream.destroy(new Error('Backend request timed out.')));
  upstream.on('error', () => {
    if (response.destroyed) return;
    if (response.headersSent) {
      response.destroy();
      return;
    }
    sendError(response, 502, 'API_UNAVAILABLE', 'Chưa kết nối được SecurePark API. Hãy kiểm tra backend đang chạy.');
  });
  response.on('close', () => {
    if (!response.writableEnded) upstream.destroy();
  });
  request.on('error', () => upstream.destroy());
  request.pipe(upstream);
}

const server = createServer(async (request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');

  let url;
  try {
    url = new URL(request.url, 'http://localhost');
  } catch {
    sendError(response, 400, 'INVALID_URL', 'Địa chỉ yêu cầu không hợp lệ.');
    return;
  }

  if (url.pathname.startsWith('/api/') && ['GET', 'POST', 'PATCH', 'DELETE'].includes(request.method)) {
    forwardApi(request, response, url);
    return;
  }

  const file = files.get(url.pathname);
  if (!file || !['GET', 'HEAD'].includes(request.method)) {
    sendError(response, 404, 'NOT_FOUND', 'Không tìm thấy trang.');
    return;
  }

  try {
    const [filename, contentType] = file;
    const body = await readFile(new URL(filename, import.meta.url));
    response.writeHead(200, {
      'Content-Type': contentType + '; charset=utf-8',
      'Content-Length': body.length,
      'Cache-Control': 'no-cache',
      'Content-Security-Policy': "default-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    });
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch {
    sendError(response, 500, 'WEB_FILE_UNAVAILABLE', 'Không tải được trang SecurePark.');
  }
});

server.listen(port, host, () => {
  const address = server.address();
  if (address && typeof address !== 'string') {
    const displayHost = address.family === 'IPv6' ? `[${address.address}]` : address.address;
    console.log(`SecurePark Web: http://${displayHost}:${address.port}/`);
  }
});
