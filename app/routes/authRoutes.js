const { sendJson, readBody } = require('../services/http');
const { createUser, verifyUser, hasAnyUser } = require('../lib/users');
const crypto = require('crypto');

function createAuthRoutes(deps) {
  const { usersFile } = deps;
  const sessions = new Map(); // token -> { user, createdAt }

  function issueSession(user) {
    const token = crypto.randomBytes(24).toString('hex');
    sessions.set(token, { user, createdAt: Date.now() });
    return token;
  }

  return async function handleAuthRoutes(req, res, pathname) {
    if (!pathname.startsWith('/api/auth/')) return false;

    if (req.method === 'POST' && pathname === '/api/auth/register') {
      try {
        const raw = await readBody(req, 64 * 1024);
        const payload = JSON.parse(raw || '{}');
        const username = String(payload.username || '').trim();
        const password = String(payload.password || '');
        const user = createUser(usersFile, username, password);
        const token = issueSession(user);
        sendJson(res, 200, { ok: true, user, token });
      } catch (err) {
        sendJson(res, err.statusCode || 400, { ok: false, error: err.message || 'Gagal mendaftar.' });
      }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/auth/login') {
      try {
        const raw = await readBody(req, 64 * 1024);
        const payload = JSON.parse(raw || '{}');
        const username = String(payload.username || '').trim();
        const password = String(payload.password || '');
        const user = verifyUser(usersFile, username, password);
        const token = issueSession(user);
        sendJson(res, 200, { ok: true, user, token });
      } catch (err) {
        sendJson(res, err.statusCode || 400, { ok: false, error: err.message || 'Gagal login.' });
      }
      return;
    }

    if (req.method === 'POST' && pathname === '/api/auth/logout') {
      try {
        const raw = await readBody(req, 16 * 1024);
        const payload = JSON.parse(raw || '{}');
        const token = String(payload.token || '').trim();
        if (token) sessions.delete(token);
        sendJson(res, 200, { ok: true });
      } catch (err) {
        sendJson(res, 200, { ok: true });
      }
      return;
    }

    if (req.method === 'GET' && pathname === '/api/auth/has-users') {
      try {
        sendJson(res, 200, { ok: true, hasUsers: hasAnyUser(usersFile) });
      } catch (err) {
        sendJson(res, 500, { ok: false, error: err.message || 'Gagal memeriksa user.' });
      }
      return;
    }

    if (req.method === 'GET' && pathname === '/api/auth/me') {
      try {
        const auth = String(req.headers.authorization || '');
        const token = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : String((new URL(req.url, 'http://localhost')).searchParams.get('token') || '').trim();
        const session = token ? sessions.get(token) : null;
        if (!session) { sendJson(res, 401, { ok: false, error: 'Belum login.' }); return; }
        sendJson(res, 200, { ok: true, user: session.user });
      } catch (err) {
        sendJson(res, 401, { ok: false, error: 'Belum login.' });
      }
      return;
    }

    sendJson(res, 404, { ok: false, error: 'Auth endpoint tidak ditemukan.' });
    return true;
  };
}

module.exports = { createAuthRoutes };
