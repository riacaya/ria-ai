const fs = require('fs');
const path = require('path');

const _cache = new Map();

function defaultSettings(baseDir) {
  return {
    security: {
      sandbox: true,
      fullAccess: false,
      allowAdminActions: false,
      allowDesktopAutomation: false,
      allowedRoots: [baseDir],
    },
    workspaceDir: path.join(baseDir, 'workspace'),
    ui: {},
  };
}

function settingsPath(baseDir) {
  return path.join(baseDir, 'API', 'settings.json');
}

function _clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function loadSettings(baseDir) {
  const def = defaultSettings(baseDir);
  const p = settingsPath(baseDir);
  try {
    if (!fs.existsSync(p)) {
      _cache.delete(p);
      return def;
    }
    const st = fs.statSync(p);
    const cached = _cache.get(p);
    if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
      return _clone(cached.value);
    }

    const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
    const out = { ...def, security: { ...def.security }, ui: {} };
    if (raw && typeof raw === 'object') {
      if (raw.security && typeof raw.security === 'object') {
        if (typeof raw.security.sandbox === 'boolean') out.security.sandbox = raw.security.sandbox;
        if (typeof raw.security.fullAccess === 'boolean') out.security.fullAccess = raw.security.fullAccess;
        if (typeof raw.security.allowAdminActions === 'boolean') out.security.allowAdminActions = raw.security.allowAdminActions;
        if (typeof raw.security.allowDesktopAutomation === 'boolean') out.security.allowDesktopAutomation = raw.security.allowDesktopAutomation;
        if (Array.isArray(raw.security.allowedRoots) && raw.security.allowedRoots.length) {
          out.security.allowedRoots = raw.security.allowedRoots.map(v => path.resolve(String(v)));
        }
      }
      if (typeof raw.workspaceDir === 'string' && raw.workspaceDir.trim()) {
        out.workspaceDir = path.resolve(raw.workspaceDir.trim());
      }
      if (raw.ui && typeof raw.ui === 'object' && !Array.isArray(raw.ui)) {
        out.ui = { ...raw.ui };
      }
    }

    _cache.set(p, { mtimeMs: st.mtimeMs, size: st.size, value: _clone(out) });
    return out;
  } catch {
    _cache.delete(p);
    return def;
  }
}

function saveSettings(baseDir, next) {
  const p = settingsPath(baseDir);
  const dir = path.dirname(p);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const clean = {
    security: {
      sandbox: next.security?.sandbox !== false,
      fullAccess: next.security?.fullAccess === true,
      allowAdminActions: next.security?.allowAdminActions === true,
      allowDesktopAutomation: next.security?.allowDesktopAutomation === true,
      allowedRoots: Array.isArray(next.security?.allowedRoots) && next.security.allowedRoots.length
        ? next.security.allowedRoots.map(v => path.resolve(String(v)))
        : [baseDir],
    },
    workspaceDir: path.resolve(String(next.workspaceDir || path.join(baseDir, 'workspace'))),
    ui: (next && next.ui && typeof next.ui === 'object' && !Array.isArray(next.ui)) ? { ...next.ui } : {},
  };
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(clean, null, 2), 'utf8');
  fs.renameSync(tmp, p);
  try {
    const st = fs.statSync(p);
    _cache.set(p, { mtimeMs: st.mtimeMs, size: st.size, value: _clone(clean) });
  } catch {
    _cache.delete(p);
  }
  return clean;
}

module.exports = { defaultSettings, settingsPath, loadSettings, saveSettings };
