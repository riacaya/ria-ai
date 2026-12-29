const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { walkWorkspace, DEFAULT_IGNORE_DIRS } = require('./walker');

const DEFAULT_IGNORE = new Set(DEFAULT_IGNORE_DIRS);

const _cache = new Map();
const CACHE_TTL_MS = 15000;
const CACHE_MAX = 200;

function cacheGet(key) {
  const v = _cache.get(key);
  if (!v) return null;
  if ((Date.now() - v.at) > CACHE_TTL_MS) { _cache.delete(key); return null; }
  return v.value;
}
function cacheSet(key, value) {
  if (_cache.size >= CACHE_MAX) {
    const first = _cache.keys().next().value;
    if (first) _cache.delete(first);
  }
  _cache.set(key, { at: Date.now(), value });
}
async function dirSignature(dirPath) {
  try {
    const st = await fs.promises.stat(dirPath);
    return `${st.mtimeMs}|${st.size}`;
  } catch {
    return 'missing';
  }
}

function normalizeIgnore(extra = []) {
  const s = new Set(DEFAULT_IGNORE);
  for (const x of (Array.isArray(extra) ? extra : [])) {
    const v = String(x || '').trim();
    if (v) s.add(v);
  }
  return s;
}

async function walkFiles({ rootPath, maxDepth = 6, maxFiles = 2000, timeBudgetMs = 8000, ignore = [], exts = null }) {
  const r = await walkWorkspace({ rootPath, maxDepth, maxFiles, timeBudgetMs, ignoreDirs: ignore && ignore.length ? ignore : null, exts });
  return { ok: true, root: r.root, files: r.files.map(f => ({ path: f.path, name: f.name, rel: f.rel, ext: f.ext })), truncated: r.truncated, timedOut: r.timedOut, scanned: r.scannedFiles, elapsedMs: r.elapsedMs };
}

function runProcess(cmd, args, { cwd, timeoutMs = 15000, maxBuffer = 4 * 1024 * 1024 } = {}) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let done = false;
    let killedByTimeout = false;
    const child = spawn(cmd, args, { cwd, windowsHide: true });
    const timer = setTimeout(() => {
      killedByTimeout = true;
      try { child.kill('SIGKILL'); } catch {}
    }, Math.max(1000, timeoutMs));

    const onData = (chunk, target) => {
      if (done) return;
      const s = String(chunk || '');
      if (target === 'stdout') {
        if (stdout.length < maxBuffer) stdout += s.slice(0, maxBuffer - stdout.length);
      } else {
        if (stderr.length < maxBuffer) stderr += s.slice(0, maxBuffer - stderr.length);
      }
    };
    child.stdout?.on('data', (c) => onData(c, 'stdout'));
    child.stderr?.on('data', (c) => onData(c, 'stderr'));
    child.on('error', (err) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ ok: false, code: null, stdout, stderr, error: err.message || String(err), timedOut: killedByTimeout });
    });
    child.on('close', (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ ok: code === 0, code, stdout, stderr, timedOut: killedByTimeout });
    });
  });
}

module.exports = {
  DEFAULT_IGNORE,
  normalizeIgnore,
  walkFiles,
  runProcess,
  withinBudget: (startedAt, timeBudgetMs) => !timeBudgetMs || (Date.now() - startedAt) <= timeBudgetMs,
  cacheGet,
  cacheSet,
  dirSignature,
};
