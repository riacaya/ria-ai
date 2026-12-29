const path = require('path');
const { sendFile, contentTypeFor } = require('../services/http');

function createStaticRouter({ PUBLIC_DIR }) {
  return function serveStatic(req, res, pathname) {
    let filePath;
    if (pathname === '/' || pathname === '/index.html') {
      filePath = path.join(PUBLIC_DIR, 'index.html');
    } else if (pathname === '/chat' || pathname === '/chat.html') {
      filePath = path.join(PUBLIC_DIR, 'chat.html');
    } else {
      // prevent path traversal: decode dulu, tolak null-byte, lalu normalisasi
      let decoded = pathname;
      try { decoded = decodeURIComponent(pathname); } catch { decoded = pathname; }
      if (decoded.includes('\0')) {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Bad Request');
        return;
      }
      const safePath = path.normalize(decoded).replace(/^([\\/])+/, '');
      filePath = path.join(PUBLIC_DIR, safePath);
    }

    const resolved = path.resolve(filePath);
    const root = path.resolve(PUBLIC_DIR);
    const inRoot = resolved === root || resolved.startsWith(root + path.sep);
    if (!inRoot) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    sendFile(res, resolved, contentTypeFor(resolved));
  };
}

module.exports = { createStaticRouter };
