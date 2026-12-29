const fs = require('fs');
const path = require('path');

let PATHS = null;
try { ({ PATHS } = require('./paths')); } catch {}

const LEVELS = { error: 0, warn: 1, info: 2, debug: 3 };

function envInt(name, fallback) {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function getMinLevel() {
  const raw = String(process.env.LOG_LEVEL || 'info').trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(LEVELS, raw) ? LEVELS[raw] : LEVELS.info;
}

function createLogger({ dir, file = 'app-debug.log', maxBytes, maxBackups } = {}) {
  const logDir = dir || path.join(process.cwd(), 'logs');
  const logPath = path.join(logDir, file);
  const limitBytes = maxBytes || envInt('LOG_MAX_BYTES', 5 * 1024 * 1024);
  const backupCount = maxBackups || envInt('LOG_MAX_BACKUPS', 3);

  function ensure() {
    try { fs.mkdirSync(logDir, { recursive: true }); } catch {}
  }

  function rotateIfNeeded() {
    try {
      ensure();
      if (!fs.existsSync(logPath)) return;
      const st = fs.statSync(logPath);
      if (st.size <= limitBytes) return;
      for (let i = backupCount - 1; i >= 1; i--) {
        const src = logPath + '.' + i;
        const dst = logPath + '.' + (i + 1);
        try { if (fs.existsSync(src)) fs.renameSync(src, dst); } catch {}
      }
      try { fs.rmSync(logPath + '.' + (backupCount + 1), { force: true }); } catch {}
      const bak = logPath + '.1';
      try { fs.rmSync(bak, { force: true }); } catch {}
      fs.renameSync(logPath, bak);
    } catch {}
  }

  function sanitize(value, depth = 0) {
    if (value == null) return value;
    if (depth > 4) return '[depth]';
    if (typeof value === 'string') {
      let s = value;
      s = s.replace(/(Bearer\s+)[A-Za-z0-9._\-]+/gi, '$1[REDACTED]');
      s = s.replace(/("apiKey"\s*:\s*")[^"]+(")/gi, '$1[REDACTED]$2');
      s = s.replace(/("apiKeys"\s*:\s*\[)([\s\S]*?)(\])/gi, '$1"[REDACTED]"$3');
      s = s.replace(/(sk-[A-Za-z0-9]+)/g, '[REDACTED_KEY]');
      if (s.length > 4000) s = s.slice(0, 4000) + `...[trim ${s.length}]`;
      return s;
    }
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    if (Array.isArray(value)) return value.slice(0, 30).map(v => sanitize(v, depth + 1));
    if (typeof value === 'object') {
      const out = {};
      const entries = Object.entries(value).slice(0, 60);
      for (const [k, v] of entries) {
        if (/api[-_]?key|authorization|token|secret|password/i.test(k)) out[k] = '[REDACTED]';
        else out[k] = sanitize(v, depth + 1);
      }
      return out;
    }
    return String(value);
  }

  function shouldLog(level) {
    const wanted = Object.prototype.hasOwnProperty.call(LEVELS, level) ? LEVELS[level] : LEVELS.info;
    return wanted <= getMinLevel();
  }

  function write(level, event, data) {
    try {
      if (!shouldLog(level)) return;
      rotateIfNeeded();
      ensure();
      const rec = { ts: new Date().toISOString(), level, event };
      if (data && typeof data === 'object' && !Array.isArray(data) && data.requestId) {
        rec.requestId = String(data.requestId);
      }
      rec.data = sanitize(data);
      fs.appendFileSync(logPath, JSON.stringify(rec) + '\n', 'utf8');
    } catch {}
  }

  function withRequestId(requestId) {
    const rid = String(requestId || '').trim();
    return {
      info: (event, data) => write('info', event, { ...(data || {}), requestId: rid }),
      warn: (event, data) => write('warn', event, { ...(data || {}), requestId: rid }),
      error: (event, data) => write('error', event, { ...(data || {}), requestId: rid }),
      debug: (event, data) => write('debug', event, { ...(data || {}), requestId: rid }),
    };
  }

  return {
    path: logPath,
    info: (event, data) => write('info', event, data),
    warn: (event, data) => write('warn', event, data),
    error: (event, data) => write('error', event, data),
    debug: (event, data) => write('debug', event, data),
    withRequestId,
  };
}

const defaultLogger = createLogger({ dir: (PATHS && PATHS.LOGS_DIR) || path.join(__dirname, '..', '..', 'logs'), file: 'app-debug.log' });
function logEvent(event, data, level = 'info') {
  if (level === 'error') return defaultLogger.error(event, data);
  if (level === 'warn') return defaultLogger.warn(event, data);
  if (level === 'debug') return defaultLogger.debug(event, data);
  return defaultLogger.info(event, data);
}
module.exports = { createLogger, logEvent, defaultLogger };
