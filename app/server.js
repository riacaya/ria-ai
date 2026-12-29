const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');

const { logEvent } = require('./lib/logger');
const { checkRequestOrigin } = require('./lib/originGuard');
const { checkRateLimit, cleanup: cleanupRateLimit } = require('./lib/rateLimit');
const sandbox = require('./lib/sandbox');
const configLib = require('./lib/config');
const chats = require('./lib/chats');
const appSettings = require('./lib/settings');
const { createChatHandlers } = require('./services/chatService');
const { createApiRouter } = require('./routes/apiRoutes');
const { createStaticRouter } = require('./routes/staticRoutes');
const { PATHS, ensureRuntimeDirs } = require('./lib/paths');

const APP_DIR = PATHS.APP_DIR;
const ROOT_DIR = PATHS.ROOT_DIR;
const PORT = Number(process.env.PORT) || 3080;
ensureRuntimeDirs();
const CONFIG_PATHS = [
  process.env.AI_CONFIG_PATH,
  path.join(PATHS.API_DIR, 'api.json'),
  path.join(APP_DIR, 'API', 'api.json'),
  path.join(PATHS.API_DIR, 'openrouter_api_key.txt'),
  'D:\\Ria-Asisten\\API\\openrouter_api_key.txt',
].filter(Boolean);

const PUBLIC_DIR = PATHS.PUBLIC_DIR;
const CHATS_DIR = PATHS.CHATS_DIR;
const BASE_DIR = ROOT_DIR; // root project (data/config/runtime)
const USERS_FILE = PATHS.USERS_FILE;

function statusHint(status, method, pathname) {
  const s = Number(status || 0);
  if (s === 400) return 'Permintaan tidak valid. Cek payload/parameter yang dikirim dari UI.';
  if (s === 401 || s === 403) return 'Akses ditolak. Cek login/origin/izin akses.';
  if (s === 402) return 'Payment required / quota billing habis. Cek saldo/quota API key atau ganti model/provider.';
  if (s === 404) return 'Endpoint/file tidak ditemukan. Cek path atau route yang dipanggil.';
  if (s === 408) return 'Request timeout. Cek koneksi atau proses yang terlalu lama.';
  if (s === 409) return 'Konflik state. Cek apakah resource sedang dipakai/berubah.';
  if (s === 413) return 'Payload terlalu besar. Kurangi ukuran data/file.';
  if (s === 429) return 'Terlalu banyak request / rate limit. Coba ulang beberapa saat lagi.';
  if (s >= 500) return 'Error server. Cek stack/log detail event sebelumnya untuk akar masalah.';
  if (s >= 400) return 'Request gagal. Cek detail error response/log.';
  if (method === 'POST' && /\/api\/(run-|start-app|chat|settings|workspace\/select)/.test(pathname)) return 'Aksi penting berhasil diproses.';
  return '';
}

function makeRequestId() {
  if (crypto.randomUUID) return 'req_' + crypto.randomUUID();
  return 'req_' + crypto.randomBytes(8).toString('hex');
}

function createRiaServer(options = {}) {
  const baseDir = options.baseDir || BASE_DIR;
  const publicDir = options.publicDir || PUBLIC_DIR;
  const chatsDir = options.chatsDir || CHATS_DIR;
  const usersFile = options.usersFile || USERS_FILE;
  const configPaths = options.configPaths || CONFIG_PATHS;
  const localApiToken = String(options.localApiToken || process.env.RIA_LOCAL_API_TOKEN || crypto.randomBytes(24).toString('hex'));

  const getSettings = () => appSettings.loadSettings(baseDir);
  const saveSettings = (next) => appSettings.saveSettings(baseDir, next);
  const getWorkspaceDir = () => {
    const s = getSettings();
    const dir = path.resolve(s.workspaceDir || PATHS.WORKSPACE_DIR || path.join(baseDir, 'workspace'));
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    return dir;
  };

  const getSecurity = (cfg) => {
    const s = getSettings();
    const sec = { ...(cfg && cfg.security ? cfg.security : {}), ...(s.security || {}) };
    if (sec.fullAccess === true) sec.sandbox = false;
    const roots = Array.isArray(sec.allowedRoots) ? [...sec.allowedRoots] : [baseDir];
    const ws = s.workspaceDir ? path.resolve(s.workspaceDir) : null;
    if (ws && !roots.map(r => path.resolve(String(r)).toLowerCase()).includes(ws.toLowerCase())) roots.push(ws);
    if (!roots.length) roots.push(baseDir);
    sec.allowedRoots = roots;
    return sandbox.getSecurity({ security: sec }, baseDir);
  };

  const { isPathAllowed, assertPathAllowed, isDangerousCommand } = sandbox;
  const loadConfig = () => configLib.loadConfig(configPaths);

  const ensureChatsDir = () => chats.ensureChatsDir(chatsDir);
  const safeChatId = chats.safeChatId;
  const chatFilePath = (id) => chats.chatFilePath(chatsDir, id);
  const readChat = (id) => chats.readChat(chatsDir, id);
  const writeChat = (chat) => chats.writeChat(chatsDir, chat);
  const listChats = () => chats.listChats(chatsDir);

  const { handleChat, handleStatus } = createChatHandlers({ loadConfig, localApiToken });

  function requireLocalApiToken(req, res, pathname) {
    // Endpoint sensitif butuh token lokal (CSRF-hardening untuk localhost).
    const method = String(req.method || 'GET').toUpperCase();
    const isMutating = method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';
    const sensitive = (
      (method === 'POST' && (pathname === '/api/shutdown' || pathname === '/api/shutdown/cancel')) ||
      (pathname === '/api/config' && isMutating) ||
      pathname.startsWith('/api/devtools/') ||
      pathname.startsWith('/api/system/') ||
      pathname.startsWith('/api/automation/') ||
      pathname.startsWith('/api/git/') ||
      pathname.startsWith('/api/runs/') ||
      pathname.startsWith('/api/task/') ||
      pathname === '/api/run-cmd' ||
      pathname === '/api/run-powershell' ||
      pathname === '/api/run-ps1' ||
      pathname === '/api/start-app' ||
      pathname === '/api/kill-process' ||
      pathname === '/api/open-path' ||
      pathname === '/api/pick-folder' ||
      pathname === '/api/workspace/select' ||
      (pathname === '/api/settings' && (method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE')) ||
      pathname === '/api/maintenance/clean' ||
      pathname === '/api/mkdir' ||
      pathname === '/api/delete-path' ||
      pathname === '/api/move-path' ||
      pathname === '/api/copy-path' ||
      pathname === '/api/append-file' ||
      pathname === '/api/write-file' ||
      pathname === '/api/edit-file'
    );
    if (!sensitive) return true;
    const headerToken = String(req.headers['x-ria-token'] || '').trim();
    const auth = String(req.headers.authorization || '');
    const bearer = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
    let bodyToken = '';
    // Untuk sendBeacon shutdown, token bisa dikirim via query.
    try {
      const u = new URL(req.url, 'http://localhost');
      bodyToken = String(u.searchParams.get('token') || '').trim();
    } catch {}
    const token = headerToken || bearer || bodyToken;
    if (token && token === localApiToken) return true;
    const requestId = String(res.getHeader('X-Request-Id') || '').trim();
    logEvent('request.local_token_blocked', { path: pathname, method: req.method, requestId }, 'warn');
    res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok: false, error: 'Token lokal tidak valid / hilang.', requestId }));
    return false;
  }

  function requireRateLimit(req, res, pathname) {
    const method = String(req.method || 'GET').toUpperCase();
    const isSensitive = (
      (method === 'POST' && (pathname === '/api/shutdown' || pathname === '/api/shutdown/cancel')) ||
      (pathname === '/api/config' && (method === 'POST' || method === 'PUT' || method === 'DELETE')) ||
      pathname.startsWith('/api/devtools/') ||
      pathname.startsWith('/api/system/') ||
      pathname.startsWith('/api/automation/') ||
      pathname.startsWith('/api/git/') ||
      pathname.startsWith('/api/runs/') ||
      pathname.startsWith('/api/task/') ||
      pathname === '/api/run-cmd' ||
      pathname === '/api/run-powershell' ||
      pathname === '/api/run-ps1' ||
      pathname === '/api/start-app' ||
      pathname === '/api/kill-process' ||
      pathname === '/api/open-path' ||
      pathname === '/api/pick-folder' ||
      pathname === '/api/workspace/select' ||
      (pathname === '/api/settings' && (method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE')) ||
      pathname === '/api/maintenance/clean' ||
      pathname === '/api/mkdir' ||
      pathname === '/api/delete-path' ||
      pathname === '/api/move-path' ||
      pathname === '/api/copy-path' ||
      pathname === '/api/append-file' ||
      pathname === '/api/write-file' ||
      pathname === '/api/edit-file' ||
      pathname === '/api/chat'
    );
    if (!isSensitive) return true;

    const ip = String(req.socket && req.socket.remoteAddress || 'local').replace('::ffff:', '') || 'local';
    const group = pathname.startsWith('/api/chat') ? 'chat'
      : (pathname.startsWith('/api/devtools/') ? 'devtools'
      : (pathname.startsWith('/api/system/') ? 'system'
      : (pathname.startsWith('/api/automation/') ? 'automation'
      : (pathname.startsWith('/api/git/') ? 'git'
      : (pathname.startsWith('/api/runs/') ? 'runs' : 'sensitive')))));
    const limit = group === 'chat' ? 60 : 30;
    const windowMs = 60_000;
    const r = checkRateLimit({ key: `${ip}:${group}`, limit, windowMs });
    res.setHeader('X-RateLimit-Limit', String(r.limit));
    res.setHeader('X-RateLimit-Remaining', String(r.remaining));
    res.setHeader('X-RateLimit-Reset-Ms', String(r.resetMs));
    if (r.ok) return true;

    const requestId = String(res.getHeader('X-Request-Id') || '').trim();
    logEvent('request.rate_limited', { path: pathname, method, ip, group, limit: r.limit, count: r.count, requestId }, 'warn');
    res.writeHead(429, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Retry-After': String(Math.max(1, Math.ceil(r.resetMs / 1000))),
    });
    res.end(JSON.stringify({ ok: false, error: 'Terlalu banyak request. Coba lagi sebentar.', requestId, retryAfterMs: r.resetMs }));
    return false;
  }

  const handleApi = createApiRouter({
    loadConfig,
    getSecurity,
    assertPathAllowed,
    isDangerousCommand,
    ensureWorkspaceDir: getWorkspaceDir,
    ensureChatsDir,
    listChats,
    writeChat,
    readChat,
    chatFilePath,
    safeChatId,
    handleChat,
    handleStatus,
    CHATS_DIR: chatsDir,
    getWorkspaceDir,
    BASE_DIR: baseDir,
    getSettings,
    saveSettings,
    logEvent,
    configPaths,
    usersFile,
    localApiToken,
  });

  const serveStatic = createStaticRouter({ PUBLIC_DIR: publicDir });

  let pendingShutdownTimer = null;
  const server = http.createServer(async (req, res) => {
    const startedAt = Date.now();
    const reqUrl = String(req.url || '').slice(0, 300);
    const method = String(req.method || 'GET').toUpperCase();
    const requestId = String(req.headers['x-request-id'] || '').trim().slice(0, 80) || makeRequestId();
    let pathname = '';
    try { pathname = new URL(reqUrl, 'http://localhost').pathname || ''; } catch { pathname = ''; }
    let logged = false;

    function reqLog(event, data, level = 'info') {
      return logEvent(event, { requestId, ...(data || {}) }, level);
    }

    function emitLog(statusCode) {
      if (logged) return;
      logged = true;
      const durationMs = Date.now() - startedAt;
      const status = Number(statusCode || res.statusCode || 0);
      const isApi = pathname.startsWith('/api/');
      const isStaticNoise = !isApi && status < 400;
      const slow = durationMs > 5000;
      const unusual = status === 404 || status === 408 || status === 409 || status === 413 || status === 429 || slow;
      const importantApi = isApi && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);

      if (isStaticNoise && !slow) return;

      const level = status >= 500 ? 'error' : (status >= 400 || unusual ? 'warn' : 'info');
      const event = status >= 500 ? 'request.server_error'
        : status >= 400 ? 'request.client_error'
        : unusual ? 'request.unusual'
        : importantApi ? 'request.api_ok'
        : 'request.ok';

      const hint = statusHint(status, method, pathname);
      const payload = { method, path: pathname, status, durationMs };
      if (hint) payload.hint = hint;
      if (slow) payload.slow = true;
      if (unusual && !hint) payload.hint = 'Peristiwa tidak biasa. Cek urutan aksi sebelum event ini.';
      reqLog(event, payload, level);
    }

    res.setHeader('X-Request-Id', requestId);
    res.on('finish', () => emitLog(res.statusCode));
    res.on('close', () => {
      if (!res.writableEnded) {
        if (!logged) {
          reqLog('request.aborted', {
            method, path: pathname, durationMs: Date.now() - startedAt,
            hint: 'Koneksi ditutup sebelum respons selesai. Cek timeout/network/client.'
          }, 'warn');
          logged = true;
        }
      }
    });

    try {
      const guard = checkRequestOrigin(req.headers, { allowPrivateNetwork: true });
      if (!guard.ok) {
        reqLog('request.origin_blocked', {
          method,
          url: reqUrl.slice(0, 200),
          reason: guard.reason,
          host: String(req.headers.host || '').slice(0, 120),
          origin: String(req.headers.origin || '').slice(0, 200),
          hint: 'Request ditolak oleh origin guard. Jika ini tidak sengaja, cek Host/Origin dari client.'
        }, 'warn');
        logged = true;
        res.writeHead(guard.status || 403, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(JSON.stringify({ error: 'Forbidden', reason: guard.reason, requestId }));
        return;
      }

      const url = new URL(req.url, `http://${req.headers.host || `localhost:${server.__port || PORT}`}`);
      pathname = url.pathname;

      if (!requireLocalApiToken(req, res, pathname)) return;
      if (!requireRateLimit(req, res, pathname)) return;

      if (req.method === 'POST' && pathname === '/api/shutdown') {
        const bodyRaw = await (async () => { try { return await require('./services/http').readBody(req, 16 * 1024); } catch { return ''; } })();
        let payload = {};
        try { payload = JSON.parse(bodyRaw || '{}'); } catch {}
        const delayMs = Math.max(500, Math.min(30000, Number(payload.delayMs || 3000) || 3000));
        scheduleShutdown(payload.reason || 'api_shutdown', delayMs);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: true, scheduled: true, delayMs, requestId }));
        return;
      }

      if (req.method === 'POST' && pathname === '/api/shutdown/cancel') {
        const cancelled = cancelPendingShutdown('api_shutdown_cancel');
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: true, cancelled, requestId }));
        return;
      }

      // Batalkan pending shutdown saat ada aktivitas nyata (refresh/navigasi/user action).
      if (pendingShutdownTimer && !pathname.startsWith('/api/shutdown')) {
        cancelPendingShutdown('request:' + method + ' ' + pathname);
      }

      const handled = await handleApi(req, res, pathname, url);
      if (handled !== false) return;

      serveStatic(req, res, pathname, url);
    } catch (err) {
      reqLog('request.error', {
        method,
        path: pathname || reqUrl,
        error: err && err.message ? err.message : String(err),
        stack: err && err.stack ? String(err.stack).split('\n').slice(0, 4).join(' | ') : undefined,
        hint: 'Unhandled exception pada request. Cek stack dan payload endpoint terkait.'
      }, 'error');
      logged = true;
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Internal server error', requestId }));
      } else if (!res.writableEnded) {
        try { res.end(); } catch {}
      }
    }
  });

  // Timeouts eksplisit (long-running chat/SSE tetap aman dengan nilai longgar)
  server.requestTimeout = Number(process.env.SERVER_REQUEST_TIMEOUT_MS || 5 * 60 * 1000);
  server.headersTimeout = Number(process.env.SERVER_HEADERS_TIMEOUT_MS || 65 * 1000);
  server.keepAliveTimeout = Number(process.env.SERVER_KEEPALIVE_TIMEOUT_MS || 30 * 1000);

  function cancelPendingShutdown(reason) {
    if (pendingShutdownTimer) {
      clearTimeout(pendingShutdownTimer);
      pendingShutdownTimer = null;
      logEvent('server.shutdown_cancelled', { reason: reason || 'request' });
      return true;
    }
    return false;
  }

  function scheduleShutdown(reason, delayMs = 3000) {
    if (pendingShutdownTimer) clearTimeout(pendingShutdownTimer);
    pendingShutdownTimer = setTimeout(() => {
      pendingShutdownTimer = null;
      logEvent('server.shutdown', { reason: reason || 'requested', delayMs });
      try { server.close(() => process.exit(0)); } catch { process.exit(0); }
      try { server.closeIdleConnections?.(); } catch {}
      setTimeout(() => {
        try { server.closeAllConnections?.(); } catch {}
        process.exit(0);
      }, 1500).unref?.();
    }, delayMs);
    const lvl = String(reason || '').includes('pagehide') ? 'info' : 'warn';
    logEvent('server.shutdown_scheduled', { reason: reason || 'requested', delayMs }, lvl);
  }

  function writePortFile(port) {
    try { fs.writeFileSync(path.join(baseDir, 'RiaAI.port'), String(port), 'utf8'); } catch {}
  }

  function cleanupTempFiles() {
    const sweepDir = (dir) => {
      try {
        if (!dir || !fs.existsSync(dir)) return;
        const now = Date.now();
        for (const name of fs.readdirSync(dir)) {
          if (!/^run_.*\.(py|js|tmp)$/i.test(name) && !/^make_pdf_tmp_.*\.py$/i.test(name) && !/^_com_pdf_.*\.py$/i.test(name) && !/^_artifact_.*\.py$/i.test(name)) continue;
          const full = path.join(dir, name);
          try {
            const st = fs.statSync(full);
            if (st.isFile() && (now - st.mtimeMs) > 24 * 60 * 60 * 1000) fs.unlinkSync(full);
          } catch {}
        }
      } catch {}
    };
    try { sweepDir(getWorkspaceDir()); } catch {}
    try { sweepDir(baseDir); } catch {}
    try {
      const trashDir = path.join(chatsDir, '.trash');
      if (fs.existsSync(trashDir)) {
        const now = Date.now();
        const entries = fs.readdirSync(trashDir);
        for (const name of entries) {
          const full = path.join(trashDir, name);
          try {
            const st = fs.statSync(full);
            const ageMs = now - (st.mtimeMs || 0);
            if (ageMs > 7 * 24 * 60 * 60 * 1000) {
              fs.rmSync(full, { recursive: true, force: true });
            }
          } catch {}
        }
      }
    } catch {}

    try {
      const now = Date.now();
      const rootEntries = fs.readdirSync(baseDir);
      for (const name of rootEntries) {
        const full = path.join(baseDir, name);
        const isDebugLog = /^_server_debug\.(out|err)\.log$/i.test(name) || /^server\.(out|err)\.log$/i.test(name);
        const isBackupJunk = /^chat_patch\.diff$/i.test(name) || /^riaai\.exe\.bak$/i.test(name);
        if (!isDebugLog && !isBackupJunk) continue;
        try {
          const st = fs.statSync(full);
          if (!st.isFile()) continue;
          const ageMs = now - (st.mtimeMs || 0);
          const shouldDelete = isBackupJunk ? ageMs > 24 * 60 * 60 * 1000 : (st.size === 0 || ageMs > 24 * 60 * 60 * 1000);
          if (shouldDelete) fs.unlinkSync(full);
        } catch {}
      }
    } catch {}
  }

  function startServer(port, candidates) {
    server.once('error', (err) => {
      const code = err && err.code;
      if ((code === 'EACCES' || code === 'EADDRINUSE' || code === 'EADDRNOTAVAIL') && candidates.length) {
        const next = candidates.shift();
        logEvent('server.port_fallback', { failedPort: port, code, nextPort: next });
        console.warn(`Port ${port} tidak bisa dipakai (${code}), coba ${next}...`);
        try { server.close(); } catch {}
        setTimeout(() => startServer(next, candidates), 100);
        return;
      }
      logEvent('server.listen_error', { port, code, error: err && err.message ? err.message : String(err) });
      console.error(`Gagal bind port ${port}: ${err && err.message ? err.message : err}`);
      process.exit(1);
    });

    server.listen(port, '127.0.0.1', () => {
      server.__port = port;
      writePortFile(port);
      const cfg = loadConfig();
      const models = configLib.getAvailableModels(cfg);
      logEvent('server.start', {
        port,
        config: cfg.sourcePath || '(tidak ditemukan)',
        keyConfigured: cfg.keys.some((k) => k.apiKey),
        models: models.map((m) => m.id).join(','),
      });
      console.log(`Ria AI Chatroom berjalan di http://localhost:${port}`);
      console.log(`Login:    http://localhost:${port}/`);
      console.log(`Chatroom: http://localhost:${port}/chat.html`);
      console.log(`Config:   ${cfg.sourcePath || '(tidak ditemukan)'}`);
      console.log(`Key terdeteksi: ${cfg.keys.some((k) => k.apiKey) ? 'YA' : 'TIDAK'}`);
      console.log(`Model:    ${models.map((m) => m.id).join(', ')}`);
    });
  }

  return {
    server,
    startServer,
    cleanupTempFiles,
    scheduleShutdown,
    cancelPendingShutdown,
    getSettings,
    getWorkspaceDir,
    loadConfig,
  };
}

function registerProcessHandlers() {
  process.on('unhandledRejection', (err) => logEvent('process.unhandledRejection', { error: err && err.message ? err.message : String(err), stack: err && err.stack ? String(err.stack).split('\n').slice(0, 4).join(' | ') : undefined, hint: 'Promise rejection tidak tertangkap. Cek async flow terkait event terakhir.' }, 'error'));
  process.on('uncaughtException', (err) => logEvent('process.uncaughtException', { error: err && err.message ? err.message : String(err), stack: err && err.stack ? String(err.stack).split('\n').slice(0, 4).join(' | ') : undefined, hint: 'Exception tidak tertangkap. App bisa dalam state tidak stabil.' }, 'error'));
  process.on('warning', (warning) => logEvent('process.warning', { name: warning && warning.name, message: warning && warning.message ? warning.message : String(warning), hint: 'Peringatan runtime Node.js. Biasanya tidak fatal tapi perlu dicek.' }, 'warn'));
}

if (require.main === module) {
  registerProcessHandlers();
  const app = createRiaServer();
  const FALLBACK_PORTS = [3080, 3300, 3880, 3456, 12780, 18080].filter((p, i, a) => a.indexOf(p) === i);
  const portCandidates = FALLBACK_PORTS.filter((p) => p !== PORT);
  app.cleanupTempFiles();
  setInterval(app.cleanupTempFiles, 6 * 60 * 60 * 1000).unref?.();
  app.startServer(PORT, portCandidates);
}

module.exports = { createRiaServer, registerProcessHandlers };
